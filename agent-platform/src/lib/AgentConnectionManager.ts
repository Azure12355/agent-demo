import { useAgentStore } from '../store/agentStore'
import type { Agent, Message, Task } from '../types'

const RECONNECT_BASE = 1000
const RECONNECT_MAX = 30000

class AgentConnectionManager {
  private sockets: Map<string, WebSocket> = new Map()
  private retryTimers: Map<string, ReturnType<typeof setTimeout>> = new Map()
  private retryCount: Map<string, number> = new Map()

  connect(agent: Agent) {
    if (this.sockets.has(agent.id)) {
      this.disconnect(agent.id)
    }
    this._openSocket(agent)
  }

  disconnect(id: string) {
    const ws = this.sockets.get(id)
    if (ws) {
      ws.onclose = null
      ws.close()
      this.sockets.delete(id)
    }
    const timer = this.retryTimers.get(id)
    if (timer) {
      clearTimeout(timer)
      this.retryTimers.delete(id)
    }
    this.retryCount.delete(id)
    useAgentStore.getState().updateAgentStatus(id, 'offline')
  }

  sendToAgent(agentId: string, content: string): boolean {
    const ws = this.sockets.get(agentId)
    if (!ws || ws.readyState !== WebSocket.OPEN) return false
    ws.send(JSON.stringify({
      type: 'req',
      id: crypto.randomUUID(),
      method: 'chat.send',
      params: { text: content },
    }))
    return true
  }

  broadcast(content: string, targetAgentId?: string) {
    const { agents } = useAgentStore.getState()
    const targets = targetAgentId
      ? agents.filter((a) => a.id === targetAgentId)
      : agents.filter((a) => a.status === 'online' || a.status === 'working')
    targets.forEach((a) => this.sendToAgent(a.id, content))
  }

  private _openSocket(agent: Agent) {
    const store = useAgentStore.getState()
    store.updateAgentStatus(agent.id, 'connecting')

    let ws: WebSocket
    try {
      ws = new WebSocket(agent.endpoint)
    } catch {
      store.updateAgentStatus(agent.id, 'error')
      return
    }

    this.sockets.set(agent.id, ws)

    ws.onopen = () => {
      ws.send(JSON.stringify({
        type: 'req',
        id: crypto.randomUUID(),
        method: 'connect',
        params: {
          minProtocol: 3,
          maxProtocol: 3,
          client: { id: 'agent-platform-ui', version: '1.0.0', platform: 'web', mode: 'operator' },
          role: 'operator',
          scopes: ['operator.read', 'operator.write'],
          auth: { token: agent.token },
        },
      }))
      this.retryCount.set(agent.id, 0)
    }

    ws.onmessage = (e) => this._handleMessage(agent.id, e.data)
    ws.onerror = () => store.updateAgentStatus(agent.id, 'error')
    ws.onclose = () => {
      this.sockets.delete(agent.id)
      store.updateAgentStatus(agent.id, 'offline')
      this._scheduleReconnect(agent)
    }
  }

  private _handleMessage(agentId: string, raw: string) {
    const store = useAgentStore.getState()
    let frame: Record<string, unknown>
    try { frame = JSON.parse(raw) } catch { return }

    if (frame.type === 'res' && frame.ok && (frame.payload as Record<string, unknown>)?.type === 'hello-ok') {
      store.updateAgentStatus(agentId, 'online')
      store.addGroupMessage({
        id: crypto.randomUUID(),
        agentId: 'system',
        content: `${store.agents.find(a => a.id === agentId)?.name ?? agentId} 已上线`,
        timestamp: Date.now(),
        type: 'system',
      })
      return
    }

    if (frame.type === 'event') {
      const event = frame.event as string
      const payload = frame.payload as Record<string, unknown>

      if (event === 'chat' || event === 'session.message') {
        const msg: Message = {
          id: (frame.seq?.toString()) ?? crypto.randomUUID(),
          agentId,
          content: (payload?.text ?? payload?.content ?? '') as string,
          timestamp: Date.now(),
          type: 'text',
        }
        store.addGroupMessage(msg)
        return
      }

      if (event === 'agent') {
        const msgId = (payload?.sessionId as string) ?? agentId
        store.updateStreamingMessage(msgId, (payload?.text ?? '') as string)
        return
      }

      if (event === 'session.tool') {
        const task: Task = {
          id: (payload?.toolUseId as string) ?? crypto.randomUUID(),
          agentId,
          name: (payload?.toolName as string) ?? 'Unknown Task',
          status: 'running',
          startTime: Date.now(),
        }
        store.addTask(task)
        store.updateAgentStatus(agentId, 'working', { currentTask: task.name })
        return
      }

      if (event === 'sessions.changed') {
        if ((payload?.status as string) === 'ok') {
          store.updateAgentStatus(agentId, 'online', { currentTask: undefined, progress: undefined })
        }
        return
      }

      if (event === 'shutdown') {
        store.updateAgentStatus(agentId, 'offline')
        return
      }
    }
  }

  private _scheduleReconnect(agent: Agent) {
    const count = this.retryCount.get(agent.id) ?? 0
    const delay = Math.min(RECONNECT_BASE * Math.pow(2, count), RECONNECT_MAX)
    this.retryCount.set(agent.id, count + 1)
    const timer = setTimeout(() => {
      const current = useAgentStore.getState().agents.find((a) => a.id === agent.id)
      if (current) this._openSocket(current)
    }, delay)
    this.retryTimers.set(agent.id, timer)
  }
}

export const agentManager = new AgentConnectionManager()
