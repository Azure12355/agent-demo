import { useEffect, useRef } from 'react'
import { useAgentStore } from '../../store/agentStore'
import { useDispatcherStore } from '../../store/dispatcherStore'
import MessageBubble from './MessageBubble'
import MessageInput from './MessageInput'

export default function GroupChat() {
  const messages = useAgentStore((s) => s.groupMessages)
  const pendingWorkers = useDispatcherStore(s => s.pendingWorkers)
  const isDispatching = useDispatcherStore(s => s.isDispatching())
  const bottomRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', backgroundColor: '#FFFFFF' }}>
      {/* Header */}
      <div style={{
        height: '48px', display: 'flex', alignItems: 'center',
        padding: '0 24px', borderBottom: '1px solid #F0F0F0', flexShrink: 0,
        gap: '8px',
      }}>
        <span style={{ fontSize: '18px' }}>🦞</span>
        <span style={{ fontSize: '14px', fontWeight: 600, color: '#1A1A1A' }}>群聊</span>
        <span style={{ fontSize: '12px', color: '#CCCCCC', marginLeft: '4px' }}>
          · 所有 Agent 都在这里
        </span>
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
      </div>

      {/* Message area */}
      <div style={{ flex: 1, overflowY: 'auto', padding: '20px 32px' }}>
        {messages.length === 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', marginTop: '80px' }}>
            <div style={{ fontSize: '48px', marginBottom: '16px' }}>🦞</div>
            <p style={{ fontSize: '14px', color: '#AAAAAA', marginBottom: '6px' }}>接入 Agent 后开始群聊</p>
            <p style={{ fontSize: '12px', color: '#CCCCCC' }}>使用 @ 指定某个 Agent 发送消息</p>
          </div>
        )}
        {messages.map((msg) => <MessageBubble key={msg.id} msg={msg} />)}
        <div ref={bottomRef} />
      </div>

      <MessageInput mode="group" />
    </div>
  )
}
