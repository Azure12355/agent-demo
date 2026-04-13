/**
 * sessions.ts — session-id 持久化
 *
 * 每个前端 agentId（X-Session-Key header）对应一个 claude session-id。
 * 存在内存中；服务重启后 session 丢失（重启后 Claude Code 也会开新对话）。
 */

// agentId → claude session-id
const claudeSessions = new Map<string, string>()

export function getClaudeSession(agentId: string): string | undefined {
  return claudeSessions.get(agentId)
}

export function setClaudeSession(agentId: string, sessionId: string) {
  claudeSessions.set(agentId, sessionId)
}

export function clearClaudeSession(agentId: string) {
  claudeSessions.delete(agentId)
}