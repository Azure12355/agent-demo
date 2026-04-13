/**
 * index.ts — Agent Bridge Server
 *
 * 路由逻辑（根据 model 字段）：
 *   "claude-code"  → spawn 本地 claude --print --output-format=stream-json [--resume sessionId]
 *   "codex"        → spawn 本地 codex exec --full-auto
 *   其他            → Anthropic API agentic loop
 *
 * 请求头（ClaudeCodeConnector 发送）：
 *   X-Session-Key: <agentId>   → 用于 session 路由
 *   X-Cwd: <path>              → CLI 工作目录
 */

import express from 'express'
import cors from 'cors'
import Anthropic from '@anthropic-ai/sdk'
import { TOOL_DEFINITIONS, executeTool } from './tools.js'
import { detectCLI, runClaudeCode, runCodex } from './cli-runner.js'
import { writeLog, redirectConsoleToBridgeLog } from './logwriter.js'

const app = express()
app.use(cors())
app.use(express.json({ limit: '10mb' }))

// 启动后将 console 输出同步写入 bridge.log
redirectConsoleToBridgeLog()

const PORT = Number(process.env.PORT ?? 3001)

// ─── 模型列表（前端「测试连通」用） ──────────────────────────────────────────

app.get('/v1/models', (_, res) => {
  res.json({
    object: 'list',
    data: [
      { id: 'claude-code', object: 'model', description: `本地 claude CLI（${detectCLI('claude') ? '✅ 已安装' : '❌ 未找到'}）` },
      { id: 'codex', object: 'model', description: `本地 codex CLI（${detectCLI('codex') ? '✅ 已安装' : '❌ 未找到'}）` },
      { id: 'claude-opus-4-6', object: 'model', description: 'Anthropic API' },
      { id: 'claude-sonnet-4-5', object: 'model', description: 'Anthropic API' },
    ],
  })
})

// ─── 核心端点 ──────────────────────────────────────────────────────────────────

type OAIMessage = { role: 'system' | 'user' | 'assistant'; content: string }

app.post('/v1/chat/completions', async (req, res) => {
  const { messages, model = 'claude-opus-4-6' } = req.body as {
    messages: OAIMessage[]
    model?: string
  }

  // 从 header 读 agentId（session 路由）和工作目录
  const agentId = (req.headers['x-session-key'] as string) || 'default'
  const cwd = (req.headers['x-cwd'] as string) || ''

  res.setHeader('Content-Type', 'text/event-stream')
  res.setHeader('Cache-Control', 'no-cache')
  res.setHeader('Connection', 'keep-alive')

  const push = (text: string) => {
    const chunk = JSON.stringify({ choices: [{ delta: { content: text } }] })
    res.write(`data: ${chunk}\n\n`)
  }
  const done = () => {
    res.write('data: [DONE]\n\n')
    res.end()
  }

  const lastUserMsg = [...messages].reverse().find(m => m.role === 'user')?.content ?? ''

  // ─── claude-code ───────────────────────────────────────────────────────────
  if (model === 'claude-code') {
    if (!detectCLI('claude')) {
      push('❌ 未找到 `claude` 命令，请先安装 Claude Code CLI')
      done(); return
    }
    try {
      for await (const chunk of runClaudeCode(agentId, lastUserMsg, cwd)) {
        push(chunk)
      }
    } catch (err) {
      push(`\n❌ ${(err as Error).message}`)
    }
    done(); return
  }

  // ─── codex ─────────────────────────────────────────────────────────────────
  if (model === 'codex') {
    if (!detectCLI('codex')) {
      push('❌ 未找到 `codex` 命令，请先安装 Codex CLI')
      done(); return
    }
    try {
      for await (const chunk of runCodex(lastUserMsg, cwd)) {
        push(chunk)
      }
    } catch (err) {
      push(`\n❌ ${(err as Error).message}`)
    }
    done(); return
  }

  // ─── Anthropic API agentic loop ────────────────────────────────────────────
  const apiKey =
    (req.headers.authorization ?? '').replace('Bearer ', '').trim() ||
    process.env.ANTHROPIC_API_KEY || ''

  if (!apiKey) {
    push('❌ 未设置 Anthropic API Key')
    done(); return
  }

  const systemContent = messages.find(m => m.role === 'system')?.content
    ?? '你是一个能够使用工具完成任务的 AI 编程助手。'

  const anthropicMessages: Anthropic.MessageParam[] = messages
    .filter(m => m.role !== 'system')
    .map(m => ({ role: m.role as 'user' | 'assistant', content: m.content }))

  const client = new Anthropic({ apiKey })

  try {
    while (true) {
      const toolUseBlocks: Anthropic.ToolUseBlock[] = []
      const stream = client.messages.stream({
        model, max_tokens: 8096, system: systemContent,
        messages: anthropicMessages, tools: TOOL_DEFINITIONS,
      })
      stream.on('text', (delta) => push(delta))
      const finalMsg = await stream.finalMessage()
      for (const block of finalMsg.content) {
        if (block.type === 'tool_use') toolUseBlocks.push(block)
      }
      if (finalMsg.stop_reason === 'end_turn' || toolUseBlocks.length === 0) break
      const toolResults: Anthropic.ToolResultBlockParam[] = []
      for (const tu of toolUseBlocks) {
        push(`\n\n🔧 **${tu.name}** \`${JSON.stringify(tu.input).slice(0, 100)}\`\n`)
        const result = executeTool(tu.name, tu.input as Record<string, string>)
        push(`\`\`\`\n${result.slice(0, 1500)}\n\`\`\`\n`)
        toolResults.push({ type: 'tool_result', tool_use_id: tu.id, content: result })
      }
      anthropicMessages.push({ role: 'assistant', content: finalMsg.content })
      anthropicMessages.push({ role: 'user', content: toolResults })
    }
    done()
  } catch (err) {
    push(`\n\n❌ ${(err as Error).message}`)
    done()
  }
})

// ─── 前端日志接收接口 ──────────────────────────────────────────────────────────
// 前端 AgentLogger 通过 POST /v1/logs 把事件推过来，bridge 增量写到 logs/ 文件

app.post('/v1/logs', (req, res) => {
  const entries = req.body as Array<{ channel: string; line: string }>
  if (!Array.isArray(entries)) { res.status(400).json({ error: 'expected array' }); return }
  for (const { channel, line } of entries) {
    if (channel && line) writeLog(channel, line)
  }
  res.json({ ok: true })
})

// ─── 启动 ──────────────────────────────────────────────────────────────────────

app.listen(PORT, () => {
  console.log(`\n🌉 Agent Bridge  http://localhost:${PORT}`)
  console.log(`\n路由规则：`)
  console.log(`  X-Session-Key: <agentId>  → 会话隔离（每个 Agent 独立上下文）`)
  console.log(`  X-Cwd: <path>             → CLI 工作目录`)
  console.log(`  model=claude-code         → spawn claude --print --output-format=stream-json [--resume]`)
  console.log(`  model=codex               → spawn codex exec --full-auto`)
  console.log(`  其他 model                → Anthropic API`)
  console.log(`\nCLI 状态：`)
  console.log(`  claude: ${detectCLI('claude') ? '✅' : '❌ 未安装'}`)
  console.log(`  codex:  ${detectCLI('codex') ? '✅' : '❌ 未安装'}`)
  console.log()
})