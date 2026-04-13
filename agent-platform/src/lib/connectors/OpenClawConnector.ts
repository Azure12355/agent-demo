/**
 * OpenClaw Gateway WebSocket 连接器
 *
 * 握手流程：
 * 1. WS 连接建立后，Gateway 先推送 connect.challenge 事件（含 nonce）
 * 2. 客户端用 Ed25519 私钥对 payload 签名，发送 connect 请求
 * 3. Gateway 返回 hello-ok，连接建立
 * 4. 通过 chat.send 发送消息，监听 agent / chat 事件获取回复
 *
 * 与原 AgentConnectionManager 的差异：
 * - 不再直接操作 store，所有结果以 NormalizedEvent 向外 emit
 * - lastUserMessage / pendingPrivateAgentId / currentTaskId 由管理层持有
 */

import type { Agent } from '../../types'
import type { IAgentConnector, NormalizedEvent } from './IAgentConnector'

const RECONNECT_BASE = 2000
const RECONNECT_MAX = 30000
const WORKING_TIMEOUT_MS = 300000

const PERMANENT_ERROR_CODES = new Set(['AUTH_TOKEN_MISMATCH', 'UNAUTHORIZED', 'FORBIDDEN'])
const RATE_LIMIT_ERROR_CODES = new Set(['AUTH_RATE_LIMITED'])

// ─── Ed25519 工具 ──────────────────────────────────────────────────────────────

type KeyPair = { privateKey: CryptoKey; publicKey: CryptoKey; publicKeyB64u: string; deviceId: string }

async function generateKeyPair(): Promise<KeyPair> {
  const kp = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify'])
  const rawPub = await crypto.subtle.exportKey('raw', kp.publicKey)
  const pubB64u = base64url(new Uint8Array(rawPub))
  const hash = await crypto.subtle.digest('SHA-256', rawPub)
  const deviceId = Array.from(new Uint8Array(hash)).map(b => b.toString(16).padStart(2, '0')).join('')
  return { privateKey: kp.privateKey, publicKey: kp.publicKey, publicKeyB64u: pubB64u, deviceId }
}

async function signPayload(privateKey: CryptoKey, payload: string): Promise<string> {
  const data = new TextEncoder().encode(payload)
  const sig = await crypto.subtle.sign('Ed25519', privateKey, data)
  return base64url(new Uint8Array(sig))
}

function base64url(buf: Uint8Array): string {
  return btoa(String.fromCharCode(...buf))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '')
}

async function loadOrCreateDevice(endpoint: string): Promise<KeyPair> {
  const DEVICE_KEY = `openclaw_device_${btoa(endpoint)}`
  const raw = sessionStorage.getItem(DEVICE_KEY)
  if (raw) {
    try {
      const stored = JSON.parse(raw)
      const privateKey = await crypto.subtle.importKey('jwk', stored.privateKeyJwk, { name: 'Ed25519' }, true, ['sign'])
      const pubJwk = { ...stored.privateKeyJwk, d: undefined, key_ops: ['verify'] }
      delete pubJwk.d
      const publicKey = await crypto.subtle.importKey('jwk', pubJwk, { name: 'Ed25519' }, true, ['verify'])
      return { privateKey, publicKey, publicKeyB64u: stored.publicKeyB64u, deviceId: stored.deviceId }
    } catch { /* regenerate */ }
  }
  const kp = await generateKeyPair()
  const privJwk = await crypto.subtle.exportKey('jwk', kp.privateKey)
  sessionStorage.setItem(DEVICE_KEY, JSON.stringify({ deviceId: kp.deviceId, publicKeyB64u: kp.publicKeyB64u, privateKeyJwk: privJwk }))
  return kp
}

// chat event 的 message 字段可能是字符串或 content block 数组
function extractTextFromMessage(msg: unknown): string {
  if (typeof msg === 'string') return msg
  if (Array.isArray(msg)) {
    return msg
      .filter((b: unknown) => typeof b === 'object' && b !== null && (b as Record<string, unknown>).type === 'text')
      .map((b: unknown) => (b as Record<string, unknown>).text as string ?? '')
      .join('')
  }
  return ''
}

// ─── 连接器内部状态 ────────────────────────────────────────────────────────────

interface ConnState {
  ws: WebSocket
  url: string
  token: string
  deviceId: string
  privateKey: CryptoKey
  publicKeyB64u: string
  sessionKey: string
  streamingId: string | null     // 当前流式消息的内部标记（是否已开始）
  streamingContent: string       // 累积的流式内容
  retryCount: number
  retryTimer: ReturnType<typeof setTimeout> | null
  workingTimer: ReturnType<typeof setTimeout> | null
  pendingMessage: string | null  // WS 未就绪时缓存的消息内容
  permanentError: string | null
}

// ─── OpenClawConnector ─────────────────────────────────────────────────────────

export class OpenClawConnector implements IAgentConnector {
  onEvent: (event: NormalizedEvent) => void = () => {}

  private agentId: string
  private agentEndpoint: string
  private agentToken: string
  private conn: ConnState | null = null
  private stopped = false   // disconnect() 被调用后置 true，阻止重连

  constructor(agent: Agent) {
    this.agentId = agent.id
    this.agentEndpoint = agent.endpoint
    this.agentToken = agent.token
  }

  // ─── 公开 API ──────────────────────────────────────────────────────────────

  connect() {
    this.stopped = false
    if (this.conn) {
      const { ws } = this.conn
      if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) return
    }
    this._openConnection()
  }

  disconnect() {
    this.stopped = true
    if (this.conn) {
      this.conn.ws.onclose = null
      this.conn.ws.close()
      this._clearWorkingTimer()
      if (this.conn.retryTimer) clearTimeout(this.conn.retryTimer)
      this.conn = null
    }
  }

  sendMessage(content: string): boolean {
    if (!this.conn || this.conn.ws.readyState !== WebSocket.OPEN) {
      // WS 未就绪：缓存消息，等 hello-ok 后自动发
      if (this.conn) this.conn.pendingMessage = content
      if (this.conn && (this.conn.ws.readyState === WebSocket.CLOSED || this.conn.ws.readyState === WebSocket.CLOSING)) {
        this._openConnection()
      }
      return false
    }
    this._clearWorkingTimer()
    this._resetWorkingTimer()
    const requestId = crypto.randomUUID()
    this._sendFrame({
      type: 'req',
      id: requestId,
      method: 'chat.send',
      params: {
        message: content,
        sessionKey: this.conn.sessionKey,
        idempotencyKey: requestId,
        deliver: false,
      },
    })
    return true
  }

  // ─── 内部实现 ──────────────────────────────────────────────────────────────

  private async _openConnection() {
    if (this.stopped) return

    let device: KeyPair
    try {
      device = await loadOrCreateDevice(this.agentEndpoint)
    } catch {
      this.onEvent({ type: 'disconnected', permanent: false, reason: '密钥生成失败' })
      return
    }

    let ws: WebSocket
    try {
      ws = new WebSocket(this.agentEndpoint)
    } catch {
      this.onEvent({ type: 'disconnected' })
      return
    }

    const conn: ConnState = {
      ws,
      url: this.agentEndpoint,
      token: this.agentToken,
      deviceId: device.deviceId,
      privateKey: device.privateKey,
      publicKeyB64u: device.publicKeyB64u,
      sessionKey: 'agent:main:web-platform',
      streamingId: null,
      streamingContent: '',
      retryCount: this.conn?.retryCount ?? 0,
      retryTimer: null,
      workingTimer: null,
      pendingMessage: null,
      permanentError: null,
    }
    this.conn = conn

    ws.onopen = () => {
      console.log(`[OpenClaw:${this.agentId}] WS connected, waiting for challenge...`)
    }
    ws.onmessage = (e) => this._handleMessage(conn, e.data)
    ws.onerror = (e) => {
      console.error(`[OpenClaw:${this.agentId}] WS error`, e)
    }
    ws.onclose = () => {
      console.log(`[OpenClaw:${this.agentId}] WS closed`)
      if (!this.stopped && !conn.permanentError) {
        this.onEvent({ type: 'disconnected' })
        this._scheduleReconnect(conn)
      }
    }
  }

  private async _handleMessage(conn: ConnState, raw: string) {
    let frame: Record<string, unknown>
    try { frame = JSON.parse(raw) } catch { return }

    // 1. connect.challenge
    if (frame.type === 'event' && frame.event === 'connect.challenge') {
      const payload = frame.payload as { nonce: string; ts: number }
      await this._handleChallenge(conn, payload.nonce)
      return
    }

    // 2. hello-ok
    if (frame.type === 'res' && frame.ok === true) {
      const pl = frame.payload as Record<string, unknown>
      if (pl?.type === 'hello-ok') {
        console.log(`[OpenClaw:${this.agentId}] hello-ok, connected!`)
        conn.retryCount = 0
        this.onEvent({ type: 'connected' })
        if (conn.pendingMessage) {
          const content = conn.pendingMessage
          conn.pendingMessage = null
          this.sendMessage(content)
        }
      }
      return
    }

    // 3. 错误响应
    if (frame.type === 'res' && frame.ok === false) {
      console.error(`[OpenClaw:${this.agentId}] RPC error:`, JSON.stringify(frame.error))
      const errObj = frame.error as Record<string, unknown>
      const topCode = errObj?.code as string
      const details = errObj?.details as Record<string, unknown> | undefined
      const errCode = (details?.code as string) ?? topCode

      if (errCode === 'NOT_PAIRED' || topCode === 'NOT_PAIRED') {
        const DEVICE_KEY = `openclaw_device_${btoa(conn.url)}`
        sessionStorage.removeItem(DEVICE_KEY)
        conn.ws.close()
        return
      }
      if (PERMANENT_ERROR_CODES.has(errCode)) {
        conn.permanentError = errCode
        conn.ws.onclose = null
        conn.ws.close()
        this.onEvent({ type: 'disconnected', permanent: true, reason: 'token 不匹配，请检查 token' })
        return
      }
      if (RATE_LIMIT_ERROR_CODES.has(errCode)) {
        conn.ws.onclose = null
        conn.ws.close()
        conn.retryCount = 0
        this.onEvent({ type: 'disconnected', reason: '认证限流，60s 后重试' })
        conn.retryTimer = setTimeout(() => {
          if (!this.stopped && !conn.permanentError) this._openConnection()
        }, 60000)
        return
      }
      // 普通 RPC 错误：任务失败，恢复 online
      this.onEvent({ type: 'streaming_end', text: conn.streamingContent, aborted: true })
      conn.streamingId = null
      conn.streamingContent = ''
      this._clearWorkingTimer()
      return
    }

    // 4. 事件
    if (frame.type === 'event') {
      this._handleEvent(conn, frame.event as string, frame.payload as Record<string, unknown>)
    }
  }

  private async _handleChallenge(conn: ConnState, nonce: string) {
    const { deviceId, privateKey, publicKeyB64u, token } = conn
    const signedAtMs = Date.now()
    const clientId = 'openclaw-control-ui'
    const clientMode = 'webchat'
    const role = 'operator'
    const scopes = ['operator.admin']

    const payloadStr = [
      'v2', deviceId, clientId, clientMode, role,
      scopes.join(','), String(signedAtMs), token, nonce
    ].join('|')

    const signature = await signPayload(privateKey, payloadStr)
    this._sendFrame({
      type: 'req',
      id: crypto.randomUUID(),
      method: 'connect',
      params: {
        minProtocol: 3, maxProtocol: 3,
        client: { id: clientId, version: '1.0.0', platform: 'web', mode: clientMode },
        role, scopes, caps: [], commands: [], permissions: {},
        auth: { token },
        locale: 'zh-CN',
        userAgent: 'agent-platform-web/1.0.0',
        device: { id: deviceId, publicKey: publicKeyB64u, signature, signedAt: signedAtMs, nonce },
      },
    })
  }

  private _handleEvent(conn: ConnState, event: string, pl: Record<string, unknown>) {
    // 原始日志
    this.onEvent({ type: 'raw_event', eventType: event, data: JSON.stringify(pl).slice(0, 2000) })

    // ─── chat 事件 ────────────────────────────────────────────────────────────
    if (event === 'chat') {
      const state = pl?.state as string
      if (state === 'delta') {
        const text = extractTextFromMessage(pl?.message)
        if (text) {
          if (!conn.streamingId) {
            conn.streamingId = 'active'
            conn.streamingContent = text
            this.onEvent({ type: 'streaming_start', text })
          } else {
            conn.streamingContent = text
            this.onEvent({ type: 'streaming_delta', text })
          }
          this._resetWorkingTimer()
        }
        return
      }
      if (state === 'final' || state === 'aborted' || state === 'error') {
        const finalText = conn.streamingContent
        conn.streamingId = null
        conn.streamingContent = ''
        this._clearWorkingTimer()
        this.onEvent({ type: 'streaming_end', text: finalText, aborted: state !== 'final' })
        return
      }
      return
    }

    // ─── agent 事件 ───────────────────────────────────────────────────────────
    if (event === 'agent') {
      const stream = pl?.stream as string
      const data = pl?.data as Record<string, unknown> | undefined
      const phase = (data?.phase ?? data?.state) as string | undefined
      console.log(`[OpenClaw:${this.agentId}] agent stream=${stream} phase=${phase}`, JSON.stringify(pl).slice(0, 300))

      if (stream === 'lifecycle') {
        if (phase === 'start') { this._resetWorkingTimer(); return }
        if (phase === 'end') {
          const finalText = conn.streamingContent
          conn.streamingId = null
          conn.streamingContent = ''
          this._clearWorkingTimer()
          this.onEvent({ type: 'streaming_end', text: finalText })
          return
        }
        return
      }

      if (stream === 'tool') {
        this._resetWorkingTimer()
        const toolName = (data?.toolName ?? data?.name ?? data?.tool ?? 'tool') as string
        const toolId = (data?.toolUseId ?? data?.id ?? data?.useId ?? toolName + '_' + Date.now()) as string

        if (!phase || phase === 'start' || phase === 'call' || phase === 'input') {
          this.onEvent({ type: 'tool_start', toolName, toolId })
        } else if (phase === 'end' || phase === 'result' || phase === 'done' || phase === 'output') {
          this.onEvent({ type: 'tool_end', toolId })
        } else if (phase === 'error') {
          this.onEvent({ type: 'tool_error', toolId })
        }
        return
      }

      if (stream === 'thinking' || stream === 'reasoning') {
        this._resetWorkingTimer()
        const text = (data?.text ?? data?.thinking ?? data?.content ?? '') as string
        if (text) this.onEvent({ type: 'thinking_update', text })
        return
      }

      if (stream === 'assistant') {
        this._resetWorkingTimer()
        const text = (data?.text ?? data?.content ?? '') as string
        if (text) {
          if (!conn.streamingId) {
            conn.streamingId = 'active'
            conn.streamingContent = text
            this.onEvent({ type: 'thinking_end' })
            this.onEvent({ type: 'streaming_start', text })
          } else {
            conn.streamingContent = text
            this.onEvent({ type: 'streaming_delta', text })
          }
        }
        return
      }
      return
    }

    // ─── 旧版事件名兼容 ───────────────────────────────────────────────────────
    if (event === 'session.tool' || event === 'agent.tool') {
      const toolName = (pl?.toolName ?? pl?.name ?? 'tool') as string
      const toolId = (pl?.toolUseId ?? crypto.randomUUID()) as string
      this.onEvent({ type: 'tool_start', toolName, toolId })
      return
    }

    if (event === 'shutdown') {
      this.onEvent({ type: 'disconnected' })
    }
  }

  private _clearWorkingTimer() {
    if (this.conn?.workingTimer) { clearTimeout(this.conn.workingTimer); this.conn.workingTimer = null }
  }

  private _resetWorkingTimer() {
    this._clearWorkingTimer()
    if (!this.conn) return
    this.conn.workingTimer = setTimeout(() => {
      console.warn(`[OpenClaw:${this.agentId}] working timeout`)
      if (this.conn) {
        this.conn.streamingId = null
        this.conn.streamingContent = ''
      }
      this.onEvent({ type: 'working_timeout' })
    }, WORKING_TIMEOUT_MS)
  }

  private _sendFrame(frame: unknown) {
    if (this.conn?.ws.readyState === WebSocket.OPEN) {
      this.conn.ws.send(JSON.stringify(frame))
    }
  }

  private _scheduleReconnect(conn: ConnState) {
    if (this.stopped || conn.permanentError) return
    const delay = Math.min(RECONNECT_BASE * Math.pow(2, conn.retryCount), RECONNECT_MAX)
    conn.retryCount++
    console.log(`[OpenClaw:${this.agentId}] reconnecting in ${delay}ms (attempt ${conn.retryCount})`)
    conn.retryTimer = setTimeout(() => {
      if (!this.stopped && !conn.permanentError) this._openConnection()
    }, delay)
  }
}
