# 任务详情与历史记录 设计文档

**日期：** 2026-04-13  
**功能：** Agent 任务详情弹窗（对话上下文 + 执行步骤 + 原始日志）  
**技术栈：** React + Zustand（已有基础）

---

## 一、背景与目标

当前 TasksPage 只展示任务列表表格，缺少详情查看能力。需要支持点击任意任务行，弹出详情 Modal，展示三类信息：

1. **对话上下文** — 该任务对应的消息记录（用户指令 + Agent 回复）
2. **执行步骤** — Agent 调用的工具列表及每步耗时/状态
3. **原始日志** — 终端风格的 WS 事件流（`[timestamp] eventType: payload`）

---

## 二、数据模型变更

### 新增类型

```typescript
// types/index.ts
interface RawLogEntry {
  timestamp: number
  eventType: string   // e.g. "session.tool", "agent", "sessions.changed"
  raw: string         // JSON.stringify(原始 payload)
}
```

### Task 新增字段

```typescript
interface Task {
  // ...existing fields
  rawLogs?: RawLogEntry[]   // WS 原始日志，不持久化到 localStorage
}
```

### Message 无需改动

`Message.taskId` 已存在，通过过滤 `groupMessages + privateMessages` 即可关联消息。

---

## 三、Store 变更

### 新增 action

```typescript
addTaskRawLog(taskId: string, log: RawLogEntry): void
```

实现：找到对应 Task，追加到 `rawLogs` 数组。

### partialize 排除 rawLogs

`rawLogs` 仅存内存，不写入 localStorage，避免容量问题：

```typescript
partialize: (s) => ({
  agents: ...,
  dispatcherId: ...,
  // tasks 持久化时剔除 rawLogs
  tasks: s.tasks.map(({ rawLogs, ...rest }) => rest),
})
```

---

## 四、数据录入点

在 `AgentConnectionManager.ts` 的 WS 消息处理逻辑中，对以下事件埋点：

| WS 事件 | 录入条件 |
|---------|---------|
| `session.tool` | idempotencyKey 对应的 taskId |
| `agent`（streaming） | 当前 agentId 的 running task |
| `sessions.changed` | 含 taskId 的事件 |

调用方式：`store.addTaskRawLog(taskId, { timestamp: Date.now(), eventType, raw: JSON.stringify(payload) })`

---

## 五、UI 设计

### TasksPage 改动

- 表格行加 `cursor: pointer` + hover 高亮背景
- 点击行 → 设置 `selectedTaskId` 状态 → 渲染 `<TaskDetailModal>`

### TaskDetailModal 结构

```
┌────────────────────────────────────────────────────┐
│  任务标题                          [状态徽章] [×] │
│  Agent: xxx  开始: 04-12 14:23  耗时: 3m 22s      │
├─────────────────────────────────────────────────────┤
│  [对话]  [步骤]  [日志]                            │
├─────────────────────────────────────────────────────┤
│  Tab 内容区（滚动）                                 │
└────────────────────────────────────────────────────┘
```

**Tab：对话**
- 气泡消息列表，过滤条件：`msg.taskId === task.id`
- 用户消息右对齐，Agent 消息左对齐
- 按 `timestamp` 升序排列

**Tab：步骤**
- 纵向时间轴，每步显示：工具名（中文 label）+ 状态图标 + 耗时
- running 状态显示动画 spinner

**Tab：日志**
- 深色背景（`#0F0F0F`）终端风格
- 等宽字体，每行格式：`[HH:MM:SS.mmm] eventType: payload`
- 自动滚动到底部（running 任务）

### 交互

- 遮罩点击关闭
- ESC 键关闭
- Modal 最大宽度 `860px`，最大高度 `80vh`，内容区滚动

---

## 六、文件清单

| 文件 | 改动类型 | 说明 |
|------|---------|------|
| `src/types/index.ts` | 修改 | 新增 `RawLogEntry`，`Task` 加 `rawLogs?` |
| `src/store/agentStore.ts` | 修改 | 新增 `addTaskRawLog` action，`partialize` 排除 rawLogs |
| `src/lib/AgentConnectionManager.ts` | 修改 | WS 事件处理中埋点调用 `addTaskRawLog` |
| `src/pages/TasksPage.tsx` | 修改 | 行可点击，状态管理，挂载 Modal |
| `src/components/Tasks/TaskDetailModal.tsx` | 新建 | 三 Tab 详情弹窗组件 |
