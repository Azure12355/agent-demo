import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { Agent, Message, Task, TaskStep } from '../types'
import { pickThemeColor } from '../lib/agentColors'

interface AgentStore {
  agents: Agent[]
  groupMessages: Message[]
  privateMessages: Record<string, Message[]>
  tasks: Task[]
  activeChat: 'group' | string
  dispatcherId: string | null

  addAgent: (agent: Omit<Agent, 'status'>) => void
  removeAgent: (id: string) => void
  updateAgentStatus: (id: string, status: Agent['status'], extra?: Partial<Agent>) => void
  setDispatcher: (id: string) => void
  addGroupMessage: (msg: Message) => void
  addPrivateMessage: (agentId: string, msg: Message) => void
  updateStreamingMessage: (msgId: string, content: string, agentId?: string) => void
  finalizeStreamingMessage: (msgId: string, agentId?: string) => void
  finalizeAllStreaming: () => void
  addTask: (task: Task) => void
  updateTask: (id: string, updates: Partial<Task>) => void
  addTaskStep: (taskId: string, step: TaskStep) => void
  updateTaskStep: (taskId: string, stepId: string, updates: Partial<TaskStep>) => void
  finalizeTaskSteps: (taskId: string) => void
  addTaskRawLog: (taskId: string, log: import('../types').RawLogEntry) => void
  setActiveChat: (target: 'group' | string) => void
}

export const useAgentStore = create<AgentStore>()(
  persist(
    (set) => ({
      agents: [],
      groupMessages: [],
      privateMessages: {},
      tasks: [],
      activeChat: 'group',
      dispatcherId: null,

      addAgent: (agent) =>
        set((s) => ({
          agents: [...s.agents, {
            ...agent,
            status: 'offline',
            themeColor: agent.themeColor ?? pickThemeColor(s.agents.length),
          }],
        })),

      removeAgent: (id) =>
        set((s) => ({ agents: s.agents.filter((a) => a.id !== id) })),

      updateAgentStatus: (id, status, extra = {}) =>
        set((s) => ({
          agents: s.agents.map((a) => a.id === id ? { ...a, status, ...extra } : a),
        })),

      setDispatcher: (id) =>
        set((s) => ({
          dispatcherId: id,
          agents: s.agents.map((a) => ({ ...a, isDispatcher: a.id === id })),
        })),

      addGroupMessage: (msg) =>
        set((s) => ({ groupMessages: [...s.groupMessages, msg] })),

      addPrivateMessage: (agentId, msg) =>
        set((s) => ({
          privateMessages: {
            ...s.privateMessages,
            [agentId]: [...(s.privateMessages[agentId] ?? []), msg],
          },
        })),

      updateStreamingMessage: (msgId, content, agentId) =>
        set((s) => {
          if (agentId) {
            return {
              privateMessages: {
                ...s.privateMessages,
                [agentId]: (s.privateMessages[agentId] ?? []).map((m) =>
                  m.id === msgId ? { ...m, content } : m
                ),
              },
            }
          }
          return {
            groupMessages: s.groupMessages.map((m) =>
              m.id === msgId ? { ...m, content } : m
            ),
          }
        }),

      finalizeStreamingMessage: (msgId, agentId) =>
        set((s) => {
          if (agentId) {
            return {
              privateMessages: {
                ...s.privateMessages,
                [agentId]: (s.privateMessages[agentId] ?? []).map((m) =>
                  m.id === msgId ? { ...m, streaming: false } : m
                ),
              },
            }
          }
          return {
            groupMessages: s.groupMessages.map((m) =>
              m.id === msgId ? { ...m, streaming: false } : m
            ),
          }
        }),

      // 将所有 streaming:true 的消息全部置为 false（兜底）
      finalizeAllStreaming: () =>
        set((s) => {
          const groupMessages = s.groupMessages.some(m => m.streaming)
            ? s.groupMessages.map(m => m.streaming ? { ...m, streaming: false } : m)
            : s.groupMessages
          const privateMessages = Object.keys(s.privateMessages).some(k =>
            s.privateMessages[k].some(m => m.streaming)
          ) ? Object.fromEntries(
            Object.entries(s.privateMessages).map(([k, msgs]) => [
              k, msgs.map(m => m.streaming ? { ...m, streaming: false } : m)
            ])
          ) : s.privateMessages
          return { groupMessages, privateMessages }
        }),

      addTask: (task) => set((s) => ({ tasks: [...s.tasks, task] })),

      updateTask: (id, updates) =>
        set((s) => ({
          tasks: s.tasks.map((t) => t.id === id ? { ...t, ...updates } : t),
        })),

      addTaskStep: (taskId, step) =>
        set((s) => ({
          tasks: s.tasks.map((t) =>
            t.id === taskId ? { ...t, steps: [...(t.steps ?? []), step] } : t
          ),
        })),

      updateTaskStep: (taskId, stepId, updates) =>
        set((s) => ({
          tasks: s.tasks.map((t) =>
            t.id === taskId
              ? { ...t, steps: (t.steps ?? []).map((st) => st.id === stepId ? { ...st, ...updates } : st) }
              : t
          ),
        })),

      // 任务结束时将所有 running 步骤置为 done
      finalizeTaskSteps: (taskId) =>
        set((s) => ({
          tasks: s.tasks.map((t) =>
            t.id === taskId
              ? { ...t, steps: (t.steps ?? []).map((st) => st.status === 'running' ? { ...st, status: 'done' as const, endTime: Date.now() } : st) }
              : t
          ),
        })),

      addTaskRawLog: (taskId, log) =>
        set((s) => ({
          tasks: s.tasks.map((t) =>
            t.id === taskId ? { ...t, rawLogs: [...(t.rawLogs ?? []), log] } : t
          ),
        })),

      setActiveChat: (target) => set({ activeChat: target }),
    }),
    {
      name: 'agent-platform-storage',
      partialize: (s) => ({
        agents: s.agents.map((a) => ({ ...a, status: 'offline' as const })),
        dispatcherId: s.dispatcherId,
      }),
      onRehydrateStorage: () => (state) => {
        // 补全旧数据中缺少 themeColor 的 agent
        if (state) {
          state.agents = state.agents.map((a, i) =>
            a.themeColor ? a : { ...a, themeColor: pickThemeColor(i) }
          )
        }
      },
    }
  )
)
