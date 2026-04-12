import { create } from 'zustand'

export interface PendingWorker {
  agentId: string
  agentName: string
  instruction: string
  reply: string | null   // null = 未完成
  timerHandle: ReturnType<typeof setTimeout> | null
}

interface DispatcherStore {
  pendingWorkers: PendingWorker[]
  dispatchDepth: number          // 当前调度链深度，防循环
  originalUserMessage: string    // 本轮用户原始消息（用于注入 Worker 上下文）
  dispatcherAgentId: string | null // 本轮调度的 Dispatcher agentId

  startDispatch: (
    workers: Omit<PendingWorker, 'reply' | 'timerHandle'>[],
    userMessage: string,
    dispatcherAgentId: string,
    depth?: number
  ) => void
  completeWorker: (agentId: string, reply: string) => boolean // 返回：是否全部完成
  clearDispatch: () => void
  isDispatching: () => boolean
  getPendingWorkers: () => PendingWorker[]
}

export const useDispatcherStore = create<DispatcherStore>((set, get) => ({
  pendingWorkers: [],
  dispatchDepth: 0,
  originalUserMessage: '',
  dispatcherAgentId: null,

  startDispatch: (workers, userMessage, dispatcherAgentId, depth = 0) => {
    // 清理上一轮残留 timer
    get().pendingWorkers.forEach(w => { if (w.timerHandle) clearTimeout(w.timerHandle) })
    set({
      pendingWorkers: workers.map(w => ({ ...w, reply: null, timerHandle: null })),
      originalUserMessage: userMessage,
      dispatcherAgentId,
      dispatchDepth: depth,
    })
  },

  completeWorker: (agentId, reply) => {
    const workers = get().pendingWorkers.map(w =>
      w.agentId === agentId ? { ...w, reply, timerHandle: null } : w
    )
    set({ pendingWorkers: workers })
    // 全部完成 = 没有 reply 为 null 的
    return workers.length > 0 && workers.every(w => w.reply !== null)
  },

  clearDispatch: () => {
    get().pendingWorkers.forEach(w => { if (w.timerHandle) clearTimeout(w.timerHandle) })
    set({ pendingWorkers: [], originalUserMessage: '', dispatcherAgentId: null, dispatchDepth: 0 })
  },

  isDispatching: () => {
    const ws = get().pendingWorkers
    return ws.length > 0 && ws.some(w => w.reply === null)
  },

  getPendingWorkers: () => get().pendingWorkers,
}))
