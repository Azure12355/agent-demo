/**
 * 统一 Agent 连接器接口
 *
 * 不同类型的 Agent（OpenClaw WS、OpenAI 兼容 HTTP 等）都实现此接口。
 * AgentConnectionManager 只依赖此接口，不感知底层协议。
 */

// ─── 规范化事件 ────────────────────────────────────────────────────────────────
// 连接器将底层协议事件翻译成这些统一事件，由 AgentConnectionManager 处理

export type NormalizedEvent =
  | { type: 'connected' }
  | { type: 'disconnected'; permanent?: boolean; reason?: string }
  | { type: 'streaming_start'; text: string }     // 流式消息第一帧
  | { type: 'streaming_delta'; text: string }     // 流式消息累积更新
  | { type: 'streaming_end'; text: string; aborted?: boolean }  // 流式消息完成
  | { type: 'tool_start'; toolName: string; toolId: string }
  | { type: 'tool_end'; toolId: string }
  | { type: 'tool_error'; toolId: string }
  | { type: 'thinking_update'; text: string }     // 思考内容片段
  | { type: 'thinking_end' }
  | { type: 'working_timeout' }                   // 长时间无响应，超时
  | { type: 'agent_error'; error: string }        // Agent 执行错误（如 API 限流）
  | { type: 'raw_event'; eventType: string; data: string }  // 原始事件（用于调试日志）

// ─── 连接器接口 ────────────────────────────────────────────────────────────────

export interface IAgentConnector {
  /** 由 AgentConnectionManager 在创建后注入，用于接收规范化事件 */
  onEvent: (event: NormalizedEvent) => void

  /** 建立连接（WS: 握手；HTTP: 标记就绪，可选健康检查） */
  connect(): void

  /** 断开连接并清理资源 */
  disconnect(): void

  /**
   * 发送消息
   * @returns true 表示已发送或已入队；false 表示发送失败（如永久错误）
   */
  sendMessage(content: string): boolean
}
