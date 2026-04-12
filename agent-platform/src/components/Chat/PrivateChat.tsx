import { useEffect, useRef } from 'react'
import { useAgentStore } from '../../store/agentStore'
import MessageBubble from './MessageBubble'
import MessageInput from './MessageInput'
import { Clock, Users } from 'lucide-react'

export default function PrivateChat({ agentId }: { agentId: string }) {
  const agents = useAgentStore((s) => s.agents)
  const messages = useAgentStore((s) => s.privateMessages[agentId] ?? [])
  const agent = agents.find((a) => a.id === agentId)
  const bottomRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  const STATUS_COLOR: Record<string, string> = {
    online: '#2FBF71', working: '#FF5A2D', connecting: '#FFB020', offline: '#CCC', error: '#E23D2D',
  }
  const STATUS_LABEL: Record<string, string> = {
    online: '在线空闲', working: '工作中', connecting: '连接中', offline: '离线', error: '连接错误',
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', backgroundColor: '#FFFFFF' }}>
      {/* Top bar */}
      <div style={{
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        padding: '0 24px', borderBottom: '1px solid #F0F0F0', flexShrink: 0,
        height: '48px',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <div style={{ position: 'relative' }}>
            <img
              src={`https://api.dicebear.com/7.x/pixel-art/svg?seed=${agent?.avatarSeed ?? agentId}`}
              style={{ width: '28px', height: '28px', borderRadius: '50%', imageRendering: 'pixelated' }}
              alt={agent?.name}
            />
            <span style={{
              position: 'absolute', bottom: '0', right: '0', width: '8px', height: '8px',
              borderRadius: '50%', backgroundColor: STATUS_COLOR[agent?.status ?? 'offline'],
              border: '1.5px solid #FFFFFF',
            }} />
          </div>
          <div>
            <span style={{ fontSize: '14px', fontWeight: 600, color: '#1A1A1A' }}>{agent?.name ?? agentId}</span>
            <span style={{ fontSize: '12px', color: STATUS_COLOR[agent?.status ?? 'offline'], marginLeft: '8px' }}>
              {STATUS_LABEL[agent?.status ?? 'offline']}
              {agent?.currentTask && ` · ${agent.currentTask}`}
            </span>
          </div>
        </div>

        <div style={{ display: 'flex', gap: '6px' }}>
          {[Clock, Users].map((Icon, i) => (
            <button
              key={i}
              style={{
                width: '28px', height: '28px', borderRadius: '6px', border: 'none',
                background: 'transparent', cursor: 'pointer', display: 'flex',
                alignItems: 'center', justifyContent: 'center', color: '#CCCCCC',
              }}
              onMouseEnter={(e) => { (e.currentTarget as HTMLElement).style.backgroundColor = '#F5F5F5'; (e.currentTarget as HTMLElement).style.color = '#888' }}
              onMouseLeave={(e) => { (e.currentTarget as HTMLElement).style.backgroundColor = 'transparent'; (e.currentTarget as HTMLElement).style.color = '#CCCCCC' }}
            >
              <Icon size={15} />
            </button>
          ))}
        </div>
      </div>

      {/* Message area */}
      <div style={{ flex: 1, overflowY: 'auto', padding: '20px 48px' }}>
        {messages.length === 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', marginTop: '80px' }}>
            <img
              src={`https://api.dicebear.com/7.x/pixel-art/svg?seed=${agent?.avatarSeed ?? agentId}`}
              style={{ width: '56px', height: '56px', borderRadius: '50%', imageRendering: 'pixelated', marginBottom: '16px' }}
              alt={agent?.name}
            />
            <p style={{ fontSize: '14px', color: '#AAAAAA', marginBottom: '4px' }}>和 {agent?.name ?? agentId} 开始对话</p>
            <p style={{ fontSize: '12px', color: '#CCCCCC' }}>发送消息，开始你们的协作</p>
          </div>
        )}
        {messages.map((msg) => <MessageBubble key={msg.id} msg={msg} />)}
        <div ref={bottomRef} />
      </div>

      <MessageInput mode={agentId} />
    </div>
  )
}
