import { useState, useMemo } from 'react'
import { useAgentStore } from '../../store/agentStore'
import type { Message } from '../../types'
import { ThumbsUp, ThumbsDown, RefreshCw, Volume2, Copy, ChevronDown, ChevronUp, CheckCircle, Loader, AlertCircle } from 'lucide-react'
import { marked } from 'marked'
import { withAlpha } from '../../lib/agentColors'

marked.setOptions({ breaks: true })

function renderMarkdown(content: string): string {
  try { return marked.parse(content) as string } catch { return content }
}

const STATUS_COLOR: Record<string, string> = {
  online: '#2FBF71', working: '#FF5A2D', connecting: '#FFB020', offline: '#CCC', error: '#E23D2D',
}
const STATUS_LABEL: Record<string, string> = {
  online: '在线空闲', working: '回复中', connecting: '连接中', offline: '离线', error: '错误',
}

// 工具步骤图标
function StepIcon({ status, toolName }: { status: string; toolName: string }) {
  const size = 12
  if (status === 'running') return <Loader size={size} color="#FF8C00" style={{ animation: 'spin 1s linear infinite', flexShrink: 0 }} />
  if (status === 'error') return <AlertCircle size={size} color="#E23D2D" style={{ flexShrink: 0 }} />
  // done — 根据工具类型选 emoji
  const name = toolName.toLowerCase()
  let emoji = '✓'
  if (name.includes('browser') || name.includes('web') || name.includes('fetch') || name.includes('http')) emoji = '🌐'
  else if (name.includes('file') || name.includes('read') || name.includes('write')) emoji = '📄'
  else if (name.includes('search') || name.includes('memory')) emoji = '🔍'
  else if (name.includes('code') || name.includes('bash') || name.includes('python') || name.includes('run')) emoji = '⚙️'
  else if (name.includes('image') || name.includes('ocr') || name.includes('screenshot')) emoji = '🖼️'
  else if (name.includes('agent') || name.includes('spawn') || name.includes('delegate')) emoji = '🤖'
  return <span style={{ fontSize: '12px', lineHeight: 1, flexShrink: 0 }}>{emoji}</span>
}

export default function MessageBubble({ msg }: { msg: Message }) {
  const agents = useAgentStore((s) => s.agents)
  const tasks = useAgentStore((s) => s.tasks)
  const [stepsOpen, setStepsOpen] = useState(true)

  const isUser = msg.agentId === 'user'
  const isSystem = msg.agentId === 'system'
  const agent = agents.find((a) => a.id === msg.agentId)
  const html = useMemo(() => renderMarkdown(msg.content), [msg.content])

  // 关联的任务
  const task = msg.taskId ? tasks.find((t) => t.id === msg.taskId) : null
  const steps = task?.steps ?? []

  const isDispatch = msg.type === 'dispatch'
  const isReport = msg.type === 'report'

  if (isDispatch || isReport) {
    const meta = msg.dispatchMeta
    const fromAgent = agents.find(a => a.id === meta?.fromAgentId)
    const toAgent = agents.find(a => a.id === meta?.toAgentId)
    const fromName = fromAgent?.name ?? meta?.fromAgentId ?? '?'
    const toName = toAgent?.name ?? meta?.toAgentId ?? '?'
    const accentColor = isDispatch ? '#6366F1' : '#10B981'
    const bgColor = isDispatch ? 'rgba(99,102,241,0.05)' : 'rgba(16,185,129,0.05)'
    const icon = isDispatch ? '🔀' : '📬'
    const label = isDispatch ? '委派' : '汇报'

    return (
      <div style={{
        margin: '6px 0',
        borderLeft: `4px solid ${accentColor}`,
        backgroundColor: bgColor,
        borderRadius: '0 10px 10px 0',
        padding: '8px 14px',
        display: 'flex',
        flexDirection: 'column',
        gap: '3px',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <span style={{ fontSize: '13px' }}>{icon}</span>
          <span style={{ fontSize: '12px', fontWeight: 600, color: accentColor }}>
            {fromName} {label} → {toName}
          </span>
          <span style={{ fontSize: '11px', color: '#CCCCCC', marginLeft: 'auto' }}>
            {new Date(msg.timestamp).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}
          </span>
        </div>
        {meta?.instruction && (
          <div style={{
            fontSize: '12px', color: '#888',
            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          }}>
            {meta.instruction}
          </div>
        )}
      </div>
    )
  }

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
          maxWidth: '60%', wordBreak: 'break-word', whiteSpace: 'pre-wrap',
        }}>
          {msg.content}
        </div>
      </div>
    )
  }

  // Agent message
  const themeColor = agent?.themeColor ?? '#6366F1'
  const statusColor = STATUS_COLOR[agent?.status ?? 'offline']
  const statusLabel = STATUS_LABEL[agent?.status ?? 'offline']
  const hasSteps = steps.length > 0
  const runningStep = steps.find((s) => s.status === 'running')
  const taskDone = task?.status === 'done' || task?.status === 'failed'

  return (
    <div style={{ padding: '6px 0 14px', display: 'flex', gap: '12px', alignItems: 'flex-start' }}>
      {/* Avatar column */}
      <div style={{ flexShrink: 0, paddingTop: '2px' }}>
        <div style={{ position: 'relative' }}>
          <img
            src={`https://api.dicebear.com/7.x/pixel-art/svg?seed=${agent?.avatarSeed ?? msg.agentId}`}
            style={{ width: '36px', height: '36px', borderRadius: '50%', imageRendering: 'pixelated', display: 'block' }}
            alt={agent?.name}
          />
          <span style={{
            position: 'absolute', bottom: '0', right: '0',
            width: '10px', height: '10px', borderRadius: '50%',
            backgroundColor: statusColor, border: '2px solid #FFFFFF',
          }} />
        </div>
      </div>

      {/* Content column */}
      <div style={{ flex: 1, minWidth: 0 }}>
        {/* Agent header */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
          <span style={{ fontSize: '14px', fontWeight: 600, color: '#1A1A1A' }}>
            {agent?.name ?? msg.agentId}
          </span>
          {agent?.isDispatcher && (
            <span style={{
              fontSize: '10px', backgroundColor: withAlpha(themeColor, 0.1), color: themeColor,
              padding: '1px 6px', borderRadius: '4px', fontWeight: 500,
            }}>调度</span>
          )}
          {msg.streaming ? (
            <span style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '11px', color: themeColor }}>
              <span style={{
                width: '5px', height: '5px', borderRadius: '50%', backgroundColor: themeColor,
                display: 'inline-block', animation: 'pulse 1s infinite',
              }} />
              回复中
            </span>
          ) : agent?.status === 'online' ? (
            <span style={{ fontSize: '11px', color: '#2FBF71' }}>● {statusLabel}</span>
          ) : null}
          <span style={{ fontSize: '11px', color: '#CCCCCC', marginLeft: 'auto' }}>
            {new Date(msg.timestamp).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}
          </span>
        </div>

        {/* Quote bubble */}
        {msg.replyToContent && (
          <div style={{
            borderLeft: `3px solid ${themeColor}`, backgroundColor: withAlpha(themeColor, 0.05),
            borderRadius: '0 8px 8px 0', padding: '5px 10px', marginBottom: '8px',
            fontSize: '12px', color: '#999', maxWidth: '100%',
            overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis',
          }}>
            <span style={{ color: themeColor, fontWeight: 500, marginRight: '4px' }}>你：</span>
            {msg.replyToContent}
          </div>
        )}

        {/* ─── 任务步骤 inline 展示 ─────────────────────────────── */}
        {(hasSteps || (msg.streaming && task?.status === 'running')) && (
          <div style={{
            backgroundColor: '#FAFAFA', border: '1px solid #EFEFEF',
            borderRadius: '10px', marginBottom: '10px', overflow: 'hidden',
          }}>
            {/* 步骤头 */}
            <button
              onClick={() => setStepsOpen((o) => !o)}
              style={{
                width: '100%', display: 'flex', alignItems: 'center', gap: '8px',
                padding: '8px 12px', border: 'none', background: 'transparent',
                cursor: 'pointer', textAlign: 'left',
              }}
            >
              {/* 总状态图标 */}
              {taskDone ? (
                <CheckCircle size={13} color="#2FBF71" style={{ flexShrink: 0 }} />
              ) : (
                <Loader size={13} color="#FF8C00" style={{ animation: 'spin 1s linear infinite', flexShrink: 0 }} />
              )}
              <span style={{ fontSize: '12px', color: '#888', flex: 1 }}>
                {taskDone
                  ? `已完成 ${steps.length} 个步骤`
                  : runningStep
                    ? runningStep.label
                    : `执行中… (${steps.length} 步)`}
              </span>
              {hasSteps && (
                stepsOpen
                  ? <ChevronUp size={12} color="#CCC" style={{ flexShrink: 0 }} />
                  : <ChevronDown size={12} color="#CCC" style={{ flexShrink: 0 }} />
              )}
            </button>

            {/* 步骤列表 */}
            {stepsOpen && hasSteps && (
              <div style={{ borderTop: '1px solid #EFEFEF', padding: '6px 0' }}>
                {steps.map((step, i) => (
                  <div
                    key={step.id}
                    style={{
                      display: 'flex', alignItems: 'center', gap: '8px',
                      padding: '5px 12px',
                      backgroundColor: step.status === 'running' ? 'rgba(255,140,0,0.04)' : 'transparent',
                    }}
                  >
                    {/* 连线 */}
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', flexShrink: 0, width: '16px' }}>
                      <StepIcon status={step.status} toolName={step.toolName} />
                      {i < steps.length - 1 && (
                        <div style={{ width: '1px', height: '12px', backgroundColor: '#E8E8E8', marginTop: '3px' }} />
                      )}
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <span style={{
                        fontSize: '12px',
                        color: step.status === 'running' ? '#FF8C00' : step.status === 'error' ? '#E23D2D' : '#666',
                        fontWeight: step.status === 'running' ? 500 : 400,
                      }}>
                        {step.label}
                      </span>
                    </div>
                    {step.endTime && step.status === 'done' && (
                      <span style={{ fontSize: '10px', color: '#CCC', flexShrink: 0 }}>
                        {((step.endTime - step.startTime) / 1000).toFixed(1)}s
                      </span>
                    )}
                    {step.status === 'running' && (
                      <span style={{ fontSize: '10px', color: '#FF8C00', flexShrink: 0, animation: 'pulse 1s infinite' }}>
                        进行中
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Message content */}
        <div
          className="md-content"
          style={{ fontSize: '14px', lineHeight: '1.8', color: '#1A1A1A', wordBreak: 'break-word' }}
          dangerouslySetInnerHTML={{
            __html: html + (msg.streaming ? '<span class="cursor-blink"></span>' : '')
          }}
        />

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
    </div>
  )
}
