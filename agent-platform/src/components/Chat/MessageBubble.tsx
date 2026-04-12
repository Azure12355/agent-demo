import { useAgentStore } from '../../store/agentStore'
import type { Message } from '../../types'
import { ThumbsUp, ThumbsDown, RefreshCw, Volume2, Copy } from 'lucide-react'
import { marked } from 'marked'
import { useMemo } from 'react'

marked.setOptions({ breaks: true })

function renderMarkdown(content: string): string {
  try {
    return marked.parse(content) as string
  } catch {
    return content
  }
}

const STATUS_COLOR: Record<string, string> = {
  online: '#2FBF71', working: '#FF5A2D', connecting: '#FFB020', offline: '#CCC', error: '#E23D2D',
}
const STATUS_LABEL: Record<string, string> = {
  online: '在线空闲', working: '回复中', connecting: '连接中', offline: '离线', error: '错误',
}

export default function MessageBubble({ msg }: { msg: Message }) {
  const agents = useAgentStore((s) => s.agents)
  const isUser = msg.agentId === 'user'
  const isSystem = msg.agentId === 'system'
  const agent = agents.find((a) => a.id === msg.agentId)
  const html = useMemo(() => renderMarkdown(msg.content), [msg.content])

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
  const statusColor = STATUS_COLOR[agent?.status ?? 'offline']
  const statusLabel = STATUS_LABEL[agent?.status ?? 'offline']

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
            backgroundColor: statusColor,
            border: '2px solid #FFFFFF',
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
              fontSize: '10px', backgroundColor: 'rgba(255,90,45,0.1)', color: '#FF5A2D',
              padding: '1px 6px', borderRadius: '4px', fontWeight: 500,
            }}>调度</span>
          )}
          {/* 状态 badge：仅在 streaming 时显示"回复中"，否则不显示 working */}
          {msg.streaming ? (
            <span style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '11px', color: '#FF5A2D' }}>
              <span style={{
                width: '5px', height: '5px', borderRadius: '50%', backgroundColor: '#FF5A2D',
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

        {/* Quote bubble (Telegram-style) */}
        {msg.replyToContent && (
          <div style={{
            borderLeft: '3px solid #FF5A2D',
            backgroundColor: 'rgba(255,90,45,0.05)',
            borderRadius: '0 8px 8px 0',
            padding: '5px 10px',
            marginBottom: '8px',
            fontSize: '12px',
            color: '#999',
            maxWidth: '100%',
            overflow: 'hidden',
            whiteSpace: 'nowrap',
            textOverflow: 'ellipsis',
          }}>
            <span style={{ color: '#FF5A2D', fontWeight: 500, marginRight: '4px' }}>你：</span>
            {msg.replyToContent}
          </div>
        )}

        {/* Message content (Markdown) */}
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
