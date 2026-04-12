# Agent 调度协作系统 Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 实现前端中心调度系统，让 Dispatcher Agent 能感知所有 Worker 的能力、拆解任务并委派，所有过程在群聊中全链路可见，所有 Worker 完成后汇总。

**Architecture:** 前端作为唯一路由中枢，发消息前注入花名册+记忆 prompt，Dispatcher 回复后解析 @mention 自动路由给 Worker；Worker 全部完成后触发汇总转发给 Dispatcher；特殊气泡类型（dispatch/report）在群聊展示委派链路。

**Tech Stack:** React + TypeScript + Zustand；无后端，纯前端实现；WebSocket 连接由现有 AgentConnectionManager 管理。

---

### Task 1：扩展数据模型

**Files:**
- Modify: `src/types/index.ts`

**Step 1: 在 Agent 接口加 description 字段**

打开 `src/types/index.ts`，在 `themeColor` 字段后新增：

```typescript
  themeColor?: string  // 每个 Agent 的主题色
  description?: string // 能力描述，用于注入花名册 prompt
```

**Step 2: 扩展 Message 类型**

将 `type` 字段从：
```typescript
  type: 'text' | 'system'
```
改为：
```typescript
  type: 'text' | 'system' | 'dispatch' | 'report'
```

在 `taskId?` 字段后新增：
```typescript
  dispatchMeta?: {
    fromAgentId: string   // 委派方 agentId
    toAgentId: string     // 被委派方 agentId
    instruction: string   // 指令摘要（前 80 字）
    depth?: number        // 调度链深度
  }
```

**Step 3: 验证 TypeScript 无报错**

```bash
cd agent-platform && npx tsc --noEmit
```
Expected: 无输出（0 错误）

**Step 4: Commit**

```bash
git add src/types/index.ts
git commit -m "feat(types): add Agent.description and Message dispatch/report types"
```

---

### Task 2：新增 dispatcherStore

**Files:**
- Create: `src/store/dispatcherStore.ts`

**Step 1: 创建文件，写完整内容**

```typescript
import { create } from 'zustand'

export interface PendingWorker {
  agentId: string
  agentName: string
  instruction: string
  reply: string | null   // null = 未完成
  timerHandle: ReturnType<typeof setTimeout> | null
}

interface DispatcherStore {
  pendingWorkers: PendingWorker[]
  dispatchDepth: number          // 当前调度链深度，防循环
  originalUserMessage: string    // 本轮用户原始消息（用于注入 Worker 上下文）
  dispatcherAgentId: string | null // 本轮调度的 Dispatcher agentId

  startDispatch: (
    workers: Omit<PendingWorker, 'reply' | 'timerHandle'>[],
    userMessage: string,
    dispatcherAgentId: string,
    depth?: number
  ) => void
  completeWorker: (agentId: string, reply: string) => boolean // 返回：是否全部完成
  clearDispatch: () => void
  isDispatching: () => boolean
  getPendingWorkers: () => PendingWorker[]
}

export const useDispatcherStore = create<DispatcherStore>((set, get) => ({
  pendingWorkers: [],
  dispatchDepth: 0,
  originalUserMessage: '',
  dispatcherAgentId: null,

  startDispatch: (workers, userMessage, dispatcherAgentId, depth = 0) => {
    // 清理上一轮残留 timer
    get().pendingWorkers.forEach(w => { if (w.timerHandle) clearTimeout(w.timerHandle) })
    set({
      pendingWorkers: workers.map(w => ({ ...w, reply: null, timerHandle: null })),
      originalUserMessage: userMessage,
      dispatcherAgentId,
      dispatchDepth: depth,
    })
  },

  completeWorker: (agentId, reply) => {
    const workers = get().pendingWorkers.map(w =>
      w.agentId === agentId ? { ...w, reply, timerHandle: null } : w
    )
    set({ pendingWorkers: workers })
    // 全部完成 = 没有 reply 为 null 的
    return workers.length > 0 && workers.every(w => w.reply !== null)
  },

  clearDispatch: () => {
    get().pendingWorkers.forEach(w => { if (w.timerHandle) clearTimeout(w.timerHandle) })
    set({ pendingWorkers: [], originalUserMessage: '', dispatcherAgentId: null, dispatchDepth: 0 })
  },

  isDispatching: () => {
    const ws = get().pendingWorkers
    return ws.length > 0 && ws.some(w => w.reply === null)
  },

  getPendingWorkers: () => get().pendingWorkers,
}))
```

**Step 2: 验证 TypeScript 无报错**

```bash
npx tsc --noEmit
```

**Step 3: Commit**

```bash
git add src/store/dispatcherStore.ts
git commit -m "feat(store): add dispatcherStore for pending worker tracking"
```

---

### Task 3：新增 dispatcherProtocol.ts

**Files:**
- Create: `src/lib/dispatcherProtocol.ts`

**Step 1: 创建文件，写完整内容**

```typescript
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
3. 可同时委派多个：@小灵 [指令A]  @Claw-03 [指令B]
4. 收到所有 Worker 汇报后，综合结果给用户最终回复
5. 无需委派时，直接回复用户即可

群聊最近记录：
${history}

[用户消息]
${userContent}`
}

/** 构建发给 Worker 的任务消息 */
export function buildWorkerMessage(
  instruction: string,
  dispatcher: Agent,
  allAgents: Agent[],
  originalUserMessage: string,
): string {
  const roster = formatAgentRoster(allAgents, dispatcher.id)

  return `[来自调度 Agent「${dispatcher.name}」的任务]
原始用户需求：${originalUserMessage}
你的子任务：${instruction}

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
```

**Step 2: 验证 TypeScript 无报错**

```bash
npx tsc --noEmit
```

**Step 3: Commit**

```bash
git add src/lib/dispatcherProtocol.ts
git commit -m "feat(lib): add dispatcherProtocol - prompt builder and @mention parser"
```

---

### Task 4：MessageInput 发消息时注入 Dispatcher 上下文

**Files:**
- Modify: `src/components/Chat/MessageInput.tsx`

**Step 1: 在文件顶部增加 import**

在现有 import 后添加：
```typescript
import { useDispatcherStore } from '../../store/dispatcherStore'
import { buildDispatcherMessage } from '../../lib/dispatcherProtocol'
```

**Step 2: 在组件内获取 dispatcher 和 dispatcherStore**

在 `const agents = ...` 那行附近添加：
```typescript
const dispatcherStore = useDispatcherStore()
const dispatcher = agents.find(a => a.isDispatcher)
```

**Step 3: 修改 handleSend 中群聊发送逻辑**

找到 `if (mode === 'group')` 块，将：
```typescript
agentManager.broadcast(content, target, msgId)
```
替换为：
```typescript
// 有 Dispatcher 且无 @mention 指定目标时，走调度模式
if (dispatcher && (dispatcher.status === 'online' || dispatcher.status === 'working') && !target) {
  const groupMessages = useAgentStore.getState().groupMessages
  const injected = buildDispatcherMessage(content, dispatcher, agents, groupMessages)
  agentManager.broadcast(injected, dispatcher.id, msgId)
} else {
  agentManager.broadcast(content, target, msgId)
}
```

**Step 4: 验证 TypeScript 无报错**

```bash
npx tsc --noEmit
```

**Step 5: Commit**

```bash
git add src/components/Chat/MessageInput.tsx
git commit -m "feat(chat): inject dispatcher context when sending group messages"
```

---

### Task 5：AgentConnectionManager 拦截 @mention 并路由

**Files:**
- Modify: `src/lib/AgentConnectionManager.ts`

**Step 1: 在文件顶部增加 import**

```typescript
import { useDispatcherStore } from '../store/dispatcherStore'
import { extractMentions, buildWorkerMessage, buildSummaryMessage } from './dispatcherProtocol'
```

**Step 2: 新增 _handleDispatchRouting 私有方法**

在 `_scheduleReconnect` 方法之前添加：

```typescript
/**
 * Dispatcher 回复结束后，检查是否含 @mention 并路由给 Worker
 * agentId: 刚完成回复的 agent（可能是 Dispatcher 也可能是 Worker）
 * content: 完整回复内容
 */
private _handleDispatchRouting(agentId: string, content: string) {
  const store = useAgentStore.getState()
  const dStore = useDispatcherStore.getState()
  const agents = store.agents
  const dispatcher = agents.find(a => a.isDispatcher)

  // ── 情况1：这是 Dispatcher 的回复，检查是否有 @mention ──
  if (dispatcher && agentId === dispatcher.id) {
    const depth = dStore.dispatchDepth
    const mentions = extractMentions(content, agents, depth)

    if (mentions.length > 0) {
      const originalMsg = dStore.originalUserMessage || ''

      // 注册所有 pendingWorkers
      dStore.startDispatch(
        mentions.map(m => ({ agentId: m.agent.id, agentName: m.agent.name, instruction: m.instruction })),
        originalMsg,
        dispatcher.id,
        depth,
      )

      // 对每个 Worker：插入 dispatch 气泡 + 发消息
      mentions.forEach(({ agent, instruction }) => {
        // 插入调度气泡
        store.addGroupMessage({
          id: crypto.randomUUID(),
          agentId: 'system',
          content: `${dispatcher.name} 委派 → ${agent.name}：${instruction.slice(0, 80)}`,
          timestamp: Date.now(),
          type: 'dispatch',
          dispatchMeta: {
            fromAgentId: dispatcher.id,
            toAgentId: agent.id,
            instruction: instruction.slice(0, 80),
            depth,
          },
        })

        // 构建 Worker 消息并发送
        const workerMsg = buildWorkerMessage(instruction, dispatcher, agents, originalMsg)
        const conn = this.conns.get(agent.id)
        if (conn) {
          conn.lastUserMessage = instruction
          conn.pendingPrivateAgentId = null
          this._sendChatMessage(conn, workerMsg)
        }

        // 30s 超时
        const timer = setTimeout(() => {
          const allDone = dStore.completeWorker(agent.id, `（${agent.name} 未在 30 秒内响应，任务超时）`)
          store.addGroupMessage({
            id: crypto.randomUUID(),
            agentId: 'system',
            content: `${agent.name} 响应超时`,
            timestamp: Date.now(),
            type: 'system',
          })
          if (allDone) this._triggerSummary()
        }, 30000)

        // 把 timer 存到 pendingWorker
        const workers = useDispatcherStore.getState().pendingWorkers
        const pw = workers.find(w => w.agentId === agent.id)
        if (pw) pw.timerHandle = timer
      })
      return
    }
  }

  // ── 情况2：这是 Worker 的回复，检查是否是 pendingWorker ──
  if (dStore.isDispatching()) {
    const pw = dStore.pendingWorkers.find(w => w.agentId === agentId && w.reply === null)
    if (pw) {
      // 清除超时 timer
      if (pw.timerHandle) clearTimeout(pw.timerHandle)

      // 插入汇报气泡
      const dispatcher = agents.find(a => a.isDispatcher)
      const workerAgent = agents.find(a => a.id === agentId)
      if (dispatcher && workerAgent) {
        store.addGroupMessage({
          id: crypto.randomUUID(),
          agentId: 'system',
          content: `${workerAgent.name} 汇报 → ${dispatcher.name}：任务已完成`,
          timestamp: Date.now(),
          type: 'report',
          dispatchMeta: {
            fromAgentId: agentId,
            toAgentId: dispatcher.id,
            instruction: pw.instruction.slice(0, 80),
          },
        })
      }

      // Worker 回复中是否还有 @mention（链式，depth+1）
      const nextDepth = dStore.dispatchDepth + 1
      const mentions = extractMentions(content, agents, nextDepth)
      if (mentions.length > 0) {
        // 临时把 depth 提升，走链式路由
        useDispatcherStore.setState({ dispatchDepth: nextDepth })
        this._handleDispatchRouting(agentId, content)
      }

      // 标记完成
      const allDone = dStore.completeWorker(agentId, content)
      if (allDone) this._triggerSummary()
    }
  }
}

/** 所有 Worker 完成后，构建汇总消息发给 Dispatcher */
private _triggerSummary() {
  const dStore = useDispatcherStore.getState()
  const store = useAgentStore.getState()
  const agents = store.agents
  const dispatcher = agents.find(a => a.isDispatcher)
  if (!dispatcher) return

  const workers = dStore.pendingWorkers.map(w => ({
    agentName: w.agentName,
    instruction: w.instruction,
    reply: w.reply ?? '',
  }))

  const summaryMsg = buildSummaryMessage(workers)
  const conn = this.conns.get(dispatcher.id)
  if (conn) {
    conn.lastUserMessage = '请综合所有 Worker 结果'
    conn.pendingPrivateAgentId = null
    this._sendChatMessage(conn, summaryMsg)
  }

  dStore.clearDispatch()
}
```

**Step 3: 在 finalizeStreamingMessage 触发点调用路由**

找到 `_handleEvent` 方法中处理 `chat` 事件的 `final` 分支：

```typescript
if (state === 'final' || state === 'aborted' || state === 'error') {
  if (conn.streamingId) { finalizeStreaming(conn.streamingId); conn.streamingId = null; conn.streamingContent = '' }
```

在 `conn.streamingContent = ''` 后，`store.finalizeAllStreaming()` 之前，插入：

```typescript
      // 调度路由：检测 @mention 并路由
      if (state === 'final' && conn.streamingContent) {
        this._handleDispatchRouting(agentId, conn.streamingContent)
      }
      conn.streamingContent = ''
```

同样在 `stream === 'lifecycle'` 的 `phase === 'end'` 分支，`finalizeStreaming` 后插入同样逻辑：

```typescript
      if (conn.streamingContent) {
        this._handleDispatchRouting(agentId, conn.streamingContent)
      }
```

**Step 4: 验证 TypeScript 无报错**

```bash
npx tsc --noEmit
```

**Step 5: Commit**

```bash
git add src/lib/AgentConnectionManager.ts
git commit -m "feat(manager): intercept @mention and route to workers after dispatch"
```

---

### Task 6：MessageBubble 渲染 dispatch/report 气泡

**Files:**
- Modify: `src/components/Chat/MessageBubble.tsx`

**Step 1: 在 `isSystem` 判断块之后，`isUser` 判断之前，插入新的气泡渲染**

找到：
```typescript
  if (isSystem) {
    return (
      <div style={{ textAlign: 'center', ...}}>
```

在这个 return 之前添加 dispatch/report 气泡的判断：

```typescript
  const isDispatch = msg.type === 'dispatch'
  const isReport = msg.type === 'report'

  if (isDispatch || isReport) {
    const meta = msg.dispatchMeta
    const fromAgent = agents.find(a => a.id === meta?.fromAgentId)
    const toAgent = agents.find(a => a.id === meta?.toAgentId)
    const fromName = fromAgent?.name ?? meta?.fromAgentId ?? '?'
    const toName = toAgent?.name ?? meta?.toAgentId ?? '?'
    const accentColor = isDispatch ? '#6366F1' : '#10B981'
    const bgColor = isDispatch ? 'rgba(99,102,241,0.05)' : 'rgba(16,185,129,0.05)'
    const icon = isDispatch ? '🔀' : '📬'
    const label = isDispatch ? '委派' : '汇报'

    return (
      <div style={{
        margin: '6px 0',
        borderLeft: `4px solid ${accentColor}`,
        backgroundColor: bgColor,
        borderRadius: '0 10px 10px 0',
        padding: '8px 14px',
        display: 'flex',
        flexDirection: 'column',
        gap: '3px',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <span style={{ fontSize: '13px' }}>{icon}</span>
          <span style={{ fontSize: '12px', fontWeight: 600, color: accentColor }}>
            {fromName} {label} → {toName}
          </span>
          <span style={{ fontSize: '11px', color: '#CCCCCC', marginLeft: 'auto' }}>
            {new Date(msg.timestamp).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}
          </span>
        </div>
        {meta?.instruction && (
          <div style={{
            fontSize: '12px', color: '#888',
            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          }}>
            {meta.instruction}
          </div>
        )}
      </div>
    )
  }
```

**Step 2: 验证 TypeScript 无报错**

```bash
npx tsc --noEmit
```

**Step 3: Commit**

```bash
git add src/components/Chat/MessageBubble.tsx
git commit -m "feat(bubble): add dispatch/report bubble styles for agent coordination"
```

---

### Task 7：GroupChat 顶栏加 Worker 等待状态指示

**Files:**
- Modify: `src/components/Chat/GroupChat.tsx`

**Step 1: 增加 import**

```typescript
import { useDispatcherStore } from '../../store/dispatcherStore'
```

**Step 2: 在组件内获取调度状态**

在 `const messages = ...` 后添加：
```typescript
const pendingWorkers = useDispatcherStore(s => s.pendingWorkers)
const isDispatching = useDispatcherStore(s => s.isDispatching())
```

**Step 3: 在 Header 的 `<span>所有 Agent 都在这里</span>` 之后插入状态指示**

```typescript
        {isDispatching && (
          <div style={{
            marginLeft: 'auto', display: 'flex', alignItems: 'center',
            gap: '6px', fontSize: '11px', color: '#888',
          }}>
            <span style={{ color: '#FFB020' }}>等待回复中：</span>
            {pendingWorkers.map(w => (
              <span key={w.agentId} style={{
                display: 'flex', alignItems: 'center', gap: '3px',
                padding: '2px 8px', borderRadius: '99px',
                backgroundColor: w.reply !== null ? 'rgba(16,185,129,0.1)' : 'rgba(255,176,32,0.1)',
                color: w.reply !== null ? '#10B981' : '#FFB020',
                fontSize: '11px',
              }}>
                {w.agentName}
                {w.reply !== null ? ' ✅' : ' ⏳'}
              </span>
            ))}
          </div>
        )}
```

**Step 4: 验证 TypeScript 无报错**

```bash
npx tsc --noEmit
```

**Step 5: Commit**

```bash
git add src/components/Chat/GroupChat.tsx
git commit -m "feat(group-chat): add worker pending status indicator in header"
```

---

### Task 8：ConnectPage 接入表单加「能力描述」输入框

**Files:**
- Modify: `src/pages/ConnectPage.tsx`

**Step 1: 在 form state 加 description 字段**

找到：
```typescript
const [form, setForm] = useState({ name: '', endpoint: 'ws://192.168.1.x:18789', token: '' })
```
改为：
```typescript
const [form, setForm] = useState({ name: '', endpoint: 'ws://192.168.1.x:18789', token: '', description: '' })
```

**Step 2: 在 Token 输入框之后加描述输入框**

找到 token 的 `<input>` 之后，`<div style={{ display: 'flex', alignItems: 'center', gap: '10px' ...` 之前插入：

```typescript
            <input
              style={inputStyle}
              placeholder="能力描述（可选）：擅长 Python 代码生成、数据处理..."
              value={form.description}
              onChange={(e) => setForm(f => ({ ...f, description: e.target.value }))}
              onFocus={(e) => { e.target.style.borderColor = '#FF5A2D'; e.target.style.backgroundColor = '#FFFFFF' }}
              onBlur={(e) => { e.target.style.borderColor = '#E8E8E8'; e.target.style.backgroundColor = '#FAFAFA' }}
            />
```

**Step 3: handleAdd 中把 description 传给 agent**

找到 `handleAdd` 里的 agent 对象，加上：
```typescript
      description: form.description,
```

并在 `setForm` 重置时加上 `description: ''`：
```typescript
setForm({ name: '', endpoint: 'ws://192.168.1.x:18789', token: '', description: '' })
```

**Step 4: 为本地预设 Agent（灵光、小灵）内置默认描述**

在 `handleConnectLocal` 的 agent 对象里加：
```typescript
      description: '通用型调度 Agent，负责任务分析、拆解与协调，擅长综合各方结果输出最终答案',
```

在 `handleConnectXiling` 的 agent 对象里加：
```typescript
      description: '代码生成与调试专家，擅长 Python、TypeScript，熟悉爬虫、数据处理、脚本自动化',
```

**Step 5: 验证 TypeScript 无报错**

```bash
npx tsc --noEmit
```

**Step 6: Commit**

```bash
git add src/pages/ConnectPage.tsx
git commit -m "feat(connect): add description field for agent capability registration"
```

---

### Task 9：dispatcherStore 在 MessageInput 中保存原始用户消息

**Files:**
- Modify: `src/components/Chat/MessageInput.tsx`

**Step 1: 在 handleSend 的调度分支，发消息前先记录 originalUserMessage**

找到：
```typescript
  const injected = buildDispatcherMessage(content, dispatcher, agents, groupMessages)
  agentManager.broadcast(injected, dispatcher.id, msgId)
```

在 `broadcast` 之前插入：
```typescript
  // 记录本轮用户原始消息，供后续 Worker 上下文注入使用
  useDispatcherStore.getState().startDispatch([], content, dispatcher.id)
```

注意：这里用空 workers 先占位，实际 workers 在 AgentConnectionManager 里拿到 @mention 后填入。

**Step 2: 验证 TypeScript 无报错**

```bash
npx tsc --noEmit
```

**Step 3: Commit**

```bash
git add src/components/Chat/MessageInput.tsx
git commit -m "feat(input): save original user message to dispatcherStore before dispatch"
```

---

### Task 10：端到端冒烟测试

**Step 1: 构建验证**

```bash
cd agent-platform && npm run build
```
Expected: 构建成功，无 TS/lint 错误

**Step 2: 本地启动**

```bash
npm run dev
```

**Step 3: 手动验证 checklist**

- [ ] 接入「灵光」（Dispatcher）和「小灵」（Worker）
- [ ] 灵光连接成功后，ConnectPage 显示两者状态
- [ ] 群聊发一条消息，顶栏无等待状态（Dispatcher 无需委派时）
- [ ] 发一条需要委派的消息，群聊中出现蓝紫色「🔀 委派」气泡
- [ ] 小灵回复后，出现绿色「📬 汇报」气泡
- [ ] Dispatcher 收到汇总后输出最终回复
- [ ] 群聊顶栏等待指示：小灵工作中显示 ⏳，完成显示 ✅

**Step 4: Commit**

```bash
git add .
git commit -m "feat: complete dispatcher collaboration system - prompt injection + @mention routing"
```
