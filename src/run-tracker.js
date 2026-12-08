import { randomUUID } from 'node:crypto'
import { basename } from 'node:path'

const MAX_TRACKED_RUNS = 50
const MAX_STEPS_PER_RUN = 120
const MAX_RESPONSE_PREVIEW_CHARS = 4000
const DELTA_BROADCAST_INTERVAL_MS = 120

function truncate(str, max = 140) {
  if (typeof str !== 'string') return ''
  const single = str.replace(/\s+/g, ' ').trim()
  if (single.length <= max) return single
  return single.slice(0, max - 1) + '…'
}

export function summarizeToolCall(toolName, params) {
  if (!params || typeof params !== 'object') return toolName || 'tool'
  const pickPath =
    params.Path ||
    params.path ||
    params.TargetFile ||
    params.AbsolutePath ||
    params.DirectoryPath ||
    params.SearchPath ||
    params.Url ||
    params.url
  const pickCmd = params.CommandLine || params.command || params.cmd
  const pickQuery = params.Query || params.query || params.Pattern || params.pattern || params.Prompt || params.prompt

  if (typeof pickCmd === 'string' && pickCmd.trim()) {
    return `${toolName}: ${truncate(pickCmd, 110)}`
  }
  if (typeof pickPath === 'string' && pickPath.trim()) {
    const clean = pickPath.trim()
    const shortName = /^https?:\/\//i.test(clean) ? truncate(clean, 100) : basename(clean) || clean
    const lineHint =
      typeof params.StartLine === 'number'
        ? ` (L${params.StartLine}${typeof params.EndLine === 'number' ? `-L${params.EndLine}` : ''})`
        : ''
    return `${toolName}: ${shortName}${lineHint}`
  }
  if (typeof pickQuery === 'string' && pickQuery.trim()) {
    return `${toolName}: ${truncate(pickQuery, 100)}`
  }
  return toolName || 'tool'
}

function defaultUsage() {
  return {
    input_tokens: 0,
    output_tokens: 0,
    thinking_tokens: 0,
    cache_read_tokens: 0,
    total_tokens: 0,
  }
}

function normalizeUsage(usage) {
  if (!usage || typeof usage !== 'object') return defaultUsage()
  return {
    input_tokens: Number(usage.input_tokens) || 0,
    output_tokens: Number(usage.output_tokens) || 0,
    thinking_tokens: Number(usage.thinking_tokens) || 0,
    cache_read_tokens: Number(usage.cache_read_tokens) || 0,
    total_tokens: Number(usage.total_tokens) || 0,
  }
}

export class RunTracker {
  constructor() {
    this.runs = new Map()
    this.controllers = new Map()
    this.listeners = new Set()
    this.pendingTimers = new Map()
  }

  subscribe(listener) {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  #emit(run, immediate = true) {
    if (!run) return
    if (!immediate) {
      if (this.pendingTimers.has(run.runId)) return
      const timer = setTimeout(() => {
        this.pendingTimers.delete(run.runId)
        this.#emit(run, true)
      }, DELTA_BROADCAST_INTERVAL_MS)
      timer.unref?.()
      this.pendingTimers.set(run.runId, timer)
      return
    }
    const existingTimer = this.pendingTimers.get(run.runId)
    if (existingTimer) {
      clearTimeout(existingTimer)
      this.pendingTimers.delete(run.runId)
    }
    const snap = this.snapshotRun(run)
    for (const listener of this.listeners) {
      try {
        listener(snap)
      } catch {
        // Isolate listener failures
      }
    }
  }

  #pruneOld() {
    if (this.runs.size <= MAX_TRACKED_RUNS) return
    for (const [id, run] of this.runs) {
      if (this.runs.size <= MAX_TRACKED_RUNS) break
      if (run.status !== 'queued' && run.status !== 'running') {
        this.runs.delete(id)
        this.controllers.delete(id)
      }
    }
  }

  createRun(info = {}) {
    const runId = `agyrun-${randomUUID()}`
    const now = Date.now()
    const controller = new AbortController()
    const run = {
      runId,
      callId: typeof info.callId === 'string' ? info.callId : '',
      sessionId: typeof info.sessionId === 'string' ? info.sessionId : '',
      description: typeof info.description === 'string' ? info.description.trim() : '',
      promptPreview: truncate(info.prompt || '', 140),
      model: info.model || 'default',
      mode: info.mode || 'accept-edits',
      cwd: info.cwd || '',
      status: 'queued',
      conversationId: info.conversationId || '',
      startedAt: now,
      runningAt: null,
      finishedAt: null,
      durationSeconds: 0,
      numTurns: 0,
      currentStep: '排队等待并发槽位…',
      steps: [],
      responsePreview: '',
      usage: defaultUsage(),
      stderrTail: '',
      updatedAt: now,
    }
    this.runs.set(runId, run)
    this.controllers.set(runId, controller)
    this.#pruneOld()
    this.#emit(run, true)
    return { runId, controller }
  }

  markRunning(runId) {
    const run = this.runs.get(runId)
    if (!run) return
    const now = Date.now()
    run.status = 'running'
    run.runningAt = now
    run.currentStep = '正在启动 Antigravity CLI…'
    run.updatedAt = now
    this.#emit(run, true)
  }

  handleStreamEvent(runId, evt) {
    const run = this.runs.get(runId)
    if (!run || !evt || typeof evt !== 'object') return
    const now = Date.now()
    run.updatedAt = now

    if (evt.event === 'init') {
      if (evt.conversation_id) run.conversationId = String(evt.conversation_id)
      if (evt.init?.model) run.model = String(evt.init.model)
      if (evt.init?.cwd) run.cwd = String(evt.init.cwd)
      run.currentStep = `已连接 Antigravity (${run.model})，正在思考…`
      this.#emit(run, true)
      return
    }

    if (evt.event === 'step_update' && evt.step_update && typeof evt.step_update === 'object') {
      const su = evt.step_update
      if (su.conversation_id) run.conversationId = String(su.conversation_id)
      const stepIndex = typeof su.step_index === 'number' ? su.step_index : run.steps.length
      const stepType = String(su.step_type || '')
      const state = String(su.state || 'ACTIVE').toUpperCase()

      if (stepType === 'user_input') {
        run.currentStep = '已接收任务，正在分析…'
        this.#emit(run, true)
        return
      }

      if (stepType === 'tool') {
        const toolName = String(su.tool_name || su.tool_info?.name || 'tool')
        const summary = summarizeToolCall(toolName, su.tool_info?.parameters)
        const errorMsg = su.tool_info?.error?.message ? String(su.tool_info.error.message) : ''
        const duration =
          typeof su.duration_seconds === 'number' && Number.isFinite(su.duration_seconds)
            ? Math.round(su.duration_seconds * 100) / 100
            : null

        let existing = run.steps.find((s) => s.stepIndex === stepIndex && s.type === 'tool')
        if (!existing) {
          existing = {
            stepIndex,
            type: 'tool',
            state,
            toolName,
            summary,
            durationSeconds: duration,
            error: errorMsg,
            updatedAt: now,
          }
          run.steps.push(existing)
          if (run.steps.length > MAX_STEPS_PER_RUN) {
            run.steps.splice(0, run.steps.length - MAX_STEPS_PER_RUN)
          }
        } else {
          existing.state = state
          existing.toolName = toolName
          existing.summary = summary
          if (duration !== null) existing.durationSeconds = duration
          if (errorMsg) existing.error = errorMsg
          existing.updatedAt = now
        }

        if (state === 'ACTIVE') {
          run.currentStep = `正在执行 ${summary}`
        } else if (state === 'ERROR') {
          run.currentStep = `工具出错 ${toolName}${errorMsg ? `: ${truncate(errorMsg, 80)}` : ''}`
        } else {
          run.currentStep = `已完成 ${summary}，继续推进…`
        }
        this.#emit(run, true)
        return
      }

      if (stepType === 'agent_response') {
        if (su.usage) {
          run.usage = normalizeUsage(su.usage)
        }
        if (typeof su.text_delta === 'string' && su.text_delta.length > 0) {
          run.responsePreview += su.text_delta
          if (run.responsePreview.length > MAX_RESPONSE_PREVIEW_CHARS) {
            run.responsePreview = '…\n' + run.responsePreview.slice(run.responsePreview.length - MAX_RESPONSE_PREVIEW_CHARS)
          }
          run.currentStep = state === 'DONE' ? '回复片段完成，正在收尾…' : '正在生成回复…'
          this.#emit(run, state === 'DONE')
          return
        }
        if (state === 'ACTIVE') {
          run.currentStep = '正在思考与规划下一步…'
          this.#emit(run, true)
        } else if (state === 'DONE') {
          run.numTurns = Math.max(run.numTurns, stepIndex)
          const duration =
            typeof su.duration_seconds === 'number' && Number.isFinite(su.duration_seconds)
              ? Math.round(su.duration_seconds * 100) / 100
              : null
          const existing = run.steps.find((s) => s.stepIndex === stepIndex && s.type === 'response')
          if (!existing) {
            run.steps.push({
              stepIndex,
              type: 'response',
              state: 'DONE',
              toolName: 'thinking',
              summary: su.usage?.thinking_tokens
                ? `思考与推理（${su.usage.thinking_tokens} thinking tokens）`
                : '思考与回复阶段完成',
              durationSeconds: duration,
              error: '',
              updatedAt: now,
            })
            if (run.steps.length > MAX_STEPS_PER_RUN) {
              run.steps.splice(0, run.steps.length - MAX_STEPS_PER_RUN)
            }
          }
          this.#emit(run, true)
        }
        return
      }
    }

    if (evt.event === 'result' && evt.result && typeof evt.result === 'object') {
      const r = evt.result
      if (r.conversation_id) run.conversationId = String(r.conversation_id)
      if (typeof r.duration_seconds === 'number' && Number.isFinite(r.duration_seconds)) {
        run.durationSeconds = Math.round(r.duration_seconds * 100) / 100
      }
      if (typeof r.num_turns === 'number') run.numTurns = r.num_turns
      if (r.usage) run.usage = normalizeUsage(r.usage)
      if (typeof r.response === 'string' && r.response.trim() && !run.responsePreview.trim()) {
        run.responsePreview = r.response.slice(-MAX_RESPONSE_PREVIEW_CHARS)
      }
      this.#emit(run, true)
    }
  }

  finishRun(runId, result) {
    const run = this.runs.get(runId)
    if (!run) return
    const now = Date.now()
    const statusMap = {
      SUCCESS: 'success',
      ABORTED: 'aborted',
      TIMEOUT: 'timeout',
    }
    const rawStatus = String(result?.status || 'ERROR').toUpperCase()
    run.status = statusMap[rawStatus] || 'error'
    run.finishedAt = now
    run.updatedAt = now
    if (result?.conversation_id) run.conversationId = String(result.conversation_id)
    if (result?.model && result.model !== 'default') run.model = String(result.model)
    const wallElapsed = Math.round(((now - run.startedAt) / 1000) * 100) / 100
    const reportedDuration =
      typeof result?.duration_seconds === 'number' && Number.isFinite(result.duration_seconds)
        ? Math.round(result.duration_seconds * 100) / 100
        : null
    run.durationSeconds =
      reportedDuration !== null && reportedDuration <= wallElapsed + 2 ? reportedDuration : wallElapsed
    if (typeof result?.num_turns === 'number') run.numTurns = result.num_turns
    if (result?.usage) run.usage = normalizeUsage(result.usage)
    if (typeof result?.stderr_tail === 'string' && result.stderr_tail) run.stderrTail = result.stderr_tail
    if (typeof result?.response === 'string' && result.response.trim()) {
      run.responsePreview = result.response.slice(-MAX_RESPONSE_PREVIEW_CHARS)
    }

    if (run.status === 'success') {
      run.currentStep = `已完成（${run.durationSeconds}s）`
    } else if (run.status === 'aborted') {
      run.currentStep = '已取消'
    } else if (run.status === 'timeout') {
      run.currentStep = `已超时（${run.durationSeconds}s）`
    } else {
      run.currentStep = `执行出错（exit ${result?.exit_code ?? -1}）`
    }

    this.controllers.delete(runId)
    this.#emit(run, true)
  }

  cancelRun(runId, reason = 'Cancelled from DSHSD console') {
    const controller = this.controllers.get(runId)
    const run = this.runs.get(runId)
    if (!controller || !run) return false
    if (!controller.signal.aborted) {
      controller.abort(reason)
    }
    run.currentStep = '正在中止进程…'
    run.updatedAt = Date.now()
    this.#emit(run, true)
    return true
  }

  snapshotRun(run) {
    const elapsedSeconds =
      run.finishedAt !== null
        ? run.durationSeconds
        : Math.round(((Date.now() - run.startedAt) / 1000) * 10) / 10
    return {
      runId: run.runId,
      callId: run.callId,
      sessionId: run.sessionId,
      description: run.description,
      promptPreview: run.promptPreview,
      model: run.model,
      mode: run.mode,
      cwd: run.cwd,
      status: run.status,
      conversationId: run.conversationId,
      startedAt: run.startedAt,
      finishedAt: run.finishedAt,
      durationSeconds: run.durationSeconds,
      elapsedSeconds,
      numTurns: run.numTurns,
      currentStep: run.currentStep,
      steps: run.steps.map((s) => ({ ...s })),
      responsePreview: run.responsePreview,
      usage: { ...run.usage },
      stderrTail: run.stderrTail,
      updatedAt: run.updatedAt,
    }
  }

  listRuns({ sessionId, callId, activeOnly = false } = {}) {
    const out = []
    for (const run of this.runs.values()) {
      if (sessionId && run.sessionId !== sessionId) continue
      if (callId && run.callId !== callId) continue
      if (activeOnly && run.status !== 'queued' && run.status !== 'running') continue
      out.push(this.snapshotRun(run))
    }
    out.sort((a, b) => b.startedAt - a.startedAt)
    return out
  }

  getRun(runId) {
    const run = this.runs.get(runId)
    return run ? this.snapshotRun(run) : null
  }
}
