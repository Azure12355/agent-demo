import { useState } from 'react'
import { useAgentStore } from '../store/agentStore'
import { Clock } from 'lucide-react'
import TaskDetailModal from '../components/Tasks/TaskDetailModal'
import type { Task } from '../types'

const STATUS_STYLE: Record<string, { color: string; bg: string; label: string }> = {
  running: { color: '#FF8C00', bg: 'rgba(255,140,0,0.08)', label: '运行中' },
  done: { color: '#2FBF71', bg: 'rgba(47,191,113,0.08)', label: '已完成' },
  failed: { color: '#E23D2D', bg: 'rgba(226,61,45,0.08)', label: '失败' },
  cancelled: { color: '#AAAAAA', bg: 'rgba(170,170,170,0.08)', label: '已取消' },
}

export default function TasksPage() {
  const { tasks, agents } = useAgentStore()
  const [selectedTask, setSelectedTask] = useState<Task | null>(null)
  const [filter, setFilter] = useState<string>('all')
  const filtered = filter === 'all' ? tasks : tasks.filter((t) => t.agentId === filter)
  const getAgentName = (id: string) => agents.find((a) => a.id === id)?.name ?? id

  return (
    <div style={{ height: '100%', overflowY: 'auto', padding: '32px 40px', backgroundColor: '#F7F7F7' }}>
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '24px' }}>
        <div>
          <h1 style={{ fontSize: '20px', fontWeight: 700, color: '#1A1A1A', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Clock size={20} color="#FF5A2D" /> 任务
          </h1>
          <p style={{ fontSize: '13px', color: '#AAAAAA', marginTop: '4px' }}>查看所有 Agent 的任务执行状态</p>
        </div>
        <select
          style={{
            backgroundColor: '#FFFFFF', border: '1px solid #E8E8E8', borderRadius: '10px',
            padding: '8px 14px', color: '#333', fontSize: '13px', outline: 'none', cursor: 'pointer',
          }}
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        >
          <option value="all">全部 Agent</option>
          {agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
      </div>

      {/* Table */}
      <div style={{ backgroundColor: '#FFFFFF', border: '1px solid #EBEBEB', borderRadius: '16px', overflow: 'hidden', boxShadow: '0 1px 4px rgba(0,0,0,0.04)' }}>
        <table style={{ width: '100%', fontSize: '13px', borderCollapse: 'collapse' }}>
          <thead>
            <tr style={{ borderBottom: '1px solid #F0F0F0' }}>
              {['任务名称', 'Agent', '状态', '开始时间', '进度'].map((h) => (
                <th key={h} style={{ padding: '12px 20px', textAlign: 'left', color: '#AAAAAA', fontWeight: 500, fontSize: '12px' }}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={5} style={{ textAlign: 'center', padding: '64px', color: '#CCCCCC' }}>
                  <div style={{ fontSize: '28px', marginBottom: '10px' }}>📋</div>
                  <div>暂无任务记录</div>
                </td>
              </tr>
            ) : filtered.map((task, i) => (
              <tr
                key={task.id}
                onClick={() => setSelectedTask(task)}
                style={{
                  borderBottom: i < filtered.length - 1 ? '1px solid #F5F5F5' : 'none',
                  cursor: 'pointer',
                  transition: 'background-color 0.1s',
                }}
                onMouseEnter={e => (e.currentTarget.style.backgroundColor = '#FFF8F6')}
                onMouseLeave={e => (e.currentTarget.style.backgroundColor = '')}
              >
                <td style={{ padding: '14px 20px', fontWeight: 500, color: '#1A1A1A' }}>{task.name}</td>
                <td style={{ padding: '14px 20px', color: '#777' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <img
                      src={`https://api.dicebear.com/7.x/pixel-art/svg?seed=${task.agentId}`}
                      style={{ width: '20px', height: '20px', borderRadius: '50%', imageRendering: 'pixelated' }}
                      alt=""
                    />
                    {getAgentName(task.agentId)}
                  </div>
                </td>
                <td style={{ padding: '14px 20px' }}>
                  <span style={{
                    padding: '3px 10px', borderRadius: '99px', fontSize: '11px', fontWeight: 500,
                    color: STATUS_STYLE[task.status]?.color ?? '#AAAAAA',
                    backgroundColor: STATUS_STYLE[task.status]?.bg ?? 'rgba(170,170,170,0.08)',
                  }}>
                    {STATUS_STYLE[task.status]?.label ?? task.status}
                  </span>
                </td>
                <td style={{ padding: '14px 20px', color: '#AAAAAA', fontSize: '12px' }}>
                  {new Date(task.startTime).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })}
                </td>
                <td style={{ padding: '14px 20px' }}>
                  {task.progress != null ? (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <div style={{ width: '80px', height: '4px', backgroundColor: '#F0F0F0', borderRadius: '2px', overflow: 'hidden' }}>
                        <div style={{ height: '100%', backgroundColor: '#FF5A2D', borderRadius: '2px', width: `${task.progress}%`, transition: 'width 0.3s' }} />
                      </div>
                      <span style={{ fontSize: '11px', color: '#AAAAAA' }}>{task.progress}%</span>
                    </div>
                  ) : <span style={{ color: '#CCCCCC' }}>—</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {selectedTask && (() => {
        const liveTask = tasks.find(t => t.id === selectedTask.id) ?? selectedTask
        return (
          <TaskDetailModal
            task={liveTask}
            onClose={() => setSelectedTask(null)}
          />
        )
      })()}
    </div>
  )
}
