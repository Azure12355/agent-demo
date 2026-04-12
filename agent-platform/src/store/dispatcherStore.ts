import { create } from 'zustand'

export interface PendingWorker {
  agentId: string
  agentName: string
  instruction: string
  reply: string | null   // null = 未完成
  timerHandle: ReturnType<typeof setTimeout> | null
}

interface DispatcherStore {
  // 串行链：按顺序执行，当前只激活一个 worker
  workerChain: PendingWorker[]
  currentChainIndex: number         // 当前正在执行的 worker 索引
  completedResults: { agentId: string; agentName: string; instruction: string; reply: string }[]

  // 兼容旧接口（parallel 模式已废弃，内部统一走 chain）
  pendingWorkers: PendingWorker[]   // 指向 workerChain 的视图
  dispatchDepth: number
  originalUserMessage: string
  dispatcherAgentId: string | null

  startDispatch: (
    workers: Omit<PendingWorker, 'reply' | 'timerHandle'>[],
    userMessage: string,
    dispatcherAgentId: string,
    depth?: number
  ) => void

  /** 当前激活（正在执行）的 worker，没有则返回 null */
  activeWorker: () => PendingWorker | null

  /** 标记当前 worker 完成，返回 {nextWorker, allDone} */
  completeCurrentWorker: (reply: string) => { nextWorker: PendingWorker | null; allDone: boolean }

  /** 兼容旧接口 */
  completeWorker: (agentId: string, reply: string) => boolean

  clearDispatch: () => void
  isDispatching: () => boolean
  getPendingWorkers: () => PendingWorker[]
}

export const useDispatcherStore = create<DispatcherStore>((set, get) => ({
  workerChain: [],
  currentChainIndex: 0,
  completedResults: [],
  pendingWorkers: [],
  dispatchDepth: 0,
  originalUserMessage: '',
  dispatcherAgentId: null,

  startDispatch: (workers, userMessage, dispatcherAgentId, depth = 0) => {
    // 清理上一轮残留 timer
    get().workerChain.forEach(w => { if (w.timerHandle) clearTimeout(w.timerHandle) })
    const chain = workers.map(w => ({ ...w, reply: null, timerHandle: null }))
    set({
      workerChain: chain,
      currentChainIndex: 0,
      completedResults: [],
      pendingWorkers: chain,
      originalUserMessage: userMessage,
      dispatcherAgentId,
      dispatchDepth: depth,
    })
  },

  activeWorker: () => {
    const { workerChain, currentChainIndex } = get()
    return workerChain[currentChainIndex] ?? null
  },

  completeCurrentWorker: (reply: string) => {
    const { workerChain, currentChainIndex, completedResults } = get()
    const current = workerChain[currentChainIndex]
    if (!current) return { nextWorker: null, allDone: true }

    // 标记当前 worker 完成
    const updatedChain = workerChain.map((w, i) =>
      i === currentChainIndex ? { ...w, reply, timerHandle: null } : w
    )
    const updatedResults = [
      ...completedResults,
      { agentId: current.agentId, agentName: current.agentName, instruction: current.instruction, reply },
    ]
    const nextIndex = currentChainIndex + 1
    const nextWorker = updatedChain[nextIndex] ?? null

    set({
      workerChain: updatedChain,
      currentChainIndex: nextIndex,
      completedResults: updatedResults,
      pendingWorkers: updatedChain,
    })

    return { nextWorker, allDone: nextWorker === null }
  },

  // 兼容旧接口：找到当前 worker（按 agentId）并完成
  completeWorker: (agentId: string, reply: string) => {
    const { workerChain, currentChainIndex } = get()
    const current = workerChain[currentChainIndex]
    if (current?.agentId !== agentId) return false
    const { allDone } = get().completeCurrentWorker(reply)
    return allDone
  },

  clearDispatch: () => {
    get().workerChain.forEach(w => { if (w.timerHandle) clearTimeout(w.timerHandle) })
    set({
      workerChain: [],
      currentChainIndex: 0,
      completedResults: [],
      pendingWorkers: [],
      originalUserMessage: '',
      dispatcherAgentId: null,
      dispatchDepth: 0,
    })
  },

  isDispatching: () => {
    const { workerChain } = get()
    return workerChain.length > 0 && workerChain.some(w => w.reply === null)
  },

  getPendingWorkers: () => get().workerChain,
}))
