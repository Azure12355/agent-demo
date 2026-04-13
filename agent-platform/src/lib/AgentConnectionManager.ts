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
import type { Agent, TaskStep } from '../types'
import { useDispatcherStore } from '../store/dispatcherStore'
import { extractDispatchStages, buildWorkerMessage, buildSummaryForDispatcher } from './dispatcherProtocol'

const RECONNECT_BASE = 2000
const RECONNECT_MAX = 30000

// ─── 工具名称 → 中文描述映射表 ─────────────────────────────────────────────

const TOOL_LABEL: Record<string, string> = {
  // 浏览器 / 网络
  browser_navigate:        '打开网页',
  browser_click:           '点击元素',
  browser_fill:            '填写表单',
  browser_screenshot:      '截取页面',
  browser_read:            '读取页面内容',
  browser_scroll:          '滚动页面',
  browser_wait:            '等待加载',
  browser_back:            '返回上一页',
  browser_forward:         '前进',
  web_search:              '搜索网络',
  fetch_url:               '获取网页',
  http_request:            '发起网络请求',
  // 文件 / 文档
  read_file:               '读取文件',
  write_file:              '写入文件',
  create_file:             '创建文件',
  delete_file:             '删除文件',
  list_files:              '列出文件',
  search_files:            '搜索文件',
  edit_file:               '编辑文件',
  // 代码执行
  execute_code:            '执行代码',
  run_command:             '运行命令',
  bash:                    '执行终端命令',
  python:                  '执行 Python',
  javascript:              '执行 JavaScript',
  // 数据 / 分析
  analyze_data:            '分析数据',
  process_image:           '处理图片',
  ocr:                     '识别文字',
  summarize:               '生成摘要',
  translate:               '翻译内容',
  // 系统 / 工具
  get_time:                '获取时间',
  get_weather:             '查询天气',
  send_message:            '发送消息',
  send_email:              '发送邮件',
  calendar_event:          '日历事件',
  // 记忆 / 知识
  memory_search:           '搜索记忆',
  memory_store:            '存储记忆',
  knowledge_search:        '知识库检索',
  // Agent 协作
  spawn_agent:             '启动子 Agent',
  call_agent:              '调用 Agent',
  delegate_task:           '委派任务',
}

function getToolLabel(toolName: string): string {
  // 精确匹配
  if (TOOL_LABEL[toolName]) return TOOL_LABEL[toolName]
  // 前缀模糊匹配
  for (const [key, label] of Object.entries(TOOL_LABEL)) {
    if (toolName.startsWith(key) || key.startsWith(toolName)) return label
  }
  // fallback：把下划线转空格，首字母大写
  return toolName.replace(/_/g, ' ').replace(/^\w/, c => c.toUpperCase())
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

// 永久性认证错误码：不重连
const PERMANENT_ERROR_CODES = new Set([
  'AUTH_TOKEN_MISMATCH',
  'UNAUTHORIZED',
  'FORBIDDEN',
])
// 限流错误码：等 60 秒后重试一次
const RATE_LIMIT_ERROR_CODES = new Set([
  'AUTH_RATE_LIMITED',
])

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
  currentTaskId: string | null     // 当前正在执行的任务 ID
  retryCount: number
  retryTimer: ReturnType<typeof setTimeout> | null
  workingTimer: ReturnType<typeof setTimeout> | null
  pendingMessage: { content: string; sessionKey?: string; userMessageId?: string } | null  // 等待连接就绪后发送
  permanentError: string | null    // 非 null 时停止重连，值为错误码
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
      if (c.workingTimer) clearTimeout(c.workingTimer)
      this.conns.delete(agentId)
    }
    useAgentStore.getState().updateAgentStatus(agentId, 'offline')
  }

  /** 群聊广播 */
  broadcast(content: string, targetAgentId?: string, messageId?: string) {
    const agentId = targetAgentId ?? this._firstOnlineAgentId()
    if (!agentId) return
    const c = this.conns.get(agentId)
    if (c) {
      c.lastUserMessage = content
      c.pendingPrivateAgentId = null
      this._sendChatMessage(c, content, undefined, messageId)
    }
  }

  /** 私聊 */
  sendToAgent(agentId: string, content: string, messageId?: string): boolean {
    const c = this.conns.get(agentId)
    if (!c) return false
    c.lastUserMessage = content
    // 每个 OpenClaw 实例都是独立 gateway，私聊直接用该实例自己的默认 session
    c.pendingPrivateAgentId = agentId
    return this._sendChatMessage(c, content, 'agent:main:web-platform', messageId)
  }

  // ─── 内部实现 ──────────────────────────────────────────────────────────

  private _firstOnlineAgentId(): string | undefined {
    const { agents } = useAgentStore.getState()
    return agents.find(a => a.status === 'online' || a.status === 'working')?.id
      ?? agents[0]?.id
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
      currentTaskId: null,
      retryCount: 0,
      retryTimer: null,
      workingTimer: null,
      pendingMessage: null,
      permanentError: null,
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
      store.updateAgentStatus(agentId, conn.permanentError ? 'error' : 'offline')
      if (this.conns.has(agentId) && !conn.permanentError) {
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
        // 消费连接就绪前缓存的消息
        if (conn.pendingMessage) {
          const { content, sessionKey, userMessageId } = conn.pendingMessage
          conn.pendingMessage = null
          this._sendChatMessage(conn, content, sessionKey, userMessageId)
        }
      }
      return
    }

    // 3. 错误响应
    if (frame.type === 'res' && frame.ok === false) {
      console.error(`[OpenClaw:${agentId}] RPC error:`, JSON.stringify(frame.error))
      const errObj = frame.error as Record<string, unknown>
      const topCode = errObj?.code as string
      // 真正的认证错误码在 details.code 里（顶层往往是 INVALID_REQUEST）
      const details = errObj?.details as Record<string, unknown> | undefined
      const errCode = (details?.code as string) ?? topCode

      // NOT_PAIRED：清除本地设备缓存，重新生成密钥对再重连
      if (errCode === 'NOT_PAIRED' || topCode === 'NOT_PAIRED') {
        const DEVICE_KEY = `openclaw_device_${btoa(conn.url)}`
        sessionStorage.removeItem(DEVICE_KEY)
        console.log(`[OpenClaw:${agentId}] NOT_PAIRED — cleared device cache, will reconnect with new identity`)
        conn.ws.close()
        return
      }
      // 永久性认证错误：停止重连，标记 error 状态
      if (PERMANENT_ERROR_CODES.has(errCode)) {
        conn.permanentError = errCode
        console.error(`[OpenClaw:${agentId}] permanent auth error (${errCode}), stopping reconnect`)
        store.updateAgentStatus(agentId, 'error', { currentTask: 'token 不匹配，请检查 token' })
        // 清除 onclose，防止触发重连
        conn.ws.onclose = null
        conn.ws.close()
        return
      }
      // 限流错误：等 60 秒后重试
      if (RATE_LIMIT_ERROR_CODES.has(errCode)) {
        console.warn(`[OpenClaw:${agentId}] rate limited, will retry in 60s`)
        store.updateAgentStatus(agentId, 'error', { currentTask: '认证限流，60s 后重试' })
        conn.retryCount = 0
        // 清除 onclose，防止立即触发重连；60s 后手动重连
        conn.ws.onclose = null
        conn.ws.close()
        conn.retryTimer = setTimeout(() => {
          if (this.conns.has(agentId) && !conn.permanentError) {
            this._openConnection(agentId, conn.url, conn.token)
          }
        }, 60000)
        return
      }
      if (conn.currentTaskId) {
        store.updateTask(conn.currentTaskId, { status: 'failed', endTime: Date.now() })
        conn.currentTaskId = null
      }
      store.updateAgentStatus(agentId, 'online', { currentTask: undefined })
      this._clearWorkingTimer(conn)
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

    // ─── 原始日志录入 ──────────────────────────────────────────
    if (conn.currentTaskId) {
      store.addTaskRawLog(conn.currentTaskId, {
        timestamp: Date.now(),
        eventType: event,
        raw: JSON.stringify(pl).slice(0, 2000),
      })
    }
    // ───────────────────────────────────────────────────────────

    const addMessage =(msg: Parameters<typeof store.addGroupMessage>[0]) => {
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
            addMessage({ id: msgId, agentId, content: text, timestamp: Date.now(), type: 'text', streaming: true, replyToContent: conn.lastUserMessage || undefined, taskId: conn.currentTaskId ?? undefined })
          } else {
            conn.streamingContent = text
            updateStreaming(conn.streamingId, text)
          }
          store.updateAgentStatus(agentId, 'working')
        }
        return
      }
      if (state === 'final' || state === 'aborted' || state === 'error') {
        const finalContent = conn.streamingContent
        if (conn.streamingId) { finalizeStreaming(conn.streamingId); conn.streamingId = null; conn.streamingContent = '' }
        // 调度路由：检测 @mention 并路由 Worker
        if (state === 'final' && finalContent) {
          this._handleDispatchRouting(agentId, finalContent)
        }
        store.finalizeAllStreaming()
        store.updateAgentStatus(agentId, 'online', { currentTask: undefined })
        this._clearWorkingTimer(conn)
        if (conn.currentTaskId) {
          store.finalizeTaskSteps(conn.currentTaskId)
          store.updateTask(conn.currentTaskId, { status: state === 'error' ? 'failed' : 'done', endTime: Date.now() })
          conn.currentTaskId = null
        }
        return
      }
      return
    }

    // agent 事件
    if (event === 'agent') {
      const stream = pl?.stream as string
      const data = pl?.data as Record<string, unknown> | undefined
      const phase = (data?.phase ?? data?.state) as string | undefined
      // 打印所有 agent 事件，便于排查字段结构
      console.log(`[OpenClaw:${agentId}] agent stream=${stream} phase=${phase}`, JSON.stringify(pl).slice(0, 400))

      // ─── lifecycle ────────────────────────────────────────────────────
      if (stream === 'lifecycle') {
        if (phase === 'start') {
          this._resetWorkingTimer(conn)
          if (conn.currentTaskId) store.updateTask(conn.currentTaskId, { status: 'running' })
          return
        }
        if (phase === 'end') {
          const lifecycleContent = conn.streamingContent
          if (conn.streamingId) {
            updateStreaming(conn.streamingId, lifecycleContent)
            finalizeStreaming(conn.streamingId)
            conn.streamingId = null
            conn.streamingContent = ''
          }
          // 调度路由：检测 @mention 并路由 Worker
          if (lifecycleContent) {
            this._handleDispatchRouting(agentId, lifecycleContent)
          }
          store.finalizeAllStreaming()
          store.updateAgentStatus(agentId, 'online', { currentTask: undefined })
          this._clearWorkingTimer(conn)
          if (conn.currentTaskId) {
            store.finalizeTaskSteps(conn.currentTaskId)
            store.updateTask(conn.currentTaskId, { status: 'done', endTime: Date.now() })
            conn.currentTaskId = null
          }
          return
        }
        return
      }

      // ─── tool ─────────────────────────────────────────────────────────
      if (stream === 'tool') {
        this._resetWorkingTimer(conn)
        const toolName = (data?.toolName ?? data?.name ?? data?.tool ?? 'tool') as string
        const toolId = (data?.toolUseId ?? data?.id ?? data?.useId ?? toolName + '_' + Date.now()) as string
        const label = getToolLabel(toolName)

        if (!phase || phase === 'start' || phase === 'call' || phase === 'input') {
          if (conn.currentTaskId) {
            const step: TaskStep = { id: toolId, toolName, label, status: 'running', startTime: Date.now() }
            store.addTaskStep(conn.currentTaskId, step)
          }
          store.updateAgentStatus(agentId, 'working', { currentTask: label })
        } else if (phase === 'end' || phase === 'result' || phase === 'done' || phase === 'output') {
          if (conn.currentTaskId) store.updateTaskStep(conn.currentTaskId, toolId, { status: 'done', endTime: Date.now() })
        } else if (phase === 'error') {
          if (conn.currentTaskId) store.updateTaskStep(conn.currentTaskId, toolId, { status: 'error', endTime: Date.now() })
        }
        return
      }

      // ─── thinking / reasoning ─────────────────────────────────────────
      if (stream === 'thinking' || stream === 'reasoning') {
        this._resetWorkingTimer(conn)
        const text = (data?.text ?? data?.thinking ?? data?.content ?? '') as string
        if (text && conn.currentTaskId) {
          // thinking 作为一个持续更新的步骤
          const stepId = `thinking_${conn.currentTaskId}`
          const existing = store.tasks.find(t => t.id === conn.currentTaskId)?.steps.find(s => s.id === stepId)
          const snippet = text.length > 80 ? text.slice(-80) : text
          if (!existing) {
            store.addTaskStep(conn.currentTaskId, { id: stepId, toolName: 'thinking', label: '💭 ' + snippet, status: 'running', startTime: Date.now() })
          } else {
            store.updateTaskStep(conn.currentTaskId, stepId, { label: '💭 ' + snippet })
          }
          store.updateAgentStatus(agentId, 'working', { currentTask: '思考中…' })
        }
        return
      }

      // ─── assistant（文本流）──────────────────────────────────────────
      if (stream === 'assistant') {
        this._resetWorkingTimer(conn)
        const text = (data?.text ?? data?.content ?? '') as string
        if (text) {
          if (!conn.streamingId) {
            const msgId = crypto.randomUUID()
            conn.streamingId = msgId
            conn.streamingContent = text
            // 把思考步骤标为完成
            if (conn.currentTaskId) {
              const stepId = `thinking_${conn.currentTaskId}`
              store.updateTaskStep(conn.currentTaskId, stepId, { status: 'done', endTime: Date.now() })
            }
            addMessage({ id: msgId, agentId, content: text, timestamp: Date.now(), type: 'text', streaming: true, replyToContent: conn.lastUserMessage || undefined, taskId: conn.currentTaskId ?? undefined })
          } else {
            conn.streamingContent = text
            updateStreaming(conn.streamingId, text)
          }
          store.updateAgentStatus(agentId, 'working')
        }
        return
      }

      // ─── 其他未知 stream，记为通用步骤方便调试 ───────────────────────
      if (stream && stream !== 'lifecycle' && conn.currentTaskId) {
        this._resetWorkingTimer(conn)
        const stepId = `${stream}_${Date.now()}`
        const label = stream.charAt(0).toUpperCase() + stream.slice(1)
        store.addTaskStep(conn.currentTaskId, { id: stepId, toolName: stream, label, status: 'done', startTime: Date.now(), endTime: Date.now() })
      }
      return
    }

    // tool 调用（旧事件名兼容）
    if (event === 'session.tool' || event === 'agent.tool') {
      const toolName = (pl?.toolName ?? pl?.name ?? 'tool') as string
      const toolId = (pl?.toolUseId ?? crypto.randomUUID()) as string
      const label = getToolLabel(toolName)
      if (conn.currentTaskId) {
        const step: TaskStep = { id: toolId, toolName, label, status: 'running', startTime: Date.now() }
        store.addTaskStep(conn.currentTaskId, step)
      }
      store.updateAgentStatus(agentId, 'working', { currentTask: label })
      return
    }

    if (event === 'shutdown') {
      store.updateAgentStatus(agentId, 'offline')
    }
  }

  private _clearWorkingTimer(conn: ConnState) {
    if (conn.workingTimer) { clearTimeout(conn.workingTimer); conn.workingTimer = null }
  }

  /** 重置 working timer（任何 agent 活动都延迟超时，只有真正沉默 60s 才超时） */
  private _resetWorkingTimer(conn: ConnState) {
    this._clearWorkingTimer(conn)
    const store = useAgentStore.getState()
    conn.workingTimer = setTimeout(() => {
      store.finalizeAllStreaming()
      store.updateAgentStatus(conn.agentId, 'online', { currentTask: undefined })
      if (conn.currentTaskId) {
        store.finalizeTaskSteps(conn.currentTaskId)
        store.updateTask(conn.currentTaskId, { status: 'failed', endTime: Date.now() })
        conn.currentTaskId = null
      }
      conn.streamingId = null
      conn.streamingContent = ''
      console.warn(`[OpenClaw:${conn.agentId}] working timeout, auto-reset to online`)
    }, 300000)
  }

  private _sendChatMessage(conn: ConnState, content: string, sessionKey?: string, userMessageId?: string): boolean {
    if (conn.ws.readyState !== WebSocket.OPEN) {
      // 连接未就绪，缓存消息，等 hello-ok 后自动发送（只保留最新一条）
      conn.pendingMessage = { content, sessionKey, userMessageId }
      // 如果连接已断开，触发重连
      if (conn.ws.readyState === WebSocket.CLOSED || conn.ws.readyState === WebSocket.CLOSING) {
        this._openConnection(conn.agentId, conn.url, conn.token)
      }
      return false
    }
    store_updateWorking(conn.agentId)
    this._clearWorkingTimer(conn)

    // 创建新任务
    const store = useAgentStore.getState()
    const taskId = crypto.randomUUID()
    conn.currentTaskId = taskId
    const task: import('../types').Task = {
      id: taskId,
      agentId: conn.agentId,
      title: content.slice(0, 60) + (content.length > 60 ? '…' : ''),
      status: 'pending',
      steps: [],
      startTime: Date.now(),
      messageId: userMessageId,
    }
    store.addTask(task)

    // 60 秒无任何 agent 活动才超时（lifecycle/tool/assistant 事件会持续重置）
    this._resetWorkingTimer(conn)

    this._sendFrame(conn, {
      type: 'req',
      id: crypto.randomUUID(),
      method: 'chat.send',
      params: {
        message: content,
        sessionKey: sessionKey ?? conn.sessionKey,
        idempotencyKey: taskId,
        deliver: false,
      },
    })
    return true
  }

  private _sendFrame(conn: ConnState, frame: unknown) {
    if (conn.ws.readyState !== WebSocket.OPEN) return
    conn.ws.send(JSON.stringify(frame))
  }

  /**
   * Dispatcher 或 Worker 回复结束后，检查是否含 @mention 并路由
   * 支持：串行（>>）、并行（&&）、混合编排，以及 ReAct 多轮循环
   */
  private _handleDispatchRouting(agentId: string, content: string) {
    const store = useAgentStore.getState()
    const dStore = useDispatcherStore.getState()
    const agents = store.agents
    const dispatcher = agents.find(a => a.isDispatcher)

    // ── 情况1：这是 Dispatcher 的回复 ──────────────────────────────────
    if (dispatcher && agentId === dispatcher.id) {
      // 无论是哪种情况的 Dispatcher 回复，先清除等待汇总标记
      dStore.setAwaitingDispatcherSummary(false)

      const dispatchStages = extractDispatchStages(content, agents, dStore.dispatchDepth)

      if (dispatchStages.length > 0) {
        // Dispatcher 决定继续派发
        const originalMsg = dStore.originalUserMessage || ''

        if (dStore.roundIndex === 0) {
          // 第一轮：初始化
          dStore.startDispatch(dispatchStages, originalMsg, dispatcher.id, dStore.dispatchDepth)
        } else {
          // 后续轮次：保留历史结果，开启新轮
          dStore.startNextRound(dispatchStages)
        }

        this._dispatchCurrentStage()
        return
      }

      // 没有 @mention → Dispatcher 认为任务完成，输出最终回复
      if (dStore.isDispatching()) {
        // 是在循环中输出的最终结果（汇总回复已展示），清理状态
        dStore.finalClear()
      }
      // 如果本来就不在调度中（用户直接问话），也无需处理
      return
    }

    // ── 情况2：这是 Worker 的回复 ───────────────────────────────────────
    if (dStore.isDispatching() && !dStore.awaitingDispatcherSummary) {
      const stage = dStore.currentStage()
      const workerInStage = stage?.workers.find(w => w.agentId === agentId && w.reply === null)

      if (workerInStage) {
        if (workerInStage.timerHandle) clearTimeout(workerInStage.timerHandle)

        // 插入汇报气泡
        const workerAgent = agents.find(a => a.id === agentId)
        if (dispatcher && workerAgent) {
          store.addGroupMessage({
            id: crypto.randomUUID(),
            agentId: 'system',
            content: `${workerAgent.name} 汇报 → ${dispatcher.name}：任务已完成`,
            timestamp: Date.now(),
            type: 'report',
            dispatchMeta: {
              fromAgentId: agentId,
              toAgentId: dispatcher.id,
              instruction: workerInStage.instruction.slice(0, 80),
            },
          })
        }

        const { stageComplete, allDone } = dStore.completeWorkerInStage(agentId, content)

        if (allDone) {
          // 当前轮次所有阶段完成，触发汇总并等待 Dispatcher 评估
          this._triggerRoundSummary()
        } else if (stageComplete) {
          this._dispatchCurrentStage()
        }
      }
    }
  }

  /**
   * 当前轮次所有 Worker 全部完成，构建汇总消息发给 Dispatcher。
   * Dispatcher 会评估结果：继续派发（新轮次）或输出最终回复（终止）。
   */
  private _triggerRoundSummary() {
    const dStore = useDispatcherStore.getState()
    const store = useAgentStore.getState()
    const agents = store.agents
    const dispatcher = agents.find(a => a.isDispatcher)
    if (!dispatcher) return

    const { completedResults, roundIndex, originalUserMessage } = dStore
    const maxRoundsReached = dStore.hasReachedMaxRounds()

    // 本轮 worker 结果（round === roundIndex 的条目）
    const currentRoundWorkers = completedResults
      .filter(r => r.round === roundIndex)
      .map(r => ({ agentName: r.agentName, instruction: r.instruction, reply: r.reply }))

    const summaryMsg = buildSummaryForDispatcher(
      currentRoundWorkers,
      completedResults,
      roundIndex,
      originalUserMessage,
      maxRoundsReached,
    )

    // 标记进入等待 Dispatcher 评估状态（避免把 Dispatcher 的汇总回复误判为用户直接输入的回复）
    dStore.setAwaitingDispatcherSummary(true)

    store.addGroupMessage({
      id: crypto.randomUUID(),
      agentId: 'system',
      content: `[第 ${roundIndex} 轮完成，等待 ${dispatcher.name} 评估]`,
      timestamp: Date.now(),
      type: 'system',
    })

    const conn = this.conns.get(dispatcher.id)
    if (conn) {
      conn.lastUserMessage = `第 ${roundIndex} 轮所有 Worker 已完成`
      conn.pendingPrivateAgentId = null
      this._sendChatMessage(conn, summaryMsg)
    }
  }

  /**
   * 启动当前阶段的所有 worker。
   * - 并行阶段：同时发送所有 worker 消息
   * - 串行单 worker 阶段：只发送一条消息
   */
  private _dispatchCurrentStage() {
    const store = useAgentStore.getState()
    const dStore = useDispatcherStore.getState()
    const agents = store.agents
    const dispatcher = agents.find(a => a.isDispatcher)
    if (!dispatcher) return

    const stage = dStore.currentStage()
    if (!stage) return

    const { originalUserMessage, completedResults, dispatchDepth: depth } = dStore

    // 标注当前阶段是并行还是串行
    const stageLabel = stage.parallel
      ? `并行阶段（${stage.workers.map(w => w.agentName).join(' & ')}）`
      : `串行任务（${stage.workers[0]?.agentName}）`

    store.addGroupMessage({
      id: crypto.randomUUID(),
      agentId: 'system',
      content: `[调度] 开始执行 ${stageLabel}`,
      timestamp: Date.now(),
      type: 'system',
    })

    for (const worker of stage.workers) {
      // 插入调度气泡
      store.addGroupMessage({
        id: crypto.randomUUID(),
        agentId: 'system',
        content: `${dispatcher.name} 委派 → ${worker.agentName}：${worker.instruction.slice(0, 80)}`,
        timestamp: Date.now(),
        type: 'dispatch',
        dispatchMeta: {
          fromAgentId: dispatcher.id,
          toAgentId: worker.agentId,
          instruction: worker.instruction.slice(0, 80),
          depth,
        },
      })

      // 构建 Worker 消息（注入前序阶段结果）
      const workerMsg = buildWorkerMessage(
        worker.instruction,
        dispatcher,
        agents,
        originalUserMessage,
        completedResults.length > 0 ? completedResults : undefined,
      )

      const conn = this.conns.get(worker.agentId)
      if (conn) {
        conn.lastUserMessage = worker.instruction
        conn.pendingPrivateAgentId = null
        this._sendChatMessage(conn, workerMsg)
      }

      // 为每个 worker 单独设置超时
      this._setWorkerTimeout(worker.agentId, worker.agentName)
    }
  }

  /** 为指定 worker 设置超时，超时后自动推进调度链 */
  private _setWorkerTimeout(agentId: string, agentName: string) {
    const timer = setTimeout(() => {
      const dStore = useDispatcherStore.getState()
      const stage = dStore.currentStage()
      const worker = stage?.workers.find(w => w.agentId === agentId && w.reply === null)
      if (!worker) return  // 已完成，忽略

      useAgentStore.getState().addGroupMessage({
        id: crypto.randomUUID(),
        agentId: 'system',
        content: `${agentName} 响应超时，跳过`,
        timestamp: Date.now(),
        type: 'system',
      })

      const { stageComplete, allDone } = dStore.completeWorkerInStage(
        agentId,
        `（${agentName} 未在规定时间内响应，任务超时）`,
      )

      if (allDone) this._triggerRoundSummary()
      else if (stageComplete) this._dispatchCurrentStage()
    }, 300000)

    // 把 timer 写入 store，供后续取消
    const stage = useDispatcherStore.getState().currentStage()
    if (stage) {
      const worker = stage.workers.find(w => w.agentId === agentId)
      if (worker) worker.timerHandle = timer
    }
  }

  private _scheduleReconnect(conn: ConnState) {
    if (conn.permanentError) return  // 永久错误，不重连
    const delay = Math.min(RECONNECT_BASE * Math.pow(2, conn.retryCount), RECONNECT_MAX)
    conn.retryCount++
    console.log(`[OpenClaw:${conn.agentId}] reconnecting in ${delay}ms (attempt ${conn.retryCount})`)
    conn.retryTimer = setTimeout(() => {
      if (this.conns.has(conn.agentId) && !conn.permanentError) {
        this._openConnection(conn.agentId, conn.url, conn.token)
      }
    }, delay)
  }
}

function store_updateWorking(agentId: string) {
  useAgentStore.getState().updateAgentStatus(agentId, 'working')
}

export const agentManager = new AgentConnectionManager()
