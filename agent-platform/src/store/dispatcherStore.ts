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
  parallel: boolean            // true = 同阶段内并行；false = 单worker串行阶段
}

interface DispatcherStore {
  /** 待执行的阶段队列（index 0 = 当前阶段） */
  stages: ActiveStage[]
  currentStageIndex: number

  /** 已完成的所有 worker 结果（按完成顺序累积） */
  completedResults: { agentId: string; agentName: string; instruction: string; reply: string }[]

  dispatchDepth: number
  originalUserMessage: string
  dispatcherAgentId: string | null

  /** 启动整个调度链，传入 DispatchStage[] */
  startDispatch: (
    stages: DispatchStage[],
    userMessage: string,
    dispatcherAgentId: string,
    depth?: number,
  ) => void

  /** 当前阶段 */
  currentStage: () => ActiveStage | null

  /**
   * 标记某个 worker（agentId）完成。
   * 返回：
   *   - stageComplete=false：当前阶段还有未完成的并行 worker，继续等待
   *   - stageComplete=true, allDone=false：当前阶段完成，还有下一阶段
   *   - stageComplete=true, allDone=true：所有阶段全部完成
   */
  completeWorkerInStage: (agentId: string, reply: string) => {
    stageComplete: boolean
    allDone: boolean
  }

  clearDispatch: () => void
  isDispatching: () => boolean

  // ── 兼容旧接口（供 AgentConnectionManager 内部迁移过渡） ────────────────
  /** @deprecated 用 currentStage().workers 替代 */
  pendingWorkers: StageWorker[]
  /** @deprecated 用 completeWorkerInStage 替代 */
  activeWorker: () => StageWorker | null
  /** @deprecated 用 completeWorkerInStage 替代 */
  completeCurrentWorker: (reply: string) => { nextWorker: StageWorker | null; allDone: boolean }
  workerChain: StageWorker[]
  currentChainIndex: number
}

export const useDispatcherStore = create<DispatcherStore>((set, get) => ({
  stages: [],
  currentStageIndex: 0,
  completedResults: [],
  dispatchDepth: 0,
  originalUserMessage: '',
  dispatcherAgentId: null,

  // ── 兼容字段初始值 ────────────────────────────────────────────────────
  pendingWorkers: [],
  workerChain: [],
  currentChainIndex: 0,

  startDispatch: (stages, userMessage, dispatcherAgentId, depth = 0) => {
    // 清理旧 timer
    const old = get().stages
    old.forEach(s => s.workers.forEach(w => { if (w.timerHandle) clearTimeout(w.timerHandle) }))

    const activeStages: ActiveStage[] = stages.map(s => ({
      parallel: s.parallel,
      workers: s.workers.map(w => ({
        agentId: w.agent.id,
        agentName: w.agent.name,
        instruction: w.instruction,
        reply: null,
        timerHandle: null,
      })),
    }))

    set({
      stages: activeStages,
      currentStageIndex: 0,
      completedResults: [],
      originalUserMessage: userMessage,
      dispatcherAgentId,
      dispatchDepth: depth,
      pendingWorkers: activeStages[0]?.workers ?? [],
      workerChain: activeStages.flatMap(s => s.workers),
      currentChainIndex: 0,
    })
  },

  currentStage: () => {
    const { stages, currentStageIndex } = get()
    return stages[currentStageIndex] ?? null
  },

  completeWorkerInStage: (agentId, reply) => {
    const { stages, currentStageIndex, completedResults } = get()
    const stage = stages[currentStageIndex]
    if (!stage) return { stageComplete: true, allDone: true }

    // 找到对应 worker 并标记完成
    const updatedWorkers = stage.workers.map(w =>
      w.agentId === agentId ? { ...w, reply, timerHandle: null } : w
    )
    const updatedStages = stages.map((s, i) =>
      i === currentStageIndex ? { ...s, workers: updatedWorkers } : s
    )

    const worker = stage.workers.find(w => w.agentId === agentId)
    const newResults = worker
      ? [...completedResults, { agentId: worker.agentId, agentName: worker.agentName, instruction: worker.instruction, reply }]
      : completedResults

    // 检查当前阶段是否全部完成
    const stageComplete = updatedWorkers.every(w => w.reply !== null)
    const nextStageIndex = currentStageIndex + 1
    const allDone = stageComplete && nextStageIndex >= stages.length

    set({
      stages: updatedStages,
      completedResults: newResults,
      currentStageIndex: stageComplete ? nextStageIndex : currentStageIndex,
      pendingWorkers: stageComplete
        ? (updatedStages[nextStageIndex]?.workers ?? [])
        : updatedWorkers,
      workerChain: updatedStages.flatMap(s => s.workers),
    })

    return { stageComplete, allDone }
  },

  clearDispatch: () => {
    get().stages.forEach(s => s.workers.forEach(w => { if (w.timerHandle) clearTimeout(w.timerHandle) }))
    set({
      stages: [],
      currentStageIndex: 0,
      completedResults: [],
      originalUserMessage: '',
      dispatcherAgentId: null,
      dispatchDepth: 0,
      pendingWorkers: [],
      workerChain: [],
      currentChainIndex: 0,
    })
  },

  isDispatching: () => {
    const { stages } = get()
    return stages.length > 0 && stages.some(s => s.workers.some(w => w.reply === null))
  },

  // ── 兼容旧接口实现 ─────────────────────────────────────────────────────

  activeWorker: () => {
    const stage = get().currentStage()
    if (!stage) return null
    return stage.workers.find(w => w.reply === null) ?? null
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
}))
