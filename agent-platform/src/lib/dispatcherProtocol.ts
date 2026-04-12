import type { Agent, Message } from '../types'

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

/** 构建注入给 Dispatcher 的完整消息 */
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

平台中的其他 Agent：
${roster}

协作规范（重要）：
1. 分析用户任务，判断是否需要其他 Agent 协助
2. 如需委派，使用以下格式：

   ■ 串行执行（后者依赖前者结果，按顺序执行）：
     @小灵 [具体指令A] >> @小蓝 [具体指令B]
     系统会先执行小灵的任务，完成后将结果传给小蓝，小蓝基于此继续工作

   ■ 并行执行（任务相互独立，同时执行，效率更高）：
     @小灵 [具体指令A] && @小蓝 [具体指令B]
     系统会同时启动两个任务，全部完成后汇总结果

   ■ 混合编排（先并行后串行，或先串行后并行）：
     @小灵 [指令A] && @小蓝 [指令B] >> @小强 [基于A和B的结果做C]
     系统会先并行执行小灵和小蓝，全部完成后把两者结果传给小强

3. 判断原则：
   - 任务B需要任务A的输出 → 用 >> 串行
   - 任务A和B互不依赖 → 用 && 并行（节省时间）
   - 只有一个子任务 → 直接 @名称 [指令]

4. 收到所有 Worker 汇报后，综合结果给用户最终回复
5. 无需委派时，直接回复用户即可

群聊最近记录：
${history}

[用户消息]
${userContent}`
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

/** 构建所有 Worker 完成后发给 Dispatcher 的汇总消息 */
export function buildSummaryMessage(
  workers: { agentName: string; instruction: string; reply: string }[],
): string {
  const parts = workers.map(w =>
    `--- 来自「${w.agentName}」的结果 ---\n子任务：${w.instruction}\n${w.reply}`
  ).join('\n\n')

  return `[所有 Worker 已完成，请综合汇总]

${parts}

请基于以上所有结果，给用户最终的综合回复。`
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

  // 按 >> 切割串行阶段（允许前后空格）
  const stageTexts = content.split(/\s*>>\s*/)

  for (const stageText of stageTexts) {
    // 每个阶段内按 && 切割并行 worker
    // 先找出所有 @name [instruction] 片段，再按 && 分组
    const parallelTexts = stageText.split(/\s*&&\s*/)
    const workers: MentionWorker[] = []

    for (const chunk of parallelTexts) {
      // 从 chunk 中提取第一个 @mention
      const match = chunk.match(/@([\u4e00-\u9fa5\w-]+)\s+(\[.+?\]|[^@>>&&]+)/s)
      if (!match) continue
      const name = match[1].trim()
      // 去掉可选的方括号包裹
      const instruction = match[2].replace(/^\[|\]$/g, '').trim()
      const agent = agents.find(a => a.name === name)
      if (agent && instruction) {
        workers.push({ agent, instruction })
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
