export type AgentStatus = 'connecting' | 'online' | 'working' | 'offline' | 'error'

export interface Agent {
  id: string
  name: string
  endpoint: string
  token: string
  status: AgentStatus
  currentTask?: string
  progress?: number
  isDispatcher: boolean
  avatarSeed?: string
}

export interface Message {
  id: string
  agentId: string | 'user' | 'system'
  content: string
  timestamp: number
  type: 'text' | 'system'
  targetAgentId?: string
  streaming?: boolean
  replyToContent?: string   // 引用的用户消息（Telegram 风格）
  taskId?: string           // 关联的任务 ID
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
  messageId?: string      // 关联的 streaming message id
  // 旧字段兼容
  name?: string
  progress?: number
}
