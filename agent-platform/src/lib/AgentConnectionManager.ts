/**
 * OpenClaw Gateway WebSocket 连接管理器
 *
 * 握手流程：
 * 1. WS 连接建立后，Gateway 先推送 connect.challenge 事件（含 nonce）
 * 2. 客户端用 Ed25519 私钥对 payload 签名，发送 connect 请求
 * 3. Gateway 返回 hello-ok，连接建立
 * 4. 通过 chat.send 发送消息，监听 agent / chat 事件获取回复
 */

import { useAgentStore } from '../store/agentStore'
import type { Agent, Task } from '../types'

const RECONNECT_BASE = 2000
const RECONNECT_MAX = 30000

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

// ─── Ed25519 工具（Web Crypto API）────────────────────────────────────────

type KeyPair = { privateKey: CryptoKey; publicKey: CryptoKey; publicKeyB64u: string; deviceId: string }

async function generateKeyPair(): Promise<KeyPair> {
  const kp = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify'])
  const rawPub = await crypto.subtle.exportKey('raw', kp.publicKey)
  const pubB64u = base64url(new Uint8Array(rawPub))
  // deviceId = SHA-256 of raw public key (hex)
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

// ─── 设备身份持久化（sessionStorage，刷新后保持）─────────────────────────

const DEVICE_KEY = 'openclaw_device_identity'

interface StoredDevice {
  deviceId: string
  publicKeyB64u: string
  privateKeyJwk: JsonWebKey
}

async function loadOrCreateDevice(): Promise<KeyPair & { stored: StoredDevice }> {
  const raw = sessionStorage.getItem(DEVICE_KEY)
  if (raw) {
    try {
      const stored: StoredDevice = JSON.parse(raw)
      const privateKey = await crypto.subtle.importKey(
        'jwk', stored.privateKeyJwk, { name: 'Ed25519' }, true, ['sign']
      )
      const privJwk = stored.privateKeyJwk
      // derive public key from stored jwk (remove 'd')
      const pubJwk = { ...privJwk, d: undefined, key_ops: ['verify'] }
      delete pubJwk.d
      const publicKey = await crypto.subtle.importKey('jwk', pubJwk, { name: 'Ed25519' }, true, ['verify'])
      return { privateKey, publicKey, publicKeyB64u: stored.publicKeyB64u, deviceId: stored.deviceId, stored }
    } catch { /* regenerate */ }
  }
  const kp = await generateKeyPair()
  const privJwk = await crypto.subtle.exportKey('jwk', kp.privateKey)
  const stored: StoredDevice = { deviceId: kp.deviceId, publicKeyB64u: kp.publicKeyB64u, privateKeyJwk: privJwk }
  sessionStorage.setItem(DEVICE_KEY, JSON.stringify(stored))
  return { ...kp, stored }
}

// ─── 连接状态 ──────────────────────────────────────────────────────────────

interface ConnState {
  ws: WebSocket
  deviceId: string
  privateKey: CryptoKey
  publicKeyB64u: string
  sessionKey: string   // agent:<agentId>:<clientId>
  streamingId: string | null
  streamingContent: string
  lastUserMessage: string  // 最后一条用户发送的消息（用于引用）
  pendingPrivateAgentId: string | null  // 若非空则回复存入私聊
}

class AgentConnectionManager {
  // 本地 Gateway 只有一个连接
  private conn: ConnState | null = null
  private retryTimer: ReturnType<typeof setTimeout> | null = null
  private retryCount = 0
  private gatewayUrl = ''
  private gatewayToken = ''
  // 虚拟 agent id，代表本地 openclaw 的 main agent
  private localAgentId = '__local__'

  // ─── 公开 API ──────────────────────────────────────────────────────────

  /** 连接本地 OpenClaw Gateway */
  async connectGateway(url: string, token: string) {
    this.gatewayUrl = url
    this.gatewayToken = token
    await this._openConnection()
  }

  disconnectGateway() {
    if (this.conn) {
      this.conn.ws.onclose = null
      this.conn.ws.close()
      this.conn = null
    }
    if (this.retryTimer) { clearTimeout(this.retryTimer); this.retryTimer = null }
    this.retryCount = 0
    useAgentStore.getState().updateAgentStatus(this.localAgentId, 'offline')
  }

  /** 向 main agent 发消息（群聊/工作室） */
  sendToAgent(agentId: string, content: string): boolean {
    if (this.conn) {
      this.conn.lastUserMessage = content
      this.conn.pendingPrivateAgentId = agentId
    }
    return this._sendChatMessage(content, `agent:main:private-${agentId}`)
  }

  broadcast(content: string, targetAgentId?: string) {
    if (this.conn) {
      this.conn.lastUserMessage = content
      this.conn.pendingPrivateAgentId = null
    }
    const { agents } = useAgentStore.getState()
    if (targetAgentId) {
      this._sendChatMessage(content)
    } else {
      const active = agents.filter(a => a.status === 'online' || a.status === 'working')
      if (active.length > 0) this._sendChatMessage(content)
    }
  }

  /** 兼容旧接口：connect 单个 agent（重定向到 gateway 连接） */
  connect(agent: Agent) {
    if (this.conn && this.conn.ws.readyState === WebSocket.OPEN) return
    this.connectGateway(agent.endpoint, agent.token)
  }

  disconnect(id: string) {
    if (id === this.localAgentId) this.disconnectGateway()
  }

  // ─── 内部实现 ──────────────────────────────────────────────────────────

  private async _openConnection() {
    const store = useAgentStore.getState()
    // 找到 main agent 或第一个 agent 更新状态
    const agents = store.agents
    const agentId = agents[0]?.id ?? this.localAgentId

    store.updateAgentStatus(agentId, 'connecting')

    let device: Awaited<ReturnType<typeof loadOrCreateDevice>>
    try {
      device = await loadOrCreateDevice()
    } catch {
      store.updateAgentStatus(agentId, 'error')
      return
    }

    let ws: WebSocket
    try {
      ws = new WebSocket(this.gatewayUrl)
    } catch {
      store.updateAgentStatus(agentId, 'error')
      return
    }

    const sessionKey = `agent:main:web-platform`

    this.conn = {
      ws,
      deviceId: device.deviceId,
      privateKey: device.privateKey,
      publicKeyB64u: device.publicKeyB64u,
      sessionKey,
      streamingId: null,
      streamingContent: '',
      lastUserMessage: '',
      pendingPrivateAgentId: null,
    }

    ws.onopen = () => {
      // 等待 Gateway 发送 connect.challenge
      console.log('[OpenClaw] WS connected, waiting for challenge...')
    }

    ws.onmessage = (e) => this._handleMessage(agentId, e.data)

    ws.onerror = (e) => {
      console.error('[OpenClaw] WS error', e)
      store.updateAgentStatus(agentId, 'error')
    }

    ws.onclose = () => {
      console.log('[OpenClaw] WS closed, scheduling reconnect')
      this.conn = null
      store.updateAgentStatus(agentId, 'offline')
      this._scheduleReconnect()
    }
  }

  private async _handleMessage(agentId: string, raw: string) {
    const store = useAgentStore.getState()
    let frame: Record<string, unknown>
    try { frame = JSON.parse(raw) } catch { return }

    // ── 1. connect.challenge → 签名并发送 connect 请求 ──
    if (frame.type === 'event' && frame.event === 'connect.challenge') {
      const payload = frame.payload as { nonce: string; ts: number }
      await this._handleChallenge(payload.nonce)
      return
    }

    // ── 2. hello-ok → 连接成功 ──
    if (frame.type === 'res' && frame.ok === true) {
      const pl = frame.payload as Record<string, unknown>
      if (pl?.type === 'hello-ok') {
        console.log('[OpenClaw] hello-ok received, connected!')
        store.updateAgentStatus(agentId, 'online')
        store.addGroupMessage({
          id: crypto.randomUUID(),
          agentId: 'system',
          content: '🦞 本地 OpenClaw 已连接',
          timestamp: Date.now(),
          type: 'system',
        })
      }
      return
    }

    // ── 3. 错误响应 ──
    if (frame.type === 'res' && frame.ok === false) {
      const err = frame.error as Record<string, unknown>
      console.error('[OpenClaw] RPC error:', err)
      return
    }

    // ── 4. 事件处理 ──
    if (frame.type === 'event') {
      const event = frame.event as string
      const pl = frame.payload as Record<string, unknown>
      this._handleEvent(agentId, event, pl)
    }
  }

  private async _handleChallenge(nonce: string) {
    if (!this.conn) return
    const { deviceId, privateKey, publicKeyB64u } = this.conn
    const token = this.gatewayToken
    const signedAtMs = Date.now()
    const clientId = 'openclaw-control-ui'
    const clientMode = 'webchat'
    const role = 'operator'
    const scopes = ['operator.admin']

    // payload v2 格式：version|deviceId|clientId|clientMode|role|scopes|signedAtMs|token|nonce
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
        minProtocol: 3,
        maxProtocol: 3,
        client: {
          id: clientId,
          version: '1.0.0',
          platform: 'web',
          mode: clientMode,
        },
        role,
        scopes,
        caps: [],
        commands: [],
        permissions: {},
        auth: { token },
        locale: 'zh-CN',
        userAgent: 'agent-platform-web/1.0.0',
        device: {
          id: deviceId,
          publicKey: publicKeyB64u,
          signature,
          signedAt: signedAtMs,
          nonce,
        },
      },
    })
  }

  private _handleEvent(agentId: string, event: string, pl: Record<string, unknown>) {
    const store = useAgentStore.getState()
    const conn = this.conn!

    // 根据是否为私聊决定消息存储位置
    const privateAgentId = conn.pendingPrivateAgentId
    const addMessage = (msg: Parameters<typeof store.addGroupMessage>[0]) => {
      if (privateAgentId) {
        store.addPrivateMessage(privateAgentId, msg)
      } else {
        store.addGroupMessage(msg)
      }
    }
    const updateStreaming = (msgId: string, text: string) => {
      if (privateAgentId) {
        store.updateStreamingMessage(msgId, text, privateAgentId)
      } else {
        store.updateStreamingMessage(msgId, text)
      }
    }
    const finalizeStreaming = (msgId: string) => {
      if (privateAgentId) {
        store.finalizeStreamingMessage(msgId, privateAgentId)
      } else {
        store.finalizeStreamingMessage(msgId)
      }
    }

    // ── chat 事件（官方 WebSocket 推送）──
    // state='delta': 累积流式文本（pl.message 为当前全文）
    // state='final'/'aborted'/'error': 结束
    if (event === 'chat') {
      const state = pl?.state as string
      if (state === 'delta') {
        // message 字段为累积全文（非 delta）
        const text = extractTextFromMessage(pl?.message)
        if (text) {
          if (!conn.streamingId) {
            const msgId = crypto.randomUUID()
            conn.streamingId = msgId
            conn.streamingContent = text
            addMessage({
              id: msgId, agentId, content: text,
              timestamp: Date.now(), type: 'text', streaming: true,
              replyToContent: conn.lastUserMessage || undefined,
            })
          } else {
            conn.streamingContent = text
            updateStreaming(conn.streamingId, text)
          }
          store.updateAgentStatus(agentId, 'working')
        }
        return
      }
      if (state === 'final' || state === 'aborted' || state === 'error') {
        if (conn.streamingId) {
          finalizeStreaming(conn.streamingId)
          conn.streamingId = null
          conn.streamingContent = ''
        }
        store.finalizeAllStreaming()
        store.updateAgentStatus(agentId, 'online', { currentTask: undefined })
        return
      }
      return
    }

    // ── agent 事件（流式 delta，payload.stream='assistant'）──
    if (event === 'agent') {
      const stream = pl?.stream as string
      const phase = (pl?.data as Record<string, unknown>)?.phase as string

      // lifecycle end → 结束流式
      if (stream === 'lifecycle' && phase === 'end') {
        if (conn.streamingId) {
          updateStreaming(conn.streamingId, conn.streamingContent)
          finalizeStreaming(conn.streamingId)
          conn.streamingId = null
          conn.streamingContent = ''
        }
        store.finalizeAllStreaming()
        store.updateAgentStatus(agentId, 'online', { currentTask: undefined })
        return
      }

      if (stream === 'assistant') {
        const data = pl?.data as Record<string, unknown>
        // text 字段为累积全文
        const text = (data?.text ?? '') as string
        if (text) {
          if (!conn.streamingId) {
            const msgId = crypto.randomUUID()
            conn.streamingId = msgId
            conn.streamingContent = text
            addMessage({
              id: msgId, agentId, content: text,
              timestamp: Date.now(), type: 'text', streaming: true,
              replyToContent: conn.lastUserMessage || undefined,
            })
          } else {
            conn.streamingContent = text
            updateStreaming(conn.streamingId, text)
          }
          store.updateAgentStatus(agentId, 'working')
        }
      }
      return
    }

    // ── tool 调用（显示 working 状态）──
    if (event === 'session.tool' || event === 'agent.tool') {
      const toolName = (pl?.toolName ?? pl?.name ?? 'tool') as string
      const toolId = (pl?.toolUseId ?? crypto.randomUUID()) as string
      const task: Task = {
        id: toolId, agentId, name: toolName,
        status: 'running', startTime: Date.now(),
      }
      store.addTask(task)
      store.updateAgentStatus(agentId, 'working', { currentTask: toolName })
      return
    }

    // ── 关机 ──
    if (event === 'shutdown') {
      store.updateAgentStatus(agentId, 'offline')
    }
  }

  private _sendChatMessage(content: string, sessionKey?: string): boolean {
    if (!this.conn || this.conn.ws.readyState !== WebSocket.OPEN) return false
    const { agents } = useAgentStore.getState()
    const agentId = agents[0]?.id ?? this.localAgentId
    useAgentStore.getState().updateAgentStatus(agentId, 'working')

    this._sendFrame({
      type: 'req',
      id: crypto.randomUUID(),
      method: 'chat.send',
      params: {
        message: content,
        sessionKey: sessionKey ?? this.conn.sessionKey,
        idempotencyKey: crypto.randomUUID(),
        deliver: false,
      },
    })
    return true
  }

  private _sendFrame(frame: unknown) {
    if (!this.conn || this.conn.ws.readyState !== WebSocket.OPEN) return
    this.conn.ws.send(JSON.stringify(frame))
  }

  private _scheduleReconnect() {
    if (!this.gatewayUrl) return
    const delay = Math.min(RECONNECT_BASE * Math.pow(2, this.retryCount), RECONNECT_MAX)
    this.retryCount++
    console.log(`[OpenClaw] reconnecting in ${delay}ms (attempt ${this.retryCount})`)
    this.retryTimer = setTimeout(() => this._openConnection(), delay)
  }
}

export const agentManager = new AgentConnectionManager()
