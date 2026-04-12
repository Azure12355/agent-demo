# 中心调度 Agent 架构设计文档

## 1. 整体架构概览

本系统实现了一个**中心调度 + 多 Worker** 的 Agent 协作模式，运行在浏览器端（纯前端，无后端服务器）。

```
用户输入
  │
  ▼
[Dispatcher Agent]  ← 中心调度，唯一一个，负责任务拆解和编排
  │
  ├── >> 串行阶段 1 ──→ [Worker A]
  │                        │ 完成后结果传入下一阶段
  └── >> 串行阶段 2 ──→ [Worker B] && [Worker C]  ← 并行
                           │
                     全部完成后汇总
                           │
                    [Dispatcher Agent]  ← 二次调用，生成最终回复
```

每个 Agent 是一个真实的 OpenClaw 实例（本地进程），通过 WebSocket Gateway 与前端通信。Dispatcher 也是一个真实的 AI Agent，前端只是把任务发给它，由它自主决策如何拆解和编排。

---

## 2. 核心文件

| 文件 | 职责 |
|------|------|
| `src/lib/dispatcherProtocol.ts` | Prompt 构建、调度语法解析（`>>` 串行、`&&` 并行） |
| `src/store/dispatcherStore.ts` | 调度状态机（stages、completedResults、计时器） |
| `src/lib/AgentConnectionManager.ts` | WebSocket 连接管理 + 调度路由逻辑 |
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
  群聊最近记录（N条）

[用户消息]
  用户的原始输入
```

**花名册的作用**：让 Dispatcher 知道有哪些 Worker 可以用、各自擅长什么、当前是否在线。

```
- 小灵（ID: xiling）：擅长网络搜索和数据采集
  当前状态：在线空闲
- 小蓝（ID: xiaolan）：擅长文案写作和内容整理
  当前状态：在线空闲
```

**协作规范的关键设计原则**：
- 给 AI 明确的判断准则（"任务B需要A的输出 → 用 >>"），而不只是描述语法
- 每种语法都附带一句说明系统会如何执行，让 AI 知道语义而不只是格式
- 语法示例使用真实 Agent 名字，不用占位符，降低理解成本

**历史记录的作用**：让 Dispatcher 了解当前对话上下文，避免重复操作或产生矛盾回复。截取最近 10 条，按角色加前缀区分来源。

### 4.2 Worker Prompt（`buildWorkerMessage`）

**结构：**
```
[来自调度 Agent「Dispatcher名」的任务]
  原始用户需求：...    ← 保留上下文，让 Worker 理解大局
  你的子任务：...      ← 本次要做的具体事情

  前序 Agent 已完成的结果：   ← 仅在有前序结果时注入
    --- 来自「小灵」---
    (小灵的完整回复)

其他协作 Agent：...    ← Worker 也知道有哪些同事
请完成任务后直接输出结果。
```

**关键设计**：
- **原始需求和子任务都要给**：只给子任务会让 Worker 缺乏背景，只给原始需求会让 Worker 不知道边界
- **前序结果完整注入**：不截断，让后续 Worker 获得充分信息
- **"直接输出结果"**：减少 Worker 的废话前缀，方便 Dispatcher 汇总时直接使用内容

### 4.3 汇总 Prompt（`buildSummaryMessage`）

所有 Worker 完成后，系统发给 Dispatcher 一条特殊消息，内容是所有结果的拼接，要求 Dispatcher 综合输出最终回复。

```
[所有 Worker 已完成，请综合汇总]

--- 来自「小灵」的结果 ---
子任务：抓取 GitHub Trending
(小灵的回复)

--- 来自「小蓝」的结果 ---
子任务：写中文总结
(小蓝的回复)

请基于以上所有结果，给用户最终的综合回复。
```

这种设计把"汇总"变成了 Dispatcher 的第二次推理，让 AI 自己决定如何整合，而不是前端做字符串拼接。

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

// Store 核心状态
{
  stages: ActiveStage[]          // 所有阶段（按 >> 分割）
  currentStageIndex: number      // 当前执行到第几阶段
  completedResults: {...}[]      // 所有已完成 worker 的结果（累积）
  originalUserMessage: string    // 原始用户消息（传给每个 Worker）
}
```

### 5.2 状态转换

```
startDispatch(stages)
  ├── 清理旧 timer
  ├── 构建 ActiveStage[]
  └── currentStageIndex = 0

completeWorkerInStage(agentId, reply)
  ├── 找到对应 worker，设置 reply
  ├── 把结果追加到 completedResults
  ├── 检查当前阶段是否 every(w => w.reply !== null)
  │     ├── stageComplete=false → 返回，继续等待本阶段其他 worker
  │     └── stageComplete=true
  │           ├── currentStageIndex++
  │           ├── allDone = nextStageIndex >= stages.length
  │           └── 返回 { stageComplete: true, allDone }

clearDispatch()
  └── 清理所有 timer，重置状态
```

### 5.3 关键设计决策

**为什么用 `every(w => w.reply !== null)` 而不是计数器**

用计数器容易出 race condition（并发回复时计数可能被覆盖）。用 `every` 检查每个 worker 的 `reply` 字段，幂等且安全，多次调用结果一致。

**completedResults 为什么是累积的而不是按阶段分组**

Worker Prompt 注入前序结果时，希望后续的 Worker 能看到所有已完成的工作，不限于上一阶段。累积列表比嵌套结构更简单，注入时直接传整个数组。

**timerHandle 存在 worker 对象上的原因**

每个 Worker 有独立的超时计时器。取消时需要精确找到对应的 timer。把 handle 存在 worker 对象上，`completeWorkerInStage` 被调用时可以在同一个地方清除（`clearTimeout(worker.timerHandle)`），而不需要维护一个独立的 Map。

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
  │     └── YES: 解析 content 中的调度语法
  │           ├── 有 stages → startDispatch + _dispatchCurrentStage
  │           └── 无 stages → 直接回复用户，不派发
  │
  └── NO: isDispatching() && currentStage 有该 agentId 的未完成 worker ?
        └── YES: completeWorkerInStage(agentId, content)
              ├── stageComplete=false → 等待本阶段其他并行 worker
              ├── stageComplete=true, allDone=false → _dispatchCurrentStage（下一阶段）
              └── stageComplete=true, allDone=true → _triggerSummary
```

**两条分支的意义**：
- 分支1（Dispatcher 回复）：AI 决策阶段，解析编排意图
- 分支2（Worker 回复）：执行推进阶段，驱动下一步

### 6.3 `_dispatchCurrentStage`

```
获取 currentStage
  │
  ├── 发系统消息（提示当前是并行还是串行阶段）
  │
  └── for each worker in stage.workers:
        ├── 发调度气泡（UI 显示 "A 委派 → B：指令..."）
        ├── buildWorkerMessage（注入 completedResults）
        ├── _sendChatMessage（通过对应 conn 发 WS 消息）
        └── _setWorkerTimeout（300s 独立超时计时器）
```

并行阶段时，所有 worker 在同一个 for 循环中连续发出，WebSocket 是异步的，实际上并发执行。

### 6.4 消息类型与气泡显示

系统消息有几种 type，前端根据 type 显示不同样式：

| type | 含义 | UI 显示 |
|------|------|---------|
| `system` | 系统通知 | 灰色小字居中 |
| `dispatch` | 委派动作 | 带箭头的调度卡片 |
| `report` | Worker 汇报 | 带箭头的汇报卡片 |
| `text` | 普通 AI 回复 | 正常气泡 |

`dispatchMeta` 字段携带 `fromAgentId / toAgentId / instruction / depth`，前端用于绘制派发关系的视觉箭头。

---

## 7. 深度限制与递归防护

```typescript
const MAX_DEPTH = 3
```

Worker 理论上也可以在回复中使用 `@mention` 语法，触发二级派发。系统通过 `dispatchDepth` 跟踪当前递归深度，超过 `MAX_DEPTH` 时 `extractDispatchStages` 直接返回空数组，阻止继续派发。

当前实现中 `dispatchDepth` 在 `startDispatch` 时传入但派发到 Worker 时没有递增（因为 Worker Prompt 没有包含调度语法教学，Worker 不会主动派发），这是一个有意的简化——只有 Dispatcher 才有调度能力。

---

## 8. 超时机制

每个 Worker 在被派发时设置一个独立的 300 秒计时器：

```
_setWorkerTimeout(agentId, agentName)
  └── setTimeout(300s, () => {
        找到对应 worker，如果还未完成（reply === null）
        → completeWorkerInStage(agentId, "超时占位结果")
        → 推进调度链（同完成逻辑）
      })
```

timer handle 存在 `worker.timerHandle`，Worker 正常完成时在 `_handleDispatchRouting` 中执行 `clearTimeout`。

这意味着即使某个 Worker 挂起或崩溃，整个调度链也不会永久阻塞，最多等 5 分钟就会继续。

---

## 9. 完整数据流示例

以 `@小灵 [搜索] && @小蓝 [查资料] >> @小强 [综合分析]` 为例：

```
t=0   用户输入任务
t=0   buildDispatcherMessage → 发给灵光（Dispatcher）

t=5   灵光回复："@小灵 [搜索...] && @小蓝 [查资料...] >> @小强 [综合分析...]"

t=5   _handleDispatchRouting(灵光.id, 回复)
      → extractDispatchStages → [
          Stage0: { workers:[小灵,小蓝], parallel:true },
          Stage1: { workers:[小强],      parallel:false }
        ]
      → startDispatch(stages)
      → _dispatchCurrentStage() (Stage0)

t=5   同时发出：
      → 小灵 WS: buildWorkerMessage("搜索...", prevResults=[])
      → 小蓝 WS: buildWorkerMessage("查资料...", prevResults=[])
      → 小灵 timer 300s
      → 小蓝 timer 300s

t=15  小灵完成 → _handleDispatchRouting(小灵.id, "搜索结果...")
      → completeWorkerInStage("小灵", "搜索结果")
      → stageComplete=false（小蓝未完成）
      → 继续等待

t=20  小蓝完成 → _handleDispatchRouting(小蓝.id, "资料内容...")
      → completeWorkerInStage("小蓝", "资料内容")
      → stageComplete=true（全部完成），allDone=false（还有Stage1）
      → _dispatchCurrentStage() (Stage1)

t=20  发出：
      → 小强 WS: buildWorkerMessage("综合分析...", prevResults=[
            {agentName:"小灵", reply:"搜索结果..."},
            {agentName:"小蓝", reply:"资料内容..."}
          ])

t=35  小强完成 → allDone=true
      → _triggerSummary()
      → buildSummaryMessage([小灵, 小蓝, 小强])
      → 发给灵光（Dispatcher）

t=40  灵光综合回复 → 展示给用户
```

---

## 10. 已知局限与可改进的地方

| 问题 | 现状 | 可改进方向 |
|------|------|------------|
| AI 可能不遵守语法 | `>>` 和 `&&` 如果 AI 用了别的符号会解析失败 | 加 fallback 正则（如 `→`、`then` 等自然语言关键词） |
| 并行 Worker 之间无法通信 | 各自独立运行 | 引入 shared blackboard 让并行 Worker 共享中间状态 |
| Worker 的 @mention 不生效 | Worker Prompt 没有调度语法教学 | 如需支持，增加 `dispatchDepth++` 并给 Worker 注入简化版调度规范 |
| 超时占位结果影响汇总质量 | 超时时用固定字符串填充 | 超时时让 Dispatcher 重新决策是否重试 |
| Dispatcher 是单点 | 只有一个 Dispatcher | 引入多 Dispatcher 竞争或备份机制 |
