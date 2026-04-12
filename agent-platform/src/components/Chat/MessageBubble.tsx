import { useAgentStore } from '../../store/agentStore'
import type { Message } from '../../types'
import { ThumbsUp, ThumbsDown, RefreshCw, Volume2, Copy } from 'lucide-react'

export default function MessageBubble({ msg }: { msg: Message }) {
  const agents = useAgentStore((s) => s.agents)
  const isUser = msg.agentId === 'user'
  const isSystem = msg.agentId === 'system'
  const agent = agents.find((a) => a.id === msg.agentId)

  if (isSystem) {
    return (
      <div style={{ textAlign: 'center', padding: '4px 0', fontSize: '11px', color: '#BBBBBB' }}>
        {msg.content}
      </div>
    )
  }

  if (isUser) {
    return (
      <div style={{ display: 'flex', justifyContent: 'flex-end', padding: '4px 0' }}>
        <div style={{
          backgroundColor: '#FFE8E0', color: '#1A1A1A', borderRadius: '16px 16px 4px 16px',
          padding: '10px 16px', fontSize: '14px', lineHeight: '1.6',
          maxWidth: '60%', wordBreak: 'break-word',
        }}>
          {msg.content}
        </div>
      </div>
    )
  }

  // Agent message
  return (
    <div style={{ padding: '4px 0 12px' }}>
      {/* Thinking indicator (optional) */}
      {msg.streaming && (
        <div style={{
          display: 'inline-flex', alignItems: 'center', gap: '6px',
          fontSize: '12px', color: '#AAAAAA', marginBottom: '8px',
          padding: '4px 10px', borderRadius: '99px',
          border: '1px solid #EBEBEB', backgroundColor: '#FAFAFA',
        }}>
          <span style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: '#FF5A2D', animation: 'pulse 1s infinite', display: 'inline-block' }} />
          思考中
        </div>
      )}

      {/* Agent name */}
      {agent && (
        <div style={{ fontSize: '12px', color: '#AAAAAA', marginBottom: '6px', display: 'flex', alignItems: 'center', gap: '4px' }}>
          {agent.isDispatcher && <span style={{ color: '#FF5A2D' }}>[D]</span>}
          {agent.name}
        </div>
      )}

      {/* Message content */}
      <div style={{ fontSize: '14px', lineHeight: '1.8', color: '#1A1A1A', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
        {msg.content}
        {msg.streaming && (
          <span style={{ display: 'inline-block', width: '2px', height: '14px', backgroundColor: '#333', marginLeft: '2px', animation: 'blink 1s step-end infinite', verticalAlign: 'middle' }} />
        )}
      </div>

      {/* Action buttons */}
      {!msg.streaming && (
        <div style={{ display: 'flex', gap: '2px', marginTop: '8px' }}>
          {[
            { icon: Copy, title: '复制' },
            { icon: ThumbsUp, title: '好评' },
            { icon: ThumbsDown, title: '差评' },
            { icon: RefreshCw, title: '重试' },
            { icon: Volume2, title: '朗读' },
          ].map(({ icon: Icon, title }) => (
            <button
              key={title}
              title={title}
              style={{
                width: '28px', height: '28px', borderRadius: '6px', border: 'none',
                background: 'transparent', cursor: 'pointer', display: 'flex',
                alignItems: 'center', justifyContent: 'center', color: '#BBBBBB',
              }}
              onMouseEnter={(e) => { (e.currentTarget as HTMLElement).style.backgroundColor = '#F0F0F0'; (e.currentTarget as HTMLElement).style.color = '#555' }}
              onMouseLeave={(e) => { (e.currentTarget as HTMLElement).style.backgroundColor = 'transparent'; (e.currentTarget as HTMLElement).style.color = '#BBBBBB' }}
            >
              <Icon size={14} />
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
