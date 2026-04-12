import { create } from 'zustand'
import type { DispatchStage } from '../lib/dispatcherProtocol'

export interface StageWorker {
  agentId: string
  agentName: string
  instruction: string
  reply: string | null         // null = 未完成
  timerHandle: ReturnType<typeof setTimeout> | null
}

export interface ActiveStage {
  workers: StageWorker[]
  parallel: boolean
}

/** 历史轮次中某个 worker 的完成记录 */
export interface WorkerResult {
  round: number
  agentId: string
  agentName: string
  instruction: string
  reply: string
}

const MAX_ROUNDS = 5

interface DispatcherStore {
  /** 待执行的阶段队列 */
  stages: ActiveStage[]
  currentStageIndex: number

  /** 当前轮次（从 1 开始） */
  roundIndex: number

  /** 所有轮次已完成的 worker 结果（跨轮累积，不清空） */
  completedResults: WorkerResult[]

  dispatchDepth: number
  originalUserMessage: string
  dispatcherAgentId: string | null

  /** 是否正处于等待 Dispatcher 汇总回复的阶段（不应解析新派发） */
  awaitingDispatcherSummary: boolean

  // ── 核心方法 ─────────────────────────────────────────────────────────

  /** 第一轮：初始化整个调度链 */
  startDispatch: (
    stages: DispatchStage[],
    userMessage: string,
    dispatcherAgentId: string,
    depth?: number,
  ) => void

  /** 新一轮：在原有 completedResults 基础上，追加新阶段 */
  startNextRound: (stages: DispatchStage[]) => void

  currentStage: () => ActiveStage | null

  completeWorkerInStage: (agentId: string, reply: string) => {
    stageComplete: boolean
    allDone: boolean
  }

  /** 进入等待 Dispatcher 汇总状态 */
  setAwaitingDispatcherSummary: (val: boolean) => void

  /** 轮次上限检查 */
  hasReachedMaxRounds: () => boolean

  /** 最终清理（任务真正结束时调用） */
  finalClear: () => void

  isDispatching: () => boolean

  // ── 兼容旧接口 ────────────────────────────────────────────────────────
  pendingWorkers: StageWorker[]
  workerChain: StageWorker[]
  currentChainIndex: number
  activeWorker: () => StageWorker | null
  completeCurrentWorker: (reply: string) => { nextWorker: StageWorker | null; allDone: boolean }
  /** @deprecated 用 finalClear 替代 */
  clearDispatch: () => void
}

export const useDispatcherStore = create<DispatcherStore>((set, get) => ({
  stages: [],
  currentStageIndex: 0,
  roundIndex: 0,
  completedResults: [],
  dispatchDepth: 0,
  originalUserMessage: '',
  dispatcherAgentId: null,
  awaitingDispatcherSummary: false,

  pendingWorkers: [],
  workerChain: [],
  currentChainIndex: 0,

  startDispatch: (stages, userMessage, dispatcherAgentId, depth = 0) => {
    get().stages.forEach(s => s.workers.forEach(w => { if (w.timerHandle) clearTimeout(w.timerHandle) }))

    const activeStages = _toActiveStages(stages)
    set({
      stages: activeStages,
      currentStageIndex: 0,
      roundIndex: 1,
      completedResults: [],
      originalUserMessage: userMessage,
      dispatcherAgentId,
      dispatchDepth: depth,
      awaitingDispatcherSummary: false,
      pendingWorkers: activeStages[0]?.workers ?? [],
      workerChain: activeStages.flatMap(s => s.workers),
      currentChainIndex: 0,
    })
  },

  startNextRound: (stages) => {
    get().stages.forEach(s => s.workers.forEach(w => { if (w.timerHandle) clearTimeout(w.timerHandle) }))

    const activeStages = _toActiveStages(stages)
    const nextRound = get().roundIndex + 1
    set(_state => ({
      stages: activeStages,
      currentStageIndex: 0,
      roundIndex: nextRound,
      awaitingDispatcherSummary: false,
      pendingWorkers: activeStages[0]?.workers ?? [],
      workerChain: activeStages.flatMap(s => s.workers),
      currentChainIndex: 0,
      // completedResults 保留，不清空
    }))
  },

  currentStage: () => {
    const { stages, currentStageIndex } = get()
    return stages[currentStageIndex] ?? null
  },

  completeWorkerInStage: (agentId, reply) => {
    const { stages, currentStageIndex, completedResults, roundIndex } = get()
    const stage = stages[currentStageIndex]
    if (!stage) return { stageComplete: true, allDone: true }

    const updatedWorkers = stage.workers.map(w =>
      w.agentId === agentId ? { ...w, reply, timerHandle: null } : w
    )
    const updatedStages = stages.map((s, i) =>
      i === currentStageIndex ? { ...s, workers: updatedWorkers } : s
    )

    const worker = stage.workers.find(w => w.agentId === agentId)
    const newResults: WorkerResult[] = worker
      ? [...completedResults, { round: roundIndex, agentId: worker.agentId, agentName: worker.agentName, instruction: worker.instruction, reply }]
      : completedResults

    const stageComplete = updatedWorkers.every(w => w.reply !== null)
    const nextStageIndex = currentStageIndex + 1
    const allDone = stageComplete && nextStageIndex >= stages.length

    set({
      stages: updatedStages,
      completedResults: newResults,
      currentStageIndex: stageComplete ? nextStageIndex : currentStageIndex,
      pendingWorkers: stageComplete ? (updatedStages[nextStageIndex]?.workers ?? []) : updatedWorkers,
      workerChain: updatedStages.flatMap(s => s.workers),
    })

    return { stageComplete, allDone }
  },

  setAwaitingDispatcherSummary: (val) => set({ awaitingDispatcherSummary: val }),

  hasReachedMaxRounds: () => get().roundIndex >= MAX_ROUNDS,

  finalClear: () => {
    get().stages.forEach(s => s.workers.forEach(w => { if (w.timerHandle) clearTimeout(w.timerHandle) }))
    set({
      stages: [],
      currentStageIndex: 0,
      roundIndex: 0,
      completedResults: [],
      originalUserMessage: '',
      dispatcherAgentId: null,
      dispatchDepth: 0,
      awaitingDispatcherSummary: false,
      pendingWorkers: [],
      workerChain: [],
      currentChainIndex: 0,
    })
  },

  isDispatching: () => {
    const { stages, awaitingDispatcherSummary } = get()
    return awaitingDispatcherSummary || (stages.length > 0 && stages.some(s => s.workers.some(w => w.reply === null)))
  },

  // ── 兼容旧接口 ────────────────────────────────────────────────────────

  activeWorker: () => {
    const stage = get().currentStage()
    return stage?.workers.find(w => w.reply === null) ?? null
  },

  completeCurrentWorker: (reply: string) => {
    const stage = get().currentStage()
    const active = stage?.workers.find(w => w.reply === null)
    if (!active) return { nextWorker: null, allDone: true }
    const { stageComplete, allDone } = get().completeWorkerInStage(active.agentId, reply)
    const nextStage = get().currentStage()
    const nextWorker = (!allDone && stageComplete) ? (nextStage?.workers[0] ?? null) : null
    return { nextWorker, allDone }
  },

  clearDispatch: () => get().finalClear(),
}))

function _toActiveStages(stages: DispatchStage[]): ActiveStage[] {
  return stages.map(s => ({
    parallel: s.parallel,
    workers: s.workers.map(w => ({
      agentId: w.agent.id,
      agentName: w.agent.name,
      instruction: w.instruction,
      reply: null,
      timerHandle: null,
    })),
  }))
}
