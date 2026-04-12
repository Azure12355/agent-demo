# Agent 调度协作系统 设计文档

**日期：** 2026-04-12  
**功能：** Dispatcher 中心调度 + Agent 相互感知 + 群聊全链路可见  
**方案：** 方案 A — Prompt 注入 + 前端 @mention 解析路由

---

## 一、目标

让平台内所有 Agent 能够：
1. 感知彼此的存在、名称、能力描述、当前状态
2. 通过 Dispatcher（中心调度 Agent）拆解复杂任务并委派给 Worker
3. Worker 之间可以相互 @mention 对齐信息
4. 所有委派、执行、汇报过程在群聊中完全可见
5. 所有 Worker 完成后，Dispatcher 汇总输出最终结果

---

## 二、核心约束

- 对 OpenClaw 零侵入，不修改 Agent 服务端
- 前端是唯一的消息路由中枢
- Dispatcher 由用户在 ConnectPage 或 Settings 中指定（固定，不轮换）
- 最大调度链深度：3 层（防止循环委派）

---

## 三、数据模型变更

### 3.1 Agent 新增字段

```typescript
interface Agent {
  // 现有字段不变...
  description: string  // 能力描述，用户手动填写，注入到花名册
}
```

### 3.2 Message 新增类型

```typescript
interface Message {
  // 现有字段不变...
  type: 'text' | 'system' | 'dispatch' | 'report'
  dispatchMeta?: {
    fromAgentId: string   // 委派方
    toAgentId: string     // 被委派方
    instruction: string   // 指令摘要（前 80 字）
  }
}
```

- `dispatch`：Dispatcher 委派 Worker 时，前端在群聊插入此类型气泡
- `report`：Worker 回复完成后，前端在群聊插入此类型气泡

---

## 四、消息流

### 4.1 阶段一：用户 → Dispatcher

用户发消息时，前端在消息头部自动注入系统上下文（`buildDispatcherContext()`）：

```
[系统上下文]
你是协作平台的中心调度 Agent，名字是「{dispatcher.name}」。

平台中的其他 Agent：
- {name}（ID: {id}）：{description}
  当前状态：{status中文}
...

协作规范：
1. 分析用户任务，决定是否需要其他 Agent 协助
2. 如需委派，回复格式：@Agent名称 [具体指令]
3. 可同时委派多个：@小灵 [指令A]  @Claw-03 [指令B]
4. 收到所有 Worker 汇报后，综合结果回复用户
5. 无需委派时，直接回复用户

群聊最近记录（最近 10 条）：
{groupMessages.slice(-10) 格式化}

[用户消息]
{content}
```

### 4.2 阶段二：前端拦截 @mention

Dispatcher 回复的 streaming 结束时（`finalizeStreamingMessage` 触发），扫描内容：

```
正则：/@([\u4e00-\u9fa5\w-]+)\s+([^@\n]+)/g
```

对每个匹配项：
1. 群聊插入 `type: 'dispatch'` 气泡
2. 构建 Worker 消息（附带任务上下文）并发送
3. 注册到 `pendingWorkers: Map<agentId, { instruction, resolve }>` 等待汇报

Worker 收到的消息结构：

```
[来自调度 Agent「{dispatcher.name}」的任务]
原始用户需求：{originalUserMessage}
你的子任务：{instruction}

其他协作 Agent（如需 @mention 对齐）：
- {name}：{description}，状态：{status}
...

请完成任务后直接输出结果。
```

### 4.3 阶段三：Worker 完成 → 汇总

每个 Worker streaming 结束时：
1. 群聊插入 `type: 'report'` 气泡
2. 从 `pendingWorkers` 标记该 Worker 完成，记录回复内容
3. 若所有 `pendingWorkers` 均已完成：
   - 构建汇总消息，转发给 Dispatcher
   - 清空 `pendingWorkers`

转发给 Dispatcher 的汇总消息：

```
[所有 Worker 已完成，请综合汇总]

{foreach worker}
--- 来自 {worker.name} 的结果 ---
{worker.reply}
{/foreach}

请基于以上结果，给用户最终的综合回复。
```

### 4.4 Worker 链式 @mention

Worker 回复中也可能包含 @mention（需要协作另一个 Worker）：
- 同样触发阶段二逻辑
- 当前深度 +1，超过 3 层时不再路由，直接当普通消息处理

### 4.5 降级策略

| 情况 | 处理 |
|------|------|
| Dispatcher 未设置 | 普通群聊广播，不注入上下文 |
| Dispatcher 离线 | 普通群聊广播，不注入上下文 |
| Worker 30s 未回复 | 向 Dispatcher 汇报「{worker.name} 超时未响应」 |
| @mention 目标不存在 | 跳过，不路由 |

---

## 五、新增模块

### 5.1 `src/lib/dispatcherProtocol.ts`

```typescript
// 构建注入给 Dispatcher 的完整消息
buildDispatcherMessage(userContent: string, dispatcher: Agent, agents: Agent[], recentMessages: Message[]): string

// 构建发给 Worker 的任务消息
buildWorkerMessage(instruction: string, dispatcher: Agent, agents: Agent[], originalUserMessage: string): string

// 构建所有 Worker 完成后发给 Dispatcher 的汇总消息
buildSummaryMessage(workers: { agent: Agent; reply: string }[]): string

// 从 Agent 回复中提取所有 @mention
extractMentions(content: string, agents: Agent[]): { agent: Agent; instruction: string }[]
```

### 5.2 `src/store/dispatcherStore.ts`

```typescript
interface PendingWorker {
  agentId: string
  instruction: string
  reply: string | null      // null = 未完成
  timerHandle: number
}

interface DispatcherStore {
  pendingWorkers: PendingWorker[]
  dispatchDepth: number                  // 当前调度链深度
  originalUserMessage: string            // 本轮用户原始消息
  
  startDispatch(workers: PendingWorker[], userMessage: string): void
  completeWorker(agentId: string, reply: string): boolean  // 返回：是否全部完成
  clearDispatch(): void
  isDispatching(): boolean
}
```

---

## 六、改动文件清单

| 文件 | 改动内容 |
|------|----------|
| `src/types/index.ts` | Agent 加 `description`；Message 加 `dispatch`/`report` 类型和 `dispatchMeta` |
| `src/store/agentStore.ts` | 无变更 |
| `src/store/dispatcherStore.ts` | **新增**，管理调度状态 |
| `src/lib/dispatcherProtocol.ts` | **新增**，构建 prompt + 解析 @mention |
| `src/lib/AgentConnectionManager.ts` | `finalizeStreamingMessage` 后触发调度逻辑 |
| `src/components/Chat/MessageBubble.tsx` | 新增 `dispatch`/`report` 类型气泡渲染 |
| `src/components/Chat/GroupChat.tsx` | 顶栏加 Worker 等待状态指示 |
| `src/pages/ConnectPage.tsx` | 接入表单加「能力描述」输入框 |

---

## 七、UI 规范

### 调度气泡（dispatch）
- 左侧 `4px` 蓝紫色竖线（`#6366F1`）
- 背景 `rgba(99,102,241,0.05)`
- 图标 🔀，格式：`{fromName} 委派 → {toName}`

### 汇报气泡（report）
- 左侧 `4px` 绿色竖线（`#10B981`）
- 背景 `rgba(16,185,129,0.05)`
- 图标 📬，格式：`{fromName} 汇报 → {toName}`

### 群聊顶栏等待指示
- 仅在 `isDispatching()` 为 true 时显示
- 格式：`等待回复中：小灵 ⏳ · Claw-03 ✅`
- 全部完成后自动消失
