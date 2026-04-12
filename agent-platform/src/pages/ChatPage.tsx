import { useAgentStore } from '../store/agentStore'
import AgentList from '../components/Chat/AgentList'
import GroupChat from '../components/Chat/GroupChat'
import PrivateChat from '../components/Chat/PrivateChat'

export default function ChatPage() {
  const activeChat = useAgentStore((s) => s.activeChat)

  return (
    <div style={{ display: 'flex', height: '100%' }}>
      <AgentList />
      <div style={{ flex: 1, overflow: 'hidden' }}>
        {activeChat === 'group'
          ? <GroupChat />
          : <PrivateChat agentId={activeChat} />
        }
      </div>
    </div>
  )
}
