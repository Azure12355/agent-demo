import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import Sidebar from './components/Sidebar'
import ChatPage from './pages/ChatPage'
import TasksPage from './pages/TasksPage'
import ConnectPage from './pages/ConnectPage'
import SettingsPage from './pages/SettingsPage'
import StudioPage from './pages/StudioPage'

function PlaceholderPage({ title }: { title: string }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100%', color: '#AAAAAA' }}>
      <div style={{ fontSize: '32px', marginBottom: '12px' }}>🚧</div>
      <div style={{ fontSize: '14px' }}>{title} — 即将上线</div>
    </div>
  )
}

function App() {
  return (
    <BrowserRouter>
      <div style={{
        display: 'flex', height: '100vh', backgroundColor: '#F7F7F7',
        color: '#1A1A1A', overflow: 'hidden',
        fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", sans-serif',
      }}>
        <Sidebar />
        <main style={{ flex: 1, overflow: 'hidden' }}>
          <Routes>
            <Route path="/" element={<Navigate to="/chat" replace />} />
            <Route path="/chat/*" element={<ChatPage />} />
            <Route path="/studio" element={<StudioPage />} />
            <Route path="/tasks" element={<TasksPage />} />
            <Route path="/connect" element={<ConnectPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="/help" element={<PlaceholderPage title="帮助中心" />} />
            <Route path="/mobile" element={<PlaceholderPage title="移动端" />} />
            <Route path="/inspire" element={<PlaceholderPage title="灵感" />} />
          </Routes>
        </main>
      </div>
    </BrowserRouter>
  )
}

export default App
