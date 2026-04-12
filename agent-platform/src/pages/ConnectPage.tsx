import { useState } from 'react'
import { useAgentStore } from '../store/agentStore'
import { agentManager } from '../lib/AgentConnectionManager'
import { Plug, Trash2, RefreshCw, CheckCircle, XCircle, Loader } from 'lucide-react'

const STATUS_COLOR: Record<string, string> = {
  connecting: '#FFB020', online: '#2FBF71', working: '#FF5A2D', offline: '#CCC', error: '#E23D2D',
}
const STATUS_LABEL: Record<string, string> = {
  connecting: '连接中', online: '在线', working: '工作中', offline: '离线', error: '错误',
}

export default function ConnectPage() {
  const { agents, addAgent, removeAgent } = useAgentStore()
  const [form, setForm] = useState({ name: '', endpoint: 'ws://192.168.1.x:18789', token: '' })
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<'ok' | 'fail' | null>(null)

  const handleTest = async () => {
    setTesting(true)
    setTestResult(null)
    try {
      await new Promise<void>((resolve, reject) => {
        const ws = new WebSocket(form.endpoint)
        const timer = setTimeout(() => { ws.close(); reject() }, 5000)
        ws.onopen = () => { clearTimeout(timer); ws.close(); resolve() }
        ws.onerror = () => { clearTimeout(timer); reject() }
      })
      setTestResult('ok')
    } catch {
      setTestResult('fail')
    }
    setTesting(false)
  }

  const handleAdd = () => {
    if (!form.name || !form.endpoint) return
    const agent = {
      id: crypto.randomUUID(),
      name: form.name,
      endpoint: form.endpoint,
      token: form.token,
      isDispatcher: agents.length === 0,
      avatarSeed: form.name,
    }
    addAgent(agent)
    agentManager.connect({ ...agent, status: 'offline' })
    setForm({ name: '', endpoint: 'ws://192.168.1.x:18789', token: '' })
    setTestResult(null)
  }

  const handleRemove = (id: string) => {
    agentManager.disconnect(id)
    removeAgent(id)
  }

  const handleReconnect = (id: string) => {
    const agent = agents.find((a) => a.id === id)
    if (agent) agentManager.connect(agent)
  }

  const inputStyle: React.CSSProperties = {
    width: '100%', backgroundColor: '#FAFAFA', border: '1px solid #E8E8E8',
    borderRadius: '10px', padding: '10px 14px', color: '#1A1A1A', fontSize: '13px',
    outline: 'none', boxSizing: 'border-box', transition: 'border-color 0.15s',
  }

  return (
    <div style={{ height: '100%', overflowY: 'auto', padding: '32px 40px', backgroundColor: '#F7F7F7' }}>
      <div style={{ maxWidth: '640px', margin: '0 auto' }}>
        {/* Header */}
        <div style={{ marginBottom: '28px' }}>
          <h1 style={{ fontSize: '20px', fontWeight: 700, color: '#1A1A1A', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Plug size={20} color="#FF5A2D" /> 接入 Agent
          </h1>
          <p style={{ fontSize: '13px', color: '#AAAAAA', marginTop: '4px' }}>连接局域网内的 OpenClaw Agent，最多支持 20 个</p>
        </div>

        {/* 添加表单 */}
        <div style={{ backgroundColor: '#FFFFFF', border: '1px solid #EBEBEB', borderRadius: '16px', padding: '20px', marginBottom: '28px', boxShadow: '0 1px 4px rgba(0,0,0,0.04)' }}>
          <h2 style={{ fontSize: '12px', fontWeight: 600, color: '#AAAAAA', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: '14px' }}>
            新增 Agent
          </h2>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <input
              style={inputStyle}
              placeholder="Agent 名称（如 Claw-01）"
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              onFocus={(e) => { e.target.style.borderColor = '#FF5A2D'; e.target.style.backgroundColor = '#FFFFFF' }}
              onBlur={(e) => { e.target.style.borderColor = '#E8E8E8'; e.target.style.backgroundColor = '#FAFAFA' }}
            />
            <input
              style={{ ...inputStyle, fontFamily: 'ui-monospace, monospace' }}
              placeholder="ws://192.168.x.x:18789"
              value={form.endpoint}
              onChange={(e) => setForm((f) => ({ ...f, endpoint: e.target.value }))}
              onFocus={(e) => { e.target.style.borderColor = '#FF5A2D'; e.target.style.backgroundColor = '#FFFFFF' }}
              onBlur={(e) => { e.target.style.borderColor = '#E8E8E8'; e.target.style.backgroundColor = '#FAFAFA' }}
            />
            <input
              style={inputStyle}
              placeholder="Auth Token（可选）"
              type="password"
              value={form.token}
              onChange={(e) => setForm((f) => ({ ...f, token: e.target.value }))}
              onFocus={(e) => { e.target.style.borderColor = '#FF5A2D'; e.target.style.backgroundColor = '#FFFFFF' }}
              onBlur={(e) => { e.target.style.borderColor = '#E8E8E8'; e.target.style.backgroundColor = '#FAFAFA' }}
            />
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginTop: '4px' }}>
              <button
                onClick={handleTest}
                disabled={testing || !form.endpoint}
                style={{
                  display: 'flex', alignItems: 'center', gap: '6px',
                  backgroundColor: '#F5F5F5', border: '1px solid #E8E8E8', borderRadius: '8px',
                  padding: '8px 14px', color: '#555', fontSize: '13px',
                  cursor: testing || !form.endpoint ? 'not-allowed' : 'pointer',
                  opacity: testing || !form.endpoint ? 0.5 : 1,
                }}
              >
                {testing ? <Loader size={13} style={{ animation: 'spin 1s linear infinite' }} /> : null}
                测试连接
              </button>
              {testResult === 'ok' && (
                <span style={{ display: 'flex', alignItems: 'center', gap: '4px', color: '#2FBF71', fontSize: '13px' }}>
                  <CheckCircle size={13} /> 连接成功
                </span>
              )}
              {testResult === 'fail' && (
                <span style={{ display: 'flex', alignItems: 'center', gap: '4px', color: '#E23D2D', fontSize: '13px' }}>
                  <XCircle size={13} /> 连接失败
                </span>
              )}
              <button
                onClick={handleAdd}
                disabled={!form.name || !form.endpoint}
                style={{
                  marginLeft: 'auto',
                  backgroundColor: form.name && form.endpoint ? '#FF5A2D' : '#E8E8E8',
                  border: 'none', borderRadius: '8px', padding: '8px 18px',
                  color: form.name && form.endpoint ? '#FFFFFF' : '#AAAAAA',
                  fontSize: '13px', fontWeight: 500,
                  cursor: form.name && form.endpoint ? 'pointer' : 'not-allowed',
                  transition: 'background-color 0.15s',
                }}
              >
                + 接入
              </button>
            </div>
          </div>
        </div>

        {/* 已接入列表 */}
        <div style={{ marginBottom: '12px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <h2 style={{ fontSize: '12px', fontWeight: 600, color: '#AAAAAA', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
            已接入
          </h2>
          <span style={{ fontSize: '12px', color: '#CCCCCC' }}>{agents.length} / 20</span>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {agents.map((agent) => (
            <div key={agent.id} style={{
              backgroundColor: '#FFFFFF', border: '1px solid #EBEBEB', borderRadius: '14px',
              padding: '14px 16px', display: 'flex', alignItems: 'center', gap: '12px',
              boxShadow: '0 1px 3px rgba(0,0,0,0.03)',
            }}>
              <div style={{ position: 'relative', flexShrink: 0 }}>
                <img
                  src={`https://api.dicebear.com/7.x/pixel-art/svg?seed=${agent.avatarSeed ?? agent.name}`}
                  style={{ width: '40px', height: '40px', borderRadius: '50%', imageRendering: 'pixelated' }}
                  alt={agent.name}
                />
                <span style={{
                  position: 'absolute', bottom: '1px', right: '1px',
                  width: '10px', height: '10px', borderRadius: '50%',
                  backgroundColor: STATUS_COLOR[agent.status] ?? '#CCC',
                  border: '1.5px solid #FFFFFF',
                }} />
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '2px' }}>
                  <span style={{ fontSize: '13px', fontWeight: 600, color: '#1A1A1A' }}>{agent.name}</span>
                  {agent.isDispatcher && (
                    <span style={{ fontSize: '10px', backgroundColor: 'rgba(255,90,45,0.1)', color: '#FF5A2D', padding: '1px 6px', borderRadius: '4px', fontWeight: 500 }}>调度</span>
                  )}
                  <span style={{ fontSize: '11px', color: STATUS_COLOR[agent.status] ?? '#CCC' }}>
                    {STATUS_LABEL[agent.status] ?? agent.status}
                  </span>
                </div>
                <div style={{ fontSize: '11px', color: '#AAAAAA', fontFamily: 'ui-monospace, monospace', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {agent.endpoint}
                </div>
              </div>
              <div style={{ display: 'flex', gap: '4px' }}>
                <button onClick={() => handleReconnect(agent.id)}
                  style={{ width: '30px', height: '30px', borderRadius: '8px', border: 'none', background: 'transparent', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#CCCCCC' }}
                  onMouseEnter={(e) => { (e.currentTarget as HTMLElement).style.backgroundColor = '#F5F5F5'; (e.currentTarget as HTMLElement).style.color = '#555' }}
                  onMouseLeave={(e) => { (e.currentTarget as HTMLElement).style.backgroundColor = 'transparent'; (e.currentTarget as HTMLElement).style.color = '#CCCCCC' }}
                  title="重连"
                >
                  <RefreshCw size={14} />
                </button>
                <button onClick={() => handleRemove(agent.id)}
                  style={{ width: '30px', height: '30px', borderRadius: '8px', border: 'none', background: 'transparent', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#CCCCCC' }}
                  onMouseEnter={(e) => { (e.currentTarget as HTMLElement).style.backgroundColor = '#FFF0EE'; (e.currentTarget as HTMLElement).style.color = '#E23D2D' }}
                  onMouseLeave={(e) => { (e.currentTarget as HTMLElement).style.backgroundColor = 'transparent'; (e.currentTarget as HTMLElement).style.color = '#CCCCCC' }}
                  title="移除"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </div>
          ))}
          {agents.length === 0 && (
            <div style={{ textAlign: 'center', padding: '48px 0', color: '#CCCCCC' }}>
              <div style={{ fontSize: '32px', marginBottom: '10px' }}>🦞</div>
              <p style={{ fontSize: '13px' }}>暂无接入的 Agent，在上方添加第一个</p>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
