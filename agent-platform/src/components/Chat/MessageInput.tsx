import { useState, useRef, useEffect, useCallback } from 'react'
import { useAgentStore } from '../../store/agentStore'
import { agentManager } from '../../lib/AgentConnectionManager'
import type { Message } from '../../types'
import { ChevronDown } from 'lucide-react'
import { useDispatcherStore } from '../../store/dispatcherStore'
import { buildDispatcherMessage } from '../../lib/dispatcherProtocol'

export default function MessageInput({ mode, forceCompact }: { mode: 'group' | string; forceCompact?: boolean }) {
  const [text, setText] = useState('')
  const [atSuggest, setAtSuggest] = useState<{ id: string; name: string }[]>([])
  const [atIndex, setAtIndex] = useState(0)
  const [autoCompact, setAutoCompact] = useState(false)
  const [isComposing, setIsComposing] = useState(false)  // 中文输入法组合状态
  const compact = forceCompact ?? autoCompact
  const toolbarRef = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const agents = useAgentStore((s) => s.agents)
  const dispatcherStore = useDispatcherStore()
  const dispatcher = agents.find(a => a.isDispatcher)
  const { addGroupMessage, addPrivateMessage } = useAgentStore()

  useEffect(() => {
    if (forceCompact !== undefined) return
    const el = toolbarRef.current
    if (!el) return
    const ro = new ResizeObserver(() => {
      setAutoCompact(el.clientWidth < 380)
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [forceCompact])

  // 重置 @ 建议索引
  useEffect(() => { setAtIndex(0) }, [atSuggest])

  const handleChange = (v: string) => {
    setText(v)
    const match = v.match(/@(\w*)$/)
    if (match) {
      const q = match[1].toLowerCase()
      setAtSuggest(
        agents
          .filter((a) => a.name.toLowerCase().includes(q))
          .map((a) => ({ id: a.id, name: a.name }))
      )
    } else {
      setAtSuggest([])
    }
  }

  const handleSend = useCallback(() => {
    const content = text.trim()
    if (!content) return
    const msgId = crypto.randomUUID()
    const userMsg: Message = { id: msgId, agentId: 'user', content, timestamp: Date.now(), type: 'text' }
    if (mode === 'group') {
      addGroupMessage(userMsg)
      const atMatch = content.match(/@(\S+)/)
      const target = atMatch ? agents.find((a) => a.name === atMatch[1])?.id : undefined
      // 有 Dispatcher 且在线时，记录原始消息并走调度模式
      if (dispatcher && (dispatcher.status === 'online' || dispatcher.status === 'working') && !target) {
        // 记录本轮用户原始消息，供后续 Worker 上下文注入使用
        useDispatcherStore.getState().startDispatch([], content, dispatcher.id)
        const groupMessages = useAgentStore.getState().groupMessages
        const injected = buildDispatcherMessage(content, dispatcher, agents, groupMessages)
        agentManager.broadcast(injected, dispatcher.id, msgId)
      } else {
        agentManager.broadcast(content, target, msgId)
      }
    } else {
      addPrivateMessage(mode, userMsg)
      agentManager.sendToAgent(mode, content, msgId)
    }
    setText('')
    setAtSuggest([])
    // 重置 textarea 高度
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto'
    }
  }, [text, mode, agents, addGroupMessage, addPrivateMessage])

  const insertAt = (name: string) => {
    setText((t) => t.replace(/@\w*$/, `@${name} `))
    setAtSuggest([])
    textareaRef.current?.focus()
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // 中文输入法组合中，不处理任何按键
    if (isComposing) return

    // @ 建议导航
    if (atSuggest.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        setAtIndex((i) => (i + 1) % atSuggest.length)
        return
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault()
        setAtIndex((i) => (i - 1 + atSuggest.length) % atSuggest.length)
        return
      }
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        insertAt(atSuggest[atIndex].name)
        return
      }
      if (e.key === 'Escape') {
        setAtSuggest([])
        return
      }
    }

    // Enter 发送（Shift+Enter 换行）
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSend()
    }
  }

  const STATUS_COLOR: Record<string, string> = {
    online: '#2FBF71', working: '#FF5A2D', connecting: '#FFB020', offline: '#CCC', error: '#E23D2D',
  }

  return (
    <div style={{ padding: '0 24px 20px', position: 'relative' }}>
      {/* @ 建议面板 */}
      {atSuggest.length > 0 && (
        <div style={{
          position: 'absolute', bottom: '100%', left: '24px', marginBottom: '6px',
          backgroundColor: '#FFFFFF', border: '1px solid #E8E8E8', borderRadius: '12px',
          overflow: 'hidden', boxShadow: '0 8px 24px rgba(0,0,0,0.10)', minWidth: '200px',
          zIndex: 100,
        }}>
          <div style={{ padding: '6px', display: 'flex', flexDirection: 'column', gap: '2px' }}>
            {atSuggest.map((a, i) => {
              const agent = agents.find((ag) => ag.id === a.id)
              const isActive = i === atIndex
              return (
                <button
                  key={a.id}
                  onMouseDown={(e) => { e.preventDefault(); insertAt(a.name) }}
                  onMouseEnter={() => setAtIndex(i)}
                  style={{
                    display: 'flex', alignItems: 'center', gap: '10px',
                    width: '100%', textAlign: 'left', padding: '8px 10px',
                    borderRadius: '8px', border: 'none', cursor: 'pointer',
                    backgroundColor: isActive ? '#FFF3EF' : 'transparent',
                    transition: 'background-color 0.1s',
                  }}
                >
                  <div style={{ position: 'relative', flexShrink: 0 }}>
                    <img
                      src={`https://api.dicebear.com/7.x/pixel-art/svg?seed=${agent?.avatarSeed ?? a.name}`}
                      style={{ width: '28px', height: '28px', borderRadius: '50%', imageRendering: 'pixelated', display: 'block' }}
                      alt={a.name}
                    />
                    <span style={{
                      position: 'absolute', bottom: 0, right: 0,
                      width: '8px', height: '8px', borderRadius: '50%',
                      backgroundColor: STATUS_COLOR[agent?.status ?? 'offline'],
                      border: '1.5px solid #FFF3EF',
                    }} />
                  </div>
                  <div>
                    <div style={{ fontSize: '13px', fontWeight: 600, color: isActive ? '#FF5A2D' : '#1A1A1A' }}>
                      @{a.name}
                    </div>
                    <div style={{ fontSize: '11px', color: '#AAAAAA', marginTop: '1px' }}>
                      {agent?.status === 'online' ? '在线空闲' : agent?.status === 'working' ? '工作中' : agent?.status === 'connecting' ? '连接中' : '离线'}
                    </div>
                  </div>
                  {isActive && (
                    <span style={{ marginLeft: 'auto', fontSize: '11px', color: '#CCCCCC' }}>↵ 确认</span>
                  )}
                </button>
              )
            })}
          </div>
          <div style={{ borderTop: '1px solid #F5F5F5', padding: '6px 12px', fontSize: '11px', color: '#CCCCCC', display: 'flex', gap: '12px' }}>
            <span>↑↓ 导航</span>
            <span>↵ / 空格 确认</span>
            <span>Esc 关闭</span>
          </div>
        </div>
      )}

      {/* 输入框 */}
      <div style={{
        backgroundColor: '#FFFFFF', border: '1px solid #E8E8E8', borderRadius: '14px',
        boxShadow: '0 1px 6px rgba(0,0,0,0.04)',
      }}>
        <textarea
          ref={textareaRef}
          style={{
            width: '100%', border: 'none', outline: 'none', resize: 'none',
            padding: '14px 16px 8px', fontSize: '14px', color: '#1A1A1A',
            backgroundColor: 'transparent', lineHeight: '1.6',
            minHeight: '48px', maxHeight: '160px',
            boxSizing: 'border-box', fontFamily: 'inherit', display: 'block',
          }}
          placeholder="可以描述任务或提问任何问题"
          value={text}
          rows={1}
          onCompositionStart={() => setIsComposing(true)}
          onCompositionEnd={() => setIsComposing(false)}
          onChange={(e) => {
            handleChange(e.target.value)
            e.target.style.height = 'auto'
            e.target.style.height = Math.min(e.target.scrollHeight, 160) + 'px'
          }}
          onKeyDown={handleKeyDown}
        />

        {/* 底部工具栏 */}
        <div ref={toolbarRef} style={{ display: 'flex', alignItems: 'center', padding: '6px 12px 10px', gap: '4px' }}>
          {[
            { icon: '⊙', label: '默认大模型' },
            { icon: '✦', label: '技能' },
            { icon: '◎', label: '找灵感' },
            { icon: '⛓', label: '' },
          ].map(({ icon, label }) => (
            <button
              key={icon + label}
              style={{
                display: 'flex', alignItems: 'center', gap: '4px',
                padding: '4px 8px', borderRadius: '6px', border: '1px solid #E8E8E8',
                backgroundColor: 'transparent', fontSize: '12px', color: '#666', cursor: 'pointer',
                flexShrink: 0,
              }}
              onMouseEnter={(e) => { (e.currentTarget as HTMLElement).style.backgroundColor = '#F5F5F5' }}
              onMouseLeave={(e) => { (e.currentTarget as HTMLElement).style.backgroundColor = 'transparent' }}
            >
              <span style={{ fontSize: '13px' }}>{icon}</span>
              {label && !compact && <span>{label}</span>}
              <ChevronDown size={11} color="#AAA" />
            </button>
          ))}

          <div style={{ marginLeft: 'auto' }}>
            <button
              onClick={handleSend}
              disabled={!text.trim()}
              style={{
                width: '32px', height: '32px', borderRadius: '50%', border: 'none',
                backgroundColor: text.trim() ? '#FF5A2D' : '#E8E8E8',
                cursor: text.trim() ? 'pointer' : 'not-allowed',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                transition: 'background-color 0.15s',
              }}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none">
                <path d="M12 19V5M5 12l7-7 7 7" stroke="white" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"/>
              </svg>
            </button>
          </div>
        </div>
      </div>

      <div style={{ textAlign: 'center', marginTop: '8px', fontSize: '11px', color: '#CCCCCC' }}>
        内容由AI生成，请仔细甄别
      </div>
    </div>
  )
}
