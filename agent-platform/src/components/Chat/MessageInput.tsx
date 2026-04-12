import { useState, useRef, useEffect } from 'react'
import { useAgentStore } from '../../store/agentStore'
import { agentManager } from '../../lib/AgentConnectionManager'
import type { Message } from '../../types'
import { ChevronDown } from 'lucide-react'

export default function MessageInput({ mode, forceCompact }: { mode: 'group' | string; forceCompact?: boolean }) {
  const [text, setText] = useState('')
  const [atSuggest, setAtSuggest] = useState<string[]>([])
  const [autoCompact, setAutoCompact] = useState(false)
  const compact = forceCompact ?? autoCompact
  const toolbarRef = useRef<HTMLDivElement>(null)
  const agents = useAgentStore((s) => s.agents)
  const { addGroupMessage, addPrivateMessage } = useAgentStore()

  useEffect(() => {
    if (forceCompact !== undefined) return  // skip observer when forced
    const el = toolbarRef.current
    if (!el) return
    const ro = new ResizeObserver(() => {
      setAutoCompact(el.clientWidth < 380)
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [forceCompact])

  const handleChange = (v: string) => {
    setText(v)
    const match = v.match(/@(\w*)$/)
    if (match) {
      const q = match[1].toLowerCase()
      setAtSuggest(agents.filter((a) => a.name.toLowerCase().includes(q)).map((a) => a.name))
    } else {
      setAtSuggest([])
    }
  }

  const handleSend = () => {
    const content = text.trim()
    if (!content) return
    const userMsg: Message = { id: crypto.randomUUID(), agentId: 'user', content, timestamp: Date.now(), type: 'text' }
    if (mode === 'group') {
      addGroupMessage(userMsg)
      const atMatch = content.match(/@(\S+)/)
      const target = atMatch ? agents.find((a) => a.name === atMatch[1])?.id : undefined
      agentManager.broadcast(content, target)
    } else {
      addPrivateMessage(mode, userMsg)
      agentManager.sendToAgent(mode, content)
    }
    setText('')
    setAtSuggest([])
  }

  const insertAt = (name: string) => {
    setText((t) => t.replace(/@\w*$/, `@${name} `))
    setAtSuggest([])
  }

  return (
    <div style={{ padding: '0 24px 20px', position: 'relative' }}>
      {/* @ suggest */}
      {atSuggest.length > 0 && (
        <div style={{
          position: 'absolute', bottom: '100%', left: '24px', marginBottom: '4px',
          backgroundColor: '#FFFFFF', border: '1px solid #EBEBEB', borderRadius: '10px',
          overflow: 'hidden', boxShadow: '0 4px 16px rgba(0,0,0,0.08)', minWidth: '160px',
        }}>
          {atSuggest.map((name) => (
            <button
              key={name}
              onClick={() => insertAt(name)}
              style={{
                display: 'block', width: '100%', textAlign: 'left', padding: '8px 14px',
                fontSize: '13px', color: '#333', border: 'none', backgroundColor: 'transparent', cursor: 'pointer',
              }}
              onMouseEnter={(e) => { (e.currentTarget as HTMLElement).style.backgroundColor = '#F5F5F5' }}
              onMouseLeave={(e) => { (e.currentTarget as HTMLElement).style.backgroundColor = 'transparent' }}
            >
              @{name}
            </button>
          ))}
        </div>
      )}

      {/* Input box */}
      <div style={{
        backgroundColor: '#FFFFFF', border: '1px solid #E8E8E8', borderRadius: '14px',
        boxShadow: '0 1px 6px rgba(0,0,0,0.04)',
      }}>
        <textarea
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
          onChange={(e) => {
            handleChange(e.target.value)
            e.target.style.height = 'auto'
            e.target.style.height = Math.min(e.target.scrollHeight, 160) + 'px'
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSend() }
          }}
        />

        {/* Bottom toolbar */}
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
