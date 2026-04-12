import { useAgentStore } from '../store/agentStore'
import { Settings } from 'lucide-react'

export default function SettingsPage() {
  const { agents, dispatcherId, setDispatcher } = useAgentStore()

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
