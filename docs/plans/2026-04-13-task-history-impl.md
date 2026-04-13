# Task History Detail Modal Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 点击任务行弹出详情 Modal，展示对话上下文、执行步骤、原始 WS 日志三个 Tab。

**Architecture:** 在现有 `Task` 类型上追加 `rawLogs?: RawLogEntry[]`（内存only，不持久化）；在 `AgentConnectionManager._handleEvent` 顶部埋点录入；新建 `TaskDetailModal` 组件，`TasksPage` 添加点击状态管理。

**Tech Stack:** React, Zustand, TypeScript, lucide-react（已有）

---

### Task 1: 新增 `RawLogEntry` 类型 + Task 加 rawLogs 字段

**Files:**
- Modify: `agent-platform/src/types/index.ts`

**Step 1: 在文件末尾追加 RawLogEntry 接口**

在 `types/index.ts` 末尾添加：

```typescript
export interface RawLogEntry {
  timestamp: number
  eventType: string   // e.g. "agent", "session.tool", "chat"
  raw: string         // JSON.stringify(payload)
}
```

**Step 2: 在 Task 接口中添加 rawLogs 字段**

在 `Task` 接口的 `endTime?` 字段后面添加：

```typescript
  rawLogs?: RawLogEntry[]   // 内存 only，不持久化
```

**Step 3: 确认 TypeScript 无报错**

```bash
cd agent-platform && npx tsc --noEmit
```

**Step 4: Commit**

```bash
git add agent-platform/src/types/index.ts
git commit -m "feat(types): add RawLogEntry and rawLogs field to Task"
```

---

### Task 2: Store 新增 addTaskRawLog action

**Files:**
- Modify: `agent-platform/src/store/agentStore.ts`

**Step 1: 在 AgentStore interface 中声明 action**

在 `finalizeTaskSteps` 后面添加：

```typescript
  addTaskRawLog: (taskId: string, log: import('../types').RawLogEntry) => void
```

**Step 2: 在 create 的实现中添加 action**

在 `finalizeTaskSteps` 实现后面添加：

```typescript
      addTaskRawLog: (taskId, log) =>
        set((s) => ({
          tasks: s.tasks.map((t) =>
            t.id === taskId ? { ...t, rawLogs: [...(t.rawLogs ?? []), log] } : t
          ),
        })),
```

**Step 3: 确认 TypeScript 无报错**

```bash
npx tsc --noEmit
```

**Step 4: Commit**

```bash
git add agent-platform/src/store/agentStore.ts
git commit -m "feat(store): add addTaskRawLog action"
```

---

### Task 3: AgentConnectionManager 埋点录入原始日志

**Files:**
- Modify: `agent-platform/src/lib/AgentConnectionManager.ts`

**Step 1: 在 `_handleEvent` 方法顶部、第一个 if 之前插入埋点**

找到 `_handleEvent` 方法体开头（`const store = useAgentStore.getState()` 之后），插入：

```typescript
    // ─── 原始日志录入 ──────────────────────────────────────────
    if (conn.currentTaskId) {
      store.addTaskRawLog(conn.currentTaskId, {
        timestamp: Date.now(),
        eventType: event,
        raw: JSON.stringify(pl).slice(0, 2000),  // 截断超长 payload
      })
    }
    // ───────────────────────────────────────────────────────────
```

注意：插入位置在 `const agentId = conn.agentId` 之后，`const privateAgentId = conn.pendingPrivateAgentId` 之后，在第一个 `if (event === 'chat')` 之前。

**Step 2: 确认 TypeScript 无报错**

```bash
npx tsc --noEmit
```

**Step 3: Commit**

```bash
git add agent-platform/src/lib/AgentConnectionManager.ts
git commit -m "feat(ws): record raw WS events to task rawLogs"
```

---

### Task 4: 新建 TaskDetailModal 组件

**Files:**
- Create: `agent-platform/src/components/Tasks/TaskDetailModal.tsx`

**Step 1: 创建组件文件**

```tsx
import { useState, useEffect, useRef } from 'react'
import { X } from 'lucide-react'
import { useAgentStore } from '../../store/agentStore'
import type { Task } from '../../types'

interface Props {
  task: Task
  onClose: () => void
}

const STATUS_STYLE: Record<string, { color: string; label: string }> = {
  pending:   { color: '#AAAAAA', label: '等待中' },
  running:   { color: '#FF8C00', label: '运行中' },
  done:      { color: '#2FBF71', label: '已完成' },
  failed:    { color: '#E23D2D', label: '失败' },
  cancelled: { color: '#AAAAAA', label: '已取消' },
}

function formatTs(ts: number): string {
  const d = new Date(ts)
  return [d.getHours(), d.getMinutes(), d.getSeconds()]
    .map(n => String(n).padStart(2, '0'))
    .join(':') + '.' + String(d.getMilliseconds()).padStart(3, '0')
}

function formatDuration(ms: number): string {
  return ms < 60000
    ? `${Math.floor(ms / 1000)}s`
    : `${Math.floor(ms / 60000)}m ${Math.floor((ms % 60000) / 1000)}s`
}

export default function TaskDetailModal({ task, onClose }: Props) {
  const [activeTab, setActiveTab] = useState<'chat' | 'steps' | 'logs'>('chat')
  const { groupMessages, privateMessages, agents } = useAgentStore()
  const logRef = useRef<HTMLDivElement>(null)

  const allMessages = [...groupMessages, ...Object.values(privateMessages).flat()]
  const taskMessages = allMessages
    .filter(m => m.taskId === task.id)
    .sort((a, b) => a.timestamp - b.timestamp)

  const agentName = agents.find(a => a.id === task.agentId)?.name ?? task.agentId
  const duration = (task.endTime ?? Date.now()) - task.startTime
  const statusStyle = STATUS_STYLE[task.status] ?? { color: '#AAAAAA', label: task.status }

  useEffect(() => {
    if (activeTab === 'logs' && logRef.current) {
      logRef.current.scrollTop = logRef.current.scrollHeight
    }
  }, [activeTab, task.rawLogs?.length])

  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [onClose])

  const TABS = [
    { key: 'chat' as const, label: '对话' },
    { key: 'steps' as const, label: '步骤' },
    { key: 'logs' as const, label: '日志' },
  ]

  return (
    <div
      style={{
        position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.5)',
        display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000,
      }}
      onClick={onClose}
    >
      <div
        style={{
          backgroundColor: '#FFFFFF', borderRadius: '16px',
          width: '860px', maxWidth: '90vw', maxHeight: '80vh',
          display: 'flex', flexDirection: 'column',
          boxShadow: '0 24px 64px rgba(0,0,0,0.2)',
        }}
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div style={{ padding: '20px 24px', borderBottom: '1px solid #F0F0F0', flexShrink: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
              <span style={{ fontSize: '15px', fontWeight: 700, color: '#1A1A1A', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {task.title ?? task.name ?? task.id}
              </span>
              <span style={{
                padding: '2px 8px', borderRadius: '99px', fontSize: '11px', fontWeight: 500, flexShrink: 0,
                color: statusStyle.color, backgroundColor: `${statusStyle.color}18`,
              }}>
                {statusStyle.label}
              </span>
            </div>
            <button
              onClick={onClose}
              style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#AAAAAA', padding: '4px', flexShrink: 0 }}
            >
              <X size={18} />
            </button>
          </div>
          <div style={{ fontSize: '12px', color: '#AAAAAA', display: 'flex', gap: '16px', flexWrap: 'wrap' }}>
            <span>Agent: {agentName}</span>
            <span>开始: {new Date(task.startTime).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })}</span>
            <span>耗时: {formatDuration(duration)}</span>
            {task.steps?.length > 0 && <span>步骤: {task.steps.length}</span>}
            {task.rawLogs?.length ? <span>日志: {task.rawLogs.length} 条</span> : null}
          </div>
        </div>

        {/* Tabs */}
        <div style={{ display: 'flex', borderBottom: '1px solid #F0F0F0', padding: '0 24px', flexShrink: 0 }}>
          {TABS.map(({ key, label }) => (
            <button
              key={key}
              onClick={() => setActiveTab(key)}
              style={{
                padding: '12px 16px', border: 'none', background: 'none', cursor: 'pointer',
                fontSize: '13px', fontWeight: activeTab === key ? 600 : 400,
                color: activeTab === key ? '#FF5A2D' : '#888',
                borderBottom: activeTab === key ? '2px solid #FF5A2D' : '2px solid transparent',
                marginBottom: '-1px', transition: 'color 0.15s',
              }}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Content */}
        <div style={{ flex: 1, overflow: 'hidden' }}>
          {/* ── 对话 Tab ── */}
          {activeTab === 'chat' && (
            <div style={{ height: '100%', overflowY: 'auto', padding: '16px 24px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {taskMessages.length === 0 ? (
                <div style={{ textAlign: 'center', color: '#CCCCCC', padding: '48px' }}>暂无对话记录</div>
              ) : taskMessages.map(msg => {
                const isUser = msg.agentId === 'user'
                const senderName = isUser ? '用户' : (agents.find(a => a.id === msg.agentId)?.name ?? msg.agentId)
                return (
                  <div key={msg.id} style={{ display: 'flex', flexDirection: isUser ? 'row-reverse' : 'row', gap: '8px', alignItems: 'flex-start' }}>
                    <div style={{
                      maxWidth: '75%', padding: '10px 14px', borderRadius: '12px',
                      backgroundColor: isUser ? '#FF5A2D' : '#F5F5F5',
                      color: isUser ? '#FFFFFF' : '#1A1A1A',
                      fontSize: '13px', lineHeight: '1.6',
                    }}>
                      <div style={{ fontSize: '11px', color: isUser ? 'rgba(255,255,255,0.7)' : '#AAAAAA', marginBottom: '4px' }}>
                        {senderName} · {formatTs(msg.timestamp)}
                      </div>
                      <div style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{msg.content}</div>
                    </div>
                  </div>
                )
              })}
            </div>
          )}

          {/* ── 步骤 Tab ── */}
          {activeTab === 'steps' && (
            <div style={{ height: '100%', overflowY: 'auto', padding: '16px 24px' }}>
              {(!task.steps || task.steps.length === 0) ? (
                <div style={{ textAlign: 'center', color: '#CCCCCC', padding: '48px' }}>暂无步骤记录</div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column' }}>
                  {task.steps.map((step, i) => (
                    <div key={step.id} style={{ display: 'flex', gap: '16px', position: 'relative' }}>
                      {i < task.steps.length - 1 && (
                        <div style={{ position: 'absolute', left: '11px', top: '26px', bottom: '-6px', width: '2px', backgroundColor: '#F0F0F0' }} />
                      )}
                      <div style={{
                        width: '24px', height: '24px', borderRadius: '50%', flexShrink: 0, marginTop: '2px',
                        backgroundColor: step.status === 'done' ? '#2FBF71' : step.status === 'error' ? '#E23D2D' : '#FF8C00',
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        fontSize: '11px', color: '#fff', fontWeight: 700,
                      }}>
                        {step.status === 'done' ? '✓' : step.status === 'error' ? '✗' : '↻'}
                      </div>
                      <div style={{ flex: 1, paddingBottom: '16px' }}>
                        <div style={{ fontSize: '13px', fontWeight: 500, color: '#1A1A1A' }}>{step.label}</div>
                        <div style={{ fontSize: '11px', color: '#AAAAAA', marginTop: '2px' }}>
                          {step.toolName}
                          {step.endTime ? ` · ${((step.endTime - step.startTime) / 1000).toFixed(1)}s` : ' · 进行中'}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ── 日志 Tab ── */}
          {activeTab === 'logs' && (
            <div ref={logRef} style={{
              height: '100%', overflowY: 'auto', padding: '16px 24px',
              backgroundColor: '#0F0F0F', fontFamily: '"Courier New", Consolas, monospace',
              fontSize: '12px', lineHeight: '1.7',
            }}>
              {(!task.rawLogs || task.rawLogs.length === 0) ? (
                <div style={{ color: '#555', fontStyle: 'italic' }}># 暂无日志记录（日志仅在当前会话内存中保留，刷新后清空）</div>
              ) : task.rawLogs.map((log, i) => (
                <div key={i} style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  <span style={{ color: '#555', flexShrink: 0 }}>[{formatTs(log.timestamp)}]</span>
                  <span style={{ color: '#FF8C00', flexShrink: 0 }}>{log.eventType}</span>
                  <span style={{ color: '#888' }}>:</span>
                  <span style={{ color: '#8FB08F', wordBreak: 'break-all' }}>{log.raw}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
```

**Step 2: 确认 TypeScript 无报错**

```bash
npx tsc --noEmit
```

**Step 3: Commit**

```bash
git add agent-platform/src/components/Tasks/TaskDetailModal.tsx
git commit -m "feat(ui): add TaskDetailModal with chat/steps/logs tabs"
```

---

### Task 5: TasksPage 接入 Modal

**Files:**
- Modify: `agent-platform/src/pages/TasksPage.tsx`

**Step 1: 添加 import 和 state**

在文件顶部 `import` 区域添加：

```typescript
import TaskDetailModal from '../components/Tasks/TaskDetailModal'
import type { Task } from '../types'
```

在 `TasksPage` 组件函数内，`const { tasks, agents } = useAgentStore()` 之后添加：

```typescript
const [selectedTask, setSelectedTask] = useState<Task | null>(null)
```

**Step 2: 给表格行添加点击高亮样式**

找到 `<tr key={task.id}` 所在行，改为：

```tsx
<tr
  key={task.id}
  onClick={() => setSelectedTask(task)}
  style={{
    borderBottom: i < filtered.length - 1 ? '1px solid #F5F5F5' : 'none',
    cursor: 'pointer',
    transition: 'background-color 0.1s',
  }}
  onMouseEnter={e => (e.currentTarget.style.backgroundColor = '#FFF8F6')}
  onMouseLeave={e => (e.currentTarget.style.backgroundColor = '')}
>
```

**Step 3: 在组件 return 的最外层 div 末尾挂载 Modal**

在最后的 `</div>` 之前（即 `</div>` 闭合 `overflowY: auto` 的那个 div 之后）添加：

```tsx
      {selectedTask && (
        <TaskDetailModal
          task={selectedTask}
          onClose={() => setSelectedTask(null)}
        />
      )}
```

注意：`selectedTask` 需要实时从 store 中同步最新数据（因为 rawLogs 会不断更新）。将 Modal 的 `task` prop 改为从 store 实时获取：

```tsx
      {selectedTask && (() => {
        const liveTask = tasks.find(t => t.id === selectedTask.id) ?? selectedTask
        return (
          <TaskDetailModal
            task={liveTask}
            onClose={() => setSelectedTask(null)}
          />
        )
      })()}
```

**Step 4: 确认 TypeScript 无报错 + 手动测试**

```bash
npx tsc --noEmit
```

启动开发服务器验证：
- 点击任意任务行 → Modal 打开
- 切换三个 Tab 正常显示
- 点击遮罩 / 按 ESC → Modal 关闭

```bash
npm run dev
```

**Step 5: Commit**

```bash
git add agent-platform/src/pages/TasksPage.tsx
git commit -m "feat(tasks): click row to open task detail modal"
```
