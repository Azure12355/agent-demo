/**
 * OpenClaw Gateway WebSocket 连接管理器（多实例版）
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

// ─── 设备身份持久化（sessionStorage，每个 endpoint 独立）──────────────────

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

// ─── 单条连接状态 ──────────────────────────────────────────────────────────

interface ConnState {
  agentId: string
  ws: WebSocket
  url: string
  token: string
  deviceId: string
  privateKey: CryptoKey
  publicKeyB64u: string
  sessionKey: string
  streamingId: string | null
  streamingContent: string
  lastUserMessage: string
  pendingPrivateAgentId: string | null
  retryCount: number
  retryTimer: ReturnType<typeof setTimeout> | null
}

class AgentConnectionManager {
  // agentId → ConnState
  private conns = new Map<string, ConnState>()

  // ─── 公开 API ──────────────────────────────────────────────────────────

  connect(agent: Agent) {
    if (this.conns.has(agent.id)) {
      const c = this.conns.get(agent.id)!
      if (c.ws.readyState === WebSocket.OPEN || c.ws.readyState === WebSocket.CONNECTING) return
    }
    this._openConnection(agent.id, agent.endpoint, agent.token)
  }

  disconnect(agentId: string) {
    const c = this.conns.get(agentId)
    if (c) {
      c.ws.onclose = null
      c.ws.close()
      if (c.retryTimer) clearTimeout(c.retryTimer)
      this.conns.delete(agentId)
    }
    useAgentStore.getState().updateAgentStatus(agentId, 'offline')
  }

  /** 群聊广播 */
  broadcast(content: string, targetAgentId?: string) {
    const agentId = targetAgentId ?? this._firstOnlineAgentId()
    if (!agentId) return
    const c = this.conns.get(agentId)
    if (c) {
      c.lastUserMessage = content
      c.pendingPrivateAgentId = null
      this._sendChatMessage(c, content)
    }
  }

  /** 私聊 */
  sendToAgent(agentId: string, content: string): boolean {
    const c = this.conns.get(agentId) ?? this._firstConn()
    if (!c) return false
    c.lastUserMessage = content
    c.pendingPrivateAgentId = agentId
    return this._sendChatMessage(c, content, `agent:main:private-${agentId}`)
  }

  // ─── 内部实现 ──────────────────────────────────────────────────────────

  private _firstOnlineAgentId(): string | undefined {
    const { agents } = useAgentStore.getState()
    return agents.find(a => a.status === 'online' || a.status === 'working')?.id
      ?? agents[0]?.id
  }

  private _firstConn(): ConnState | undefined {
    return this.conns.values().next().value
  }

  private async _openConnection(agentId: string, url: string, token: string) {
    const store = useAgentStore.getState()
    store.updateAgentStatus(agentId, 'connecting')

    let device: KeyPair
    try {
      device = await loadOrCreateDevice(url)
    } catch {
      store.updateAgentStatus(agentId, 'error')
      return
    }

    let ws: WebSocket
    try {
      ws = new WebSocket(url)
    } catch {
      store.updateAgentStatus(agentId, 'error')
      return
    }

    const conn: ConnState = {
      agentId,
      ws,
      url,
      token,
      deviceId: device.deviceId,
      privateKey: device.privateKey,
      publicKeyB64u: device.publicKeyB64u,
      sessionKey: 'agent:main:web-platform',
      streamingId: null,
      streamingContent: '',
      lastUserMessage: '',
      pendingPrivateAgentId: null,
      retryCount: 0,
      retryTimer: null,
    }
    this.conns.set(agentId, conn)

    ws.onopen = () => {
      console.log(`[OpenClaw:${agentId}] WS connected, waiting for challenge...`)
    }

    ws.onmessage = (e) => this._handleMessage(conn, e.data)

    ws.onerror = (e) => {
      console.error(`[OpenClaw:${agentId}] WS error`, e)
      store.updateAgentStatus(agentId, 'error')
    }

    ws.onclose = () => {
      console.log(`[OpenClaw:${agentId}] WS closed, scheduling reconnect`)
      store.updateAgentStatus(agentId, 'offline')
      if (this.conns.has(agentId)) {
        this._scheduleReconnect(conn)
      }
    }
  }

  private async _handleMessage(conn: ConnState, raw: string) {
    const store = useAgentStore.getState()
    const agentId = conn.agentId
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
        console.log(`[OpenClaw:${agentId}] hello-ok received, connected!`)
        store.updateAgentStatus(agentId, 'online')
        conn.retryCount = 0
        store.addGroupMessage({
          id: crypto.randomUUID(),
          agentId: 'system',
          content: `🦞 ${store.agents.find(a => a.id === agentId)?.name ?? agentId} 已连接`,
          timestamp: Date.now(),
          type: 'system',
        })
      }
      return
    }

    // 3. 错误响应
    if (frame.type === 'res' && frame.ok === false) {
      console.error(`[OpenClaw:${agentId}] RPC error:`, frame.error)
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

    this._sendFrame(conn, {
      type: 'req',
      id: crypto.randomUUID(),
      method: 'connect',
      params: {
        minProtocol: 3,
        maxProtocol: 3,
        client: { id: clientId, version: '1.0.0', platform: 'web', mode: clientMode },
        role,
        scopes,
        caps: [],
        commands: [],
        permissions: {},
        auth: { token },
        locale: 'zh-CN',
        userAgent: 'agent-platform-web/1.0.0',
        device: { id: deviceId, publicKey: publicKeyB64u, signature, signedAt: signedAtMs, nonce },
      },
    })
  }

  private _handleEvent(conn: ConnState, event: string, pl: Record<string, unknown>) {
    const store = useAgentStore.getState()
    const agentId = conn.agentId
    const privateAgentId = conn.pendingPrivateAgentId

    const addMessage = (msg: Parameters<typeof store.addGroupMessage>[0]) => {
      if (privateAgentId) store.addPrivateMessage(privateAgentId, msg)
      else store.addGroupMessage(msg)
    }
    const updateStreaming = (msgId: string, text: string) => {
      if (privateAgentId) store.updateStreamingMessage(msgId, text, privateAgentId)
      else store.updateStreamingMessage(msgId, text)
    }
    const finalizeStreaming = (msgId: string) => {
      if (privateAgentId) store.finalizeStreamingMessage(msgId, privateAgentId)
      else store.finalizeStreamingMessage(msgId)
    }

    // chat 事件
    if (event === 'chat') {
      const state = pl?.state as string
      if (state === 'delta') {
        const text = extractTextFromMessage(pl?.message)
        if (text) {
          if (!conn.streamingId) {
            const msgId = crypto.randomUUID()
            conn.streamingId = msgId
            conn.streamingContent = text
            addMessage({ id: msgId, agentId, content: text, timestamp: Date.now(), type: 'text', streaming: true, replyToContent: conn.lastUserMessage || undefined })
          } else {
            conn.streamingContent = text
            updateStreaming(conn.streamingId, text)
          }
          store.updateAgentStatus(agentId, 'working')
        }
        return
      }
      if (state === 'final' || state === 'aborted' || state === 'error') {
        if (conn.streamingId) { finalizeStreaming(conn.streamingId); conn.streamingId = null; conn.streamingContent = '' }
        store.finalizeAllStreaming()
        store.updateAgentStatus(agentId, 'online', { currentTask: undefined })
        return
      }
      return
    }

    // agent 事件
    if (event === 'agent') {
      const stream = pl?.stream as string
      const phase = (pl?.data as Record<string, unknown>)?.phase as string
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
        const text = (data?.text ?? '') as string
        if (text) {
          if (!conn.streamingId) {
            const msgId = crypto.randomUUID()
            conn.streamingId = msgId
            conn.streamingContent = text
            addMessage({ id: msgId, agentId, content: text, timestamp: Date.now(), type: 'text', streaming: true, replyToContent: conn.lastUserMessage || undefined })
          } else {
            conn.streamingContent = text
            updateStreaming(conn.streamingId, text)
          }
          store.updateAgentStatus(agentId, 'working')
        }
      }
      return
    }

    // tool 调用
    if (event === 'session.tool' || event === 'agent.tool') {
      const toolName = (pl?.toolName ?? pl?.name ?? 'tool') as string
      const toolId = (pl?.toolUseId ?? crypto.randomUUID()) as string
      const task: Task = { id: toolId, agentId, name: toolName, status: 'running', startTime: Date.now() }
      store.addTask(task)
      store.updateAgentStatus(agentId, 'working', { currentTask: toolName })
      return
    }

    if (event === 'shutdown') {
      store.updateAgentStatus(agentId, 'offline')
    }
  }

  private _sendChatMessage(conn: ConnState, content: string, sessionKey?: string): boolean {
    if (conn.ws.readyState !== WebSocket.OPEN) return false
    store_updateWorking(conn.agentId)
    this._sendFrame(conn, {
      type: 'req',
      id: crypto.randomUUID(),
      method: 'chat.send',
      params: {
        message: content,
        sessionKey: sessionKey ?? conn.sessionKey,
        idempotencyKey: crypto.randomUUID(),
        deliver: false,
      },
    })
    return true
  }

  private _sendFrame(conn: ConnState, frame: unknown) {
    if (conn.ws.readyState !== WebSocket.OPEN) return
    conn.ws.send(JSON.stringify(frame))
  }

  private _scheduleReconnect(conn: ConnState) {
    const delay = Math.min(RECONNECT_BASE * Math.pow(2, conn.retryCount), RECONNECT_MAX)
    conn.retryCount++
    console.log(`[OpenClaw:${conn.agentId}] reconnecting in ${delay}ms (attempt ${conn.retryCount})`)
    conn.retryTimer = setTimeout(() => {
      if (this.conns.has(conn.agentId)) {
        this._openConnection(conn.agentId, conn.url, conn.token)
      }
    }, delay)
  }
}

function store_updateWorking(agentId: string) {
  useAgentStore.getState().updateAgentStatus(agentId, 'working')
}

export const agentManager = new AgentConnectionManager()
