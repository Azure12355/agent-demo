import { useState, useMemo, useEffect, useLayoutEffect, useRef } from 'react'
import { X } from 'lucide-react'
import { useAgentStore } from '../../store/agentStore'
import type { Task } from '../../types'

interface Props {
  task: Task
  onClose: () => void
}

const STATUS_STYLE: Record<string, { color: string; label: string }> = {
  pending:   { color: '#AAAAAA', label: '等待中' },
  running:   { color: '#FF8C00', label: '运行中' },
  done:      { color: '#2FBF71', label: '已完成' },
  failed:    { color: '#E23D2D', label: '失败' },
  cancelled: { color: '#AAAAAA', label: '已取消' },
}

function formatTs(ts: number): string {
  const d = new Date(ts)
  return [d.getHours(), d.getMinutes(), d.getSeconds()]
    .map(n => String(n).padStart(2, '0'))
    .join(':') + '.' + String(d.getMilliseconds()).padStart(3, '0')
}

function formatDuration(ms: number): string {
  return ms < 60000
    ? `${Math.floor(ms / 1000)}s`
    : `${Math.floor(ms / 60000)}m ${Math.floor((ms % 60000) / 1000)}s`
}

export default function TaskDetailModal({ task, onClose }: Props) {
  const [activeTab, setActiveTab] = useState<'chat' | 'steps' | 'logs'>('chat')
  const { groupMessages, privateMessages, agents } = useAgentStore()
  const logRef = useRef<HTMLDivElement>(null)

  const taskMessages = useMemo(() => {
    const allMessages = [...groupMessages, ...Object.values(privateMessages).flat()]
    return allMessages
      .filter(m => m.taskId === task.id)
      .sort((a, b) => a.timestamp - b.timestamp)
  }, [groupMessages, privateMessages, task.id])

  const agentName = agents.find(a => a.id === task.agentId)?.name ?? task.agentId
  const duration = (task.endTime ?? Date.now()) - task.startTime
  const statusStyle = STATUS_STYLE[task.status] ?? { color: '#AAAAAA', label: task.status }

  useLayoutEffect(() => {
    if (activeTab === 'logs' && logRef.current) {
      logRef.current.scrollTop = logRef.current.scrollHeight
    }
  }, [activeTab, task.rawLogs])

  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [onClose])

  const TABS = [
    { key: 'chat' as const, label: '对话' },
    { key: 'steps' as const, label: '步骤' },
    { key: 'logs' as const, label: '日志' },
  ]

  return (
    <div
      style={{
        position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.5)',
        display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000,
      }}
      onClick={onClose}
    >
      <div
        style={{
          backgroundColor: '#FFFFFF', borderRadius: '16px',
          width: '860px', maxWidth: '90vw', maxHeight: '80vh',
          display: 'flex', flexDirection: 'column',
          boxShadow: '0 24px 64px rgba(0,0,0,0.2)',
        }}
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div style={{ padding: '20px 24px', borderBottom: '1px solid #F0F0F0', flexShrink: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
              <span style={{ fontSize: '15px', fontWeight: 700, color: '#1A1A1A', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {task.title ?? task.name ?? task.id}
              </span>
              <span style={{
                padding: '2px 8px', borderRadius: '99px', fontSize: '11px', fontWeight: 500, flexShrink: 0,
                color: statusStyle.color, backgroundColor: `${statusStyle.color}18`,
              }}>
                {statusStyle.label}
              </span>
            </div>
            <button
              onClick={onClose}
              style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#AAAAAA', padding: '4px', flexShrink: 0 }}
            >
              <X size={18} />
            </button>
          </div>
          <div style={{ fontSize: '12px', color: '#AAAAAA', display: 'flex', gap: '16px', flexWrap: 'wrap' }}>
            <span>Agent: {agentName}</span>
            <span>开始: {new Date(task.startTime).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })}</span>
            <span>耗时: {formatDuration(duration)}</span>
            {task.steps?.length > 0 && <span>步骤: {task.steps.length}</span>}
            {task.rawLogs?.length ? <span>日志: {task.rawLogs.length} 条</span> : null}
          </div>
        </div>

        {/* Tabs */}
        <div style={{ display: 'flex', borderBottom: '1px solid #F0F0F0', padding: '0 24px', flexShrink: 0 }}>
          {TABS.map(({ key, label }) => (
            <button
              key={key}
              onClick={() => setActiveTab(key)}
              style={{
                padding: '12px 16px', border: 'none', background: 'none', cursor: 'pointer',
                fontSize: '13px', fontWeight: activeTab === key ? 600 : 400,
                color: activeTab === key ? '#FF5A2D' : '#888',
                borderBottom: activeTab === key ? '2px solid #FF5A2D' : '2px solid transparent',
                marginBottom: '-1px', transition: 'color 0.15s',
              }}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Content */}
        <div style={{ flex: 1, overflow: 'hidden' }}>
          {/* ── 对话 Tab ── */}
          {activeTab === 'chat' && (
            <div style={{ height: '100%', overflowY: 'auto', padding: '16px 24px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {taskMessages.length === 0 ? (
                <div style={{ textAlign: 'center', color: '#CCCCCC', padding: '48px' }}>暂无对话记录</div>
              ) : taskMessages.map(msg => {
                const isUser = msg.agentId === 'user'
                const senderName = isUser ? '用户' : (agents.find(a => a.id === msg.agentId)?.name ?? msg.agentId)
                return (
                  <div key={msg.id} style={{ display: 'flex', flexDirection: isUser ? 'row-reverse' : 'row', gap: '8px', alignItems: 'flex-start' }}>
                    <div style={{
                      maxWidth: '75%', padding: '10px 14px', borderRadius: '12px',
                      backgroundColor: isUser ? '#FF5A2D' : '#F5F5F5',
                      color: isUser ? '#FFFFFF' : '#1A1A1A',
                      fontSize: '13px', lineHeight: '1.6',
                    }}>
                      <div style={{ fontSize: '11px', color: isUser ? 'rgba(255,255,255,0.7)' : '#AAAAAA', marginBottom: '4px' }}>
                        {senderName} · {formatTs(msg.timestamp)}
                      </div>
                      <div style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{msg.content}</div>
                    </div>
                  </div>
                )
              })}
            </div>
          )}

          {/* ── 步骤 Tab ── */}
          {activeTab === 'steps' && (
            <div style={{ height: '100%', overflowY: 'auto', padding: '16px 24px' }}>
              {(!task.steps || task.steps.length === 0) ? (
                <div style={{ textAlign: 'center', color: '#CCCCCC', padding: '48px' }}>暂无步骤记录</div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column' }}>
                  {task.steps.map((step, i) => (
                    <div key={step.id} style={{ display: 'flex', gap: '16px', position: 'relative' }}>
                      {i < task.steps.length - 1 && (
                        <div style={{ position: 'absolute', left: '11px', top: '26px', bottom: '-6px', width: '2px', backgroundColor: '#F0F0F0' }} />
                      )}
                      <div style={{
                        width: '24px', height: '24px', borderRadius: '50%', flexShrink: 0, marginTop: '2px',
                        backgroundColor: step.status === 'done' ? '#2FBF71' : step.status === 'error' ? '#E23D2D' : '#FF8C00',
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        fontSize: '11px', color: '#fff', fontWeight: 700,
                      }}>
                        {step.status === 'done' ? '✓' : step.status === 'error' ? '✗' : '↻'}
                      </div>
                      <div style={{ flex: 1, paddingBottom: '16px' }}>
                        <div style={{ fontSize: '13px', fontWeight: 500, color: '#1A1A1A' }}>{step.label}</div>
                        <div style={{ fontSize: '11px', color: '#AAAAAA', marginTop: '2px' }}>
                          {step.toolName}
                          {step.endTime ? ` · ${((step.endTime - step.startTime) / 1000).toFixed(1)}s` : ' · 进行中'}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ── 日志 Tab ── */}
          {activeTab === 'logs' && (
            <div ref={logRef} style={{
              height: '100%', overflowY: 'auto', padding: '16px 24px',
              backgroundColor: '#0F0F0F', fontFamily: '"Courier New", Consolas, monospace',
              fontSize: '12px', lineHeight: '1.7',
            }}>
              {(!task.rawLogs || task.rawLogs.length === 0) ? (
                <div style={{ color: '#555', fontStyle: 'italic' }}># 暂无日志记录（日志仅在当前会话内存中保留，刷新后清空）</div>
              ) : task.rawLogs.map((log, i) => (
                <div key={i} style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  <span style={{ color: '#555', flexShrink: 0 }}>[{formatTs(log.timestamp)}]</span>
                  <span style={{ color: '#FF8C00', flexShrink: 0 }}>{log.eventType}</span>
                  <span style={{ color: '#888' }}>:</span>
                  <span style={{ color: '#8FB08F', wordBreak: 'break-all' }}>{log.raw}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
