import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { useAgentStore } from './store/agentStore'
import { agentManager } from './lib/AgentConnectionManager'

// 启动时自动重连已保存的 Agent
const { agents } = useAgentStore.getState()
agents.forEach((agent) => agentManager.connect(agent))

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
