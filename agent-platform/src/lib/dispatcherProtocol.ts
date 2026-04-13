import type { Agent, Message } from '../types'
import type { WorkerResult } from '../store/dispatcherStore'

const MAX_DEPTH = 3
const STATUS_ZH: Record<string, string> = {
  online: '在线空闲', working: '工作中', connecting: '连接中', offline: '离线', error: '连接错误',
}

// 格式化最近群聊记录用于 prompt
function formatRecentMessages(messages: Message[], agents: Agent[], limit = 10): string {
  return messages
    .slice(-limit)
    .map(m => {
      if (m.agentId === 'user') return `[用户]: ${m.content.slice(0, 100)}`
      if (m.agentId === 'system') return `[系统]: ${m.content}`
      if (m.type === 'dispatch') return `[调度]: ${m.content}`
      if (m.type === 'report') return `[汇报]: ${m.content}`
      const name = agents.find(a => a.id === m.agentId)?.name ?? m.agentId
      return `[${name}]: ${m.content.slice(0, 100)}`
    })
    .join('\n')
}

// 构建花名册段落
function formatAgentRoster(agents: Agent[], excludeId: string): string {
  const list = agents.filter(a => a.id !== excludeId)
  if (list.length === 0) return '（当前无其他 Agent 在线）'
  return list.map(a =>
    `- ${a.name}（ID: ${a.id}）：${a.description ?? '暂无描述'}\n  当前状态：${STATUS_ZH[a.status] ?? a.status}`
  ).join('\n')
}

/** 构建注入给 Dispatcher 的完整消息（首轮） */
export function buildDispatcherMessage(
  userContent: string,
  dispatcher: Agent,
  allAgents: Agent[],
  recentMessages: Message[],
): string {
  const roster = formatAgentRoster(allAgents, dispatcher.id)
  const history = formatRecentMessages(recentMessages, allAgents)

  return `[系统上下文]
你是协作平台的中心调度 Agent，名字是「${dispatcher.name}」。

⚠️ 重要：以下花名册是本次消息注入的最新状态，请忽略历史会话中的旧花名册，严格以此为准。

当前在线 Agent 花名册（共 ${allAgents.filter(a => a.id !== dispatcher.id).length} 人）：
${roster}

协作规范（重要）：
1. 分析用户任务，判断是否需要其他 Agent 协助
2. 如需委派，使用以下格式（@后必须填写 Agent 的完整名字，与上方花名册一致）：

   ■ 串行执行（后者依赖前者结果，按顺序执行）：
     @小灵 [具体指令A] >> @小蓝 [具体指令B]

   ■ 并行执行（任务相互独立，同时执行，效率更高）：
     @小灵 [具体指令A] && @小蓝 [具体指令B]

   ■ 混合编排：
     @小灵 [指令A] && @小蓝 [指令B] >> @小强 [基于A和B的结果做C]

3. 判断原则：
   - 任务B需要任务A的输出 → 用 >> 串行
   - 任务A和B互不依赖 → 用 && 并行（节省时间）
   - 只有一个子任务 → 直接 @名称 [指令]

4. 你处于持续工作模式（ReAct 循环）：
   - 每轮 Worker 完成后，系统会把结果汇报给你
   - 你需要评估结果：任务完整完成了吗？有没有遗漏或错误？
   - 如果还需要继续工作 → 继续用 @mention 派发下一步
   - 如果发现问题需要修复 → 派发验证或修复任务
   - 只有当你确认任务完全完成，才直接回复用户（不包含任何 @mention）

5. 无需委派时，直接回复用户即可

群聊最近记录：
${history}

[用户消息]
${userContent}`
}

/**
 * 构建汇总消息发给 Dispatcher（ReAct 循环模式）
 * 把本轮 worker 结果 + 所有历史轮次已完成工作一起注入，让 Dispatcher 做出下一步决策
 * 每轮都重新注入最新花名册，确保 Dispatcher 感知 Agent 增删变化
 */
export function buildSummaryForDispatcher(
  currentRoundWorkers: { agentName: string; instruction: string; reply: string }[],
  allCompletedResults: WorkerResult[],
  roundIndex: number,
  originalUserMessage: string,
  maxRoundsReached: boolean,
  dispatcher?: Agent,
  allAgents?: Agent[],
): string {
  // 当前轮次结果（reply 超长时截断，避免 WS/API 消息过大）
  const truncateReply = (reply: string, max = 2000) =>
    reply.length > max ? reply.slice(0, max) + `\n…（已截断，原始长度 ${reply.length} 字符）` : reply

  const currentParts = currentRoundWorkers.map(w =>
    `--- 来自「${w.agentName}」---\n子任务：${w.instruction.slice(0, 100)}\n${truncateReply(w.reply)}`
  ).join('\n\n')

  // 历史轮次摘要（不含当前轮）
  const prevRounds = allCompletedResults.filter(r => r.round < roundIndex)
  let historySection = ''
  if (prevRounds.length > 0) {
    // 按轮次分组
    const byRound = new Map<number, WorkerResult[]>()
    prevRounds.forEach(r => {
      if (!byRound.has(r.round)) byRound.set(r.round, [])
      byRound.get(r.round)!.push(r)
    })
    const roundSummaries = [...byRound.entries()]
      .sort(([a], [b]) => a - b)
      .map(([round, results]) => {
        const items = results.map(r =>
          `  · ${r.agentName}：${r.instruction.slice(0, 60)} → ${r.reply.slice(0, 150)}${r.reply.length > 150 ? '…' : ''}`
        ).join('\n')
        return `第 ${round} 轮：\n${items}`
      }).join('\n')
    historySection = `\n\n[历史已完成工作]\n${roundSummaries}`
  }

  // 重新注入最新花名册（覆盖历史会话中的旧信息）
  const rosterSection = (dispatcher && allAgents)
    ? `\n\n[当前在线 Agent 花名册（最新，以此为准，忽略历史会话中的旧花名册）]\n${formatAgentRoster(allAgents, dispatcher.id)}`
    : ''

  const limitWarning = maxRoundsReached
    ? '\n\n⚠️ 已达到最大轮次限制，请直接给用户最终回复（不要再派发任务）。'
    : ''

  return `[第 ${roundIndex} 轮 Worker 全部完成]
原始用户需求：${originalUserMessage}${historySection}${rosterSection}

[本轮结果]
${currentParts}${limitWarning}

请评估以上结果：
- 任务完全完成 → 直接给用户最终回复
- 需要继续工作 → 用 @mention 派发下一步任务（只能 @花名册中存在的 Agent）`
}

/** 构建发给 Worker 的任务消息（支持注入前序结果） */
export function buildWorkerMessage(
  instruction: string,
  dispatcher: Agent,
  allAgents: Agent[],
  originalUserMessage: string,
  previousResults?: { agentName: string; reply: string }[],
): string {
  const roster = formatAgentRoster(allAgents, dispatcher.id)

  let prevContext = ''
  if (previousResults && previousResults.length > 0) {
    prevContext = '\n\n前序 Agent 已完成的结果（请基于此继续完成你的任务）：\n' +
      previousResults.map(r => `--- 来自「${r.agentName}」---\n${r.reply}`).join('\n\n')
  }

  return `[来自调度 Agent「${dispatcher.name}」的任务]
原始用户需求：${originalUserMessage}
你的子任务：${instruction}${prevContext}

其他协作 Agent（如需 @mention 对齐信息）：
${roster}

请完成任务后直接输出结果。`
}

/**
 * 兼容旧接口（已废弃，内部重定向到 buildSummaryForDispatcher）
 * @deprecated 用 buildSummaryForDispatcher
 */
export function buildSummaryMessage(
  workers: { agentName: string; instruction: string; reply: string }[],
): string {
  return buildSummaryForDispatcher(workers, [], 1, '', false)
}

/**
 * 调度阶段：同一阶段内的 worker 并行执行，阶段间串行
 * 例：@A [x] && @B [y] >> @C [z]
 * → 阶段0: [{A,x}, {B,y}]  并行
 * → 阶段1: [{C,z}]         串行（获得阶段0的结果）
 */
export interface MentionWorker {
  agent: Agent
  instruction: string
}

export interface DispatchStage {
  workers: MentionWorker[]
  /** true = 并行，false = 串行（阶段内只有1个时无意义） */
  parallel: boolean
}

/**
 * 从 Dispatcher 回复中提取调度阶段序列
 *
 * 语法：
 *   >> 分隔串行阶段
 *   && 分隔同一阶段内的并行 worker
 *   单独一个 @name [instruction] 也合法（单阶段单worker）
 */
export function extractDispatchStages(
  content: string,
  agents: Agent[],
  currentDepth: number,
): DispatchStage[] {
  if (currentDepth >= MAX_DEPTH) return []

  const stages: DispatchStage[] = []

  // 按 >> 切割串行阶段
  const stageTexts = content.split(/\s*>>\s*/)

  // 按名字长度降序排，避免短名字提前匹配（如"小灵"先于"小灵光"）
  const sortedAgents = [...agents].sort((a, b) => b.name.length - a.name.length)

  for (const stageText of stageTexts) {
    const parallelTexts = stageText.split(/\s*&&\s*/)
    const workers: MentionWorker[] = []

    for (const chunk of parallelTexts) {
      // 先尝试用已知 agent 名字精确匹配（支持名字中含空格）
      let matched = false
      for (const agent of sortedAgents) {
        // 转义名字中的特殊正则字符
        const escapedName = agent.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        const re = new RegExp(`@${escapedName}\\s+(\\[.+?\\]|[^@]+)`, 's')
        const m = chunk.match(re)
        if (m) {
          const instruction = m[1].replace(/^\[|\]$/g, '').trim()
          if (instruction) {
            workers.push({ agent, instruction })
            matched = true
            break
          }
        }
      }
      // fallback：宽松正则（名字不含空格的情况）
      if (!matched) {
        const m = chunk.match(/@([\u4e00-\u9fa5\w-]+)\s+(\[.+?\]|[^@>>&&]+)/s)
        if (m) {
          const name = m[1].trim()
          const instruction = m[2].replace(/^\[|\]$/g, '').trim()
          const agent = agents.find(a => a.name === name)
          if (agent && instruction) workers.push({ agent, instruction })
        }
      }
    }

    if (workers.length > 0) {
      stages.push({ workers, parallel: workers.length > 1 })
    }
  }

  return stages
}

/**
 * 兼容旧接口：提取所有 @mention（忽略编排语法，平铺返回）
 * @deprecated 请使用 extractDispatchStages
 */
export function extractMentions(
  content: string,
  agents: Agent[],
  currentDepth: number,
): { agent: Agent; instruction: string }[] {
  const stages = extractDispatchStages(content, agents, currentDepth)
  return stages.flatMap(s => s.workers.map(w => ({ agent: w.agent, instruction: w.instruction })))
}
