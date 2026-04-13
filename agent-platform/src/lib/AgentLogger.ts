/**
 * AgentLogger — 前端日志客户端
 *
 * 将 Agent 运行过程中的关键事件增量发送到 agent-bridge /v1/logs，
 * bridge 写入 logs/ 目录下的对应文件：
 *   - agents.log   → 所有 Agent 状态变化 & 消息收发
 *   - dispatch.log → 调度编排流程（任务分发、Worker 汇报、轮次摘要）
 *   - bridge.log   → bridge 自身 console 输出（bridge 侧写入）
 *
 * 采用批量队列 + 100ms 防抖，减少网络请求数。
 */

const BRIDGE_LOG_URL = 'http://localhost:3001/v1/logs'
const FLUSH_INTERVAL_MS = 200

interface LogEntry {
  channel: string
  line: string
}

class AgentLoggerClass {
  private queue: LogEntry[] = []
  private timer: ReturnType<typeof setTimeout> | null = null
  private enabled = true

  /** 追加一条日志（立即进队列，定时批量发送） */
  log(channel: 'agents' | 'dispatch' | string, line: string) {
    if (!this.enabled) return
    this.queue.push({ channel, line })
    if (!this.timer) {
      this.timer = setTimeout(() => this._flush(), FLUSH_INTERVAL_MS)
    }
  }

  // ── 便捷方法 ──────────────────────────────────────────────────────────────

  /** Agent 状态变化 */
  agentStatus(agentId: string, agentName: string, status: string, extra?: string) {
    this.log('agents', `[STATUS] ${agentName}(${agentId.slice(0, 8)}) → ${status}${extra ? ' | ' + extra : ''}`)
  }

  /** Agent 收到 / 发出消息 */
  agentMessage(dir: 'IN' | 'OUT', agentName: string, content: string, maxLen = 200) {
    const preview = content.length > maxLen ? content.slice(0, maxLen) + `…(${content.length}字)` : content
    this.log('agents', `[MSG-${dir}] ${agentName} | ${preview.replace(/\n/g, '↵')}`)
  }

  /** 流式输出片段 */
  agentStreaming(agentName: string, phase: 'start' | 'delta' | 'end', content: string) {
    if (phase === 'delta') return  // delta 太频繁，只记 start/end
    const preview = content.length > 100 ? content.slice(0, 100) + `…(${content.length}字)` : content
    this.log('agents', `[STREAM-${phase.toUpperCase()}] ${agentName} | ${preview.replace(/\n/g, '↵')}`)
  }

  /** 工具调用 */
  agentTool(agentName: string, phase: 'start' | 'end' | 'error', toolName: string) {
    this.log('agents', `[TOOL-${phase.toUpperCase()}] ${agentName} | ${toolName}`)
  }

  /** 任务创建 / 完成 / 失败 */
  task(event: 'create' | 'done' | 'failed', taskId: string, agentName: string, title: string) {
    this.log('agents', `[TASK-${event.toUpperCase()}] ${agentName}(${taskId.slice(0, 8)}) | ${title.slice(0, 100)}`)
  }

  /** 调度：Dispatcher 决策 */
  dispatchDecision(dispatcher: string, content: string) {
    const preview = content.length > 300 ? content.slice(0, 300) + `…(${content.length}字)` : content
    this.log('dispatch', `[DECISION] ${dispatcher} | ${preview.replace(/\n/g, '↵')}`)
  }

  /** 调度：派发任务给 Worker */
  dispatchWorker(from: string, to: string, instruction: string) {
    const preview = instruction.length > 200 ? instruction.slice(0, 200) + `…` : instruction
    this.log('dispatch', `[DISPATCH] ${from} → ${to} | ${preview.replace(/\n/g, '↵')}`)
  }

  /** 调度：Worker 汇报 */
  dispatchReport(from: string, to: string, reply: string) {
    const preview = reply.length > 200 ? reply.slice(0, 200) + `…(${reply.length}字)` : reply
    this.log('dispatch', `[REPORT] ${from} → ${to} | ${preview.replace(/\n/g, '↵')}`)
  }

  /** 调度：轮次开始 / 结束 */
  dispatchRound(event: 'start' | 'complete' | 'summary', round: number, info?: string) {
    this.log('dispatch', `[ROUND-${event.toUpperCase()}] 第${round}轮${info ? ' | ' + info : ''}`)
  }

  /** 调度：整体完成 */
  dispatchFinal(dispatcher: string, finalReply: string) {
    const preview = finalReply.length > 200 ? finalReply.slice(0, 200) + `…` : finalReply
    this.log('dispatch', `[FINAL] ${dispatcher} | ${preview.replace(/\n/g, '↵')}`)
  }

  /** 连接事件 */
  connection(event: 'connect' | 'disconnect' | 'error', agentName: string, reason?: string) {
    this.log('agents', `[CONN-${event.toUpperCase()}] ${agentName}${reason ? ' | ' + reason : ''}`)
  }

  // ── 内部：批量发送 ─────────────────────────────────────────────────────────

  private async _flush() {
    this.timer = null
    if (this.queue.length === 0) return
    const batch = this.queue.splice(0)
    try {
      await fetch(BRIDGE_LOG_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(batch),
        signal: AbortSignal.timeout(3000),
      })
    } catch {
      // bridge 未启动时静默失败，不影响主流程
    }
  }
}

export const AgentLogger = new AgentLoggerClass()
