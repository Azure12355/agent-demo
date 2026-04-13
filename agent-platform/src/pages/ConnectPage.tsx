import { useState } from 'react'
import { useAgentStore } from '../store/agentStore'
import { agentManager } from '../lib/AgentConnectionManager'
import type { AgentType } from '../types'
import { Trash2, RefreshCw, CheckCircle, XCircle, Loader, Wifi, WifiOff, Plus, Monitor, Globe, Terminal } from 'lucide-react'

const STATUS_COLOR: Record<string, string> = {
  connecting: '#FFB020', online: '#2FBF71', working: '#FF5A2D', offline: '#9CA3AF', error: '#E23D2D',
}
const STATUS_LABEL: Record<string, string> = {
  connecting: '连接中', online: '在线', working: '工作中', offline: '离线', error: '错误',
}
const STATUS_BG: Record<string, string> = {
  connecting: '#FFF7E6', online: '#F0FDF4', working: '#FFF4F0', offline: '#F9FAFB', error: '#FFF1F0',
}

// ── 本地预设 Agents ──────────────────────────────────────────────────────────
const LOCAL_PRESETS = [
  {
    key: 'lingg',
    name: '灵光',
    agentType: 'openclaw' as AgentType,
    endpoint: 'ws://127.0.0.1:18789',
    token: 'd157c94cf980bc365fb80667ca4da0caafbec1ac06606808',
    description: '通用型调度 Agent，负责任务分析、拆解与协调，擅长综合各方结果输出最终答案',
    avatarSeed: 'lingg',
    themeColor: '#FF5A2D',
    isDispatcher: true,
    profileHint: 'agent: main',
  },
  {
    key: 'xiling',
    name: '小灵',
    agentType: 'openclaw' as AgentType,
    endpoint: 'ws://127.0.0.1:18790',
    token: 'xilingtoken123456789abcdef0123456789abcdef',
    description: '代码生成与调试专家，擅长 Python、TypeScript，熟悉爬虫、数据处理、脚本自动化',
    avatarSeed: 'xiling',
    themeColor: '#8B5CF6',
    isDispatcher: false,
    profileHint: 'agent: main · profile: xiling',
  },
  {
    key: 'xiaolan',
    name: '小蓝',
    agentType: 'openclaw' as AgentType,
    endpoint: 'ws://127.0.0.1:18791',
    token: 'xiaolantoken123456789abcdef0123456789abcde',
    description: '通用助手 Agent，擅长文案写作、信息整理与知识问答，可协助完成各类综合任务',
    avatarSeed: 'xiaolan',
    themeColor: '#06B6D4',
    isDispatcher: false,
    profileHint: 'agent: main · profile: xiaolan',
  },
]

const inputStyle: React.CSSProperties = {
  width: '100%', backgroundColor: '#F8F8F8', border: '1px solid #E8E8E8',
  borderRadius: '8px', padding: '9px 12px', color: '#1A1A1A', fontSize: '13px',
  outline: 'none', boxSizing: 'border-box', transition: 'border-color 0.15s, background-color 0.15s',
}

// ── 本地 Agent 卡片 ──────────────────────────────────────────────────────────
function LocalAgentCard({ preset, agent, onConnect, onDisconnect }: {
  preset: typeof LOCAL_PRESETS[0]
  agent: ReturnType<typeof useAgentStore.getState>['agents'][0] | undefined
  onConnect: () => void
  onDisconnect: () => void
}) {
  const status = agent?.status ?? 'offline'
  const isConnected = status === 'online' || status === 'working'
  const isConnecting = status === 'connecting'

  return (
    <div style={{
      backgroundColor: '#FFFFFF', border: '1px solid #EBEBEB', borderRadius: '12px',
      padding: '14px 16px', marginBottom: '10px',
      boxShadow: '0 1px 3px rgba(0,0,0,0.04)',
      transition: 'box-shadow 0.15s',
    }}>
      {/* 顶部：头像 + 名称 + 状态 + 按钮 */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
        <div style={{ position: 'relative', flexShrink: 0 }}>
          <div style={{
            width: '38px', height: '38px', borderRadius: '10px',
            border: `2px solid ${preset.themeColor}33`,
            overflow: 'hidden', backgroundColor: '#F5F5F5',
          }}>
            <img
              src={`https://api.dicebear.com/7.x/pixel-art/svg?seed=${preset.avatarSeed}`}
              style={{ width: '100%', height: '100%', imageRendering: 'pixelated' }}
              alt={preset.name}
            />
          </div>
          <span style={{
            position: 'absolute', bottom: '-2px', right: '-2px',
            width: '10px', height: '10px', borderRadius: '50%',
            backgroundColor: STATUS_COLOR[status],
            border: '2px solid #FFFFFF',
          }} />
        </div>

        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '5px', marginBottom: '1px' }}>
            <span style={{ fontSize: '13px', fontWeight: 600, color: '#1A1A1A' }}>{preset.name}</span>
            {preset.isDispatcher && (
              <span style={{
                fontSize: '10px', fontWeight: 500, padding: '1px 5px', borderRadius: '4px',
                backgroundColor: `${preset.themeColor}18`, color: preset.themeColor,
              }}>调度</span>
            )}
          </div>
          <div style={{ fontSize: '11px', color: '#AAAAAA', fontFamily: 'monospace', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {preset.profileHint}
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
          {isConnected && (
            <span style={{ display: 'flex', alignItems: 'center', gap: '3px', fontSize: '11px', color: '#2FBF71' }}>
              <Wifi size={11} /> 已连接
            </span>
          )}
          {isConnecting && (
            <span style={{ display: 'flex', alignItems: 'center', gap: '3px', fontSize: '11px', color: '#FFB020' }}>
              <Loader size={11} style={{ animation: 'spin 1s linear infinite' }} /> 连接中
            </span>
          )}
          {status === 'error' && (
            <span style={{ display: 'flex', alignItems: 'center', gap: '3px', fontSize: '11px', color: '#E23D2D' }}>
              <WifiOff size={11} /> 失败
            </span>
          )}

          {isConnected ? (
            <button onClick={onDisconnect} style={{
              padding: '5px 12px', borderRadius: '7px', border: '1px solid #E8E8E8',
              backgroundColor: '#F5F5F5', color: '#666', fontSize: '12px', cursor: 'pointer',
            }}>断开</button>
          ) : (
            <button onClick={onConnect} disabled={isConnecting} style={{
              padding: '5px 12px', borderRadius: '7px', border: 'none',
              backgroundColor: isConnecting ? '#E8E8E8' : preset.themeColor,
              color: isConnecting ? '#AAAAAA' : '#FFFFFF',
              fontSize: '12px', fontWeight: 500,
              cursor: isConnecting ? 'not-allowed' : 'pointer',
              transition: 'opacity 0.15s',
            }}>连接</button>
          )}
        </div>
      </div>

      {/* 当前任务 */}
      {agent?.currentTask && (
        <div style={{
          marginTop: '10px', padding: '6px 10px', borderRadius: '7px',
          backgroundColor: '#FFF4F0', border: '1px solid #FFD5C8',
          fontSize: '11px', color: '#FF5A2D',
          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
        }}>
          ⚡ {agent.currentTask}
        </div>
      )}
    </div>
  )
}

// ── 远程 Agent 卡片 ──────────────────────────────────────────────────────────
function RemoteAgentCard({ agent, onReconnect, onRemove }: {
  agent: ReturnType<typeof useAgentStore.getState>['agents'][0]
  onReconnect: () => void
  onRemove: () => void
}) {
  const status = agent.status
  return (
    <div style={{
      backgroundColor: '#FFFFFF', border: '1px solid #EBEBEB', borderRadius: '11px',
      padding: '12px 14px', display: 'flex', alignItems: 'center', gap: '10px',
      boxShadow: '0 1px 2px rgba(0,0,0,0.03)',
    }}>
      <div style={{ position: 'relative', flexShrink: 0 }}>
        <div style={{
          width: '36px', height: '36px', borderRadius: '9px',
          overflow: 'hidden', backgroundColor: '#F5F5F5',
          border: `1.5px solid ${STATUS_BG[status] ?? '#F0F0F0'}`,
        }}>
          <img
            src={`https://api.dicebear.com/7.x/pixel-art/svg?seed=${agent.avatarSeed ?? agent.name}`}
            style={{ width: '100%', height: '100%', imageRendering: 'pixelated' }}
            alt={agent.name}
          />
        </div>
        <span style={{
          position: 'absolute', bottom: '-1px', right: '-1px',
          width: '9px', height: '9px', borderRadius: '50%',
          backgroundColor: STATUS_COLOR[status] ?? '#CCC',
          border: '1.5px solid #FFFFFF',
        }} />
      </div>

      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '5px', marginBottom: '2px' }}>
          <span style={{ fontSize: '13px', fontWeight: 600, color: '#1A1A1A' }}>{agent.name}</span>
          <span style={{ fontSize: '11px', color: STATUS_COLOR[status] }}>{STATUS_LABEL[status] ?? status}</span>
          {agent.agentType === 'openai' && (
            <span style={{ fontSize: '10px', padding: '1px 5px', borderRadius: '4px', backgroundColor: '#EEF4FF', color: '#4F80E1', fontWeight: 500 }}>OpenAI</span>
          )}
          {agent.agentType === 'claude-code' && (
            <span style={{ fontSize: '10px', padding: '1px 5px', borderRadius: '4px', backgroundColor: '#F5F0FF', color: '#7C3AED', fontWeight: 500 }}>Claude Code</span>
          )}
          {agent.agentType === 'codex' && (
            <span style={{ fontSize: '10px', padding: '1px 5px', borderRadius: '4px', backgroundColor: '#ECFDF5', color: '#059669', fontWeight: 500 }}>Codex</span>
          )}
        </div>
        <div style={{ fontSize: '11px', color: '#BBBBBB', fontFamily: 'monospace', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {agent.endpoint}
        </div>
        {agent.currentTask && (
          <div style={{ fontSize: '11px', color: '#FF5A2D', marginTop: '3px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            ⚡ {agent.currentTask}
          </div>
        )}
      </div>

      <div style={{ display: 'flex', gap: '2px', flexShrink: 0 }}>
        <button onClick={onReconnect} title="重连"
          style={{ width: '28px', height: '28px', borderRadius: '7px', border: 'none', background: 'transparent', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#CCCCCC', transition: 'all 0.15s' }}
          onMouseEnter={(e) => { (e.currentTarget as HTMLElement).style.backgroundColor = '#F0F0F0'; (e.currentTarget as HTMLElement).style.color = '#555' }}
          onMouseLeave={(e) => { (e.currentTarget as HTMLElement).style.backgroundColor = 'transparent'; (e.currentTarget as HTMLElement).style.color = '#CCCCCC' }}
        ><RefreshCw size={13} /></button>
        <button onClick={onRemove} title="移除"
          style={{ width: '28px', height: '28px', borderRadius: '7px', border: 'none', background: 'transparent', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#CCCCCC', transition: 'all 0.15s' }}
          onMouseEnter={(e) => { (e.currentTarget as HTMLElement).style.backgroundColor = '#FFF0EE'; (e.currentTarget as HTMLElement).style.color = '#E23D2D' }}
          onMouseLeave={(e) => { (e.currentTarget as HTMLElement).style.backgroundColor = 'transparent'; (e.currentTarget as HTMLElement).style.color = '#CCCCCC' }}
        ><Trash2 size={13} /></button>
      </div>
    </div>
  )
}

// ── 主页面 ────────────────────────────────────────────────────────────────────
export default function ConnectPage() {
  const { agents, addAgent, removeAgent } = useAgentStore()
  const [agentType, setAgentType] = useState<AgentType>('openclaw')
  const [form, setForm] = useState({
    name: '', description: '',
    // OpenClaw 字段
    endpoint: 'ws://172.20.10.4:18790',
    token: 'd157c94cf980bc365fb80667ca4da0caafbec1ac06606808',
    // OpenAI 字段
    baseUrl: 'http://localhost:11434',
    model: 'deepseek-r1:7b',
    apiKey: '',
    // Claude Code / Codex 字段
    bridgeUrl: 'http://localhost:3001',
    cwd: '',
  })
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<'ok' | 'fail' | null>(null)

  const localPresetEndpoints = LOCAL_PRESETS.map(p => p.endpoint)
  const remoteAgents = agents.filter(a => !localPresetEndpoints.includes(a.endpoint))

  const setF = (patch: Partial<typeof form>) => {
    setForm(f => ({ ...f, ...patch }))
    setTestResult(null)
  }

  // 连接 / 断开本地预设
  const handleConnectPreset = (preset: typeof LOCAL_PRESETS[0]) => {
    const existing = agents.find(a => a.endpoint === preset.endpoint)
    if (existing) { agentManager.connect(existing); return }
    const agent = {
      id: crypto.randomUUID(),
      name: preset.name,
      agentType: preset.agentType,
      endpoint: preset.endpoint,
      token: preset.token,
      description: preset.description,
      isDispatcher: preset.isDispatcher,
      avatarSeed: preset.avatarSeed,
      themeColor: preset.themeColor,
    }
    addAgent(agent)
    agentManager.connect({ ...agent, status: 'offline' })
  }

  const handleDisconnectPreset = (preset: typeof LOCAL_PRESETS[0]) => {
    const existing = agents.find(a => a.endpoint === preset.endpoint)
    if (existing) { agentManager.disconnect(existing.id); removeAgent(existing.id) }
  }

  // 测试连接（根据类型分别处理）
  const handleTest = async () => {
    setTesting(true)
    setTestResult(null)
    try {
      if (agentType === 'openclaw') {
        await new Promise<void>((resolve, reject) => {
          const ws = new WebSocket(form.endpoint)
          const timer = setTimeout(() => { ws.close(); reject() }, 5000)
          ws.onopen = () => { clearTimeout(timer); ws.close(); resolve() }
          ws.onerror = () => { clearTimeout(timer); reject() }
        })
      } else if (agentType === 'claude-code' || agentType === 'codex') {
        const res = await fetch(`${form.bridgeUrl.replace(/\/$/, '')}/v1/models`, {
          signal: AbortSignal.timeout(5000),
        })
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
      } else {
        // OpenAI 兼容：GET /v1/models
        const res = await fetch(`${form.baseUrl.replace(/\/$/, '')}/v1/models`, {
          headers: form.apiKey ? { 'Authorization': `Bearer ${form.apiKey}` } : {},
          signal: AbortSignal.timeout(5000),
        })
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
      }
      setTestResult('ok')
    } catch {
      setTestResult('fail')
    }
    setTesting(false)
  }

  // 添加远程 Agent
  const handleAdd = () => {
    const isCLI = agentType === 'claude-code' || agentType === 'codex'
    const isOpenAI = agentType === 'openai'
    if (!form.name) return
    if (!isCLI && !isOpenAI && !form.endpoint) return
    if (isOpenAI && !form.baseUrl) return
    if (isCLI && !form.bridgeUrl) return

    const agent = {
      id: crypto.randomUUID(),
      name: form.name,
      agentType,
      endpoint: isCLI ? form.bridgeUrl.replace(/\/$/, '') : isOpenAI ? form.baseUrl.replace(/\/$/, '') : form.endpoint,
      token: form.token,
      description: form.description,
      isDispatcher: agents.length === 0,
      avatarSeed: form.name,
      ...(isOpenAI ? { config: { model: form.model || 'gpt-3.5-turbo', apiKey: form.apiKey } } : {}),
      ...(isCLI ? { config: { cwd: form.cwd } } : {}),
    }
    addAgent(agent)
    agentManager.connect({ ...agent, status: 'offline' })
    setForm(f => ({ ...f, name: '', description: '', cwd: '' }))
    setTestResult(null)
  }

  const handleRemove = (id: string) => {
    agentManager.disconnect(id)
    removeAgent(id)
  }

  const canAdd = form.name && (
    agentType === 'openclaw' ? !!form.endpoint :
    agentType === 'openai' ? !!form.baseUrl :
    !!form.bridgeUrl
  )
  const canTest = (
    agentType === 'openclaw' ? !!form.endpoint :
    agentType === 'openai' ? !!form.baseUrl :
    !!form.bridgeUrl
  )

  return (
    <div style={{ height: '100%', overflow: 'hidden', display: 'flex', flexDirection: 'column', backgroundColor: '#F4F4F5' }}>
      {/* ── 顶部标题栏 ── */}
      <div style={{
        padding: '20px 28px 16px', backgroundColor: '#FFFFFF',
        borderBottom: '1px solid #EBEBEB', flexShrink: 0,
      }}>
        <h1 style={{ fontSize: '16px', fontWeight: 700, color: '#1A1A1A', margin: 0 }}>Agent 接入管理</h1>
        <p style={{ fontSize: '12px', color: '#AAAAAA', marginTop: '3px', marginBottom: 0 }}>
          管理本地与远程 Agent 的连接，支持 OpenClaw WS 和 OpenAI 兼容 HTTP 接口
        </p>
      </div>

      {/* ── 两栏主体 ── */}
      <div style={{ flex: 1, overflow: 'hidden', display: 'flex', gap: '0', minHeight: 0 }}>

        {/* ─ 左栏：本地 Agent ─ */}
        <div style={{
          width: '50%', borderRight: '1px solid #EBEBEB',
          display: 'flex', flexDirection: 'column', overflow: 'hidden',
          backgroundColor: '#FAFAFA',
        }}>
          {/* 左栏标题 */}
          <div style={{
            padding: '16px 20px 12px', borderBottom: '1px solid #EBEBEB',
            display: 'flex', alignItems: 'center', gap: '7px', flexShrink: 0,
            backgroundColor: '#FFFFFF',
          }}>
            <Monitor size={14} color="#555" />
            <span style={{ fontSize: '12px', fontWeight: 600, color: '#555', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
              本地 Agent
            </span>
            <span style={{
              marginLeft: 'auto', fontSize: '11px', color: '#AAAAAA',
              backgroundColor: '#F0F0F0', padding: '2px 7px', borderRadius: '10px',
            }}>
              {agents.filter(a => localPresetEndpoints.includes(a.endpoint)).length} / {LOCAL_PRESETS.length} 已连接
            </span>
          </div>

          {/* 左栏卡片列表 */}
          <div style={{ flex: 1, overflowY: 'auto', padding: '16px 16px' }}>
            {LOCAL_PRESETS.map(preset => {
              const agent = agents.find(a => a.endpoint === preset.endpoint)
              return (
                <LocalAgentCard
                  key={preset.key}
                  preset={preset}
                  agent={agent}
                  onConnect={() => handleConnectPreset(preset)}
                  onDisconnect={() => handleDisconnectPreset(preset)}
                />
              )
            })}

            {/* 说明 */}
            <div style={{
              marginTop: '8px', padding: '10px 12px', borderRadius: '10px',
              backgroundColor: '#F0F4FF', border: '1px solid #D9E4FF',
            }}>
              <p style={{ fontSize: '11px', color: '#5B7FCC', margin: 0, lineHeight: 1.6 }}>
                💡 本地 Agent 通过 loopback 连接，需确保对应端口的 OpenClaw Gateway 已启动。
              </p>
            </div>
          </div>
        </div>

        {/* ─ 右栏：远程 Agent ─ */}
        <div style={{
          width: '50%', display: 'flex', flexDirection: 'column', overflow: 'hidden',
          backgroundColor: '#FAFAFA',
        }}>
          {/* 右栏标题 */}
          <div style={{
            padding: '16px 20px 12px', borderBottom: '1px solid #EBEBEB',
            display: 'flex', alignItems: 'center', gap: '7px', flexShrink: 0,
            backgroundColor: '#FFFFFF',
          }}>
            <Globe size={14} color="#555" />
            <span style={{ fontSize: '12px', fontWeight: 600, color: '#555', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
              远程 Agent
            </span>
            <span style={{
              marginLeft: 'auto', fontSize: '11px', color: '#AAAAAA',
              backgroundColor: '#F0F0F0', padding: '2px 7px', borderRadius: '10px',
            }}>
              {remoteAgents.length} / 20
            </span>
          </div>

          <div style={{ flex: 1, overflowY: 'auto', padding: '16px 16px' }}>
            {/* 添加表单 */}
            <div style={{
              backgroundColor: '#FFFFFF', border: '1px solid #EBEBEB', borderRadius: '12px',
              padding: '16px', marginBottom: '14px', boxShadow: '0 1px 3px rgba(0,0,0,0.04)',
            }}>
              <div style={{ fontSize: '12px', fontWeight: 600, color: '#888', marginBottom: '12px', display: 'flex', alignItems: 'center', gap: '5px' }}>
                <Plus size={12} /> 接入新 Agent
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>

                {/* agentType 切换 */}
                <div style={{ display: 'flex', gap: '4px', marginBottom: '2px', flexWrap: 'wrap' }}>
                  {([
                    { type: 'openclaw', label: '🦞 OpenClaw', color: '#FF5A2D' },
                    { type: 'openai',   label: '🤖 OpenAI 兼容', color: '#4F80E1' },
                    { type: 'claude-code', label: '🤖 Claude Code', color: '#7C3AED' },
                    { type: 'codex',    label: '🧠 Codex', color: '#059669' },
                  ] as { type: AgentType; label: string; color: string }[]).map(({ type: t, label, color }) => (
                    <button key={t} onClick={() => { setAgentType(t); setTestResult(null) }} style={{
                      padding: '5px 12px', borderRadius: '6px', fontSize: '11px', fontWeight: 500,
                      border: agentType === t ? 'none' : '1px solid #E8E8E8',
                      backgroundColor: agentType === t ? color : '#F5F5F5',
                      color: agentType === t ? '#FFFFFF' : '#888',
                      cursor: 'pointer', transition: 'all 0.15s',
                    }}>
                      {label}
                    </button>
                  ))}
                </div>

                <input
                  style={inputStyle}
                  placeholder="Agent 名称"
                  value={form.name}
                  onChange={(e) => setF({ name: e.target.value })}
                  onFocus={(e) => { e.target.style.borderColor = '#FF5A2D'; e.target.style.backgroundColor = '#FFFFFF' }}
                  onBlur={(e) => { e.target.style.borderColor = '#E8E8E8'; e.target.style.backgroundColor = '#F8F8F8' }}
                />

                {agentType === 'openclaw' ? (
                  <>
                    <input
                      style={{ ...inputStyle, fontFamily: 'monospace', fontSize: '12px' }}
                      placeholder="ws://192.168.x.x:18789"
                      value={form.endpoint}
                      onChange={(e) => setF({ endpoint: e.target.value })}
                      onFocus={(e) => { e.target.style.borderColor = '#FF5A2D'; e.target.style.backgroundColor = '#FFFFFF' }}
                      onBlur={(e) => { e.target.style.borderColor = '#E8E8E8'; e.target.style.backgroundColor = '#F8F8F8' }}
                    />
                    <input
                      style={inputStyle}
                      placeholder="Auth Token"
                      type="password"
                      value={form.token}
                      onChange={(e) => setF({ token: e.target.value })}
                      onFocus={(e) => { e.target.style.borderColor = '#FF5A2D'; e.target.style.backgroundColor = '#FFFFFF' }}
                      onBlur={(e) => { e.target.style.borderColor = '#E8E8E8'; e.target.style.backgroundColor = '#F8F8F8' }}
                    />
                  </>
                ) : agentType === 'openai' ? (
                  <>
                    <input
                      style={{ ...inputStyle, fontFamily: 'monospace', fontSize: '12px' }}
                      placeholder="API Base URL（如 http://localhost:11434）"
                      value={form.baseUrl}
                      onChange={(e) => setF({ baseUrl: e.target.value })}
                      onFocus={(e) => { e.target.style.borderColor = '#4F80E1'; e.target.style.backgroundColor = '#FFFFFF' }}
                      onBlur={(e) => { e.target.style.borderColor = '#E8E8E8'; e.target.style.backgroundColor = '#F8F8F8' }}
                    />
                    <input
                      style={{ ...inputStyle, fontFamily: 'monospace', fontSize: '12px' }}
                      placeholder="模型名称（如 deepseek-r1:7b、gpt-4o）"
                      value={form.model}
                      onChange={(e) => setF({ model: e.target.value })}
                      onFocus={(e) => { e.target.style.borderColor = '#4F80E1'; e.target.style.backgroundColor = '#FFFFFF' }}
                      onBlur={(e) => { e.target.style.borderColor = '#E8E8E8'; e.target.style.backgroundColor = '#F8F8F8' }}
                    />
                    <input
                      style={inputStyle}
                      placeholder="API Key（Ollama 本地可留空）"
                      type="password"
                      value={form.apiKey}
                      onChange={(e) => setF({ apiKey: e.target.value })}
                      onFocus={(e) => { e.target.style.borderColor = '#4F80E1'; e.target.style.backgroundColor = '#FFFFFF' }}
                      onBlur={(e) => { e.target.style.borderColor = '#E8E8E8'; e.target.style.backgroundColor = '#F8F8F8' }}
                    />
                  </>
                ) : (
                  /* claude-code / codex */
                  <>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '7px 10px', borderRadius: '7px', backgroundColor: '#F5F0FF', border: '1px solid #DDD0FF', fontSize: '11px', color: '#7C3AED' }}>
                      <Terminal size={11} />
                      Bridge 服务器将在本机 spawn {agentType === 'claude-code' ? 'claude --print --output-format=stream-json' : 'codex exec'} 进程，每个 Agent 独立会话上下文
                    </div>
                    <input
                      style={{ ...inputStyle, fontFamily: 'monospace', fontSize: '12px' }}
                      placeholder="Bridge URL（如 http://localhost:3001）"
                      value={form.bridgeUrl}
                      onChange={(e) => setF({ bridgeUrl: e.target.value })}
                      onFocus={(e) => { e.target.style.borderColor = '#7C3AED'; e.target.style.backgroundColor = '#FFFFFF' }}
                      onBlur={(e) => { e.target.style.borderColor = '#E8E8E8'; e.target.style.backgroundColor = '#F8F8F8' }}
                    />
                    <input
                      style={{ ...inputStyle, fontFamily: 'monospace', fontSize: '12px' }}
                      placeholder="工作目录（可选，如 /Users/you/project）"
                      value={form.cwd}
                      onChange={(e) => setF({ cwd: e.target.value })}
                      onFocus={(e) => { e.target.style.borderColor = '#7C3AED'; e.target.style.backgroundColor = '#FFFFFF' }}
                      onBlur={(e) => { e.target.style.borderColor = '#E8E8E8'; e.target.style.backgroundColor = '#F8F8F8' }}
                    />
                  </>
                )}

                <input
                  style={inputStyle}
                  placeholder="能力描述（作为 System Prompt，可选）"
                  value={form.description}
                  onChange={(e) => setF({ description: e.target.value })}
                  onFocus={(e) => { e.target.style.borderColor = '#FF5A2D'; e.target.style.backgroundColor = '#FFFFFF' }}
                  onBlur={(e) => { e.target.style.borderColor = '#E8E8E8'; e.target.style.backgroundColor = '#F8F8F8' }}
                />

                {/* 操作行 */}
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '2px' }}>
                  <button
                    onClick={handleTest}
                    disabled={testing || !canTest}
                    style={{
                      display: 'flex', alignItems: 'center', gap: '5px',
                      backgroundColor: '#F5F5F5', border: '1px solid #E8E8E8', borderRadius: '7px',
                      padding: '7px 12px', color: '#555', fontSize: '12px',
                      cursor: testing || !canTest ? 'not-allowed' : 'pointer',
                      opacity: testing || !canTest ? 0.5 : 1,
                    }}
                  >
                    {testing
                      ? <><Loader size={12} style={{ animation: 'spin 1s linear infinite' }} /> 测试中</>
                      : '测试连接'
                    }
                  </button>
                  {testResult === 'ok' && (
                    <span style={{ display: 'flex', alignItems: 'center', gap: '3px', color: '#2FBF71', fontSize: '12px' }}>
                      <CheckCircle size={12} /> 连通
                    </span>
                  )}
                  {testResult === 'fail' && (
                    <span style={{ display: 'flex', alignItems: 'center', gap: '3px', color: '#E23D2D', fontSize: '12px' }}>
                      <XCircle size={12} /> 不通
                    </span>
                  )}
                  <button
                    onClick={handleAdd}
                    disabled={!canAdd}
                    style={{
                      marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: '4px',
                      backgroundColor: canAdd ? (agentType === 'openai' ? '#4F80E1' : '#FF5A2D') : '#E8E8E8',
                      border: 'none', borderRadius: '7px', padding: '7px 14px',
                      color: canAdd ? '#FFFFFF' : '#AAAAAA',
                      fontSize: '12px', fontWeight: 500,
                      cursor: canAdd ? 'pointer' : 'not-allowed',
                    }}
                  >
                    <Plus size={12} /> 接入
                  </button>
                </div>
              </div>
            </div>

            {/* 远程 Agent 列表 */}
            {remoteAgents.length > 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {remoteAgents.map((agent) => (
                  <RemoteAgentCard
                    key={agent.id}
                    agent={agent}
                    onReconnect={() => agentManager.connect(agent)}
                    onRemove={() => handleRemove(agent.id)}
                  />
                ))}
              </div>
            ) : (
              <div style={{
                padding: '24px 16px', textAlign: 'center',
                color: '#CCCCCC', fontSize: '12px',
              }}>
                <Globe size={28} color="#E0E0E0" style={{ marginBottom: '8px' }} />
                <div>暂无远程 Agent</div>
                <div style={{ marginTop: '4px', fontSize: '11px' }}>填写表单接入 OpenClaw 或 OpenAI 兼容 Agent</div>
              </div>
            )}
          </div>
        </div>
      </div>

      <style>{`
        @keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
      `}</style>
    </div>
  )
}
