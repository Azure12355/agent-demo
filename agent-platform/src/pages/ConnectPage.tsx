import { useState, useEffect } from 'react'
import { useAgentStore } from '../store/agentStore'
import { agentManager } from '../lib/AgentConnectionManager'
import { Plug, Trash2, RefreshCw, CheckCircle, XCircle, Loader, Wifi, WifiOff } from 'lucide-react'

const STATUS_COLOR: Record<string, string> = {
  connecting: '#FFB020', online: '#2FBF71', working: '#FF5A2D', offline: '#CCC', error: '#E23D2D',
}
const STATUS_LABEL: Record<string, string> = {
  connecting: '连接中', online: '在线', working: '工作中', offline: '离线', error: '错误',
}

const LOCAL_GW = 'ws://127.0.0.1:18789'
const LOCAL_TOKEN = 'd157c94cf980bc365fb80667ca4da0caafbec1ac06606808'

const XILING_GW = 'ws://127.0.0.1:18790'
const XILING_TOKEN = 'xilingtoken123456789abcdef0123456789abcdef'

const XIAOLAN_GW = 'ws://127.0.0.1:18791'
const XIAOLAN_TOKEN = 'xiaolantoken123456789abcdef0123456789abcde'

const inputStyle: React.CSSProperties = {
  width: '100%', backgroundColor: '#FAFAFA', border: '1px solid #E8E8E8',
  borderRadius: '10px', padding: '10px 14px', color: '#1A1A1A', fontSize: '13px',
  outline: 'none', boxSizing: 'border-box', transition: 'border-color 0.15s',
}

export default function ConnectPage() {
  const { agents, addAgent, removeAgent } = useAgentStore()
  const [form, setForm] = useState({ name: '', endpoint: 'ws://192.168.1.x:18789', token: '', description: '' })
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<'ok' | 'fail' | null>(null)
  const [localStatus, setLocalStatus] = useState<'idle' | 'connecting' | 'connected' | 'error'>('idle')
  const [xilingStatus, setXilingStatus] = useState<'idle' | 'connecting' | 'connected' | 'error'>('idle')
  const [xiaolanStatus, setXiaolanStatus] = useState<'idle' | 'connecting' | 'connected' | 'error'>('idle')

  // 检查本地 agent 状态
  const localAgent = agents.find(a => a.endpoint === LOCAL_GW)
  const xilingAgent = agents.find(a => a.endpoint === XILING_GW)
  const xiaolanAgent = agents.find(a => a.endpoint === XIAOLAN_GW)

  useEffect(() => {
    if (localAgent) {
      if (localAgent.status === 'online' || localAgent.status === 'working') setLocalStatus('connected')
      else if (localAgent.status === 'connecting') setLocalStatus('connecting')
      else if (localAgent.status === 'error') setLocalStatus('error')
      else setLocalStatus('idle')
    }
  }, [localAgent?.status])

  useEffect(() => {
    if (xilingAgent) {
      if (xilingAgent.status === 'online' || xilingAgent.status === 'working') setXilingStatus('connected')
      else if (xilingAgent.status === 'connecting') setXilingStatus('connecting')
      else if (xilingAgent.status === 'error') setXilingStatus('error')
      else setXilingStatus('idle')
    }
  }, [xilingAgent?.status])

  useEffect(() => {
    if (xiaolanAgent) {
      if (xiaolanAgent.status === 'online' || xiaolanAgent.status === 'working') setXiaolanStatus('connected')
      else if (xiaolanAgent.status === 'connecting') setXiaolanStatus('connecting')
      else if (xiaolanAgent.status === 'error') setXiaolanStatus('error')
      else setXiaolanStatus('idle')
    }
  }, [xiaolanAgent?.status])

  // ─── 本地 Gateway 一键接入 ───────────────────────────────────────────

  const handleConnectLocal = async () => {
    setLocalStatus('connecting')
    // 如果已有本地 agent，直接重连
    if (localAgent) {
      agentManager.connect(localAgent)
      return
    }
    // 新建本地 agent
    const agent = {
      id: crypto.randomUUID(),
      name: '灵光',
      endpoint: LOCAL_GW,
      token: LOCAL_TOKEN,
      description: '通用型调度 Agent，负责任务分析、拆解与协调，擅长综合各方结果输出最终答案',
      isDispatcher: agents.length === 0,
      avatarSeed: 'lingg',
      themeColor: '#3B82F6',  // 蓝色
    }
    addAgent(agent)
    agentManager.connect({ ...agent, status: 'offline' })
  }

  const handleDisconnectLocal = () => {
    if (localAgent) {
      agentManager.disconnect(localAgent.id)
      removeAgent(localAgent.id)
      setLocalStatus('idle')
    }
  }

  // ─── 小灵 一键接入 ────────────────────────────────────────────────────

  const handleConnectXiling = async () => {
    setXilingStatus('connecting')
    if (xilingAgent) {
      agentManager.connect(xilingAgent)
      return
    }
    const agent = {
      id: crypto.randomUUID(),
      name: '小灵',
      endpoint: XILING_GW,
      token: XILING_TOKEN,
      description: '代码生成与调试专家，擅长 Python、TypeScript，熟悉爬虫、数据处理、脚本自动化',
      isDispatcher: false,
      avatarSeed: 'xiling',
      themeColor: '#8B5CF6',  // 紫色
    }
    addAgent(agent)
    agentManager.connect({ ...agent, status: 'offline' })
  }

  const handleDisconnectXiling = () => {
    if (xilingAgent) {
      agentManager.disconnect(xilingAgent.id)
      removeAgent(xilingAgent.id)
      setXilingStatus('idle')
    }
  }

  // ─── 小蓝 一键接入 ────────────────────────────────────────────────────

  const handleConnectXiaolan = async () => {
    setXiaolanStatus('connecting')
    if (xiaolanAgent) {
      agentManager.connect(xiaolanAgent)
      return
    }
    const agent = {
      id: crypto.randomUUID(),
      name: '小蓝',
      endpoint: XIAOLAN_GW,
      token: XIAOLAN_TOKEN,
      description: '通用助手 Agent，擅长文案写作、信息整理与知识问答，可协助完成各类综合任务',
      isDispatcher: false,
      avatarSeed: 'xiaolan',
      themeColor: '#06B6D4',  // 青色
    }
    addAgent(agent)
    agentManager.connect({ ...agent, status: 'offline' })
  }

  const handleDisconnectXiaolan = () => {
    if (xiaolanAgent) {
      agentManager.disconnect(xiaolanAgent.id)
      removeAgent(xiaolanAgent.id)
      setXiaolanStatus('idle')
    }
  }

  // ─── 远程 Agent ────────────────────────────────────────────────────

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
      description: form.description,
      isDispatcher: agents.length === 0,
      avatarSeed: form.name,
    }
    addAgent(agent)
    agentManager.connect({ ...agent, status: 'offline' })
    setForm({ name: '', endpoint: 'ws://192.168.1.x:18789', token: '', description: '' })
    setTestResult(null)
  }

  const handleRemove = (id: string) => {
    agentManager.disconnect(id)
    removeAgent(id)
  }

  const handleReconnect = (agent: typeof agents[0]) => {
    agentManager.connect(agent)
  }

  const remoteAgents = agents.filter(a => a.endpoint !== LOCAL_GW && a.endpoint !== XILING_GW && a.endpoint !== XIAOLAN_GW)

  return (
    <div style={{ height: '100%', overflowY: 'auto', padding: '32px 40px', backgroundColor: '#F7F7F7' }}>
      <div style={{ maxWidth: '640px', margin: '0 auto' }}>

        {/* Header */}
        <div style={{ marginBottom: '28px' }}>
          <h1 style={{ fontSize: '20px', fontWeight: 700, color: '#1A1A1A', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Plug size={20} color="#FF5A2D" /> 接入 Agent
          </h1>
          <p style={{ fontSize: '13px', color: '#AAAAAA', marginTop: '4px' }}>连接本地或局域网内的 OpenClaw Agent</p>
        </div>

        {/* ── 本地 Gateway 快速连接 ── */}
        <div style={{
          backgroundColor: '#FFFFFF', border: '1px solid #EBEBEB', borderRadius: '16px',
          padding: '20px', marginBottom: '20px', boxShadow: '0 1px 4px rgba(0,0,0,0.04)',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
            <div>
              <h2 style={{ fontSize: '13px', fontWeight: 600, color: '#1A1A1A', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <span style={{ fontSize: '15px' }}>🦞</span> 本地 OpenClaw
              </h2>
              <p style={{ fontSize: '11px', color: '#AAAAAA', marginTop: '2px' }}>
                {LOCAL_GW} · agent: main
              </p>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              {localStatus === 'connected' && (
                <span style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '12px', color: '#2FBF71' }}>
                  <Wifi size={13} /> 已连接
                </span>
              )}
              {localStatus === 'connecting' && (
                <span style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '12px', color: '#FFB020' }}>
                  <Loader size={13} style={{ animation: 'spin 1s linear infinite' }} /> 连接中
                </span>
              )}
              {localStatus === 'error' && (
                <span style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '12px', color: '#E23D2D' }}>
                  <WifiOff size={13} /> 连接失败
                </span>
              )}
              {localStatus === 'connected' ? (
                <button
                  onClick={handleDisconnectLocal}
                  style={{
                    padding: '7px 16px', borderRadius: '8px', border: '1px solid #E8E8E8',
                    backgroundColor: '#F5F5F5', color: '#666', fontSize: '13px', cursor: 'pointer',
                  }}
                >
                  断开
                </button>
              ) : (
                <button
                  onClick={handleConnectLocal}
                  disabled={localStatus === 'connecting'}
                  style={{
                    padding: '7px 16px', borderRadius: '8px', border: 'none',
                    backgroundColor: localStatus === 'connecting' ? '#E8E8E8' : '#FF5A2D',
                    color: localStatus === 'connecting' ? '#AAAAAA' : '#FFFFFF',
                    fontSize: '13px', fontWeight: 500, cursor: localStatus === 'connecting' ? 'not-allowed' : 'pointer',
                    transition: 'background-color 0.15s',
                  }}
                >
                  一键连接
                </button>
              )}
            </div>
          </div>

          {/* 已连接的本地 agent 信息 */}
          {localAgent && localStatus === 'connected' && (
            <div style={{
              backgroundColor: 'rgba(47,191,113,0.06)', border: '1px solid rgba(47,191,113,0.2)',
              borderRadius: '10px', padding: '10px 12px',
              display: 'flex', alignItems: 'center', gap: '10px',
            }}>
              <img
                src={`https://api.dicebear.com/7.x/pixel-art/svg?seed=${localAgent.avatarSeed ?? localAgent.name}`}
                style={{ width: '32px', height: '32px', borderRadius: '50%', imageRendering: 'pixelated' }}
                alt={localAgent.name}
              />
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: '13px', fontWeight: 600, color: '#1A1A1A' }}>{localAgent.name}</div>
                <div style={{ fontSize: '11px', color: '#2FBF71' }}>● 在线 · 就绪</div>
              </div>
              {localAgent.currentTask && (
                <div style={{ fontSize: '11px', color: '#FF5A2D', backgroundColor: 'rgba(255,90,45,0.08)', padding: '3px 8px', borderRadius: '6px' }}>
                  {localAgent.currentTask}
                </div>
              )}
            </div>
          )}
        </div>

        {/* ── 小灵 本地实例 ── */}
        <div style={{
          backgroundColor: '#FFFFFF', border: '1px solid #EBEBEB', borderRadius: '16px',
          padding: '20px', marginBottom: '20px', boxShadow: '0 1px 4px rgba(0,0,0,0.04)',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
            <div>
              <h2 style={{ fontSize: '13px', fontWeight: 600, color: '#1A1A1A', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <img
                  src="https://api.dicebear.com/7.x/pixel-art/svg?seed=xiling"
                  style={{ width: '18px', height: '18px', borderRadius: '50%', imageRendering: 'pixelated' }}
                  alt="小灵"
                />
                小灵
              </h2>
              <p style={{ fontSize: '11px', color: '#AAAAAA', marginTop: '2px' }}>
                {XILING_GW} · agent: main · profile: xiling
              </p>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              {xilingStatus === 'connected' && (
                <span style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '12px', color: '#2FBF71' }}>
                  <Wifi size={13} /> 已连接
                </span>
              )}
              {xilingStatus === 'connecting' && (
                <span style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '12px', color: '#FFB020' }}>
                  <Loader size={13} style={{ animation: 'spin 1s linear infinite' }} /> 连接中
                </span>
              )}
              {xilingStatus === 'error' && (
                <span style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '12px', color: '#E23D2D' }}>
                  <WifiOff size={13} /> 连接失败
                </span>
              )}
              {xilingStatus === 'connected' ? (
                <button
                  onClick={handleDisconnectXiling}
                  style={{
                    padding: '7px 16px', borderRadius: '8px', border: '1px solid #E8E8E8',
                    backgroundColor: '#F5F5F5', color: '#666', fontSize: '13px', cursor: 'pointer',
                  }}
                >
                  断开
                </button>
              ) : (
                <button
                  onClick={handleConnectXiling}
                  disabled={xilingStatus === 'connecting'}
                  style={{
                    padding: '7px 16px', borderRadius: '8px', border: 'none',
                    backgroundColor: xilingStatus === 'connecting' ? '#E8E8E8' : '#FF5A2D',
                    color: xilingStatus === 'connecting' ? '#AAAAAA' : '#FFFFFF',
                    fontSize: '13px', fontWeight: 500, cursor: xilingStatus === 'connecting' ? 'not-allowed' : 'pointer',
                    transition: 'background-color 0.15s',
                  }}
                >
                  一键连接
                </button>
              )}
            </div>
          </div>

          {xilingAgent && xilingStatus === 'connected' && (
            <div style={{
              backgroundColor: 'rgba(47,191,113,0.06)', border: '1px solid rgba(47,191,113,0.2)',
              borderRadius: '10px', padding: '10px 12px',
              display: 'flex', alignItems: 'center', gap: '10px',
            }}>
              <img
                src="https://api.dicebear.com/7.x/pixel-art/svg?seed=xiling"
                style={{ width: '32px', height: '32px', borderRadius: '50%', imageRendering: 'pixelated' }}
                alt="小灵"
              />
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: '13px', fontWeight: 600, color: '#1A1A1A' }}>小灵</div>
                <div style={{ fontSize: '11px', color: '#2FBF71' }}>● 在线 · 就绪</div>
              </div>
              {xilingAgent.currentTask && (
                <div style={{ fontSize: '11px', color: '#FF5A2D', backgroundColor: 'rgba(255,90,45,0.08)', padding: '3px 8px', borderRadius: '6px' }}>
                  {xilingAgent.currentTask}
                </div>
              )}
            </div>
          )}
        </div>

        {/* ── 小蓝 本地实例 ── */}
        <div style={{
          backgroundColor: '#FFFFFF', border: '1px solid #EBEBEB', borderRadius: '16px',
          padding: '20px', marginBottom: '20px', boxShadow: '0 1px 4px rgba(0,0,0,0.04)',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
            <div>
              <h2 style={{ fontSize: '13px', fontWeight: 600, color: '#1A1A1A', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <img
                  src="https://api.dicebear.com/7.x/pixel-art/svg?seed=xiaolan"
                  style={{ width: '18px', height: '18px', borderRadius: '50%', imageRendering: 'pixelated' }}
                  alt="小蓝"
                />
                小蓝
              </h2>
              <p style={{ fontSize: '11px', color: '#AAAAAA', marginTop: '2px' }}>
                {XIAOLAN_GW} · agent: main · profile: xiaolan
              </p>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              {xiaolanStatus === 'connected' && (
                <span style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '12px', color: '#2FBF71' }}>
                  <Wifi size={13} /> 已连接
                </span>
              )}
              {xiaolanStatus === 'connecting' && (
                <span style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '12px', color: '#FFB020' }}>
                  <Loader size={13} style={{ animation: 'spin 1s linear infinite' }} /> 连接中
                </span>
              )}
              {xiaolanStatus === 'error' && (
                <span style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '12px', color: '#E23D2D' }}>
                  <WifiOff size={13} /> 连接失败
                </span>
              )}
              {xiaolanStatus === 'connected' ? (
                <button
                  onClick={handleDisconnectXiaolan}
                  style={{
                    padding: '7px 16px', borderRadius: '8px', border: '1px solid #E8E8E8',
                    backgroundColor: '#F5F5F5', color: '#666', fontSize: '13px', cursor: 'pointer',
                  }}
                >
                  断开
                </button>
              ) : (
                <button
                  onClick={handleConnectXiaolan}
                  disabled={xiaolanStatus === 'connecting'}
                  style={{
                    padding: '7px 16px', borderRadius: '8px', border: 'none',
                    backgroundColor: xiaolanStatus === 'connecting' ? '#E8E8E8' : '#FF5A2D',
                    color: xiaolanStatus === 'connecting' ? '#AAAAAA' : '#FFFFFF',
                    fontSize: '13px', fontWeight: 500, cursor: xiaolanStatus === 'connecting' ? 'not-allowed' : 'pointer',
                    transition: 'background-color 0.15s',
                  }}
                >
                  一键连接
                </button>
              )}
            </div>
          </div>

          {xiaolanAgent && xiaolanStatus === 'connected' && (
            <div style={{
              backgroundColor: 'rgba(47,191,113,0.06)', border: '1px solid rgba(47,191,113,0.2)',
              borderRadius: '10px', padding: '10px 12px',
              display: 'flex', alignItems: 'center', gap: '10px',
            }}>
              <img
                src="https://api.dicebear.com/7.x/pixel-art/svg?seed=xiaolan"
                style={{ width: '32px', height: '32px', borderRadius: '50%', imageRendering: 'pixelated' }}
                alt="小蓝"
              />
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: '13px', fontWeight: 600, color: '#1A1A1A' }}>小蓝</div>
                <div style={{ fontSize: '11px', color: '#2FBF71' }}>● 在线 · 就绪</div>
              </div>
              {xiaolanAgent.currentTask && (
                <div style={{ fontSize: '11px', color: '#FF5A2D', backgroundColor: 'rgba(255,90,45,0.08)', padding: '3px 8px', borderRadius: '6px' }}>
                  {xiaolanAgent.currentTask}
                </div>
              )}
            </div>
          )}
        </div>

        {/* ── 添加远程 Agent ── */}
        <div style={{
          backgroundColor: '#FFFFFF', border: '1px solid #EBEBEB', borderRadius: '16px',
          padding: '20px', marginBottom: '28px', boxShadow: '0 1px 4px rgba(0,0,0,0.04)',
        }}>
          <h2 style={{ fontSize: '12px', fontWeight: 600, color: '#AAAAAA', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: '14px' }}>
            接入远程 Agent
          </h2>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <input
              style={inputStyle}
              placeholder="Agent 名称（如 Claw-02）"
              value={form.name}
              onChange={(e) => setForm(f => ({ ...f, name: e.target.value }))}
              onFocus={(e) => { e.target.style.borderColor = '#FF5A2D'; e.target.style.backgroundColor = '#FFFFFF' }}
              onBlur={(e) => { e.target.style.borderColor = '#E8E8E8'; e.target.style.backgroundColor = '#FAFAFA' }}
            />
            <input
              style={{ ...inputStyle, fontFamily: 'ui-monospace, monospace' }}
              placeholder="ws://192.168.x.x:18789"
              value={form.endpoint}
              onChange={(e) => setForm(f => ({ ...f, endpoint: e.target.value }))}
              onFocus={(e) => { e.target.style.borderColor = '#FF5A2D'; e.target.style.backgroundColor = '#FFFFFF' }}
              onBlur={(e) => { e.target.style.borderColor = '#E8E8E8'; e.target.style.backgroundColor = '#FAFAFA' }}
            />
            <input
              style={inputStyle}
              placeholder="Auth Token"
              type="password"
              value={form.token}
              onChange={(e) => setForm(f => ({ ...f, token: e.target.value }))}
              onFocus={(e) => { e.target.style.borderColor = '#FF5A2D'; e.target.style.backgroundColor = '#FFFFFF' }}
              onBlur={(e) => { e.target.style.borderColor = '#E8E8E8'; e.target.style.backgroundColor = '#FAFAFA' }}
            />
            <input
              style={inputStyle}
              placeholder="能力描述（可选）：擅长 Python 代码生成、数据处理..."
              value={form.description}
              onChange={(e) => setForm(f => ({ ...f, description: e.target.value }))}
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
                {testing && <Loader size={13} style={{ animation: 'spin 1s linear infinite' }} />}
                测试连接
              </button>
              {testResult === 'ok' && (
                <span style={{ display: 'flex', alignItems: 'center', gap: '4px', color: '#2FBF71', fontSize: '13px' }}>
                  <CheckCircle size={13} /> 连通
                </span>
              )}
              {testResult === 'fail' && (
                <span style={{ display: 'flex', alignItems: 'center', gap: '4px', color: '#E23D2D', fontSize: '13px' }}>
                  <XCircle size={13} /> 不通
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
                }}
              >
                + 接入
              </button>
            </div>
          </div>
        </div>

        {/* ── 远程 Agent 列表 ── */}
        {remoteAgents.length > 0 && (
          <>
            <div style={{ marginBottom: '12px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <h2 style={{ fontSize: '12px', fontWeight: 600, color: '#AAAAAA', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                远程 Agent
              </h2>
              <span style={{ fontSize: '12px', color: '#CCCCCC' }}>{remoteAgents.length} / 20</span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {remoteAgents.map((agent) => (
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
                        <span style={{ fontSize: '10px', backgroundColor: `${agent.themeColor ?? '#FF5A2D'}1A`, color: agent.themeColor ?? '#FF5A2D', padding: '1px 6px', borderRadius: '4px', fontWeight: 500 }}>调度</span>
                      )}
                      <span style={{ fontSize: '11px', color: STATUS_COLOR[agent.status] }}>
                        {STATUS_LABEL[agent.status] ?? agent.status}
                      </span>
                    </div>
                    <div style={{ fontSize: '11px', color: '#AAAAAA', fontFamily: 'ui-monospace, monospace', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {agent.endpoint}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: '4px' }}>
                    <button onClick={() => handleReconnect(agent)}
                      style={{ width: '30px', height: '30px', borderRadius: '8px', border: 'none', background: 'transparent', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#CCCCCC' }}
                      onMouseEnter={(e) => { (e.currentTarget as HTMLElement).style.backgroundColor = '#F5F5F5'; (e.currentTarget as HTMLElement).style.color = '#555' }}
                      onMouseLeave={(e) => { (e.currentTarget as HTMLElement).style.backgroundColor = 'transparent'; (e.currentTarget as HTMLElement).style.color = '#CCCCCC' }}
                    >
                      <RefreshCw size={14} />
                    </button>
                    <button onClick={() => handleRemove(agent.id)}
                      style={{ width: '30px', height: '30px', borderRadius: '8px', border: 'none', background: 'transparent', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#CCCCCC' }}
                      onMouseEnter={(e) => { (e.currentTarget as HTMLElement).style.backgroundColor = '#FFF0EE'; (e.currentTarget as HTMLElement).style.color = '#E23D2D' }}
                      onMouseLeave={(e) => { (e.currentTarget as HTMLElement).style.backgroundColor = 'transparent'; (e.currentTarget as HTMLElement).style.color = '#CCCCCC' }}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}

        <style>{`@keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }`}</style>
      </div>
    </div>
  )
}
