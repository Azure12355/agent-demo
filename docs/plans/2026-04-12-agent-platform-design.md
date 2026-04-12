# Agent 协作平台 设计文档

**日期：** 2026-04-12  
**项目：** OpenClaw Agent 协作平台 Web 面板  
**技术栈：** React + Vite + TailwindCSS（纯前端，无后端）

---

## 一、背景与目标

基于 OpenClaw 构建一个可视化 Web 面板，支持局域网内多个 OpenClaw Agent 的接入、群聊协作、任务监控和配置管理。

**核心需求：**
- 接入局域网内 5~20 个 OpenClaw Agent
- 群聊模式：所有 Agent 共享消息流，支持 `@AgentName` 定向发送
- 私聊模式：与单个 Agent 单独对话
- 工作室面板：像素风可视化展示每个 Agent 状态
- 任务列表：实时监控所有 Agent 的任务进度
- 接入管理：自行添加/删除局域网 Agent

---

## 二、整体架构

### 方案：单页 SPA + 统一 WS Manager

```
┌─────────────────────────────────────────────────────┐
│                   React SPA (Vite)                  │
│                                                     │
│  ┌──────────────┐    ┌────────────────────────────┐ │
│  │  Left Sidebar│    │       Main Content         │ │
│  │  - 对话      │    │  (路由切换各模块)           │ │
│  │  - 任务      │    └────────────────────────────┘ │
│  │  - 接入      │                                   │
│  │  - 配置      │    ┌────────────────────────────┐ │
│  └──────────────┘    │  AgentConnectionManager    │ │
│                      │  (Zustand全局状态单例)      │ │
│                      │  - agents: AgentState[]    │ │
│                      │  - messages: Message[]     │ │
│                      │  - tasks: Task[]           │ │
│                      └───────────┬────────────────┘ │
└──────────────────────────────────┼─────────────────┘
                                   │ WebSocket × N
                    ┌──────────────┼──────────────┐
                    ▼              ▼              ▼
             OpenClaw #1    OpenClaw #2    OpenClaw #N
             ws://192.168   ws://192.168   ws://...
             .x.x:18789     .x.y:18789
```

**核心原则：**
- `AgentConnectionManager` 全局单例，管理所有 WS 连接生命周期
- 每个 Agent 独立状态机：`connecting → online → idle/working → offline/error`
- 全局 Zustand store 为唯一数据源
- 配置持久化到 `localStorage`，刷新后自动重连

---

## 三、路由结构

```
/chat          对话模块（群聊 + 私聊）
/chat/studio   工作室面板（像素风）
/tasks         任务模块
/connect       接入模块
/settings      配置模块
```

---

## 四、模块设计

### 4.1 对话模块 `/chat`

- 默认进入**群聊**，所有在线 Agent 收到消息
- 输入框支持 `@AgentName` 语法，弹出 Agent 选择浮层，定向发消息
- 消息流区分：用户消息 / Agent 回复 / 系统通知（上下线）
- 右上角切换按钮 → 工作室面板
- 点击左侧 Agent 头像 → 私聊（独立消息流）
- 调度 Agent 标注 `[D]` 橙色角标

### 4.2 工作室面板 `/chat/studio`

- 像素艺术风格，每个 Agent 一张像素卡片
- 卡片内容：像素头像（DiceBear pixel-art）+ 昵称 + 状态色块 + 任务进度条
- 状态：🟢 在线空闲 / 🟡 工作中 / 🔴 离线/错误
- 使用 `Press Start 2P` 字体渲染像素文字

### 4.3 任务模块 `/tasks`

- 表格视图，列：任务名 / 所属 Agent / 状态 / 开始时间 / 进度
- 支持按 Agent 筛选
- 数据来源：WS 事件 `session.tool` / `sessions.changed`

### 4.4 接入模块 `/connect`

- 表单：Agent 名称 / IP:Port / Auth Token
- 「测试连接」按钮：发起 WS 握手验证
- 已接入列表：状态显示 + 删除/重连操作
- 配置持久化到 `localStorage`

### 4.5 配置模块 `/settings`

- 调度 Agent 指定（下拉选）
- 主题切换（Day/Night）
- 群聊广播策略（广播全部 / 仅在线）

---

## 五、数据模型

```typescript
interface Agent {
  id: string
  name: string
  endpoint: string          // ws://ip:port
  token: string
  status: 'connecting' | 'online' | 'working' | 'offline' | 'error'
  currentTask?: string
  progress?: number         // 0-100
  isDispatcher: boolean
  ws?: WebSocket            // 不序列化到 localStorage
}

interface Message {
  id: string
  agentId: string | 'user'
  content: string
  timestamp: number
  type: 'text' | 'system'
  targetAgentId?: string    // @指定时填写
}

interface Task {
  id: string
  agentId: string
  name: string
  status: 'running' | 'done' | 'failed'
  startTime: number
  progress?: number
}

interface AgentStore {
  agents: Agent[]
  groupMessages: Message[]
  privateMessages: { [agentId: string]: Message[] }
  tasks: Task[]
  activeChat: 'group' | string
}
```

---

## 六、WS 事件映射

```
OpenClaw 事件              →  Store 更新
────────────────────────────────────────
hello-ok                  →  agent.status = 'online'
chat / session.message    →  groupMessages.push()
agent (streaming)         →  实时更新消息内容
session.tool              →  tasks.push(), agent.currentTask
sessions.changed          →  agent.progress 更新
presence                  →  agent.status 更新
shutdown / WS close       →  agent.status = 'offline'
```

### 群聊广播逻辑

```
用户发消息
  ├─ 有 @AgentName → 只发给指定 Agent WS
  └─ 无 @        → 广播给所有 online Agent WS
```

### 断线重连

指数退避策略：1s → 2s → 4s → 8s → ... → 最大 30s

---

## 七、UI 设计规范

### 色彩系统（龙虾主题）

```css
--claw-primary:  #FF5A2D   /* 主色 */
--claw-accent:   #FF8A5B   /* 辅助 */
--claw-bg:       #0F0F0F   /* 深色背景 */
--claw-surface:  #1A1A1A   /* 卡片背景 */
--claw-border:   #2A2A2A   /* 边框 */
```

### 字体

- 主体：Inter / 系统无衬线
- 像素风区域：`Press Start 2P`（Google Fonts）

### 布局

```
┌──────┬─────────────────────────────────────┐
│ 72px │           主内容区                   │
│ 侧边 │      （随路由切换）                  │
│  栏  │                                     │
└──────┴─────────────────────────────────────┘
```

### 工作室像素卡片

```
┌─────────────────┐
│  ░░░░░░░░░░░░░  │
│  ██  Agent#1 ██ │
│  🟢 在线空闲    │
│  ████████░░ 80% │
└─────────────────┘
image-rendering: pixelated
```

---

## 八、目录结构（预期）

```
src/
├── components/
│   ├── Sidebar/
│   ├── Chat/
│   │   ├── GroupChat.tsx
│   │   ├── PrivateChat.tsx
│   │   ├── MessageInput.tsx
│   │   └── Studio.tsx        # 像素工作室
│   ├── Tasks/
│   ├── Connect/
│   └── Settings/
├── store/
│   └── agentStore.ts         # Zustand store
├── lib/
│   └── AgentConnectionManager.ts  # WS 管理器
└── App.tsx
```
