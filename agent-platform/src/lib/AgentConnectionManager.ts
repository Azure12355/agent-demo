/**
 * AgentConnectionManager —— Connector 编排层
 *
 * 职责：
 * 1. 根据 agentType 创建对应 Connector（工厂模式）
 * 2. 接收 NormalizedEvent，更新 Zustand store
 * 3. 消息路由：broadcast / sendToAgent / 调度链
 * 4. 任务生命周期管理（创建、步骤追踪、完成/失败）
 * 5. Dispatcher 编排逻辑（不变）
 *
 * 不再包含任何协议细节（WS 握手、HTTP SSE 解析等）。
 */

import { useAgentStore } from '../store/agentStore'
import type { Agent, TaskStep } from '../types'
import { useDispatcherStore } from '../store/dispatcherStore'
import { extractDispatchStages, buildWorkerMessage, buildSummaryForDispatcher } from './dispatcherProtocol'
import { OpenClawConnector } from './connectors/OpenClawConnector'
import { OpenAIConnector } from './connectors/OpenAIConnector'
import { ClaudeCodeConnector } from './connectors/ClaudeCodeConnector'
import type { IAgentConnector, NormalizedEvent } from './connectors/IAgentConnector'
import { AgentLogger } from './AgentLogger'

// ─── 工具名称 → 中文描述映射 ──────────────────────────────────────────────────

const TOOL_LABEL: Record<string, string> = {
  browser_navigate: '打开网页', browser_click: '点击元素', browser_fill: '填写表单',
  browser_screenshot: '截取页面', browser_read: '读取页面内容', browser_scroll: '滚动页面',
  browser_wait: '等待加载', browser_back: '返回上一页', browser_forward: '前进',
  web_search: '搜索网络', fetch_url: '获取网页', http_request: '发起网络请求',
  read_file: '读取文件', write_file: '写入文件', create_file: '创建文件',
  delete_file: '删除文件', list_files: '列出文件', search_files: '搜索文件', edit_file: '编辑文件',
  execute_code: '执行代码', run_command: '运行命令', bash: '执行终端命令',
  python: '执行 Python', javascript: '执行 JavaScript',
  analyze_data: '分析数据', process_image: '处理图片', ocr: '识别文字',
  summarize: '生成摘要', translate: '翻译内容',
  get_time: '获取时间', get_weather: '查询天气', send_message: '发送消息',
  send_email: '发送邮件', calendar_event: '日历事件',
  memory_search: '搜索记忆', memory_store: '存储记忆', knowledge_search: '知识库检索',
  spawn_agent: '启动子 Agent', call_agent: '调用 Agent', delegate_task: '委派任务',
}

function getToolLabel(toolName: string): string {
  if (TOOL_LABEL[toolName]) return TOOL_LABEL[toolName]
  for (const [key, label] of Object.entries(TOOL_LABEL)) {
    if (toolName.startsWith(key) || key.startsWith(toolName)) return label
  }
  return toolName.replace(/_/g, ' ').replace(/^\w/, c => c.toUpperCase())
}

// ─── 管理层单个 Agent 状态 ─────────────────────────────────────────────────────

interface AgentMgrState {
  connector: IAgentConnector
  lastUserMessage: string
  pendingPrivateAgentId: string | null
  currentTaskId: string | null
  currentStreamingMsgId: string | null   // store 中的 message id
  currentStreamingContent: string        // 当前流式消息的累积内容
}

// ─── Connector 工厂 ────────────────────────────────────────────────────────────

function createConnector(agent: Agent): IAgentConnector {
  const type = agent.agentType ?? 'openclaw'
  if (type === 'openai') return new OpenAIConnector(agent)
  if (type === 'claude-code' || type === 'codex') return new ClaudeCodeConnector(agent)
  return new OpenClawConnector(agent)
}

// ─── AgentConnectionManager ────────────────────────────────────────────────────

class AgentConnectionManager {
  private states = new Map<string, AgentMgrState>()

  // ─── 公开 API ──────────────────────────────────────────────────────────────

  connect(agent: Agent) {
    if (this.states.has(agent.id)) {
      // 已有 state：直接 reconnect
      this.states.get(agent.id)!.connector.connect()
      return
    }
    const connector = createConnector(agent)
    const state: AgentMgrState = {
      connector,
      lastUserMessage: '',
      pendingPrivateAgentId: null,
      currentTaskId: null,
      currentStreamingMsgId: null,
      currentStreamingContent: '',
    }
    connector.onEvent = (event: NormalizedEvent) => this._handleNormalizedEvent(agent.id, event)
    this.states.set(agent.id, state)
    connector.connect()
  }

  disconnect(agentId: string) {
    const state = this.states.get(agentId)
    if (state) {
      state.connector.disconnect()
      this.states.delete(agentId)
    }
    useAgentStore.getState().updateAgentStatus(agentId, 'offline')
  }

  /** 群聊广播（可指定单个接收 Agent） */
  broadcast(content: string, targetAgentId?: string, messageId?: string) {
    const agentId = targetAgentId ?? this._firstOnlineAgentId()
    if (!agentId) return
    const state = this.states.get(agentId)
    if (state) {
      state.lastUserMessage = content
      state.pendingPrivateAgentId = null
      this._doSend(state, agentId, content, messageId)
    }
  }

  /** 私聊 */
  sendToAgent(agentId: string, content: string, messageId?: string): boolean {
    const state = this.states.get(agentId)
    if (!state) return false
    state.lastUserMessage = content
    state.pendingPrivateAgentId = agentId
    return this._doSend(state, agentId, content, messageId)
  }

  // ─── 内部：发送 + 任务创建 ─────────────────────────────────────────────────

  private _doSend(state: AgentMgrState, agentId: string, content: string, messageId?: string): boolean {
    const store = useAgentStore.getState()
    const agentName = store.agents.find(a => a.id === agentId)?.name ?? agentId
    const taskId = crypto.randomUUID()
    state.currentTaskId = taskId

    const title = content.slice(0, 60) + (content.length > 60 ? '…' : '')
    store.addTask({
      id: taskId, agentId,
      title,
      status: 'pending',
      steps: [],
      startTime: Date.now(),
      messageId,
    })
    store.updateAgentStatus(agentId, 'working')
    AgentLogger.task('create', taskId, agentName, title)
    AgentLogger.agentMessage('OUT', agentName, content)
    return state.connector.sendMessage(content)
  }

  private _firstOnlineAgentId(): string | undefined {
    const { agents } = useAgentStore.getState()
    return agents.find(a => a.status === 'online' || a.status === 'working')?.id ?? agents[0]?.id
  }

  // ─── 规范化事件处理 ────────────────────────────────────────────────────────

  private _handleNormalizedEvent(agentId: string, event: NormalizedEvent) {
    const state = this.states.get(agentId)
    const store = useAgentStore.getState()
    const agentName = store.agents.find(a => a.id === agentId)?.name ?? agentId

    switch (event.type) {

      case 'connected': {
        store.updateAgentStatus(agentId, 'online')
        const agentType = store.agents.find(a => a.id === agentId)?.agentType ?? 'openclaw'
        const icon = agentType === 'openai' ? '🤖' : agentType === 'claude-code' ? '🤖' : agentType === 'codex' ? '🧠' : '🦞'
        store.addGroupMessage({
          id: crypto.randomUUID(), agentId: 'system',
          content: `${icon} ${agentName} 已连接`,
          timestamp: Date.now(), type: 'system',
        })
        AgentLogger.connection('connect', agentName)
        break
      }

      case 'disconnected': {
        if (event.permanent) {
          store.updateAgentStatus(agentId, 'error', { currentTask: event.reason })
          AgentLogger.connection('error', agentName, event.reason)
        } else {
          store.updateAgentStatus(agentId, 'offline')
          if (event.reason) store.updateAgentStatus(agentId, 'error', { currentTask: event.reason })
          AgentLogger.connection('disconnect', agentName, event.reason)
        }
        break
      }

      case 'streaming_start': {
        if (!state) break
        const msgId = crypto.randomUUID()
        state.currentStreamingMsgId = msgId
        state.currentStreamingContent = event.text

        const msg = {
          id: msgId, agentId, content: event.text,
          timestamp: Date.now(), type: 'text' as const,
          streaming: true,
          replyToContent: state.lastUserMessage || undefined,
          taskId: state.currentTaskId ?? undefined,
        }
        if (state.pendingPrivateAgentId) store.addPrivateMessage(state.pendingPrivateAgentId, msg)
        else store.addGroupMessage(msg)

        store.updateAgentStatus(agentId, 'working')
        AgentLogger.agentStreaming(agentName, 'start', event.text)
        break
      }

      case 'streaming_delta': {
        if (!state?.currentStreamingMsgId) break
        state.currentStreamingContent = event.text
        if (state.pendingPrivateAgentId) {
          store.updateStreamingMessage(state.currentStreamingMsgId, event.text, state.pendingPrivateAgentId)
        } else {
          store.updateStreamingMessage(state.currentStreamingMsgId, event.text)
        }
        store.updateAgentStatus(agentId, 'working')
        AgentLogger.agentStreaming(agentName, 'delta', event.text)
        break
      }

      case 'streaming_end': {
        if (!state) break
        const finalContent = event.text || state.currentStreamingContent

        // aborted + 无实质内容：OpenClaw 有时发空的 aborted 事件后紧接正常流
        // 此时不关闭任务，等待后续真正的响应
        if (event.aborted && !finalContent) {
          state.currentStreamingMsgId = null
          state.currentStreamingContent = ''
          AgentLogger.agentStreaming(agentName, 'end', '(aborted, no content, task kept)')
          break
        }

        if (state.currentStreamingMsgId) {
          if (state.pendingPrivateAgentId) {
            store.finalizeStreamingMessage(state.currentStreamingMsgId, state.pendingPrivateAgentId)
          } else {
            store.finalizeStreamingMessage(state.currentStreamingMsgId)
          }
          state.currentStreamingMsgId = null
          state.currentStreamingContent = ''
        } else if (!event.aborted && finalContent) {
          // streaming_start 未触发但有内容（如 CLI 模式下一次性输出）→ 补写消息
          const msg = {
            id: crypto.randomUUID(), agentId, content: finalContent,
            timestamp: Date.now(), type: 'text' as const,
            streaming: false,
            replyToContent: state.lastUserMessage || undefined,
            taskId: state.currentTaskId ?? undefined,
          }
          if (state.pendingPrivateAgentId) store.addPrivateMessage(state.pendingPrivateAgentId, msg)
          else store.addGroupMessage(msg)
        }

        store.finalizeAllStreaming()
        store.updateAgentStatus(agentId, 'online', { currentTask: undefined })
        AgentLogger.agentStreaming(agentName, 'end', finalContent)
        AgentLogger.agentMessage('IN', agentName, finalContent)

        if (state.currentTaskId) {
          store.finalizeTaskSteps(state.currentTaskId)
          store.updateTask(state.currentTaskId, {
            status: event.aborted ? 'failed' : 'done',
            endTime: Date.now(),
          })
          AgentLogger.task(event.aborted ? 'failed' : 'done', state.currentTaskId, agentName, state.lastUserMessage.slice(0, 60))
          state.currentTaskId = null
        }

        if (!event.aborted && finalContent) {
          this._handleDispatchRouting(agentId, finalContent)
        }
        break
      }

      case 'tool_start': {
        if (!state) break
        const label = getToolLabel(event.toolName)
        if (state.currentTaskId) {
          const step: TaskStep = {
            id: event.toolId, toolName: event.toolName, label,
            status: 'running', startTime: Date.now(),
          }
          store.addTaskStep(state.currentTaskId, step)
          store.addTaskRawLog(state.currentTaskId, {
            timestamp: Date.now(), eventType: 'tool_start',
            raw: JSON.stringify({ toolName: event.toolName, toolId: event.toolId }).slice(0, 2000),
          })
        }
        store.updateAgentStatus(agentId, 'working', { currentTask: label })
        AgentLogger.agentTool(agentName, 'start', event.toolName)
        break
      }

      case 'tool_end': {
        if (state?.currentTaskId) {
          store.updateTaskStep(state.currentTaskId, event.toolId, { status: 'done', endTime: Date.now() })
        }
        AgentLogger.agentTool(agentName, 'end', event.toolId)
        break
      }

      case 'tool_error': {
        if (state?.currentTaskId) {
          store.updateTaskStep(state.currentTaskId, event.toolId, { status: 'error', endTime: Date.now() })
        }
        AgentLogger.agentTool(agentName, 'error', event.toolId)
        break
      }

      case 'thinking_update': {
        if (!state?.currentTaskId) break
        const stepId = `thinking_${state.currentTaskId}`
        const snippet = event.text.length > 80 ? event.text.slice(-80) : event.text
        const existing = store.tasks.find(t => t.id === state.currentTaskId)?.steps.find(s => s.id === stepId)
        if (!existing) {
          store.addTaskStep(state.currentTaskId, {
            id: stepId, toolName: 'thinking', label: '💭 ' + snippet,
            status: 'running', startTime: Date.now(),
          })
        } else {
          store.updateTaskStep(state.currentTaskId, stepId, { label: '💭 ' + snippet })
        }
        store.updateAgentStatus(agentId, 'working', { currentTask: '思考中…' })
        AgentLogger.agentStatus(agentId, agentName, 'thinking', snippet)
        break
      }

      case 'thinking_end': {
        if (state?.currentTaskId) {
          const stepId = `thinking_${state.currentTaskId}`
          store.updateTaskStep(state.currentTaskId, stepId, { status: 'done', endTime: Date.now() })
        }
        AgentLogger.agentStatus(agentId, agentName, 'thinking_end')
        break
      }

      case 'working_timeout': {
        if (!state) break
        store.finalizeAllStreaming()
        store.updateAgentStatus(agentId, 'online', { currentTask: undefined })
        if (state.currentTaskId) {
          store.finalizeTaskSteps(state.currentTaskId)
          store.updateTask(state.currentTaskId, { status: 'failed', endTime: Date.now() })
          AgentLogger.task('failed', state.currentTaskId, agentName, '工作超时')
          state.currentTaskId = null
        }
        state.currentStreamingMsgId = null
        state.currentStreamingContent = ''
        AgentLogger.agentStatus(agentId, agentName, 'timeout', '工作超时，已重置')
        break
      }

      case 'raw_event': {
        if (state?.currentTaskId) {
          store.addTaskRawLog(state.currentTaskId, {
            timestamp: Date.now(),
            eventType: event.eventType,
            raw: event.data,
          })
        }
        break
      }
    }
  }

  // ─── Dispatcher 编排逻辑（与原版保持一致） ─────────────────────────────────

  private _handleDispatchRouting(agentId: string, content: string) {
    const store = useAgentStore.getState()
    const dStore = useDispatcherStore.getState()
    const agents = store.agents
    const dispatcher = agents.find(a => a.isDispatcher)

    if (dispatcher && agentId === dispatcher.id) {
      AgentLogger.dispatchDecision(dispatcher.name, content)
      const dispatchStages = extractDispatchStages(content, agents, dStore.dispatchDepth)
      if (dispatchStages.length > 0) {
        dStore.setAwaitingDispatcherSummary(false)
        const originalMsg = dStore.originalUserMessage || ''
        if (dStore.roundIndex === 0) {
          dStore.startDispatch(dispatchStages, originalMsg, dispatcher.id, dStore.dispatchDepth)
        } else {
          dStore.startNextRound(dispatchStages)
        }
        AgentLogger.dispatchRound('start', dStore.roundIndex, `stages=${dispatchStages.length}`)
        this._dispatchCurrentStage()
        return
      }
      // 只有我们主动请求汇总时（awaitingDispatcherSummary=true）才清空调度
      // 若用户自行 @灵光 问话导致灵光回复，不应中断正在进行的调度
      if (dStore.isDispatching() && dStore.awaitingDispatcherSummary) {
        dStore.setAwaitingDispatcherSummary(false)
        AgentLogger.dispatchFinal(dispatcher.name, content)
        dStore.finalClear()
      }
      return
    }

    if (dStore.isDispatching() && !dStore.awaitingDispatcherSummary) {
      const stage = dStore.currentStage()
      const workerInStage = stage?.workers.find(w => w.agentId === agentId && w.reply === null)
      if (workerInStage) {
        if (workerInStage.timerHandle) clearTimeout(workerInStage.timerHandle)
        const workerAgent = agents.find(a => a.id === agentId)
        if (dispatcher && workerAgent) {
          store.addGroupMessage({
            id: crypto.randomUUID(), agentId: 'system',
            content: `${workerAgent.name} 汇报 → ${dispatcher.name}：任务已完成`,
            timestamp: Date.now(), type: 'report',
            dispatchMeta: {
              fromAgentId: agentId, toAgentId: dispatcher.id,
              instruction: workerInStage.instruction.slice(0, 80),
            },
          })
        }
        const { stageComplete, allDone } = dStore.completeWorkerInStage(agentId, content)
        AgentLogger.dispatchReport(workerAgent?.name ?? agentId, dispatcher?.name ?? 'dispatcher', content)
        if (allDone) this._triggerRoundSummary()
        else if (stageComplete) this._dispatchCurrentStage()
      }
    }
  }

  private _triggerRoundSummary() {
    const dStore = useDispatcherStore.getState()
    const store = useAgentStore.getState()
    const agents = store.agents
    const dispatcher = agents.find(a => a.isDispatcher)
    if (!dispatcher) return

    const { completedResults, roundIndex, originalUserMessage } = dStore
    const maxRoundsReached = dStore.hasReachedMaxRounds()
    const currentRoundWorkers = completedResults
      .filter(r => r.round === roundIndex)
      .map(r => ({ agentName: r.agentName, instruction: r.instruction, reply: r.reply }))

    const summaryMsg = buildSummaryForDispatcher(
      currentRoundWorkers, completedResults, roundIndex, originalUserMessage, maxRoundsReached,
      dispatcher, agents,
    )
    dStore.setAwaitingDispatcherSummary(true)
    AgentLogger.dispatchRound('complete', roundIndex, `workers=${currentRoundWorkers.length}`)
    store.addGroupMessage({
      id: crypto.randomUUID(), agentId: 'system',
      content: `[第 ${roundIndex} 轮完成，等待 ${dispatcher.name} 评估]`,
      timestamp: Date.now(), type: 'system',
    })

    const state = this.states.get(dispatcher.id)
    if (state) {
      state.lastUserMessage = `第 ${roundIndex} 轮所有 Worker 已完成`
      state.pendingPrivateAgentId = null
      this._doSend(state, dispatcher.id, summaryMsg)
    }
  }

  private _dispatchCurrentStage() {
    const store = useAgentStore.getState()
    const dStore = useDispatcherStore.getState()
    const agents = store.agents
    const dispatcher = agents.find(a => a.isDispatcher)
    if (!dispatcher) return

    const stage = dStore.currentStage()
    if (!stage) return

    const { originalUserMessage, completedResults, dispatchDepth: depth } = dStore
    const stageLabel = stage.parallel
      ? `并行阶段（${stage.workers.map(w => w.agentName).join(' & ')}）`
      : `串行任务（${stage.workers[0]?.agentName}）`

    store.addGroupMessage({
      id: crypto.randomUUID(), agentId: 'system',
      content: `[调度] 开始执行 ${stageLabel}`,
      timestamp: Date.now(), type: 'system',
    })

    for (const worker of stage.workers) {
      store.addGroupMessage({
        id: crypto.randomUUID(), agentId: 'system',
        content: `${dispatcher.name} 委派 → ${worker.agentName}：${worker.instruction.slice(0, 80)}`,
        timestamp: Date.now(), type: 'dispatch',
        dispatchMeta: {
          fromAgentId: dispatcher.id, toAgentId: worker.agentId,
          instruction: worker.instruction.slice(0, 80), depth,
        },
      })

      const workerMsg = buildWorkerMessage(
        worker.instruction, dispatcher, agents, originalUserMessage,
        completedResults.length > 0 ? completedResults : undefined,
      )

      const state = this.states.get(worker.agentId)
      if (state) {
        state.lastUserMessage = worker.instruction
        state.pendingPrivateAgentId = null
        this._doSend(state, worker.agentId, workerMsg)
        AgentLogger.dispatchWorker(dispatcher.name, worker.agentName, worker.instruction)
      }

      this._setWorkerTimeout(worker.agentId, worker.agentName)
    }
  }

  private _setWorkerTimeout(agentId: string, agentName: string) {
    const timer = setTimeout(() => {
      const dStore = useDispatcherStore.getState()
      const stage = dStore.currentStage()
      const worker = stage?.workers.find(w => w.agentId === agentId && w.reply === null)
      if (!worker) return

      useAgentStore.getState().addGroupMessage({
        id: crypto.randomUUID(), agentId: 'system',
        content: `${agentName} 响应超时，跳过`,
        timestamp: Date.now(), type: 'system',
      })

      const { stageComplete, allDone } = dStore.completeWorkerInStage(
        agentId, `（${agentName} 未在规定时间内响应，任务超时）`,
      )
      if (allDone) this._triggerRoundSummary()
      else if (stageComplete) this._dispatchCurrentStage()
    }, 300000)

    const stage = useDispatcherStore.getState().currentStage()
    if (stage) {
      const worker = stage.workers.find(w => w.agentId === agentId)
      if (worker) worker.timerHandle = timer
    }
  }
}

export const agentManager = new AgentConnectionManager()
