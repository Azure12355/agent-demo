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
}

export interface Task {
  id: string
  agentId: string
  name: string
  status: 'running' | 'done' | 'failed' | 'cancelled'
  startTime: number
  endTime?: number
  progress?: number
}
