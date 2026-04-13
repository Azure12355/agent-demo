/**
 * OpenAI 兼容 API 连接器
 *
 * 支持所有实现 /v1/chat/completions SSE 接口的服务：
 * - Ollama (http://localhost:11434)
 * - OpenAI (https://api.openai.com)
 * - LM Studio (http://localhost:1234)
 * - 任何 OpenAI 兼容中间件
 *
 * 与 OpenClaw 的差异：
 * - HTTP 而非 WebSocket，无持久连接
 * - 连接器内部维护对话历史（stateless API 的状态补偿）
 * - connect() 立即就绪，无需握手
 */

import type { Agent } from '../../types'
import type { IAgentConnector, NormalizedEvent } from './IAgentConnector'

export class OpenAIConnector implements IAgentConnector {
  onEvent: (event: NormalizedEvent) => void = () => {}

  private baseUrl: string
  private apiKey: string
  private model: string
  private history: { role: 'system' | 'user' | 'assistant'; content: string }[] = []
  private abortController: AbortController | null = null
  private connected = false

  constructor(agent: Agent) {
    this.baseUrl = agent.endpoint.replace(/\/$/, '')  // 去掉末尾斜杠
    this.apiKey = agent.config?.apiKey ?? ''
    this.model = agent.config?.model ?? 'gpt-3.5-turbo'

    // Agent 的描述作为系统 prompt
    if (agent.description) {
      this.history = [{ role: 'system', content: agent.description }]
    }
  }

  connect() {
    this.connected = true
    // 异步 emit，确保 manager 已注册 onEvent 回调后才触发
    Promise.resolve().then(() => this.onEvent({ type: 'connected' }))
  }

  disconnect() {
    this.connected = false
    this.abortController?.abort()
    this.abortController = null
    this.onEvent({ type: 'disconnected' })
  }

  sendMessage(content: string): boolean {
    if (!this.connected) return false
    this._doSend(content)  // fire-and-forget
    return true
  }

  // ─── 核心：SSE 流式请求 ────────────────────────────────────────────────────

  private async _doSend(content: string) {
    this.history.push({ role: 'user', content })
    this.abortController = new AbortController()

    let accumulated = ''

    try {
      const res = await fetch(`${this.baseUrl}/v1/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(this.apiKey ? { 'Authorization': `Bearer ${this.apiKey}` } : {}),
        },
        body: JSON.stringify({
          model: this.model,
          messages: this.history,
          stream: true,
        }),
        signal: this.abortController.signal,
      })

      if (!res.ok) {
        const errText = await res.text().catch(() => '')
        console.error(`[OpenAI] HTTP ${res.status}:`, errText)
        this.history.pop()  // 回滚未成功的 user 消息
        this.onEvent({ type: 'streaming_end', text: '', aborted: true })
        return
      }

      const reader = res.body!.getReader()
      const decoder = new TextDecoder()
      let buffer = ''
      let streamStarted = false

      while (true) {
        const { done, value } = await reader.read()
        if (done) break

        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split('\n')
        buffer = lines.pop() ?? ''

        for (const line of lines) {
          if (!line.startsWith('data: ')) continue
          const data = line.slice(6).trim()
          if (data === '[DONE]') continue

          let delta = ''
          try {
            const json = JSON.parse(data)
            // 兼容标准 OpenAI 格式和 Ollama 格式
            delta = json.choices?.[0]?.delta?.content ?? ''
          } catch { continue }

          if (delta) {
            accumulated += delta
            if (!streamStarted) {
              streamStarted = true
              this.onEvent({ type: 'streaming_start', text: accumulated })
            } else {
              this.onEvent({ type: 'streaming_delta', text: accumulated })
            }
          }
        }
      }

      // 处理 buffer 中剩余的不完整行（正常情况下不会有内容）
      if (buffer.startsWith('data: ')) {
        const data = buffer.slice(6).trim()
        if (data && data !== '[DONE]') {
          try {
            const json = JSON.parse(data)
            const delta = json.choices?.[0]?.delta?.content ?? ''
            if (delta) accumulated += delta
          } catch { /* ignore */ }
        }
      }

      this.history.push({ role: 'assistant', content: accumulated })
      this.onEvent({ type: 'streaming_end', text: accumulated })

    } catch (err) {
      if ((err as Error).name === 'AbortError') {
        // disconnect() 主动中止
        this.history.pop()
        this.onEvent({ type: 'streaming_end', text: accumulated, aborted: true })
      } else {
        console.error('[OpenAI] fetch error:', err)
        this.history.pop()
        this.onEvent({ type: 'streaming_end', text: accumulated, aborted: true })
      }
    }
  }

  /** 清除对话历史（保留 system prompt） */
  clearHistory() {
    const systemMsg = this.history.find(m => m.role === 'system')
    this.history = systemMsg ? [systemMsg] : []
  }
}
