export type AgentStatus = 'connecting' | 'online' | 'working' | 'offline' | 'error'
export type AgentType = 'openclaw' | 'openai' | 'claude-code' | 'codex'

export interface AgentConfig {
  model?: string   // openai：模型名称
  apiKey?: string  // openai：API Key
  cwd?: string     // claude-code / codex：CLI 工作目录
}

export interface Agent {
  id: string
  name: string
  agentType: AgentType   // 接入类型，默认 openclaw
  endpoint: string       // OpenClaw: ws://host:port  |  OpenAI: http://host:port
  token: string          // OpenClaw auth token（OpenAI 类型不使用）
  status: AgentStatus
  currentTask?: string
  progress?: number
  isDispatcher: boolean
  avatarSeed?: string
  themeColor?: string
  description?: string
  config?: AgentConfig   // OpenAI 类型专用配置
}

export interface Message {
  id: string
  agentId: string | 'user' | 'system'
  content: string
  timestamp: number
  type: 'text' | 'system' | 'dispatch' | 'report'
  targetAgentId?: string
  streaming?: boolean
  replyToContent?: string   // 引用的用户消息（Telegram 风格）
  taskId?: string           // 关联的任务 ID
  dispatchMeta?: {
    fromAgentId: string   // 委派方 agentId
    toAgentId: string     // 被委派方 agentId
    instruction: string   // 指令摘要（前 80 字）
    depth?: number        // 调度链深度
  }
}

export interface TaskStep {
  id: string              // toolUseId
  toolName: string        // 原始工具名
  label: string           // 中文描述
  status: 'running' | 'done' | 'error'
  startTime: number
  endTime?: number
}

export interface Task {
  id: string              // idempotencyKey（和 chat.send 绑定）
  agentId: string
  title: string           // 用户消息前 60 字
  status: 'pending' | 'running' | 'done' | 'failed' | 'cancelled'
  steps: TaskStep[]
  startTime: number
  endTime?: number
  rawLogs?: RawLogEntry[]   // 内存 only，不持久化
  messageId?: string      // 关联的 streaming message id
  // 旧字段兼容
  name?: string
  progress?: number
}

export interface RawLogEntry {
  timestamp: number
  eventType: string   // e.g. "agent", "session.tool", "chat"
  raw: string         // JSON.stringify(payload)
}
