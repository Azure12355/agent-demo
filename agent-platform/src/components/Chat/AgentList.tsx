import { useState } from 'react'
import { Search, Plus, ChevronDown, ChevronUp, CheckCircle, Loader, AlertCircle, Clock } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { useAgentStore } from '../../store/agentStore'
import type { Task } from '../../types'

// ─── 任务队列面板 ──────────────────────────────────────────────────────────

const TASK_STATUS: Record<string, { color: string; label: string }> = {
  pending:   { color: '#FFB020', label: '等待中' },
  running:   { color: '#FF8C00', label: '执行中' },
  done:      { color: '#2FBF71', label: '已完成' },
  failed:    { color: '#E23D2D', label: '失败' },
  cancelled: { color: '#AAAAAA', label: '已取消' },
}

function TaskStatusIcon({ status }: { status: string }) {
  const size = 12
  if (status === 'running' || status === 'pending')
    return <Loader size={size} color={TASK_STATUS[status]?.color ?? '#FF8C00'} style={{ animation: 'spin 1s linear infinite', flexShrink: 0 }} />
  if (status === 'failed')
    return <AlertCircle size={size} color="#E23D2D" style={{ flexShrink: 0 }} />
  return <CheckCircle size={size} color="#2FBF71" style={{ flexShrink: 0 }} />
}

function TaskItem({ task, agentName }: { task: Task; agentName: string }) {
  const [open, setOpen] = useState(task.status === 'running' || task.status === 'pending')
  const steps = task.steps ?? []
  const statusCfg = TASK_STATUS[task.status] ?? { color: '#CCC', label: task.status }
  const duration = task.endTime ? ((task.endTime - task.startTime) / 1000).toFixed(1) + 's' : null

  return (
    <div style={{
      backgroundColor: '#FFFFFF', border: '1px solid #EFEFEF',
      borderRadius: '10px', overflow: 'hidden', marginBottom: '6px',
    }}>
      {/* Task header */}
      <button
        onClick={() => setOpen((o) => !o)}
        style={{
          width: '100%', display: 'flex', alignItems: 'flex-start', gap: '8px',
          padding: '9px 10px', border: 'none', background: 'transparent',
          cursor: 'pointer', textAlign: 'left',
        }}
      >
        <div style={{ paddingTop: '1px' }}>
          <TaskStatusIcon status={task.status} />
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{
            fontSize: '12px', fontWeight: 500, color: '#1A1A1A',
            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          }}>
            {task.title}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '2px' }}>
            <span style={{ fontSize: '10px', color: statusCfg.color }}>{statusCfg.label}</span>
            <span style={{ fontSize: '10px', color: '#CCCCCC' }}>· {agentName}</span>
            {steps.length > 0 && (
              <span style={{ fontSize: '10px', color: '#CCCCCC' }}>· {steps.length} 步</span>
            )}
            {duration && <span style={{ fontSize: '10px', color: '#CCCCCC' }}>· {duration}</span>}
          </div>
        </div>
        {steps.length > 0 && (
          open
            ? <ChevronUp size={11} color="#CCC" style={{ flexShrink: 0, marginTop: '2px' }} />
            : <ChevronDown size={11} color="#CCC" style={{ flexShrink: 0, marginTop: '2px' }} />
        )}
      </button>

      {/* Steps */}
      {open && steps.length > 0 && (
        <div style={{ borderTop: '1px solid #F5F5F5', padding: '4px 0 6px' }}>
          {steps.map((step, i) => (
            <div key={step.id} style={{ display: 'flex', alignItems: 'flex-start', gap: '8px', padding: '3px 10px 3px 28px' }}>
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', flexShrink: 0, width: '14px' }}>
                {step.status === 'running'
                  ? <Loader size={10} color="#FF8C00" style={{ animation: 'spin 1s linear infinite' }} />
                  : step.status === 'error'
                    ? <AlertCircle size={10} color="#E23D2D" />
                    : <div style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: '#2FBF71', marginTop: '2px' }} />
                }
                {i < steps.length - 1 && (
                  <div style={{ width: '1px', flex: 1, minHeight: '8px', backgroundColor: '#ECECEC', marginTop: '2px' }} />
                )}
              </div>
              <div style={{ flex: 1, minWidth: 0, paddingBottom: i < steps.length - 1 ? '4px' : 0 }}>
                <span style={{
                  fontSize: '11px',
                  color: step.status === 'running' ? '#FF8C00' : step.status === 'error' ? '#E23D2D' : '#888',
                  fontWeight: step.status === 'running' ? 500 : 400,
                }}>
                  {step.label}
                </span>
                {step.endTime && step.status === 'done' && (
                  <span style={{ fontSize: '10px', color: '#CCCCCC', marginLeft: '4px' }}>
                    {((step.endTime - step.startTime) / 1000).toFixed(1)}s
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function TaskQueuePanel() {
  const tasks = useAgentStore((s) => s.tasks)
  const agents = useAgentStore((s) => s.agents)
  const [collapsed, setCollapsed] = useState(false)

  const getAgentName = (id: string) => agents.find((a) => a.id === id)?.name ?? id

  // 运行中排前面，其次按时间倒序
  const sorted = [...tasks].sort((a, b) => {
    const order = { running: 0, pending: 1, failed: 2, done: 3, cancelled: 4 }
    const oa = order[a.status as keyof typeof order] ?? 5
    const ob = order[b.status as keyof typeof order] ?? 5
    if (oa !== ob) return oa - ob
    return b.startTime - a.startTime
  })

  const runningCount = tasks.filter((t) => t.status === 'running' || t.status === 'pending').length

  return (
    <div style={{
      flexShrink: 0, borderTop: '1px solid #EBEBEB',
      backgroundColor: '#F7F7F7',
    }}>
      {/* Panel header */}
      <button
        onClick={() => setCollapsed((c) => !c)}
        style={{
          width: '100%', display: 'flex', alignItems: 'center', gap: '6px',
          padding: '10px 12px', border: 'none', background: 'transparent',
          cursor: 'pointer', textAlign: 'left',
        }}
      >
        <Clock size={12} color="#AAAAAA" />
        <span style={{ fontSize: '11px', fontWeight: 600, color: '#AAAAAA', flex: 1, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
          任务队列
        </span>
        {runningCount > 0 && (
          <span style={{
            fontSize: '10px', fontWeight: 600,
            backgroundColor: '#FF8C00', color: '#FFFFFF',
            padding: '1px 6px', borderRadius: '99px', lineHeight: '16px',
          }}>
            {runningCount}
          </span>
        )}
        {collapsed
          ? <ChevronUp size={11} color="#CCCCCC" />
          : <ChevronDown size={11} color="#CCCCCC" />}
      </button>

      {/* Task list */}
      {!collapsed && (
        <div style={{
          maxHeight: '260px', overflowY: 'auto',
          padding: '0 8px 8px',
        }}>
          {sorted.length === 0 ? (
            <div style={{ fontSize: '11px', color: '#CCCCCC', textAlign: 'center', padding: '12px 0' }}>
              暂无任务记录
            </div>
          ) : (
            sorted.map((task) => (
              <TaskItem key={task.id} task={task} agentName={getAgentName(task.agentId)} />
            ))
          )}
        </div>
      )}
    </div>
  )
}

// ─── AgentList ─────────────────────────────────────────────────────────────

export default function AgentList() {
  const { agents, activeChat, setActiveChat } = useAgentStore()
  const navigate = useNavigate()

  return (
    <div style={{
      width: '240px', display: 'flex', flexDirection: 'column',
      backgroundColor: '#F7F7F7', borderRight: '1px solid #EBEBEB', flexShrink: 0,
    }}>
      {/* Search bar */}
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
      <div style={{ flex: 1, overflowY: 'auto', padding: '8px 6px', minHeight: 0 }}>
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
            isDispatcher={agent.isDispatcher}
          />
        ))}

        {agents.length === 0 && (
          <div style={{ padding: '20px 8px', fontSize: '11px', color: '#CCCCCC', textAlign: 'center', lineHeight: '1.6' }}>
            点击上方按钮<br />接入第一个 Agent
          </div>
        )}
      </div>

      {/* 任务队列 — 固定在底部 */}
      <TaskQueuePanel />
    </div>
  )
}

function ConvItem({
  avatar, name, sub, active, onClick, status, showDot, isDispatcher,
}: {
  avatar: React.ReactNode
  name: string
  sub: string
  active: boolean
  onClick: () => void
  status?: string
  showDot?: boolean
  isDispatcher?: boolean
}) {
  const DOT_COLOR: Record<string, string> = {
    online: '#2FBF71', working: '#FF5A2D', connecting: '#FFB020', offline: '#CCC', error: '#E23D2D',
  }

  return (
    <button
      onClick={onClick}
      style={{
        width: '100%', display: 'flex', alignItems: 'center', gap: '10px',
        padding: '8px 10px', cursor: 'pointer', textAlign: 'left',
        backgroundColor: active ? (isDispatcher ? 'rgba(99,102,241,0.08)' : '#FFFFFF') : 'transparent',
        borderRadius: '10px',
        boxShadow: active ? (isDispatcher ? '0 1px 6px rgba(99,102,241,0.15)' : '0 1px 4px rgba(0,0,0,0.06)') : 'none',
        border: isDispatcher ? `1px solid ${active ? 'rgba(99,102,241,0.25)' : 'transparent'}` : '1px solid transparent',
        transition: 'all 0.12s',
      }}
      onMouseEnter={(e) => { if (!active) e.currentTarget.style.backgroundColor = isDispatcher ? 'rgba(99,102,241,0.05)' : 'rgba(255,255,255,0.6)' }}
      onMouseLeave={(e) => { if (!active) e.currentTarget.style.backgroundColor = 'transparent' }}
    >
      <div style={{ position: 'relative', flexShrink: 0 }}>
        <div style={{ width: '36px', height: '36px', borderRadius: '50%', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center', backgroundColor: '#F0F0F0', boxShadow: isDispatcher ? '0 0 0 2px #6366F1, 0 0 8px rgba(99,102,241,0.4)' : 'none' }}>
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
        <div style={{ fontSize: '13px', fontWeight: 500, color: isDispatcher ? '#4F46E5' : '#1A1A1A', marginBottom: '2px', display: 'flex', alignItems: 'center', gap: '4px' }}>
          {name}
          {isDispatcher && (
            <span style={{ fontSize: '9px', backgroundColor: '#6366F1', color: '#FFF', padding: '1px 5px', borderRadius: '4px', fontWeight: 600, letterSpacing: '0.3px' }}>
              调度
            </span>
          )}
        </div>
        {sub && <div style={{ fontSize: '11px', color: '#AAAAAA', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{sub}</div>}
      </div>
    </button>
  )
}
