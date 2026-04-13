# 中心调度 Agent 架构设计文档

> 最后更新：2026-04-12，新增 ReAct 多轮循环架构

## 1. 整体架构概览

本系统实现了一个**中心调度 + 多 Worker** 的 Agent 协作模式，运行在浏览器端（纯前端，无后端服务器）。
Dispatcher 采用 **ReAct（Reason-Act-Observe）循环**模式：每轮 Worker 完成后，结果汇报给 Dispatcher，
Dispatcher 再次推理，决定继续派发还是给用户最终回复。

```
用户输入
  │
  ▼
[Dispatcher Agent]  ← 中心调度，唯一，负责任务拆解和编排
  │
  ├── >> 串行阶段 1 ──→ [Worker A]
  │                        │ 完成后结果传入下一阶段
  └── >> 串行阶段 2 ──→ [Worker B] && [Worker C]  ← 并行
                           │
                     全部完成后汇总
                           │
                    [Dispatcher Agent]  ← ReAct 循环：评估结果，决策下一步
                           │
                    ┌──────┴──────┐
                    │             │
              继续派发          任务完成
              startNextRound     finalClear → 直接回复用户
```

每个 Agent 是一个真实的 OpenClaw 实例，通过 WebSocket Gateway 与前端通信。Dispatcher 也是真实的 AI Agent，前端只负责协议转发和状态维护。

---

## 2. 核心文件

| 文件 | 职责 |
|------|------|
| `src/lib/dispatcherProtocol.ts` | Prompt 构建、调度语法解析（`>>` 串行、`&&` 并行） |
| `src/store/dispatcherStore.ts` | 调度状态机（stages、completedResults、roundIndex、awaitingDispatcherSummary） |
| `src/lib/AgentConnectionManager.ts` | WebSocket 连接管理 + 调度路由逻辑（ReAct 循环驱动） |
| `src/store/agentStore.ts` | Agent 状态、消息列表 |

---

## 3. 调度语法设计

### 3.1 为什么要设计专用语法

Dispatcher 的回复是**自由文本**，系统需要从中提取结构化的调度指令。设计时有两个选项：

- **JSON 格式**：精确、易解析，但要求 AI 严格输出 JSON，容易出格式错误
- **@mention + 运算符**：对 AI 友好，接近自然语言，容忍度高

选择了后者，并设计了两个运算符：

| 运算符 | 含义 | 执行方式 |
|--------|------|----------|
| `&&` | 当前阶段的 Worker 并行执行 | 同时发消息，独立完成 |
| `>>` | 分隔串行阶段，后者等前者完成 | 前序阶段全部完成后才启动 |

### 3.2 语法示例

```
# 单 Worker
@小灵 [去抓取 GitHub Trending 今日榜单]

# 串行（B 依赖 A 的结果）
@小灵 [抓取 GitHub Trending 数据] >> @小蓝 [基于数据写一份中文总结报告]

# 并行（AB 相互独立）
@小灵 [搜索 Python 相关项目] && @小蓝 [搜索 Rust 相关项目]

# 混合（先并行收集，再串行综合）
@小灵 [搜索 Python 项目] && @小蓝 [搜索 Rust 项目] >> @小强 [对比分析 Python 和 Rust 的热度趋势]
```

### 3.3 解析逻辑（`extractDispatchStages`）

```
输入字符串
  │
  ▼ split(/\s*>>\s*/)
[阶段文本1, 阶段文本2, ...]
  │
  ▼ 对每个阶段文本 split(/\s*&&\s*/)
[chunk1, chunk2, ...]
  │
  ▼ 对每个 chunk 用正则提取 @name [instruction]
  /@([\u4e00-\u9fa5\w-]+)\s+(\[.+?\]|[^@>>&&]+)/s
  │
  ▼ 匹配 agents[] 中的 name
MentionWorker[]  →  DispatchStage
```

**关键细节**：
- 指令内容支持方括号包裹（`[...]`）或裸文本，正则两者都能匹配
- 正则使用 `/s` flag，让 `.` 匹配换行，支持多行指令
- `currentDepth >= MAX_DEPTH`（默认3层）时直接返回空，防止递归循环派发

**终止判断**：Dispatcher 的回复经 `extractDispatchStages` 解析后，若返回空数组（即回复中无 `@mention`），则认为任务完成，调用 `finalClear()`，不再进行下一轮。

---

## 4. Prompt 设计

系统为不同角色设计了三套 Prompt，全部在 `dispatcherProtocol.ts` 中构建。

### 4.1 Dispatcher Prompt（`buildDispatcherMessage`）

**结构：**
```
[系统上下文]
  你的角色定义
  花名册（其他 Agent 列表 + 状态）
  协作规范（调度语法教学）
  持续工作模式说明（ReAct 循环）  ← 新增

[用户消息]
  用户的原始输入
```

**花名册的作用**：让 Dispatcher 知道有哪些 Worker 可以用、各自擅长什么、当前是否在线。

**协作规范的关键设计原则**：
- 给 AI 明确的判断准则（"任务B需要A的输出 → 用 >>"），而不只是描述语法
- 每种语法都附带一句说明系统会如何执行，让 AI 知道语义而不只是格式

**持续工作模式（ReAct 模式）说明**（新增第4条规范）：
```
4. 你处于持续工作模式（ReAct 循环）：
   - 每轮 Worker 完成后，系统会把结果汇报给你
   - 你需要评估结果：任务完整完成了吗？有没有遗漏或错误？
   - 如果还需要继续工作 → 继续用 @mention 派发下一步
   - 如果发现问题需要修复 → 派发验证或修复任务
   - 只有当你确认任务完全完成，才直接回复用户（不包含任何 @mention）
```

这段说明是让 Dispatcher 理解"我可以多轮派发"的关键。没有这段说明，AI 默认只会在一轮后给出最终答案。

### 4.2 Worker Prompt（`buildWorkerMessage`）

**结构：**
```
[来自调度 Agent「Dispatcher名」的任务]
  原始用户需求：...    ← 保留上下文，让 Worker 理解大局
  你的子任务：...      ← 本次要做的具体事情

  前序 Agent 已完成的结果：   ← 仅在有前序结果时注入（串行场景）
    --- 来自「小灵」---
    (小灵的完整回复)

其他协作 Agent：...    ← Worker 也知道有哪些同事
请完成任务后直接输出结果。
```

**关键设计**：
- **原始需求和子任务都要给**：只给子任务会让 Worker 缺乏背景，只给原始需求会让 Worker 不知道边界
- **前序结果完整注入**：串行阶段（`>>`）时，后序 Worker 会获得前序所有阶段的 completedResults
- **"直接输出结果"**：减少 Worker 的废话前缀，方便 Dispatcher 汇总时直接使用内容

### 4.3 汇总 Prompt（`buildSummaryForDispatcher`）

> 替换了旧版 `buildSummaryMessage`，新版支持多轮历史注入。

所有 Worker 完成后，系统发给 Dispatcher 一条汇总消息，包含：

1. **当前轮次结果**：本轮所有 Worker 的 instruction + reply
2. **历史轮次摘要**：前序所有轮次的工作记录（按轮次分组，每条摘要截断到 150 字）
3. **原始用户需求**：保持上下文一致性
4. **最大轮次警告**（可选）：达到 MAX_ROUNDS 时强制要求给最终回复

```
[第 N 轮 Worker 全部完成]
原始用户需求：<originalUserMessage>

[历史已完成工作]
第 1 轮：
  · 小灵：搜索 Python 项目 → [结果摘要...]
  · 小蓝：搜索 Rust 项目 → [结果摘要...]

[本轮结果]
--- 来自「小强」---
子任务：<instruction>
<完整回复>

⚠️ 已达到最大轮次限制...  ← 仅第5轮时出现

请评估以上结果：
- 任务完全完成 → 直接给用户最终回复
- 需要继续工作 → 用 @mention 派发下一步任务
```

这种设计让 Dispatcher 在每轮都能看到完整的工作历史，做出有充分信息支撑的决策。

---

## 5. 状态机设计（`dispatcherStore.ts`）

### 5.1 核心数据结构

```typescript
interface ActiveStage {
  workers: StageWorker[]   // 本阶段的 worker 列表
  parallel: boolean        // 是否并行阶段
}

interface StageWorker {
  agentId: string
  agentName: string
  instruction: string
  reply: string | null     // null = 未完成，有值 = 已完成
  timerHandle: ...         // 超时计时器句柄
}

interface WorkerResult {
  round: number            // ← 新增：属于哪一轮（从1开始）
  agentId: string
  agentName: string
  instruction: string
  reply: string
}

// Store 核心状态
{
  stages: ActiveStage[]          // 当前轮所有阶段（按 >> 分割）
  currentStageIndex: number      // 当前执行到第几阶段
  roundIndex: number             // 当前轮次（从1开始），新增
  completedResults: WorkerResult[] // 跨轮累积，不随轮次重置，新增
  originalUserMessage: string    // 原始用户消息（传给每个 Worker）
  awaitingDispatcherSummary: boolean  // 防止 Worker 回复干扰 Dispatcher 评估，新增
  dispatcherAgentId: string | null
}
```

### 5.2 状态转换（含 ReAct 循环）

```
startDispatch(stages, userMessage, dispatcherAgentId)    ← 第一轮初始化
  ├── 清理旧 timer
  ├── 构建 ActiveStage[]
  ├── roundIndex = 1
  ├── completedResults = []    ← 第一轮清空历史
  └── currentStageIndex = 0

completeWorkerInStage(agentId, reply)
  ├── 找到对应 worker，设置 reply
  ├── 把结果追加到 completedResults（含 round 字段）
  ├── 检查当前阶段是否 every(w => w.reply !== null)
  │     ├── stageComplete=false → 继续等待本阶段其他 worker
  │     └── stageComplete=true
  │           ├── currentStageIndex++
  │           ├── allDone = nextStageIndex >= stages.length
  │           └── 返回 { stageComplete: true, allDone }

startNextRound(stages)    ← 新增，ReAct 继续派发时调用
  ├── 清理旧 timer
  ├── 构建新的 ActiveStage[]
  ├── roundIndex++
  ├── currentStageIndex = 0
  ├── awaitingDispatcherSummary = false
  └── completedResults 保留（不清空！）← 关键：跨轮历史

finalClear()    ← 真正结束时调用（Dispatcher 无 @mention）
  └── 清理所有 timer，重置全部状态（包括 completedResults）
```

### 5.3 `awaitingDispatcherSummary` 标志

**问题背景**：当所有 Worker 完成后，系统把结果汇总发给 Dispatcher。这期间 Dispatcher 尚未回复，若此时有滞后的 Worker 回复（网络延迟或重复消息），路由逻辑可能会把它当成新轮次的结果来处理。

**解决方案**：在 `_triggerRoundSummary()` 中设置 `awaitingDispatcherSummary = true`，在此期间：
- Worker 的回复会被忽略（不触发 `completeWorkerInStage`）
- 直到 Dispatcher 回复后，在 `_handleDispatchRouting` 的 Dispatcher 分支中，先将该标志清为 `false`，再解析新的调度指令

### 5.4 关键设计决策

**为什么用 `every(w => w.reply !== null)` 而不是计数器**

用计数器容易出 race condition（并发回复时计数可能被覆盖）。用 `every` 检查每个 worker 的 `reply` 字段，幂等且安全，多次调用结果一致。

**completedResults 为什么是累积的而不按阶段/轮次分组**

Worker Prompt 注入前序结果时，希望后续的 Worker 能看到所有已完成的工作，不限于上一阶段或上一轮。累积列表比嵌套结构更简单，`buildSummaryForDispatcher` 在构建 Prompt 时根据 `round` 字段分组展示。

**timerHandle 存在 worker 对象上的原因**

每个 Worker 有独立的超时计时器。取消时需要精确找到对应的 timer。把 handle 存在 worker 对象上，`completeWorkerInStage` 被调用时可以在同一个地方清除，而不需要维护一个独立的 Map。

---

## 6. 连接管理与调度路由（`AgentConnectionManager.ts`）

### 6.1 WebSocket 握手流程

每个 OpenClaw 实例暴露一个 WebSocket Gateway。连接流程：

```
前端                          OpenClaw Gateway
  │──── WS connect ─────────────────────────→│
  │←─── connect.challenge (nonce) ───────────│
  │  (用 Ed25519 私钥对 payload 签名)
  │──── connect req (签名 + publicKey) ──────→│
  │←─── hello-ok ─────────────────────────────│
  │  (连接建立，可以发消息)
  │──── chat.send ────────────────────────────→│
  │←─── agent events (streaming) ─────────────│
```

签名 payload 格式：
```
v2|deviceId|clientId|clientMode|role|scopes|signedAtMs|token|nonce
```

前端用 `sessionStorage` 持久化 Ed25519 密钥对（每个 endpoint 独立存储），避免每次刷新都重新握手。

### 6.2 调度路由逻辑（`_handleDispatchRouting`）

这是整个调度系统的核心路由函数，每次 Agent 完成一条回复（`chat final` 或 `lifecycle end`）时触发：

```
_handleDispatchRouting(agentId, content)
  │
  ├── agentId === dispatcher.id ?
  │     └── YES: Dispatcher 分支
  │           ├── 先清除 awaitingDispatcherSummary = false
  │           ├── extractDispatchStages(content)
  │           │     ├── 有 stages（有 @mention）→
  │           │     │     ├── roundIndex === 0 → startDispatch（首轮）
  │           │     │     └── roundIndex > 0  → startNextRound（后续轮）
  │           │     │     └── _dispatchCurrentStage()
  │           │     └── 无 stages（无 @mention）→
  │           │           └── finalClear()  ← 任务真正完成
  │           └── （不管有无 stages，Dispatcher 回复都展示给用户）
  │
  └── NO: Worker 分支
        ├── awaitingDispatcherSummary = true → 忽略（防止干扰）
        └── awaitingDispatcherSummary = false →
              ├── 找到 currentStage 中对应 agentId 的未完成 worker
              ├── clearTimeout(worker.timerHandle)
              ├── 添加 report 气泡（UI 显示汇报卡片）
              └── completeWorkerInStage(agentId, content)
                    ├── stageComplete=false → 等待本阶段其他并行 worker
                    ├── stageComplete=true, allDone=false → _dispatchCurrentStage
                    └── stageComplete=true, allDone=true → _triggerRoundSummary
```

**两条分支的意义**：
- 分支1（Dispatcher 回复）：AI 决策阶段，解析编排意图，判断继续还是结束
- 分支2（Worker 回复）：执行推进阶段，驱动下一步

### 6.3 `_dispatchCurrentStage`

```
获取 currentStage
  │
  ├── 发系统消息（提示当前是并行还是串行阶段）
  │
  └── for each worker in stage.workers:
        ├── 发调度气泡（UI 显示 "A 委派 → B：指令..."）
        ├── 构建 prevResults（currentStage 之前所有 completedResults）
        ├── buildWorkerMessage（注入 prevResults）
        ├── _sendChatMessage（通过对应 conn 发 WS 消息）
        └── _setWorkerTimeout（300s 独立超时计时器）
```

并行阶段时，所有 worker 在同一个 for 循环中连续发出，WebSocket 是异步的，实际上并发执行。

### 6.4 `_triggerRoundSummary`（替换旧版 `_triggerSummary`）

```
_triggerRoundSummary()
  │
  ├── setAwaitingDispatcherSummary(true)   ← 加锁，防止 Worker 回复干扰
  ├── 取出本轮所有完成的 WorkerResult（round === currentRoundIndex）
  ├── buildSummaryForDispatcher(
  │     currentRoundWorkers,
  │     allCompletedResults,    ← 包含所有轮次历史
  │     roundIndex,
  │     originalUserMessage,
  │     hasReachedMaxRounds()
  │   )
  └── 发送汇总消息给 Dispatcher（通过其 WebSocket 连接）
      ← 不调用 finalClear()，等 Dispatcher 决定是否继续
```

### 6.5 消息类型与气泡显示

系统消息有几种 type，前端根据 type 显示不同样式：

| type | 含义 | UI 显示 |
|------|------|---------|
| `system` | 系统通知 | 灰色小字居中 |
| `dispatch` | 委派动作 | 带箭头的调度卡片 |
| `report` | Worker 汇报 | 带箭头的汇报卡片 |
| `text` | 普通 AI 回复 | 正常气泡 |

`dispatchMeta` 字段携带 `fromAgentId / toAgentId / instruction / depth`，前端用于绘制派发关系的视觉箭头。

---

## 7. ReAct 多轮循环机制

### 7.1 什么是 ReAct 循环

ReAct（Reason-Act-Observe）是一种 Agent 决策范式：

```
用户输入
  │
  ▼
Reason: Dispatcher 分析任务，制定执行计划
  │
  ▼
Act: 派发 @mention 给 Worker 执行
  │
  ▼
Observe: 接收 Worker 结果（通过 _triggerRoundSummary）
  │
  ▼
Reason: 评估结果，判断是否完成
  │
  ├── 未完成 → 继续 Act（startNextRound）
  │
  └── 完成 → 直接回复用户（finalClear）
```

在本系统中，每次 `_triggerRoundSummary` 触发时，就是一次"Observe"；Dispatcher 收到汇总消息后的回复是一次"Reason"；回复中包含 `@mention` 则触发新一次"Act"。

### 7.2 轮次生命周期

```
roundIndex=0 (初始状态，未激活)
  │
  ▼ 用户发消息，发给 Dispatcher
roundIndex=1 (startDispatch)
  │ stages 执行完毕，_triggerRoundSummary
  ▼ Dispatcher 收到 Round 1 汇总，回复中有 @mention
roundIndex=2 (startNextRound)  completedResults 保留 Round 1 的所有记录
  │ stages 执行完毕，_triggerRoundSummary
  ▼ Dispatcher 收到 Round 2 汇总，回复中无 @mention
finalClear()  ← 任务真正结束
```

### 7.3 MAX_ROUNDS 安全机制

```typescript
const MAX_ROUNDS = 5
```

当 `roundIndex >= MAX_ROUNDS` 时，`buildSummaryForDispatcher` 会在汇总消息末尾追加警告：

```
⚠️ 已达到最大轮次限制，请直接给用户最终回复（不要再派发任务）。
```

这个提示是**软约束**（通过 Prompt 要求 AI），而非硬截断。实际上，即使 AI 不遵守，下一轮 `hasReachedMaxRounds()` 返回 true 时也会重复注入警告，让 AI 很难忽视。

---

## 8. 深度限制与递归防护

```typescript
const MAX_DEPTH = 3
```

Worker 理论上也可以在回复中使用 `@mention` 语法，触发二级派发。系统通过 `dispatchDepth` 跟踪当前递归深度，超过 `MAX_DEPTH` 时 `extractDispatchStages` 直接返回空数组，阻止继续派发。

当前实现中 Worker Prompt 没有包含调度语法教学，Worker 不会主动派发——这是有意的简化，只有 Dispatcher 才有调度能力。

---

## 9. 超时机制

每个 Worker 在被派发时设置一个独立的 300 秒计时器：

```
_setWorkerTimeout(agentId, agentName)
  └── setTimeout(300s, () => {
        找到对应 worker，如果还未完成（reply === null）
        → completeWorkerInStage(agentId, "超时占位结果")
        → 检查 allDone：
            true  → _triggerRoundSummary()
            false → _dispatchCurrentStage()（推进到下一阶段）
      })
```

timer handle 存在 `worker.timerHandle`，Worker 正常完成时在 `_handleDispatchRouting` 中执行 `clearTimeout`。

这意味着即使某个 Worker 挂起或崩溃，整个调度链也不会永久阻塞，最多等 5 分钟就会继续。

---

## 10. 完整数据流示例（含多轮 ReAct）

以一个需要两轮执行的任务为例：第一轮并行收集，第二轮 Dispatcher 发现结果不够完整，追加一轮验证。

```
t=0   用户：「帮我分析 Python 和 Rust 在 GitHub 上的热度趋势，并给出结论」

t=0   buildDispatcherMessage → 发给灵光（Dispatcher）
      roundIndex = 0，尚未 startDispatch

t=5   灵光回复：
      「@小灵 [搜索 Python GitHub Trending 近期数据] &&
        @小蓝 [搜索 Rust GitHub Trending 近期数据] >>
        @小强 [对比分析两者数据，给出热度趋势报告]」

t=5   _handleDispatchRouting(灵光.id, 回复)
      → extractDispatchStages → [
          Stage0: { workers:[小灵,小蓝], parallel:true },
          Stage1: { workers:[小强],      parallel:false }
        ]
      → startDispatch(stages, userMessage, 灵光.id)
        roundIndex=1, completedResults=[]
      → _dispatchCurrentStage() (Stage0)

t=5   同时发出：
      → 小灵 WS: buildWorkerMessage("搜索 Python...", prevResults=[])
      → 小蓝 WS: buildWorkerMessage("搜索 Rust...",  prevResults=[])
      → 小灵 timer 300s
      → 小蓝 timer 300s

t=15  小灵完成 → _handleDispatchRouting(小灵.id, "Python 数据...")
      → completeWorkerInStage("小灵", "Python 数据")
        stageComplete=false（小蓝未完成）→ 继续等待
        completedResults=[{round:1, 小灵, "Python 数据"}]

t=20  小蓝完成 → _handleDispatchRouting(小蓝.id, "Rust 数据...")
      → completeWorkerInStage("小蓝", "Rust 数据")
        stageComplete=true, allDone=false（还有Stage1）
        completedResults=[{round:1,小灵,...}, {round:1,小蓝,...}]
      → _dispatchCurrentStage() (Stage1)

t=20  → 小强 WS: buildWorkerMessage("对比分析...", prevResults=[
            {agentName:"小灵", reply:"Python 数据..."},
            {agentName:"小蓝", reply:"Rust 数据..."}
          ])

t=35  小强完成 → allDone=true
      → _triggerRoundSummary()
        awaitingDispatcherSummary = true
        buildSummaryForDispatcher([小灵,小蓝,小强结果], [], roundIndex=1, ...)
      → 发给灵光

t=40  灵光分析后发现数据需要进一步验证：
      「我发现数据只涵盖近一周，需要补充近一个月数据。
        @小灵 [补充搜索 Python 近一月 Star 增长数据]」

t=40  _handleDispatchRouting(灵光.id, 回复)
      awaitingDispatcherSummary = false  ← 先清除锁
      → extractDispatchStages → [Stage0: {小灵}]
      → roundIndex > 0 → startNextRound(stages)
        roundIndex=2
        completedResults 保留（包含 Round 1 的三条记录）
      → _dispatchCurrentStage()

t=40  → 小灵 WS: buildWorkerMessage("补充搜索...", prevResults=[
            {agentName:"小灵", reply:"Python 数据（上轮）..."},
            ...
          ])

t=50  小灵完成 → allDone=true
      → _triggerRoundSummary()
        buildSummaryForDispatcher([小灵本轮结果], completedResults（含Round1）, roundIndex=2, ...)
      → 发给灵光

      汇总消息格式：
      「[第 2 轮 Worker 全部完成]
        原始用户需求：...
        [历史已完成工作]
        第 1 轮：小灵→Python数据 / 小蓝→Rust数据 / 小强→对比报告
        [本轮结果]
        来自小灵：近一月数据...
        请评估...」

t=55  灵光综合回复，无 @mention：
      「综合分析：Python 在近一月 Star 增长...」

t=55  _handleDispatchRouting(灵光.id, 回复)
      → extractDispatchStages → []（无 mention）
      → finalClear()  ← 任务真正结束
      → 回复展示给用户
```

---

## 11. 已知局限与可改进的地方

| 问题 | 现状 | 可改进方向 |
|------|------|------------|
| AI 可能不遵守语法 | `>>` 和 `&&` 如果 AI 用了别的符号会解析失败 | 加 fallback 正则（如 `→`、`then` 等自然语言关键词） |
| 并行 Worker 之间无法通信 | 各自独立运行 | 引入 shared blackboard 让并行 Worker 共享中间状态 |
| Worker 的 @mention 不生效 | Worker Prompt 没有调度语法教学 | 如需支持，增加 `dispatchDepth++` 并给 Worker 注入简化版调度规范 |
| 超时占位结果影响汇总质量 | 超时时用固定字符串填充 | 超时时让 Dispatcher 重新决策是否重试 |
| MAX_ROUNDS 是软约束 | 通过 Prompt 提示，AI 可能仍然继续派发 | 加硬截断：达到上限后强制 finalClear() |
| completedResults 无上限 | 长任务可能积累大量历史 | 超过一定数量后只保留摘要，或对 historySection 进行截断 |
| Dispatcher 是单点 | 只有一个 Dispatcher | 引入多 Dispatcher 竞争或备份机制 |
