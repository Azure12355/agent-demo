import { Search, Plus } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { useAgentStore } from '../../store/agentStore'

export default function AgentList() {
  const { agents, activeChat, setActiveChat } = useAgentStore()
  const navigate = useNavigate()

  return (
    <div style={{
      width: '240px', display: 'flex', flexDirection: 'column',
      backgroundColor: '#F7F7F7', borderRight: '1px solid #EBEBEB', flexShrink: 0,
    }}>
      {/* Search bar — same height as GroupChat tab bar */}
      <div style={{
        height: '48px', display: 'flex', alignItems: 'center',
        padding: '0 12px', borderBottom: '1px solid #EBEBEB', flexShrink: 0,
      }}>
        <div style={{
          display: 'flex', alignItems: 'center', gap: '6px', flex: 1,
          backgroundColor: '#EFEFEF', borderRadius: '8px', padding: '6px 10px',
        }}>
          <Search size={13} color="#AAAAAA" />
          <input
            style={{
              border: 'none', background: 'transparent', outline: 'none',
              fontSize: '13px', color: '#333', width: '100%',
            }}
            placeholder="搜索"
          />
        </div>
      </div>

      {/* Conversation list */}
      <div style={{ flex: 1, overflowY: 'auto', padding: '8px 6px' }}>
        {/* New Agent button */}
        <button
          onClick={() => navigate('/connect')}
          style={{
            width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center',
            gap: '6px', padding: '8px 0', borderRadius: '8px', border: '1px dashed #DDDDDD',
            backgroundColor: 'transparent', fontSize: '12px', color: '#AAAAAA', cursor: 'pointer',
            marginBottom: '6px', transition: 'all 0.15s',
          }}
          onMouseEnter={(e) => { (e.currentTarget as HTMLElement).style.borderColor = '#FF5A2D'; (e.currentTarget as HTMLElement).style.color = '#FF5A2D'; (e.currentTarget as HTMLElement).style.backgroundColor = 'rgba(255,90,45,0.04)' }}
          onMouseLeave={(e) => { (e.currentTarget as HTMLElement).style.borderColor = '#DDDDDD'; (e.currentTarget as HTMLElement).style.color = '#AAAAAA'; (e.currentTarget as HTMLElement).style.backgroundColor = 'transparent' }}
        >
          <Plus size={13} />
          接入 Agent
        </button>

        {/* Group chat */}
        <ConvItem
          avatar={<span style={{ fontSize: '18px' }}>🦞</span>}
          name="群聊"
          sub="Agent 协作群"
          active={activeChat === 'group'}
          onClick={() => setActiveChat('group')}
          showDot
        />

        {agents.map((agent) => (
          <ConvItem
            key={agent.id}
            avatar={
              <img
                src={`https://api.dicebear.com/7.x/pixel-art/svg?seed=${agent.avatarSeed ?? agent.name}`}
                style={{ width: '36px', height: '36px', borderRadius: '50%', imageRendering: 'pixelated' }}
                alt={agent.name}
              />
            }
            name={agent.name}
            sub={agent.currentTask ?? (agent.status === 'online' ? '在线空闲' : agent.status === 'working' ? '工作中' : agent.status === 'connecting' ? '连接中' : '离线')}
            active={activeChat === agent.id}
            onClick={() => setActiveChat(agent.id)}
            status={agent.status}
          />
        ))}

        {agents.length === 0 && (
          <div style={{ padding: '20px 8px', fontSize: '11px', color: '#CCCCCC', textAlign: 'center', lineHeight: '1.6' }}>
            点击上方按钮<br />接入第一个 Agent
          </div>
        )}
      </div>
    </div>
  )
}

function ConvItem({
  avatar, name, sub, active, onClick, status, showDot,
}: {
  avatar: React.ReactNode
  name: string
  sub: string
  active: boolean
  onClick: () => void
  status?: string
  showDot?: boolean
}) {
  const DOT_COLOR: Record<string, string> = {
    online: '#2FBF71', working: '#FF5A2D', connecting: '#FFB020', offline: '#CCC', error: '#E23D2D',
  }

  return (
    <button
      onClick={onClick}
      style={{
        width: '100%', display: 'flex', alignItems: 'center', gap: '10px',
        padding: '8px 10px', border: 'none', cursor: 'pointer', textAlign: 'left',
        backgroundColor: active ? '#FFFFFF' : 'transparent',
        borderRadius: '10px', boxShadow: active ? '0 1px 4px rgba(0,0,0,0.06)' : 'none',
        transition: 'all 0.12s',
      }}
      onMouseEnter={(e) => { if (!active) (e.currentTarget as HTMLElement).style.backgroundColor = 'rgba(255,255,255,0.6)' }}
      onMouseLeave={(e) => { if (!active) (e.currentTarget as HTMLElement).style.backgroundColor = 'transparent' }}
    >
      <div style={{ position: 'relative', flexShrink: 0 }}>
        <div style={{ width: '36px', height: '36px', borderRadius: '50%', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center', backgroundColor: '#F0F0F0' }}>
          {avatar}
        </div>
        {(status || showDot) && (
          <span style={{
            position: 'absolute', bottom: '1px', right: '1px',
            width: '8px', height: '8px', borderRadius: '50%',
            backgroundColor: showDot ? '#FF5A2D' : (DOT_COLOR[status!] ?? '#CCC'),
            border: '1.5px solid #F7F7F7',
          }} />
        )}
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: '13px', fontWeight: 500, color: '#1A1A1A', marginBottom: '2px' }}>{name}</div>
        {sub && <div style={{ fontSize: '11px', color: '#AAAAAA', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{sub}</div>}
      </div>
    </button>
  )
}
