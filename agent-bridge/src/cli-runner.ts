/**
 * cli-runner.ts — 本地 CLI 进程驱动器
 *
 * Claude Code:
 *   - 首次：spawn claude --print --output-format=stream-json <msg>
 *   - 后续：spawn claude --print --output-format=stream-json --resume <sessionId> <msg>
 *   - 从 stream-json 里解析 session_id，存到 sessions map
 *
 * Codex:
 *   - spawn codex exec <msg>（无会话持久化，每次独立）
 */

import { spawn, execSync } from 'child_process'
import { getClaudeSession, setClaudeSession, clearClaudeSession } from './sessions.js'

// 补充常见安装路径
const EXTRA_PATH = [
  `/Users/${process.env.USER ?? ''}/.local/bin`,
  '/opt/homebrew/bin',
  '/usr/local/bin',
  '/usr/bin',
].join(':')
const FULL_PATH = `${process.env.PATH ?? ''}:${EXTRA_PATH}`

export function detectCLI(name: string): boolean {
  try {
    execSync(`which ${name}`, { stdio: 'ignore', env: { ...process.env, PATH: FULL_PATH } })
    return true
  } catch {
    return false
  }
}

// ─── 将子进程输出包装成 AsyncGenerator<string> ────────────────────────────────

async function* streamProcess(
  cmd: string,
  args: string[],
  opts: { cwd: string; env: NodeJS.ProcessEnv; stdin?: string },
): AsyncGenerator<string> {
  const proc = spawn(cmd, args, {
    cwd: opts.cwd,
    env: opts.env,
    stdio: ['pipe', 'pipe', 'pipe'],
  })

  // 通过 stdin 传消息（支持超长内容，绕过命令行参数长度限制）
  if (opts.stdin !== undefined) {
    proc.stdin.end(opts.stdin, 'utf8')
  }

  const chunks: string[] = []
  const resolvers: Array<(v: IteratorResult<string>) => void> = []
  let closed = false

  const push = (text: string) => {
    if (resolvers.length > 0) resolvers.shift()!({ value: text, done: false })
    else chunks.push(text)
  }

  // stdout → 推给前端
  proc.stdout.on('data', (d: Buffer) => push(d.toString()))
  // stderr → 只打 server 日志，不推给前端
  proc.stderr.on('data', (d: Buffer) => process.stderr.write(d))

  proc.on('error', () => {
    closed = true
    resolvers.forEach(r => r({ value: '', done: true }))
    resolvers.length = 0
  })
  proc.on('close', (code) => {
    if (code !== 0 && code !== null) push(`\n[退出 code=${code}]`)
    closed = true
    resolvers.forEach(r => r({ value: '', done: true }))
    resolvers.length = 0
  })

  while (true) {
    if (chunks.length > 0) yield chunks.shift()!
    else if (closed) return
    else {
      const val = await new Promise<IteratorResult<string>>(r => resolvers.push(r))
      if (val.done) return
      yield val.value
    }
  }
}

// ─── Claude Code ──────────────────────────────────────────────────────────────
//
// stream-json 格式的消息举例：
//   {"type":"system","subtype":"init","session_id":"abc123",...}
//   {"type":"assistant","message":{"content":[{"type":"text","text":"..."}],...},"session_id":"abc123"}
//   {"type":"result","subtype":"success","session_id":"abc123",...}

export async function* runClaudeCode(
  agentId: string,
  message: string,
  cwd: string,
  _isRetry = false,
): AsyncGenerator<string> {
  const existingSession = _isRetry ? undefined : getClaudeSession(agentId)

  const args = [
    '--print',
    '--verbose',
    '--output-format', 'stream-json',
    '--permission-mode', 'auto',
  ]

  if (existingSession) {
    // 继续上次会话：上下文完全保留
    args.push('--resume', existingSession)
  }

  // 不再把 message 作为命令行参数（避免超长消息被截断），改用 stdin 传入
  // args.push(message)  ← 已废弃

  let buffer = ''
  let sessionCaptured = false
  let totalChunks = 0

  // resume 时保留原来的 session id，不被新 run 的临时 session 覆盖
  if (existingSession) sessionCaptured = true

  console.log(`[runClaudeCode] agentId=${agentId} msgLen=${message.length} session=${existingSession ?? 'new'} cwd=${cwd}`)

  for await (const chunk of streamProcess(
    'claude', args,
    { cwd: cwd || process.cwd(), env: { ...process.env, PATH: FULL_PATH }, stdin: message },
  )) {
    totalChunks++
    console.log(`[runClaudeCode] chunk#${totalChunks}(${chunk.length}):`, JSON.stringify(chunk.slice(0, 200)))
    buffer += chunk

    // 按行处理 stream-json
    const lines = buffer.split('\n')
    buffer = lines.pop() ?? ''

    for (const line of lines) {
      if (!line.trim()) continue

      let obj: Record<string, unknown>
      try { obj = JSON.parse(line) } catch {
        // 非 JSON 行（Warning/stderr 混入）静默丢弃，不推给用户
        console.log(`[runClaudeCode] non-JSON line:`, JSON.stringify(line.slice(0, 200)))
        continue
      }

      console.log(`[runClaudeCode] parsed type=${obj.type}`)

      // 捕获 session_id
      if (!sessionCaptured && obj.session_id) {
        setClaudeSession(agentId, obj.session_id as string)
        sessionCaptured = true
      }

      const type = obj.type as string

      // assistant 消息 → 提取文字推给前端
      if (type === 'assistant') {
        const msg = obj.message as Record<string, unknown> | undefined
        const content = (msg?.content ?? []) as Array<Record<string, unknown>>
        for (const block of content) {
          if (block.type === 'text') yield block.text as string
          else if (block.type === 'tool_use') {
            // 工具调用可视化
            yield `\n🔧 **${block.name}**\n`
          }
        }
        continue
      }

      // 工具结果
      if (type === 'tool') {
        const data = obj as Record<string, unknown>
        if (data.subtype === 'tool_result') {
          const content = data.content as string | undefined
          if (content) yield `\`\`\`\n${content.slice(0, 1000)}\n\`\`\`\n`
        }
        continue
      }

      // result（完成行）— 不输出，但检测执行错误时清除 session 并重试
      if (type === 'result') {
        console.log(`[runClaudeCode] result:`, JSON.stringify(obj).slice(0, 300))
        if (obj.is_error && !_isRetry) {
          // session 已失效（如 bridge 重启后旧 session），清除后重新执行
          console.log(`[runClaudeCode] error_during_execution, clearing session for agentId=${agentId} and retrying...`)
          clearClaudeSession(agentId)
          yield* runClaudeCode(agentId, message, cwd, true)
          return
        }
        continue
      }

      // system init — 不输出
      if (type === 'system') continue
    }
  }
  console.log(`[runClaudeCode] done. totalChunks=${totalChunks}`)
}

// ─── Codex ────────────────────────────────────────────────────────────────────

export async function* runCodex(
  message: string,
  cwd: string,
): AsyncGenerator<string> {
  // codex exec：非交互执行，--full-auto 跳过确认
  yield* streamProcess(
    'codex', ['exec', '--full-auto', message],
    { cwd: cwd || process.cwd(), env: { ...process.env, PATH: FULL_PATH } },
  )
}