/**
 * ClaudeCodeConnector / CodexConnector
 *
 * 连接本地 Bridge Server，Bridge 内部 spawn 对应 CLI 进程。
 * 与 OpenAIConnector 的差异：
 * - 不维护对话历史（Bridge 用 --resume 管理 Claude Code 会话）
 * - 发送 X-Session-Key: <agentId> 让 Bridge 路由到对应 session
 * - 发送 X-Cwd: <cwd> 指定 CLI 工作目录
 * - connect() 探测 Bridge /v1/models 可达性
 */

import type { Agent } from '../../types'
import type { IAgentConnector, NormalizedEvent } from './IAgentConnector'

export class ClaudeCodeConnector implements IAgentConnector {
  onEvent: (event: NormalizedEvent) => void = () => {}

  private baseUrl: string
  private agentId: string
  private agentType: string   // 'claude-code' | 'codex'
  private cwd: string
  private abortController: AbortController | null = null
  private connected = false

  constructor(agent: Agent) {
    this.baseUrl = agent.endpoint.replace(/\/$/, '')
    this.agentId = agent.id
    this.agentType = agent.agentType
    this.cwd = agent.config?.cwd ?? ''
  }

  connect() {
    // 探测 Bridge 是否在线
    fetch(`${this.baseUrl}/v1/models`, { signal: AbortSignal.timeout(5000) })
      .then(r => {
        if (r.ok) {
          this.connected = true
          this.onEvent({ type: 'connected' })
        } else {
          this.onEvent({ type: 'disconnected', reason: `Bridge HTTP ${r.status}` })
        }
      })
      .catch(() => {
        this.onEvent({ type: 'disconnected', reason: 'Bridge 不可达，请先启动 agent-bridge' })
      })
  }

  disconnect() {
    this.connected = false
    this.abortController?.abort()
    this.abortController = null
    this.onEvent({ type: 'disconnected' })
  }

  sendMessage(content: string): boolean {
    if (!this.connected) return false
    this._doSend(content)
    return true
  }

  private async _doSend(content: string) {
    this.abortController = new AbortController()
    let accumulated = ''

    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Session-Key': this.agentId,
      }
      if (this.cwd) headers['X-Cwd'] = this.cwd

      const res = await fetch(`${this.baseUrl}/v1/chat/completions`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: this.agentType,   // 'claude-code' 或 'codex'，Bridge 据此路由
          messages: [{ role: 'user', content }],
        }),
        signal: this.abortController.signal,
      })

      if (!res.ok) {
        const errText = await res.text().catch(() => '')
        console.error(`[${this.agentType}] HTTP ${res.status}:`, errText)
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
            delta = json.choices?.[0]?.delta?.content ?? ''
          } catch { continue }

          console.log(`[ClaudeCodeConnector] delta(${delta.length}):`, JSON.stringify(delta.slice(0, 80)))

          if (delta) {
            accumulated += delta
            if (!streamStarted) {
              streamStarted = true
              console.log('[ClaudeCodeConnector] streaming_start, accumulated:', accumulated.slice(0, 100))
              this.onEvent({ type: 'streaming_start', text: accumulated })
            } else {
              this.onEvent({ type: 'streaming_delta', text: accumulated })
            }
          }
        }
      }

      console.log('[ClaudeCodeConnector] streaming_end, accumulated length:', accumulated.length, 'streamStarted:', streamStarted)
      this.onEvent({ type: 'streaming_end', text: accumulated })

    } catch (err) {
      if ((err as Error).name === 'AbortError') {
        this.onEvent({ type: 'streaming_end', text: accumulated, aborted: true })
      } else {
        console.error(`[${this.agentType}] fetch error:`, err)
        this.onEvent({ type: 'streaming_end', text: accumulated, aborted: true })
      }
    }
  }
}
