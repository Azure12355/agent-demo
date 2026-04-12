import { useState } from 'react'
import { useAgentStore } from '../store/agentStore'
import { Settings } from 'lucide-react'

export default function SettingsPage() {
  const { agents, dispatcherId, setDispatcher, updateAgentStatus } = useAgentStore()
  const [editingDescriptions, setEditingDescriptions] = useState<Record<string, string>>(() =>
    Object.fromEntries(agents.map(a => [a.id, a.description ?? '']))
  )

  return (
    <div style={{ height: '100%', overflowY: 'auto', padding: '32px 40px', backgroundColor: '#F7F7F7' }}>
      <div style={{ maxWidth: '520px', margin: '0 auto' }}>
        {/* Header */}
        <div style={{ marginBottom: '28px' }}>
          <h1 style={{ fontSize: '20px', fontWeight: 700, color: '#1A1A1A', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Settings size={20} color="#FF5A2D" /> 配置
          </h1>
          <p style={{ fontSize: '13px', color: '#AAAAAA', marginTop: '4px' }}>平台全局设置</p>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {/* Dispatcher 设置 */}
          <div style={{ backgroundColor: '#FFFFFF', border: '1px solid #EBEBEB', borderRadius: '16px', padding: '20px', boxShadow: '0 1px 4px rgba(0,0,0,0.04)' }}>
            <div style={{ marginBottom: '12px' }}>
              <p style={{ fontSize: '14px', fontWeight: 600, color: '#1A1A1A', marginBottom: '4px' }}>调度 Agent（Dispatcher）</p>
              <p style={{ fontSize: '12px', color: '#AAAAAA' }}>负责协调任务、监督失败重启和日常对话路由</p>
            </div>
            <select
              style={{
                width: '100%', backgroundColor: '#FAFAFA', border: '1px solid #E8E8E8',
                borderRadius: '10px', padding: '10px 14px', color: '#1A1A1A', fontSize: '13px',
                outline: 'none', cursor: 'pointer', appearance: 'none',
              }}
              value={dispatcherId ?? ''}
              onChange={(e) => setDispatcher(e.target.value)}
            >
              <option value="">— 未设置 —</option>
              {agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
            {agents.length === 0 && (
              <p style={{ fontSize: '12px', color: '#CCCCCC', marginTop: '8px' }}>请先在「接入」模块添加 Agent</p>
            )}
          </div>

          {/* Agent 能力描述 */}
          {agents.length > 0 && (
            <div style={{ backgroundColor: '#FFFFFF', border: '1px solid #EBEBEB', borderRadius: '16px', padding: '20px', boxShadow: '0 1px 4px rgba(0,0,0,0.04)' }}>
              <div style={{ marginBottom: '16px' }}>
                <p style={{ fontSize: '14px', fontWeight: 600, color: '#1A1A1A', marginBottom: '4px' }}>Agent 能力描述</p>
                <p style={{ fontSize: '12px', color: '#AAAAAA' }}>描述将注入 Dispatcher 上下文，帮助调度智能体了解各 Agent 的职责</p>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                {agents.map((agent) => (
                  <div key={agent.id}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
                      <img
                        src={`https://api.dicebear.com/7.x/pixel-art/svg?seed=${agent.avatarSeed ?? agent.name}`}
                        style={{ width: '22px', height: '22px', borderRadius: '50%', imageRendering: 'pixelated' }}
                        alt={agent.name}
                      />
                      <span style={{ fontSize: '13px', fontWeight: 600, color: agent.isDispatcher ? '#4F46E5' : '#1A1A1A' }}>
                        {agent.name}
                      </span>
                      {agent.isDispatcher && (
                        <span style={{ fontSize: '9px', backgroundColor: '#6366F1', color: '#FFF', padding: '1px 5px', borderRadius: '4px', fontWeight: 600 }}>调度</span>
                      )}
                    </div>
                    <div style={{ display: 'flex', gap: '8px' }}>
                      <input
                        style={{
                          flex: 1, backgroundColor: '#FAFAFA', border: '1px solid #E8E8E8',
                          borderRadius: '10px', padding: '8px 12px', color: '#1A1A1A', fontSize: '13px',
                          outline: 'none',
                        }}
                        placeholder={`描述 ${agent.name} 的能力和职责…`}
                        value={editingDescriptions[agent.id] ?? agent.description ?? ''}
                        onChange={(e) => setEditingDescriptions(prev => ({ ...prev, [agent.id]: e.target.value }))}
                        onFocus={(e) => { e.target.style.borderColor = '#6366F1'; e.target.style.backgroundColor = '#FFFFFF' }}
                        onBlur={(e) => { e.target.style.borderColor = '#E8E8E8'; e.target.style.backgroundColor = '#FAFAFA' }}
                      />
                      <button
                        onClick={() => updateAgentStatus(agent.id, agent.status, { description: editingDescriptions[agent.id] ?? '' })}
                        style={{
                          padding: '8px 14px', borderRadius: '10px', border: 'none',
                          backgroundColor: '#6366F1', color: '#FFF', fontSize: '12px', fontWeight: 600,
                          cursor: 'pointer', flexShrink: 0, transition: 'opacity 0.15s',
                        }}
                        onMouseEnter={(e) => { (e.currentTarget as HTMLElement).style.opacity = '0.85' }}
                        onMouseLeave={(e) => { (e.currentTarget as HTMLElement).style.opacity = '1' }}
                      >
                        保存
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 关于 */}
          <div style={{ backgroundColor: '#FFFFFF', border: '1px solid #EBEBEB', borderRadius: '16px', padding: '20px', boxShadow: '0 1px 4px rgba(0,0,0,0.04)' }}>
            <p style={{ fontSize: '14px', fontWeight: 600, color: '#1A1A1A', marginBottom: '12px' }}>关于</p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {[
                ['版本', 'v1.0.0'],
                ['协议', 'OpenClaw Gateway WebSocket'],
                ['默认端口', '18789'],
                ['最大 Agent 数', '20'],
              ].map(([k, v]) => (
                <div key={k} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px' }}>
                  <span style={{ color: '#AAAAAA' }}>{k}</span>
                  <span style={{ color: '#555', fontWeight: 500 }}>{v}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
