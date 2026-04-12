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

协作规范：
1. 分析用户任务，判断是否需要其他 Agent 协助
2. 如需委派，回复格式严格使用：@Agent名称 [具体指令内容]
3. 支持串行委派（按顺序执行）：@小灵 [指令A]  @小蓝 [指令B]
   系统会自动先执行小灵的任务，完成后把结果传给小蓝，最后汇总
4. 如果任务之间有依赖（后者需要前者结果），请按顺序列出 @mention
5. 收到所有 Worker 汇报后，综合结果给用户最终回复
6. 无需委派时，直接回复用户即可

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

/** 从 Agent 回复中提取所有 @mention，返回匹配到的 Agent 和指令 */
export function extractMentions(
  content: string,
  agents: Agent[],
  currentDepth: number,
): { agent: Agent; instruction: string }[] {
  if (currentDepth >= MAX_DEPTH) return []

  // 匹配 @名称 [指令] 直到下一个 @ 或结尾
  const regex = /@([\u4e00-\u9fa5\w-]+)\s+([^@]+?)(?=@[\u4e00-\u9fa5\w-]|\s*$)/g
  const results: { agent: Agent; instruction: string }[] = []
  let match: RegExpExecArray | null

  while ((match = regex.exec(content)) !== null) {
    const name = match[1].trim()
    const instruction = match[2].trim()
    const agent = agents.find(a => a.name === name)
    if (agent && instruction) {
      results.push({ agent, instruction })
    }
  }
  return results
}
