# Agent 协作平台 实施计划

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 用 React + Vite + TailwindCSS 构建一个可视化 Web 面板，支持局域网内多个 OpenClaw Agent 的接入、群聊协作、任务监控和配置管理。

**Architecture:** 纯前端 SPA，AgentConnectionManager 单例管理所有 WebSocket 连接，Zustand 全局 store 作为唯一数据源，配置持久化到 localStorage。OpenClaw Gateway 默认端口 18789，通过 WS 协议握手接入。

**Tech Stack:** React 18, Vite, TailwindCSS v3, Zustand, React Router v6, Press Start 2P (Google Fonts), DiceBear API (像素头像)

---

## Task 1: 初始化项目

**Files:**
- Create: `package.json`, `vite.config.ts`, `tailwind.config.js`, `src/main.tsx`, `src/App.tsx`, `index.html`

**Step 1: 创建 Vite + React + TypeScript 项目**

```bash
cd /Users/lytton/code/project/agent-demo
npm create vite@latest . -- --template react-ts
```

**Step 2: 安装依赖**

```bash
npm install
npm install zustand react-router-dom
npm install -D tailwindcss postcss autoprefixer
npx tailwindcss init -p
```

**Step 3: 配置 TailwindCSS**

编辑 `tailwind.config.js`：
```js
/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        claw: {
          primary: '#FF5A2D',
          accent: '#FF8A5B',
          bg: '#0F0F0F',
          surface: '#1A1A1A',
          border: '#2A2A2A',
          muted: '#8B7F77',
        },
      },
      fontFamily: {
        pixel: ['"Press Start 2P"', 'monospace'],
      },
    },
  },
  plugins: [],
}
```

**Step 4: 配置全局 CSS**

替换 `src/index.css`：
```css
@import url('https://fonts.googleapis.com/css2?family=Press+Start+2P&display=swap');
@tailwind base;
@tailwind components;
@tailwind utilities;

body {
  @apply bg-claw-bg text-white font-sans;
}
```

**Step 5: 清空 App.tsx，写基础骨架**

```tsx
// src/App.tsx
import { BrowserRouter } from 'react-router-dom'

export default function App() {
  return (
    <BrowserRouter>
      <div className="flex h-screen bg-claw-bg text-white">
        <p className="m-auto text-claw-primary">Agent Platform Loading...</p>
      </div>
    </BrowserRouter>
  )
}
```

**Step 6: 启动验证**

```bash
npm run dev
```
预期：浏览器打开 http://localhost:5173，显示橙红色 "Agent Platform Loading..."

**Step 7: Commit**

```bash
git init
git add .
git commit -m "feat: init vite react project with tailwind + zustand"
```

---

## Task 2: 数据类型 & Zustand Store

**Files:**
- Create: `src/types/index.ts`
- Create: `src/store/agentStore.ts`

**Step 1: 定义类型**

```typescript
// src/types/index.ts
export type AgentStatus = 'connecting' | 'online' | 'working' | 'offline' | 'error'

export interface Agent {
  id: string
  name: string
  endpoint: string       // ws://ip:port
  token: string
  status: AgentStatus
  currentTask?: string
  progress?: number      // 0-100
  isDispatcher: boolean
  avatarSeed?: string    // DiceBear 种子
}

export interface Message {
  id: string
  agentId: string | 'user' | 'system'
  content: string
  timestamp: number
  type: 'text' | 'system'
  targetAgentId?: string  // @ 指定时填写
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
```

**Step 2: 创建 Zustand Store**

```typescript
// src/store/agentStore.ts
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { Agent, Message, Task } from '../types'

interface AgentStore {
  // 数据
  agents: Agent[]
  groupMessages: Message[]
  privateMessages: Record<string, Message[]>
  tasks: Task[]

  // UI 状态
  activeChat: 'group' | string  // 'group' 或 agentId
  dispatcherId: string | null

  // Agent 操作
  addAgent: (agent: Omit<Agent, 'status'>) => void
  removeAgent: (id: string) => void
  updateAgentStatus: (id: string, status: Agent['status'], extra?: Partial<Agent>) => void
  setDispatcher: (id: string) => void

  // 消息操作
  addGroupMessage: (msg: Message) => void
  addPrivateMessage: (agentId: string, msg: Message) => void
  updateStreamingMessage: (msgId: string, content: string, agentId?: string) => void

  // 任务操作
  addTask: (task: Task) => void
  updateTask: (id: string, updates: Partial<Task>) => void

  // UI 操作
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
          agents: [...s.agents, { ...agent, status: 'offline' }],
        })),

      removeAgent: (id) =>
        set((s) => ({ agents: s.agents.filter((a) => a.id !== id) })),

      updateAgentStatus: (id, status, extra = {}) =>
        set((s) => ({
          agents: s.agents.map((a) =>
            a.id === id ? { ...a, status, ...extra } : a
          ),
        })),

      setDispatcher: (id) => set({ dispatcherId: id }),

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

      addTask: (task) => set((s) => ({ tasks: [...s.tasks, task] })),

      updateTask: (id, updates) =>
        set((s) => ({
          tasks: s.tasks.map((t) => (t.id === id ? { ...t, ...updates } : t)),
        })),

      setActiveChat: (target) => set({ activeChat: target }),
    }),
    {
      name: 'agent-platform-storage',
      // 只持久化 agents 配置，不持久化消息
      partialize: (s) => ({
        agents: s.agents.map(({ ...a }) => ({ ...a, status: 'offline' as const })),
        dispatcherId: s.dispatcherId,
      }),
    }
  )
)
```

**Step 3: Commit**

```bash
git add src/types src/store
git commit -m "feat: add types and zustand store"
```

---

## Task 3: AgentConnectionManager（WS 管理器）

**Files:**
- Create: `src/lib/AgentConnectionManager.ts`

**Step 1: 实现 WS 管理器**

```typescript
// src/lib/AgentConnectionManager.ts
import { useAgentStore } from '../store/agentStore'
import type { Agent, Message, Task } from '../types'

const RECONNECT_BASE = 1000
const RECONNECT_MAX = 30000

class AgentConnectionManager {
  private sockets: Map<string, WebSocket> = new Map()
  private retryTimers: Map<string, ReturnType<typeof setTimeout>> = new Map()
  private retryCount: Map<string, number> = new Map()

  connect(agent: Agent) {
    if (this.sockets.has(agent.id)) {
      this.disconnect(agent.id)
    }
    this._openSocket(agent)
  }

  disconnect(id: string) {
    const ws = this.sockets.get(id)
    if (ws) {
      ws.onclose = null
      ws.close()
      this.sockets.delete(id)
    }
    const timer = this.retryTimers.get(id)
    if (timer) {
      clearTimeout(timer)
      this.retryTimers.delete(id)
    }
    this.retryCount.delete(id)
    useAgentStore.getState().updateAgentStatus(id, 'offline')
  }

  sendToAgent(agentId: string, content: string) {
    const ws = this.sockets.get(agentId)
    if (!ws || ws.readyState !== WebSocket.OPEN) return false
    ws.send(JSON.stringify({
      type: 'req',
      id: crypto.randomUUID(),
      method: 'chat.send',
      params: { text: content },
    }))
    return true
  }

  broadcast(content: string, targetAgentId?: string) {
    const { agents } = useAgentStore.getState()
    const targets = targetAgentId
      ? agents.filter((a) => a.id === targetAgentId)
      : agents.filter((a) => a.status === 'online' || a.status === 'working')
    targets.forEach((a) => this.sendToAgent(a.id, content))
  }

  private _openSocket(agent: Agent) {
    const store = useAgentStore.getState()
    store.updateAgentStatus(agent.id, 'connecting')

    let ws: WebSocket
    try {
      ws = new WebSocket(agent.endpoint)
    } catch {
      store.updateAgentStatus(agent.id, 'error')
      return
    }

    this.sockets.set(agent.id, ws)

    ws.onopen = () => {
      // 发送握手 connect 帧
      ws.send(JSON.stringify({
        type: 'req',
        id: crypto.randomUUID(),
        method: 'connect',
        params: {
          minProtocol: 3,
          maxProtocol: 3,
          client: { id: 'agent-platform-ui', version: '1.0.0', platform: 'web', mode: 'operator' },
          role: 'operator',
          scopes: ['operator.read', 'operator.write'],
          auth: { token: agent.token },
        },
      }))
      this.retryCount.set(agent.id, 0)
    }

    ws.onmessage = (e) => this._handleMessage(agent.id, e.data)

    ws.onerror = () => {
      store.updateAgentStatus(agent.id, 'error')
    }

    ws.onclose = () => {
      this.sockets.delete(agent.id)
      store.updateAgentStatus(agent.id, 'offline')
      this._scheduleReconnect(agent)
    }
  }

  private _handleMessage(agentId: string, raw: string) {
    const store = useAgentStore.getState()
    let frame: any
    try { frame = JSON.parse(raw) } catch { return }

    // 握手成功
    if (frame.type === 'res' && frame.ok && frame.payload?.type === 'hello-ok') {
      store.updateAgentStatus(agentId, 'online')
      return
    }

    // 事件处理
    if (frame.type === 'event') {
      const { event, payload } = frame

      // 收到聊天消息
      if (event === 'chat' || event === 'session.message') {
        const msg: Message = {
          id: frame.seq?.toString() ?? crypto.randomUUID(),
          agentId,
          content: payload?.text ?? payload?.content ?? '',
          timestamp: Date.now(),
          type: 'text',
        }
        store.addGroupMessage(msg)
        return
      }

      // Agent 流式回复
      if (event === 'agent') {
        const msgId = payload?.sessionId ?? agentId
        store.updateStreamingMessage(msgId, payload?.text ?? '')
        return
      }

      // 任务开始
      if (event === 'session.tool') {
        const task: Task = {
          id: payload?.toolUseId ?? crypto.randomUUID(),
          agentId,
          name: payload?.toolName ?? 'Unknown Task',
          status: 'running',
          startTime: Date.now(),
        }
        store.addTask(task)
        store.updateAgentStatus(agentId, 'working', { currentTask: task.name })
        return
      }

      // 任务状态变化
      if (event === 'sessions.changed') {
        const status = payload?.status
        if (status === 'ok') {
          store.updateAgentStatus(agentId, 'online', { currentTask: undefined, progress: undefined })
        }
        return
      }

      // presence 更新
      if (event === 'presence') {
        // 保持当前状态，presence 仅做在线确认
        return
      }

      // 关机
      if (event === 'shutdown') {
        store.updateAgentStatus(agentId, 'offline')
        return
      }
    }
  }

  private _scheduleReconnect(agent: Agent) {
    const count = this.retryCount.get(agent.id) ?? 0
    const delay = Math.min(RECONNECT_BASE * Math.pow(2, count), RECONNECT_MAX)
    this.retryCount.set(agent.id, count + 1)
    const timer = setTimeout(() => {
      const current = useAgentStore.getState().agents.find((a) => a.id === agent.id)
      if (current) this._openSocket(current)
    }, delay)
    this.retryTimers.set(agent.id, timer)
  }
}

export const agentManager = new AgentConnectionManager()
```

**Step 2: Commit**

```bash
git add src/lib
git commit -m "feat: add AgentConnectionManager with WS lifecycle + reconnect"
```

---

## Task 4: 布局骨架（Sidebar + Router）

**Files:**
- Create: `src/components/Sidebar.tsx`
- Create: `src/pages/ChatPage.tsx`
- Create: `src/pages/TasksPage.tsx`
- Create: `src/pages/ConnectPage.tsx`
- Create: `src/pages/SettingsPage.tsx`
- Modify: `src/App.tsx`

**Step 1: 创建侧边栏**

```tsx
// src/components/Sidebar.tsx
import { NavLink } from 'react-router-dom'
import { MessageSquare, CheckSquare, Plug, Settings } from 'lucide-react'
import { useAgentStore } from '../store/agentStore'

const NAV_ITEMS = [
  { to: '/chat', icon: MessageSquare, label: '对话' },
  { to: '/tasks', icon: CheckSquare, label: '任务' },
  { to: '/connect', icon: Plug, label: '接入' },
  { to: '/settings', icon: Settings, label: '配置' },
]

export default function Sidebar() {
  const agents = useAgentStore((s) => s.agents)
  const onlineCount = agents.filter((a) => a.status === 'online' || a.status === 'working').length

  return (
    <aside className="w-18 flex flex-col items-center py-4 bg-claw-surface border-r border-claw-border gap-1">
      {/* Logo */}
      <div className="mb-4 w-10 h-10 rounded-xl bg-claw-primary flex items-center justify-center text-white font-bold text-sm">
        🦞
      </div>

      {NAV_ITEMS.map(({ to, icon: Icon, label }) => (
        <NavLink
          key={to}
          to={to}
          className={({ isActive }) =>
            `flex flex-col items-center gap-1 w-14 py-2 rounded-lg text-xs transition-colors
            ${isActive
              ? 'bg-claw-primary/20 text-claw-primary'
              : 'text-claw-muted hover:text-white hover:bg-white/5'
            }`
          }
        >
          <Icon size={18} />
          <span>{label}</span>
        </NavLink>
      ))}

      {/* 在线数量 */}
      <div className="mt-auto text-claw-muted text-xs text-center">
        <div className="w-2 h-2 rounded-full bg-green-500 mx-auto mb-1" />
        {onlineCount}
      </div>
    </aside>
  )
}
```

**Step 2: 安装 lucide-react**

```bash
npm install lucide-react
```

**Step 3: 创建页面占位符**

```tsx
// src/pages/ChatPage.tsx
export default function ChatPage() {
  return <div className="flex-1 flex items-center justify-center text-claw-muted">对话模块</div>
}
```

同样创建 `TasksPage.tsx`、`ConnectPage.tsx`、`SettingsPage.tsx`，内容分别改为对应名称。

**Step 4: 更新 App.tsx**

```tsx
// src/App.tsx
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import Sidebar from './components/Sidebar'
import ChatPage from './pages/ChatPage'
import TasksPage from './pages/TasksPage'
import ConnectPage from './pages/ConnectPage'
import SettingsPage from './pages/SettingsPage'

export default function App() {
  return (
    <BrowserRouter>
      <div className="flex h-screen bg-claw-bg text-white overflow-hidden">
        <Sidebar />
        <main className="flex-1 overflow-hidden">
          <Routes>
            <Route path="/" element={<Navigate to="/chat" replace />} />
            <Route path="/chat/*" element={<ChatPage />} />
            <Route path="/tasks" element={<TasksPage />} />
            <Route path="/connect" element={<ConnectPage />} />
            <Route path="/settings" element={<SettingsPage />} />
          </Routes>
        </main>
      </div>
    </BrowserRouter>
  )
}
```

**Step 5: 验证**

```bash
npm run dev
```
预期：左侧出现侧边栏，点击各项可切换页面占位符。

**Step 6: Commit**

```bash
git add src/components src/pages src/App.tsx
git commit -m "feat: add sidebar layout and routing skeleton"
```

---

## Task 5: 接入模块（Connect Page）

**Files:**
- Modify: `src/pages/ConnectPage.tsx`

**Step 1: 实现接入表单 + 列表**

```tsx
// src/pages/ConnectPage.tsx
import { useState } from 'react'
import { useAgentStore } from '../store/agentStore'
import { agentManager } from '../lib/AgentConnectionManager'
import { Plug, Trash2, RefreshCw, CheckCircle, XCircle, Loader } from 'lucide-react'

const STATUS_ICON = {
  connecting: <Loader size={14} className="animate-spin text-yellow-400" />,
  online: <CheckCircle size={14} className="text-green-400" />,
  working: <CheckCircle size={14} className="text-claw-primary" />,
  offline: <XCircle size={14} className="text-claw-muted" />,
  error: <XCircle size={14} className="text-red-400" />,
}

export default function ConnectPage() {
  const { agents, addAgent, removeAgent } = useAgentStore()
  const [form, setForm] = useState({ name: '', endpoint: 'ws://192.168.1.x:18789', token: '' })
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<'ok' | 'fail' | null>(null)

  const handleTest = async () => {
    setTesting(true)
    setTestResult(null)
    try {
      await new Promise<void>((resolve, reject) => {
        const ws = new WebSocket(form.endpoint)
        const timer = setTimeout(() => { ws.close(); reject() }, 5000)
        ws.onopen = () => {
          clearTimeout(timer)
          ws.close()
          resolve()
        }
        ws.onerror = () => { clearTimeout(timer); reject() }
      })
      setTestResult('ok')
    } catch {
      setTestResult('fail')
    }
    setTesting(false)
  }

  const handleAdd = () => {
    if (!form.name || !form.endpoint) return
    const agent = {
      id: crypto.randomUUID(),
      name: form.name,
      endpoint: form.endpoint,
      token: form.token,
      isDispatcher: agents.length === 0,
      avatarSeed: form.name,
    }
    addAgent(agent)
    agentManager.connect({ ...agent, status: 'offline' })
    setForm({ name: '', endpoint: 'ws://192.168.1.x:18789', token: '' })
    setTestResult(null)
  }

  const handleRemove = (id: string) => {
    agentManager.disconnect(id)
    removeAgent(id)
  }

  const handleReconnect = (id: string) => {
    const agent = agents.find((a) => a.id === id)
    if (agent) agentManager.connect(agent)
  }

  return (
    <div className="h-full overflow-y-auto p-6 max-w-2xl mx-auto">
      <h1 className="text-xl font-bold mb-6 flex items-center gap-2">
        <Plug size={20} className="text-claw-primary" /> 接入 Agent
      </h1>

      {/* 添加表单 */}
      <div className="bg-claw-surface border border-claw-border rounded-xl p-4 mb-6 space-y-3">
        <h2 className="text-sm font-semibold text-claw-muted uppercase tracking-wide">新增 Agent</h2>
        <input
          className="w-full bg-claw-bg border border-claw-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-claw-primary"
          placeholder="Agent 名称（如 Claw-01）"
          value={form.name}
          onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
        />
        <input
          className="w-full bg-claw-bg border border-claw-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-claw-primary font-mono"
          placeholder="ws://192.168.x.x:18789"
          value={form.endpoint}
          onChange={(e) => setForm((f) => ({ ...f, endpoint: e.target.value }))}
        />
        <input
          className="w-full bg-claw-bg border border-claw-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-claw-primary"
          placeholder="Auth Token（可选）"
          type="password"
          value={form.token}
          onChange={(e) => setForm((f) => ({ ...f, token: e.target.value }))}
        />
        <div className="flex gap-2">
          <button
            onClick={handleTest}
            disabled={testing || !form.endpoint}
            className="flex items-center gap-1 px-3 py-2 text-sm bg-claw-bg border border-claw-border rounded-lg hover:border-claw-muted disabled:opacity-50"
          >
            {testing ? <Loader size={14} className="animate-spin" /> : '测试连接'}
          </button>
          {testResult === 'ok' && <span className="text-green-400 text-sm self-center">✓ 连接成功</span>}
          {testResult === 'fail' && <span className="text-red-400 text-sm self-center">✗ 连接失败</span>}
          <button
            onClick={handleAdd}
            disabled={!form.name || !form.endpoint}
            className="ml-auto px-4 py-2 text-sm bg-claw-primary hover:bg-claw-accent rounded-lg disabled:opacity-50 transition-colors"
          >
            + 接入
          </button>
        </div>
      </div>

      {/* 已接入列表 */}
      <h2 className="text-sm font-semibold text-claw-muted uppercase tracking-wide mb-3">
        已接入 ({agents.length})
      </h2>
      <div className="space-y-2">
        {agents.map((agent) => (
          <div key={agent.id} className="flex items-center gap-3 bg-claw-surface border border-claw-border rounded-xl px-4 py-3">
            <img
              src={`https://api.dicebear.com/7.x/pixel-art/svg?seed=${agent.avatarSeed ?? agent.name}`}
              className="w-8 h-8 rounded-lg"
              style={{ imageRendering: 'pixelated' }}
              alt={agent.name}
            />
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-medium text-sm">{agent.name}</span>
                {agent.isDispatcher && (
                  <span className="text-xs bg-claw-primary/20 text-claw-primary px-1.5 py-0.5 rounded">D</span>
                )}
              </div>
              <div className="text-xs text-claw-muted font-mono truncate">{agent.endpoint}</div>
            </div>
            <div className="flex items-center gap-1 text-xs">
              {STATUS_ICON[agent.status]}
              <span className="text-claw-muted">{agent.status}</span>
            </div>
            <button onClick={() => handleReconnect(agent.id)} className="p-1 hover:text-white text-claw-muted">
              <RefreshCw size={14} />
            </button>
            <button onClick={() => handleRemove(agent.id)} className="p-1 hover:text-red-400 text-claw-muted">
              <Trash2 size={14} />
            </button>
          </div>
        ))}
        {agents.length === 0 && (
          <p className="text-claw-muted text-sm text-center py-8">暂无接入的 Agent，在上方添加第一个</p>
        )}
      </div>
    </div>
  )
}
```

**Step 2: Commit**

```bash
git add src/pages/ConnectPage.tsx
git commit -m "feat: connect page with add/remove/reconnect agent"
```

---

## Task 6: 对话模块 - 群聊

**Files:**
- Create: `src/components/Chat/AgentList.tsx`
- Create: `src/components/Chat/MessageBubble.tsx`
- Create: `src/components/Chat/MessageInput.tsx`
- Create: `src/components/Chat/GroupChat.tsx`
- Modify: `src/pages/ChatPage.tsx`

**Step 1: Agent 列表侧边栏**

```tsx
// src/components/Chat/AgentList.tsx
import { useAgentStore } from '../../store/agentStore'

const STATUS_DOT: Record<string, string> = {
  online: 'bg-green-400',
  working: 'bg-claw-primary animate-pulse',
  connecting: 'bg-yellow-400 animate-pulse',
  offline: 'bg-gray-600',
  error: 'bg-red-400',
}

export default function AgentList() {
  const { agents, activeChat, setActiveChat } = useAgentStore()

  return (
    <div className="w-56 border-r border-claw-border flex flex-col">
      <div className="p-3 border-b border-claw-border">
        <button
          onClick={() => setActiveChat('group')}
          className={`w-full text-left px-3 py-2 rounded-lg text-sm font-medium transition-colors
            ${activeChat === 'group' ? 'bg-claw-primary/20 text-claw-primary' : 'hover:bg-white/5 text-claw-muted'}`}
        >
          🦞 群聊
        </button>
      </div>
      <div className="flex-1 overflow-y-auto p-2 space-y-1">
        {agents.map((agent) => (
          <button
            key={agent.id}
            onClick={() => setActiveChat(agent.id)}
            className={`w-full flex items-center gap-2 px-2 py-2 rounded-lg text-sm transition-colors
              ${activeChat === agent.id ? 'bg-claw-primary/20 text-white' : 'hover:bg-white/5 text-claw-muted'}`}
          >
            <div className="relative flex-shrink-0">
              <img
                src={`https://api.dicebear.com/7.x/pixel-art/svg?seed=${agent.avatarSeed ?? agent.name}`}
                className="w-7 h-7 rounded-md"
                style={{ imageRendering: 'pixelated' }}
                alt={agent.name}
              />
              <span className={`absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full border border-claw-surface ${STATUS_DOT[agent.status]}`} />
            </div>
            <span className="truncate">{agent.name}</span>
            {agent.isDispatcher && <span className="ml-auto text-claw-primary text-xs">D</span>}
          </button>
        ))}
      </div>
    </div>
  )
}
```

**Step 2: 消息气泡**

```tsx
// src/components/Chat/MessageBubble.tsx
import { useAgentStore } from '../../store/agentStore'
import type { Message } from '../../types'

export default function MessageBubble({ msg }: { msg: Message }) {
  const agents = useAgentStore((s) => s.agents)
  const isUser = msg.agentId === 'user'
  const isSystem = msg.agentId === 'system'
  const agent = agents.find((a) => a.id === msg.agentId)

  if (isSystem) {
    return (
      <div className="text-center text-xs text-claw-muted py-1">
        {msg.content}
      </div>
    )
  }

  return (
    <div className={`flex gap-2 ${isUser ? 'flex-row-reverse' : ''}`}>
      {!isUser && (
        <img
          src={`https://api.dicebear.com/7.x/pixel-art/svg?seed=${agent?.avatarSeed ?? msg.agentId}`}
          className="w-8 h-8 rounded-lg flex-shrink-0 mt-1"
          style={{ imageRendering: 'pixelated' }}
          alt={agent?.name ?? 'agent'}
        />
      )}
      <div className={`max-w-[70%] ${isUser ? 'items-end' : 'items-start'} flex flex-col gap-1`}>
        {!isUser && (
          <div className="flex items-center gap-1 text-xs text-claw-muted">
            <span>{agent?.name ?? msg.agentId}</span>
            {agent?.isDispatcher && <span className="text-claw-primary">[D]</span>}
          </div>
        )}
        <div className={`px-3 py-2 rounded-xl text-sm leading-relaxed
          ${isUser
            ? 'bg-claw-primary text-white rounded-tr-sm'
            : 'bg-claw-surface border border-claw-border text-white rounded-tl-sm'
          }`}
        >
          {msg.content}
          {msg.streaming && <span className="inline-block w-1 h-3 bg-claw-primary ml-1 animate-pulse" />}
        </div>
        <span className="text-xs text-claw-muted">
          {new Date(msg.timestamp).toLocaleTimeString()}
        </span>
      </div>
    </div>
  )
}
```

**Step 3: 消息输入框（支持 @）**

```tsx
// src/components/Chat/MessageInput.tsx
import { useState, useRef } from 'react'
import { useAgentStore } from '../../store/agentStore'
import { agentManager } from '../../lib/AgentConnectionManager'
import { Send } from 'lucide-react'
import type { Message } from '../../types'

export default function MessageInput({ mode }: { mode: 'group' | string }) {
  const [text, setText] = useState('')
  const [atSuggest, setAtSuggest] = useState<string[]>([])
  const agents = useAgentStore((s) => s.agents)
  const { addGroupMessage, addPrivateMessage } = useAgentStore()

  const handleChange = (v: string) => {
    setText(v)
    const match = v.match(/@(\w*)$/)
    if (match) {
      const q = match[1].toLowerCase()
      setAtSuggest(agents.filter((a) => a.name.toLowerCase().includes(q)).map((a) => a.name))
    } else {
      setAtSuggest([])
    }
  }

  const handleSend = () => {
    const content = text.trim()
    if (!content) return

    const userMsg: Message = {
      id: crypto.randomUUID(),
      agentId: 'user',
      content,
      timestamp: Date.now(),
      type: 'text',
    }

    if (mode === 'group') {
      addGroupMessage(userMsg)
      // 解析 @ 目标
      const atMatch = content.match(/@(\S+)/)
      const target = atMatch ? agents.find((a) => a.name === atMatch[1])?.id : undefined
      agentManager.broadcast(content, target)
    } else {
      addPrivateMessage(mode, userMsg)
      agentManager.sendToAgent(mode, content)
    }

    setText('')
    setAtSuggest([])
  }

  const insertAt = (name: string) => {
    setText((t) => t.replace(/@\w*$/, `@${name} `))
    setAtSuggest([])
  }

  return (
    <div className="relative p-3 border-t border-claw-border">
      {atSuggest.length > 0 && (
        <div className="absolute bottom-full left-3 mb-1 bg-claw-surface border border-claw-border rounded-lg overflow-hidden shadow-lg">
          {atSuggest.map((name) => (
            <button
              key={name}
              onClick={() => insertAt(name)}
              className="block w-full text-left px-4 py-2 text-sm hover:bg-white/10"
            >
              @{name}
            </button>
          ))}
        </div>
      )}
      <div className="flex gap-2">
        <input
          className="flex-1 bg-claw-bg border border-claw-border rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-claw-primary"
          placeholder={mode === 'group' ? '给所有 Agent 发消息，@ 指定某个...' : '发送私信...'}
          value={text}
          onChange={(e) => handleChange(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && handleSend()}
        />
        <button
          onClick={handleSend}
          disabled={!text.trim()}
          className="w-10 h-10 flex items-center justify-center bg-claw-primary hover:bg-claw-accent rounded-xl disabled:opacity-40 transition-colors"
        >
          <Send size={16} />
        </button>
      </div>
    </div>
  )
}
```

**Step 4: 群聊主体**

```tsx
// src/components/Chat/GroupChat.tsx
import { useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAgentStore } from '../../store/agentStore'
import MessageBubble from './MessageBubble'
import MessageInput from './MessageInput'
import { LayoutGrid } from 'lucide-react'

export default function GroupChat() {
  const messages = useAgentStore((s) => s.groupMessages)
  const bottomRef = useRef<HTMLDivElement>(null)
  const navigate = useNavigate()

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  return (
    <div className="flex flex-col h-full">
      {/* 顶部栏 */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-claw-border">
        <h2 className="font-semibold">🦞 群聊</h2>
        <button
          onClick={() => navigate('/chat/studio')}
          className="flex items-center gap-1.5 text-sm text-claw-muted hover:text-white px-3 py-1.5 rounded-lg hover:bg-white/5 transition-colors"
        >
          <LayoutGrid size={16} />
          工作室
        </button>
      </div>

      {/* 消息流 */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {messages.length === 0 && (
          <p className="text-claw-muted text-sm text-center mt-20">
            接入 Agent 后开始群聊，使用 @ 指定某个 Agent
          </p>
        )}
        {messages.map((msg) => <MessageBubble key={msg.id} msg={msg} />)}
        <div ref={bottomRef} />
      </div>

      <MessageInput mode="group" />
    </div>
  )
}
```

**Step 5: 更新 ChatPage**

```tsx
// src/pages/ChatPage.tsx
import { Routes, Route, Navigate } from 'react-router-dom'
import { useAgentStore } from '../store/agentStore'
import AgentList from '../components/Chat/AgentList'
import GroupChat from '../components/Chat/GroupChat'
import StudioPage from './StudioPage'

function PrivateChat() {
  const activeChat = useAgentStore((s) => s.activeChat)
  const agents = useAgentStore((s) => s.agents)
  const agent = agents.find((a) => a.id === activeChat)
  const messages = useAgentStore((s) => s.privateMessages[activeChat] ?? [])
  // 复用 GroupChat 结构，此处简化
  return (
    <div className="flex flex-col h-full">
      <div className="px-4 py-3 border-b border-claw-border font-semibold">
        💬 与 {agent?.name ?? activeChat} 私聊
      </div>
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {messages.map((msg) => (
          <div key={msg.id} className={`text-sm ${msg.agentId === 'user' ? 'text-right' : 'text-left'}`}>
            {msg.content}
          </div>
        ))}
      </div>
      {/* MessageInput with privateChat mode */}
    </div>
  )
}

export default function ChatPage() {
  const activeChat = useAgentStore((s) => s.activeChat)

  return (
    <div className="flex h-full">
      <AgentList />
      <div className="flex-1 overflow-hidden">
        <Routes>
          <Route path="studio" element={<StudioPage />} />
          <Route
            path="*"
            element={activeChat === 'group' ? <GroupChat /> : <PrivateChat />}
          />
        </Routes>
      </div>
    </div>
  )
}
```

**Step 6: Commit**

```bash
git add src/components/Chat src/pages/ChatPage.tsx
git commit -m "feat: group chat with agent list, message bubbles, @mention input"
```

---

## Task 7: 工作室面板（像素风）

**Files:**
- Create: `src/pages/StudioPage.tsx`

```tsx
// src/pages/StudioPage.tsx
import { useNavigate } from 'react-router-dom'
import { useAgentStore } from '../store/agentStore'
import { ArrowLeft } from 'lucide-react'

const STATUS_COLOR: Record<string, string> = {
  online: '#2FBF71',
  working: '#FF5A2D',
  connecting: '#FFB020',
  offline: '#555',
  error: '#E23D2D',
}

const STATUS_LABEL: Record<string, string> = {
  online: '在线空闲',
  working: '工作中',
  connecting: '连接中',
  offline: '离线',
  error: '错误',
}

export default function StudioPage() {
  const agents = useAgentStore((s) => s.agents)
  const navigate = useNavigate()

  return (
    <div className="h-full overflow-y-auto p-6 bg-claw-bg">
      {/* 顶部栏 */}
      <div className="flex items-center gap-3 mb-6">
        <button
          onClick={() => navigate('/chat')}
          className="flex items-center gap-1 text-sm text-claw-muted hover:text-white"
        >
          <ArrowLeft size={16} /> 返回群聊
        </button>
        <h1 className="font-pixel text-claw-primary text-sm">STUDIO</h1>
      </div>

      {/* 像素卡片网格 */}
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
        {agents.map((agent) => (
          <div
            key={agent.id}
            className="bg-claw-surface border-2 rounded-none p-3 flex flex-col items-center gap-2"
            style={{
              borderColor: STATUS_COLOR[agent.status] ?? '#2A2A2A',
              imageRendering: 'pixelated',
              boxShadow: `0 0 0 1px ${STATUS_COLOR[agent.status]}33`,
            }}
          >
            {/* 像素头像 */}
            <img
              src={`https://api.dicebear.com/7.x/pixel-art/svg?seed=${agent.avatarSeed ?? agent.name}&backgroundColor=1A1A1A`}
              className="w-16 h-16"
              style={{ imageRendering: 'pixelated' }}
              alt={agent.name}
            />

            {/* 名称 */}
            <span className="font-pixel text-white text-center leading-tight" style={{ fontSize: '7px' }}>
              {agent.name.toUpperCase()}
            </span>

            {/* 状态 */}
            <div className="flex items-center gap-1">
              <span
                className="w-2 h-2 rounded-none"
                style={{
                  backgroundColor: STATUS_COLOR[agent.status],
                  animation: agent.status === 'working' ? 'pulse 1s infinite' : 'none',
                }}
              />
              <span className="font-pixel text-center" style={{ fontSize: '6px', color: STATUS_COLOR[agent.status] }}>
                {STATUS_LABEL[agent.status]}
              </span>
            </div>

            {/* 任务进度条 */}
            {agent.status === 'working' && (
              <div className="w-full">
                {agent.currentTask && (
                  <p className="font-pixel text-claw-muted text-center mb-1 truncate" style={{ fontSize: '6px' }}>
                    {agent.currentTask}
                  </p>
                )}
                <div className="w-full h-2 bg-claw-bg border border-claw-border rounded-none">
                  <div
                    className="h-full bg-claw-primary transition-all"
                    style={{ width: `${agent.progress ?? 50}%` }}
                  />
                </div>
              </div>
            )}

            {/* 调度标识 */}
            {agent.isDispatcher && (
              <span className="font-pixel text-claw-primary" style={{ fontSize: '6px' }}>
                [DISPATCHER]
              </span>
            )}
          </div>
        ))}

        {agents.length === 0 && (
          <div className="col-span-full text-center py-20">
            <p className="font-pixel text-claw-muted" style={{ fontSize: '8px' }}>
              NO AGENTS CONNECTED
            </p>
            <p className="text-claw-muted text-sm mt-4">前往接入模块添加 Agent</p>
          </div>
        )}
      </div>
    </div>
  )
}
```

**Step 2: Commit**

```bash
git add src/pages/StudioPage.tsx
git commit -m "feat: pixel art studio panel with agent status cards"
```

---

## Task 8: 任务模块

**Files:**
- Modify: `src/pages/TasksPage.tsx`

```tsx
// src/pages/TasksPage.tsx
import { useState } from 'react'
import { useAgentStore } from '../store/agentStore'
import { CheckSquare } from 'lucide-react'

const STATUS_STYLE = {
  running: 'text-yellow-400 bg-yellow-400/10',
  done: 'text-green-400 bg-green-400/10',
  failed: 'text-red-400 bg-red-400/10',
  cancelled: 'text-claw-muted bg-claw-muted/10',
}

export default function TasksPage() {
  const { tasks, agents } = useAgentStore()
  const [filter, setFilter] = useState<string>('all')

  const filtered = filter === 'all' ? tasks : tasks.filter((t) => t.agentId === filter)
  const getAgentName = (id: string) => agents.find((a) => a.id === id)?.name ?? id

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-xl font-bold flex items-center gap-2">
          <CheckSquare size={20} className="text-claw-primary" /> 任务
        </h1>
        {/* Agent 筛选 */}
        <select
          className="bg-claw-surface border border-claw-border rounded-lg px-3 py-1.5 text-sm focus:outline-none"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        >
          <option value="all">全部 Agent</option>
          {agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
      </div>

      <div className="bg-claw-surface border border-claw-border rounded-xl overflow-hidden">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-claw-border text-claw-muted text-left">
              <th className="px-4 py-3 font-medium">任务</th>
              <th className="px-4 py-3 font-medium">Agent</th>
              <th className="px-4 py-3 font-medium">状态</th>
              <th className="px-4 py-3 font-medium">开始时间</th>
              <th className="px-4 py-3 font-medium">进度</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={5} className="text-center py-12 text-claw-muted">暂无任务记录</td>
              </tr>
            ) : (
              filtered.map((task) => (
                <tr key={task.id} className="border-b border-claw-border/50 hover:bg-white/5">
                  <td className="px-4 py-3 font-medium">{task.name}</td>
                  <td className="px-4 py-3 text-claw-muted">{getAgentName(task.agentId)}</td>
                  <td className="px-4 py-3">
                    <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${STATUS_STYLE[task.status]}`}>
                      {task.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-claw-muted text-xs">
                    {new Date(task.startTime).toLocaleString()}
                  </td>
                  <td className="px-4 py-3">
                    {task.progress != null ? (
                      <div className="flex items-center gap-2">
                        <div className="w-20 h-1.5 bg-claw-bg rounded-full overflow-hidden">
                          <div className="h-full bg-claw-primary rounded-full" style={{ width: `${task.progress}%` }} />
                        </div>
                        <span className="text-xs text-claw-muted">{task.progress}%</span>
                      </div>
                    ) : '—'}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}
```

**Step 2: Commit**

```bash
git add src/pages/TasksPage.tsx
git commit -m "feat: tasks page with filter and progress"
```

---

## Task 9: 配置模块 & 启动时自动重连

**Files:**
- Modify: `src/pages/SettingsPage.tsx`
- Modify: `src/main.tsx`

**Step 1: 配置页**

```tsx
// src/pages/SettingsPage.tsx
import { useAgentStore } from '../store/agentStore'
import { Settings } from 'lucide-react'

export default function SettingsPage() {
  const { agents, dispatcherId, setDispatcher } = useAgentStore()

  return (
    <div className="h-full overflow-y-auto p-6 max-w-lg mx-auto">
      <h1 className="text-xl font-bold mb-6 flex items-center gap-2">
        <Settings size={20} className="text-claw-primary" /> 配置
      </h1>

      <div className="space-y-4">
        {/* 调度 Agent */}
        <div className="bg-claw-surface border border-claw-border rounded-xl p-4">
          <label className="block text-sm font-medium mb-2">调度 Agent（Dispatcher）</label>
          <p className="text-xs text-claw-muted mb-3">负责协调任务、监督失败重启和日常对话</p>
          <select
            className="w-full bg-claw-bg border border-claw-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-claw-primary"
            value={dispatcherId ?? ''}
            onChange={(e) => setDispatcher(e.target.value)}
          >
            <option value="">未设置</option>
            {agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </div>

        {/* 关于 */}
        <div className="bg-claw-surface border border-claw-border rounded-xl p-4">
          <p className="text-sm font-medium mb-1">Agent 协作平台</p>
          <p className="text-xs text-claw-muted">基于 OpenClaw Gateway WebSocket 协议</p>
          <p className="text-xs text-claw-muted mt-1">默认端口：18789</p>
        </div>
      </div>
    </div>
  )
}
```

**Step 2: main.tsx 启动时自动重连**

```tsx
// src/main.tsx
import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.tsx'
import './index.css'
import { useAgentStore } from './store/agentStore'
import { agentManager } from './lib/AgentConnectionManager'

// 启动时从 localStorage 恢复连接
const { agents } = useAgentStore.getState()
agents.forEach((agent) => agentManager.connect(agent))

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)
```

**Step 3: Commit**

```bash
git add src/pages/SettingsPage.tsx src/main.tsx
git commit -m "feat: settings page + auto-reconnect on startup"
```

---

## Task 10: 收尾 & 构建

**Step 1: 修复 TypeScript 类型错误**

```bash
npx tsc --noEmit
```
逐一修复报错。

**Step 2: 生产构建**

```bash
npm run build
```
预期：`dist/` 目录生成，无构建错误。

**Step 3: 本地预览验证**

```bash
npm run preview
```
验证所有功能：
- [ ] 侧边栏导航切换正常
- [ ] 接入模块可添加/删除 Agent
- [ ] 测试连接按钮有响应
- [ ] 群聊可发送消息
- [ ] @ 触发 Agent 选择浮层
- [ ] 工作室面板显示像素卡片
- [ ] 任务列表渲染正常
- [ ] 配置页可设置调度 Agent
- [ ] 刷新后 Agent 配置保留

**Step 4: 最终 Commit**

```bash
git add .
git commit -m "feat: complete agent platform MVP - all modules done"
```

---

## 快速参考

**本地开发：** `npm run dev` → http://localhost:5173

**OpenClaw Gateway 默认：** `ws://localhost:18789`，Auth Token 在 `~/.openclaw/config.json` 里

**DiceBear 像素头像：** `https://api.dicebear.com/7.x/pixel-art/svg?seed=<name>`

**Press Start 2P 字体类：** `font-pixel`（已在 tailwind.config.js 配置）
