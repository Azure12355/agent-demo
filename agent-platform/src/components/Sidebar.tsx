import { NavLink } from 'react-router-dom'
import { MessageSquare, Clock, Link2, Settings, HelpCircle, Smartphone, LayoutGrid } from 'lucide-react'
import { useAgentStore } from '../store/agentStore'

const TOP_NAV = [
  { to: '/chat', icon: MessageSquare, label: '对话' },
  { to: '/studio', icon: LayoutGrid, label: '工作室' },
  { to: '/tasks', icon: Clock, label: '任务' },
  { to: '/connect', icon: Link2, label: '接入' },
]

const BOTTOM_NAV = [
  { to: '/help', icon: HelpCircle },
  { to: '/mobile', icon: Smartphone },
  { to: '/settings', icon: Settings },
]

export default function Sidebar() {
  const agents = useAgentStore((s) => s.agents)
  const firstAgent = agents[0]

  return (
    <aside style={{
      width: '64px', display: 'flex', flexDirection: 'column', alignItems: 'center',
      padding: '12px 0', backgroundColor: '#F7F7F7',
      borderRight: '1px solid #EBEBEB', flexShrink: 0, gap: '2px',
    }}>
      {/* User avatar */}
      <div style={{ marginBottom: '16px' }}>
        <img
          src={firstAgent
            ? `https://api.dicebear.com/7.x/pixel-art/svg?seed=${firstAgent.avatarSeed ?? firstAgent.name}`
            : `https://api.dicebear.com/7.x/pixel-art/svg?seed=user`}
          style={{ width: '36px', height: '36px', borderRadius: '50%', imageRendering: 'pixelated' }}
          alt="me"
        />
      </div>

      {/* Top nav */}
      {TOP_NAV.map(({ to, icon: Icon, label }) => (
        <NavLink
          key={to}
          to={to}
          style={({ isActive }) => ({
            display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
            width: '48px', height: '48px', borderRadius: '10px', gap: '3px',
            textDecoration: 'none',
            backgroundColor: isActive ? '#FFFFFF' : 'transparent',
            color: isActive ? '#FF5A2D' : '#999999',
            transition: 'all 0.15s',
          })}
        >
          <Icon size={18} />
          <span style={{ fontSize: '10px', fontWeight: 500 }}>{label}</span>
        </NavLink>
      ))}

      {/* Bottom nav */}
      <div style={{ marginTop: 'auto', display: 'flex', flexDirection: 'column', gap: '2px' }}>
        {BOTTOM_NAV.map(({ to, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
            style={({ isActive }) => ({
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              width: '48px', height: '44px', borderRadius: '10px',
              textDecoration: 'none',
              color: isActive ? '#FF5A2D' : '#BBBBBB',
              transition: 'all 0.15s',
            })}
          >
            <Icon size={18} />
          </NavLink>
        ))}
      </div>
    </aside>
  )
}
