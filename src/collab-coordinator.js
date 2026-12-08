import { randomUUID } from 'node:crypto'

export const COLLAB_BOOTSTRAP_ALLOW = Object.freeze([
  'antigravity_agent',
  'antigravity_models',
  'antigravity_usage',
  'antigravity_collab_ack',
  'ask_user_question',
  'todo_write',
  'exit_plan_mode',
  'present',
  'list_agents',
  'send_message',
  'interrupt_agent',
])

const MAX_ACTIONS_PER_SESSION = 40
const MAX_SESSIONS = 100
const WATCHDOG_COOLDOWN_MS = 15_000
const SUMMARY_MAX_CHARS = 120

const RISKY_COMMAND_PATTERNS = [
  /\brm\s+-[a-z]*r[a-z]*f\b/i,
  /\bRemove-Item\b[^\n]*-Recurse[^\n]*-Force/i,
  /\bgit\s+reset\s+--hard\b/i,
  /\bgit\s+push\s+(--force|-f)\b/i,
  /\bgit\s+clean\s+-[a-z]*f/i,
  /\bdrop\s+(table|database)\b/i,
  /\bformat\s+[a-z]:/i,
  /\bStop-Process\b[^\n]*DSH/i,
  /\btaskkill\b[^\n]*DSH/i,
]

const WRITE_TOOL_NAME_RE = /(write|edit|replace|patch|delete|remove|mkdir|bash|pwsh|shell|exec|command|terminal|run_code)/i

const CASUAL_GREETING_RE =
  /^(hi|hello|hey|ok|okay|thanks|thank you|thx|bye|你好|您好|哈喽|嗨|在吗|谢谢|多谢|感谢|好的|好滴|收到|明白|知道了|嗯+|哦+|再见|拜拜)[!！。.~～?？\s]*$/i

function deepFreeze(value) {
  if (value === null || typeof value !== 'object') return value
  if (Object.isFrozen(value)) return value
  for (const key of Object.keys(value)) {
    deepFreeze(value[key])
  }
  return Object.freeze(value)
}

function truncateText(text, maxLen = 280) {
  const s = String(text ?? '').replace(/\s+/g, ' ').trim()
  if (s.length <= maxLen) return s
  return `${s.slice(0, Math.max(0, maxLen - 1))}…`
}

export function createCollabNoticeMessage(text, summary = 'Antigravity 协作监督') {
  const boundedSummary = truncateText(summary || 'Antigravity 协作监督', SUMMARY_MAX_CHARS)
  return deepFreeze({
    id: randomUUID(),
    role: 'user',
    content: [{ type: 'text', text: String(text || '') }],
    source: {
      kind: 'dsh-antigravity',
      form: 'notice',
      summary: boundedSummary,
    },
  })
}

export function isCasualGreetingPrompt(prompt) {
  const trimmed = String(prompt ?? '').trim()
  if (!trimmed) return true
  if (trimmed.length > 18) return false
  return CASUAL_GREETING_RE.test(trimmed)
}

export function summarizeToolArgs(toolName, args) {
  if (!args || typeof args !== 'object') return ''
  const preferredKeys = [
    'command',
    'cmd',
    'path',
    'file_path',
    'filePath',
    'target_file',
    'TargetFile',
    'pattern',
    'query',
    'description',
    'prompt',
    'url',
    'cwd',
  ]
  const parts = []
  for (const key of preferredKeys) {
    if (typeof args[key] === 'string' && args[key].trim()) {
      parts.push(`${key}=${truncateText(args[key], 140)}`)
      if (parts.length >= 2) break
    }
  }
  if (parts.length > 0) return parts.join(', ')
  try {
    return truncateText(JSON.stringify(args), 160)
  } catch {
    return String(toolName || '')
  }
}

export function summarizeToolResult(result) {
  if (!result || typeof result !== 'object') return ''
  if (result.error?.message) return truncateText(result.error.message, 220)
  if (Array.isArray(result.content)) {
    const texts = result.content
      .filter((b) => b && typeof b === 'object' && typeof b.text === 'string' && b.text.trim())
      .map((b) => b.text.trim())
    if (texts.length > 0) return truncateText(texts.join(' '), 220)
  }
  if (typeof result.value === 'string') return truncateText(result.value, 220)
  if (result.value && typeof result.value === 'object') {
    if (typeof result.value.status === 'string') {
      return truncateText(
        `${result.value.status}${result.value.response ? `: ${result.value.response}` : ''}`,
        220
      )
    }
    try {
      return truncateText(JSON.stringify(result.value), 200)
    } catch {
      return ''
    }
  }
  return ''
}

export function isRiskyToolAction(toolName, args) {
  const name = String(toolName || '')
  const raw =
    typeof args?.command === 'string'
      ? args.command
      : typeof args?.cmd === 'string'
        ? args.cmd
        : typeof args?.script === 'string'
          ? args.script
          : ''
  if (raw && RISKY_COMMAND_PATTERNS.some((re) => re.test(raw))) return true
  if (/(delete|remove|unlink|drop)/i.test(name)) return true
  return false
}

export function isMutatingToolName(toolName) {
  return WRITE_TOOL_NAME_RE.test(String(toolName || ''))
}

function extractJsonObjectFromText(rawText) {
  const text = String(rawText ?? '').trim()
  if (!text) return null

  // 1. Marked block <<<COLLAB_VERDICT ... >>>
  const markerMatch = text.match(/<<<COLLAB_VERDICT\s*([\s\S]*?)>>>/i)
  const candidates = []
  if (markerMatch && markerMatch[1]) {
    candidates.push(markerMatch[1].trim())
  }

  // 2. Fenced ```json ... ``` blocks (prefer last block)
  const fenceMatches = [...text.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)]
  for (let i = fenceMatches.length - 1; i >= 0; i--) {
    if (fenceMatches[i][1]) candidates.push(fenceMatches[i][1].trim())
  }

  // 3. Whole text or last {...} substring
  candidates.push(text)
  const firstBrace = text.indexOf('{')
  const lastBrace = text.lastIndexOf('}')
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    candidates.push(text.slice(firstBrace, lastBrace + 1))
  }

  for (const cand of candidates) {
    try {
      const parsed = JSON.parse(cand)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed
      }
    } catch {
      // Try next candidate
    }
  }
  return null
}

export function parseWatchdogVerdict(rawText) {
  const parsed = extractJsonObjectFromText(rawText)
  if (parsed && typeof parsed.decision === 'string') {
    const rawDec = parsed.decision.trim().toLowerCase()
    const decision =
      rawDec === 'block' || rawDec === 'stop' || rawDec === 'intervene'
        ? 'block'
        : rawDec === 'advise' || rawDec === 'suggest' || rawDec === 'warn'
          ? 'advise'
          : 'ok'
    return {
      decision,
      summary: typeof parsed.summary === 'string' ? parsed.summary.trim() : '',
      reason: typeof parsed.reason === 'string' ? parsed.reason.trim() : '',
      suggestion: typeof parsed.suggestion === 'string' ? parsed.suggestion.trim() : '',
      betterPlan:
        typeof parsed.better_plan === 'string'
          ? parsed.better_plan.trim()
          : typeof parsed.betterPlan === 'string'
            ? parsed.betterPlan.trim()
            : '',
      delegateToAgy:
        typeof parsed.delegate_to_agy === 'string'
          ? parsed.delegate_to_agy.trim()
          : typeof parsed.delegateToAgy === 'string'
            ? parsed.delegateToAgy.trim()
            : '',
    }
  }

  const text = String(rawText ?? '').trim()
  if (/\b(BLOCK|STOP|INTERVENE)\b/i.test(text) && !/\bdecision["']?\s*[:=]\s*["']?ok\b/i.test(text)) {
    return {
      decision: 'block',
      summary: 'Antigravity 监视器发现前台操作存在风险或明显偏差',
      reason: truncateText(text, 600),
      suggestion: '',
      betterPlan: '',
      delegateToAgy: '',
    }
  }
  return {
    decision: 'ok',
    summary: truncateText(text || '前台进展正常', 180),
    reason: '',
    suggestion: '',
    betterPlan: '',
    delegateToAgy: '',
  }
}

export function parseSignoffVerdict(rawText) {
  const parsed = extractJsonObjectFromText(rawText)
  if (parsed && typeof parsed.decision === 'string') {
    const rawDec = parsed.decision.trim().toLowerCase()
    const approved = rawDec === 'approved' || rawDec === 'approve' || rawDec === 'pass' || rawDec === 'ok'
    const issues = Array.isArray(parsed.issues)
      ? parsed.issues.filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim())
      : typeof parsed.reason === 'string' && parsed.reason.trim()
        ? [parsed.reason.trim()]
        : []
    return {
      decision: approved ? 'approved' : 'rejected',
      summary: typeof parsed.summary === 'string' ? parsed.summary.trim() : '',
      issues,
      suggestions:
        typeof parsed.suggestions === 'string'
          ? parsed.suggestions.trim()
          : typeof parsed.suggestion === 'string'
            ? parsed.suggestion.trim()
            : '',
      delegateToAgy:
        typeof parsed.delegate_to_agy === 'string'
          ? parsed.delegate_to_agy.trim()
          : typeof parsed.delegateToAgy === 'string'
            ? parsed.delegateToAgy.trim()
            : '',
    }
  }

  const text = String(rawText ?? '').trim()
  if (/^\s*(APPROVED|PASS|通过)\b/i.test(text) || /"decision"\s*:\s*"approved"/i.test(text)) {
    return {
      decision: 'approved',
      summary: truncateText(text, 240),
      issues: [],
      suggestions: '',
      delegateToAgy: '',
    }
  }
  return {
    decision: 'rejected',
    summary: 'Antigravity 尚未认可本轮结果可交付',
    issues: [truncateText(text || 'Antigravity 未返回明确的 APPROVED 结论', 600)],
    suggestions: '',
    delegateToAgy: '',
  }
}

export function extractTurnContextFromSession(session) {
  let userPrompt = ''
  let assistantResponse = ''
  if (!session || typeof session.snapshotEvents !== 'function') {
    return { userPrompt, assistantResponse }
  }
  let events = []
  try {
    events = session.snapshotEvents() || []
  } catch {
    return { userPrompt, assistantResponse }
  }

  // Find the most recent human user message and the most recent assistant text response
  for (let i = events.length - 1; i >= 0; i--) {
    const ev = events[i]
    if (!ev || typeof ev !== 'object') continue
    if (!assistantResponse && ev.type === 'assistant/message') {
      const blocks = ev.data?.message?.content
      if (Array.isArray(blocks)) {
        const text = blocks
          .filter((b) => b && b.type === 'text' && typeof b.text === 'string' && b.text.trim())
          .map((b) => b.text.trim())
          .join('\n\n')
        if (text) assistantResponse = text
      }
    }
    if (!userPrompt && ev.type === 'user/message') {
      const msg = ev.data
      if (msg?.source?.kind === 'user' && Array.isArray(msg.content)) {
        const text = msg.content
          .filter((b) => b && b.type === 'text' && typeof b.text === 'string' && b.text.trim())
          .map((b) => b.text.trim())
          .join('\n\n')
        if (text) userPrompt = text
      }
    }
    if (userPrompt && assistantResponse) break
  }

  return { userPrompt, assistantResponse }
}

export function formatActionTimeline(actions, limit = 16) {
  if (!Array.isArray(actions) || actions.length === 0) return '（本轮前台尚未执行本地工具）'
  return actions
    .slice(-limit)
    .map((a, idx) => {
      const tag = a.isError ? '❌ ERR' : a.actor === 'agy' ? '🟣 AGY' : a.risky ? '⚠️ RISK' : '• DSH'
      const argsPart = a.argsSummary ? ` (${a.argsSummary})` : ''
      const resPart = a.resultSummary ? ` => ${a.resultSummary}` : ''
      return `${idx + 1}. [${tag}] ${a.toolName}${argsPart}${resPart}`
    })
    .join('\n')
}

export function buildWatchdogPrompt({ userPrompt, actions, collabStyle, triggerReason }) {
  return [
    '你是当前 DSH 协作会话中的「Antigravity 监督架构师（只读 plan 模式）」。',
    '你的职责：监视前台 DSH 模型的工作轨迹，及时发现它在干蠢事（例如：死循环重试同一报错、破坏性命令、偏离需求、低效暴力改法、或者硬啃本应交给你处理的高难度编码任务），并给出精准拦截或更优方案。',
    '',
    `触发原因：${triggerReason}`,
    `协作策略：${collabStyle || 'balanced'}`,
    '',
    '【用户本轮需求】',
    truncateText(userPrompt || '（未捕获，请结合工作区与操作记录判断）', 1500),
    '',
    '【前台最近操作轨迹】',
    formatActionTimeline(actions, 18),
    '',
    '【审查要求】',
    '1. 如有必要，只读检查相关文件或命令状态（不要修改任何文件）。',
    '2. 如果前台方向正确且没有明显失误，返回 `decision: "ok"`，不要无故打断。',
    '3. 如果你有明显更好的方案或细节优化建议但无需强停，返回 `decision: "advise"` 并给出可执行方案。',
    '4. 如果前台正在干蠢事（反复踩坑、改错方向、高危操作、或强行自己写高难度核心代码导致越改越乱），返回 `decision: "block"` 阻止其继续本地操作，并给出改善建议；如果该高难度编码任务应交回 Antigravity（`antigravity_agent`）接手，请在 `delegate_to_agy` 字段写明应委派的具体任务。',
    '5. 严格在回复末尾输出一个 JSON 标记块（不要省略字段）：',
    '<<<COLLAB_VERDICT',
    '{"decision":"ok|advise|block","summary":"一句话结论","reason":"问题原因（ok留空）","suggestion":"具体改善建议（ok可留空）","better_plan":"更好的方案（如有）","delegate_to_agy":"应改由 Antigravity 接手的高难度编码任务（如有）"}',
    '>>>',
  ].join('\n')
}

export function buildSignoffPrompt({ userPrompt, actions, assistantResponse, round, maxRounds }) {
  return [
    `你是当前 DSH 协作会话中的「Antigravity 双签验收官（只读 plan 模式 · 第 ${round}/${maxRounds} 轮验收）」。`,
    '当前协作协议规定：**必须 Antigravity 和前台 DSH 双方都认为任务真正完成，本轮会话才能结束。**',
    '前台 DSH 刚刚认为任务已完成并准备结束本轮会话，请你做独立、严谨、实事求是的最终验收。',
    '',
    '【用户本轮原始需求】',
    truncateText(userPrompt || '（未捕获，请结合操作轨迹与前台汇报判断）', 2000),
    '',
    '【本轮双方执行轨迹】',
    formatActionTimeline(actions, 25),
    '',
    '【前台 DSH 拟交付的最终回复】',
    truncateText(assistantResponse || '（前台未输出文本回复）', 2400),
    '',
    '【验收标准】',
    '1. 请按需只读检查关键改动文件、git diff 或测试输出（不要修改文件），核实前台宣称完成的内容是否真实落地、无遗漏、无明显 Bug 或敷衍。',
    '2. 如果任务已实质满足用户需求且无关键遗留问题，不要吹毛求疵，果断返回 `decision: "approved"`！',
    '3. 如果发现仍有明显未完成需求、未验证的关键错误、或高难度逻辑被前台敷衍写坏，返回 `decision: "rejected"`，列出清晰具体的 `issues`、修复 `suggestions`，并在需要你亲自接手修复时填写 `delegate_to_agy`。',
    '4. 严格在回复末尾输出一个 JSON 标记块：',
    '<<<COLLAB_VERDICT',
    '{"decision":"approved|rejected","summary":"一句话验收结论","issues":["具体问题1"],"suggestions":"具体修复与验证建议","delegate_to_agy":"如需交给 antigravity_agent 处理的高难度修复任务，写明目标；否则留空"}',
    '>>>',
  ].join('\n')
}

export function formatInterventionNotice(verdict, isBlock) {
  const header = isBlock
    ? '🛑【Antigravity 监视器已拦截前台操作】'
    : '💡【Antigravity 监视器建议 / 更优方案】'
  const lines = [header]
  if (verdict.summary) lines.push(`- **结论**：${verdict.summary}`)
  if (verdict.reason) lines.push(`- **发现的问题**：${verdict.reason}`)
  if (verdict.suggestion) lines.push(`- **改善建议**：${verdict.suggestion}`)
  if (verdict.betterPlan) lines.push(`- **更优方案**：${verdict.betterPlan}`)
  if (verdict.delegateToAgy) {
    lines.push(
      `- **高难度编码接管建议**：请立即调用 \`antigravity_agent\`（可传 \`run_in_background: true\`）把以下高难度任务交给 Antigravity 完成：${verdict.delegateToAgy}`
    )
  }
  if (isBlock) {
    lines.push(
      '\n**解锁方式**：当前本地干活工具已被临时锁定。你可以：(1) 直接调用 `antigravity_agent` 将任务交由 Antigravity 处理（自动解锁），或 (2) 调用 `antigravity_collab_ack` 说明你已采纳上述建议及调整后的执行计划以解锁继续推进。'
    )
  }
  return lines.join('\n')
}

export function formatSignoffRejectionNotice(verdict, round, maxRounds) {
  const lines = [
    `⚖️【Antigravity 双签验收未通过（第 ${round}/${maxRounds} 轮）· 本轮会话暂不能结束】`,
    '当前处于协作模式双签验收机制：Antigravity 复核后认为任务尚未达到可交付标准，已阻止本轮结束。请根据以下意见继续完善后再提交验收：',
  ]
  if (verdict.summary) lines.push(`- **验收结论**：${verdict.summary}`)
  if (Array.isArray(verdict.issues) && verdict.issues.length > 0) {
    lines.push('- **待解决问题**：')
    for (const issue of verdict.issues) {
      lines.push(`  - ${issue}`)
    }
  }
  if (verdict.suggestions) lines.push(`- **改进建议**：${verdict.suggestions}`)
  if (verdict.delegateToAgy) {
    lines.push(
      `- **建议委派给 Antigravity**：以下高难度编码/修复建议直接调用 \`antigravity_agent\` 完成：${verdict.delegateToAgy}`
    )
  }
  lines.push('\n请修复上述问题并验证通过后，再整理最终回复触发下一轮双签验收。')
  return lines.join('\n')
}

export class CollabCoordinator {
  constructor() {
    this.sessions = new Map()
    this.listeners = new Set()
  }

  subscribe(listener) {
    if (typeof listener !== 'function') return () => {}
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  #emit(sessionId) {
    const snap = this.getSnapshot(sessionId)
    if (!snap) return
    for (const fn of this.listeners) {
      try {
        fn(snap)
      } catch {
        // Ignore subscriber error
      }
    }
  }

  #prune() {
    if (this.sessions.size <= MAX_SESSIONS) return
    const oldest = [...this.sessions.keys()].slice(0, this.sessions.size - MAX_SESSIONS)
    for (const key of oldest) this.sessions.delete(key)
  }

  ensureSession(sessionId) {
    if (!sessionId || typeof sessionId !== 'string') return null
    let st = this.sessions.get(sessionId)
    if (!st) {
      st = {
        sessionId,
        turn: 0,
        userPrompt: '',
        agyStartedThisTurn: false,
        agyDelegationsThisTurn: 0,
        actions: [],
        actionSeq: 0,
        foregroundStepsSinceCheck: 0,
        consecutiveErrors: 0,
        watchdogInFlight: false,
        lastWatchdogAt: 0,
        lastWatchdogVerdict: null,
        pendingIntervention: null,
        signoff: {
          status: 'idle', // idle | reviewing | approved | rejected | max_rounds | error
          approved: false,
          roundsUsed: 0,
          inFlight: false,
          lastSummary: '',
          lastIssues: [],
        },
        updatedAt: Date.now(),
      }
      this.sessions.set(sessionId, st)
      this.#prune()
    }
    return st
  }

  beginTurn(sessionId, turnNumber, userPrompt = '') {
    const st = this.ensureSession(sessionId)
    if (!st) return null
    if (typeof turnNumber === 'number' && turnNumber > 0 && st.turn === turnNumber) {
      if (userPrompt && !st.userPrompt) {
        st.userPrompt = userPrompt
        st.updatedAt = Date.now()
      }
      return st
    }
    st.turn = typeof turnNumber === 'number' && turnNumber > 0 ? turnNumber : st.turn + 1
    st.userPrompt = typeof userPrompt === 'string' ? userPrompt.trim() : ''
    st.agyStartedThisTurn = false
    st.agyDelegationsThisTurn = 0
    st.actions = []
    st.actionSeq = 0
    st.foregroundStepsSinceCheck = 0
    st.consecutiveErrors = 0
    st.pendingIntervention = null
    st.lastWatchdogVerdict = null
    st.signoff = {
      status: 'idle',
      approved: false,
      roundsUsed: 0,
      inFlight: false,
      lastSummary: '',
      lastIssues: [],
    }
    st.updatedAt = Date.now()
    this.#emit(sessionId)
    return st
  }

  setUserPrompt(sessionId, text) {
    const st = this.ensureSession(sessionId)
    if (!st || typeof text !== 'string' || !text.trim()) return
    st.userPrompt = text.trim()
    st.updatedAt = Date.now()
  }

  markAgyStarted(sessionId, meta = {}) {
    const st = this.ensureSession(sessionId)
    if (!st) return null
    st.agyStartedThisTurn = true
    st.agyDelegationsThisTurn += 1
    // Delegating to Antigravity resolves any active block intervention
    if (st.pendingIntervention?.severity === 'block') {
      st.pendingIntervention = null
    }
    st.signoff.approved = false
    if (st.signoff.status === 'approved') {
      st.signoff.status = 'idle'
    }
    st.actions.push({
      seq: ++st.actionSeq,
      actor: 'agy',
      toolName: 'antigravity_agent',
      argsSummary: truncateText(meta.description || meta.prompt || '', 160),
      isError: false,
      risky: false,
      resultSummary: meta.runInBackground ? '已后台并行启动' : '已启动同步协作任务',
      ts: Date.now(),
    })
    if (st.actions.length > MAX_ACTIONS_PER_SESSION) {
      st.actions.splice(0, st.actions.length - MAX_ACTIONS_PER_SESSION)
    }
    st.updatedAt = Date.now()
    this.#emit(sessionId)
    return st
  }

  /**
   * Evaluate `tools/pre-execute` gates in `collab` mode.
   * Returns `null` to allow, or `{ kind: 'deny', reason }` to block.
   */
  checkPreExecuteGate(sessionId, toolName, liveState) {
    if (!sessionId || !toolName) return null
    if (COLLAB_BOOTSTRAP_ALLOW.includes(toolName)) return null
    const extraAllow = Array.isArray(liveState?.routeAllAllowTools) ? liveState.routeAllAllowTools : []
    if (extraAllow.includes(toolName)) return null

    const st = this.ensureSession(sessionId)
    if (!st) return null

    // Gate 1: Mandatory Antigravity kickoff at turn start
    if (liveState?.collabRequireStartFirst !== false && !st.agyStartedThisTurn) {
      return {
        kind: 'deny',
        reason:
          `【Antigravity 协作模式 · 开局启动门禁】本轮尚未启动 Antigravity，禁止前台单独执行 \`${toolName}\`。` +
          '请先调用 `antigravity_agent` 启动本轮协作（建议传 `run_in_background: true` + `mode: "plan"` 做方案设计与监督，或直接把高难度编码任务交给它）。' +
          '一旦启动 `antigravity_agent`，你的本地工具会立刻解锁，可与 Antigravity 真正并行推进。',
      }
    }

    // Gate 2: Active watchdog BLOCK intervention
    if (st.pendingIntervention && st.pendingIntervention.severity === 'block') {
      const iv = st.pendingIntervention
      iv.deliveredCount = (iv.deliveredCount || 0) + 1
      const parts = [
        `【Antigravity 监视器已阻止 \`${toolName}\`】`,
        iv.summary ? `结论：${iv.summary}` : '',
        iv.reason ? `原因：${iv.reason}` : '',
        iv.suggestion ? `改善建议：${iv.suggestion}` : '',
        iv.betterPlan ? `更优方案：${iv.betterPlan}` : '',
        iv.delegateToAgy ? `高难度任务接管建议：请调用 \`antigravity_agent\` 承接：${iv.delegateToAgy}` : '',
        '请先调用 `antigravity_agent` 将难题交给 Antigravity，或调用 `antigravity_collab_ack` 说明你已采纳建议并调整计划，方可解锁继续使用本地工具。',
      ].filter(Boolean)
      return {
        kind: 'deny',
        reason: parts.join('\n'),
      }
    }

    return null
  }

  /**
   * Record a foreground tool execution from `tools/post-execute` and decide whether
   * to trigger an asynchronous Antigravity watchdog review.
   */
  recordForegroundAction(sessionId, { toolName, args, isError, resultSummary }, liveState) {
    const st = this.ensureSession(sessionId)
    if (!st) return { shouldTriggerWatchdog: false, triggerReason: '' }

    if (toolName === 'antigravity_agent' || toolName === 'antigravity_models' || toolName === 'antigravity_usage') {
      return { shouldTriggerWatchdog: false, triggerReason: '' }
    }

    const risky = isRiskyToolAction(toolName, args)
    st.actions.push({
      seq: ++st.actionSeq,
      actor: 'dsh',
      toolName: String(toolName || ''),
      argsSummary: summarizeToolArgs(toolName, args),
      isError: Boolean(isError),
      risky,
      resultSummary: truncateText(resultSummary || '', 220),
      ts: Date.now(),
    })
    if (st.actions.length > MAX_ACTIONS_PER_SESSION) {
      st.actions.splice(0, st.actions.length - MAX_ACTIONS_PER_SESSION)
    }

    if (isError) {
      st.consecutiveErrors += 1
    } else {
      st.consecutiveErrors = 0
    }

    // Any foreground action after a previous approval invalidates sign-off
    if (isMutatingToolName(toolName) || toolName === 'antigravity_collab_ack') {
      st.signoff.approved = false
      if (st.signoff.status === 'approved') {
        st.signoff.status = 'idle'
      }
    }

    st.foregroundStepsSinceCheck += 1
    st.updatedAt = Date.now()

    if (liveState?.collabWatchdogEnabled === false) {
      return { shouldTriggerWatchdog: false, triggerReason: '' }
    }
    if (st.watchdogInFlight || st.signoff.inFlight) {
      return { shouldTriggerWatchdog: false, triggerReason: '' }
    }
    if (toolName === 'antigravity_collab_ack') {
      return { shouldTriggerWatchdog: false, triggerReason: '' }
    }

    const interval = Number.isFinite(liveState?.collabWatchdogInterval)
      ? Math.max(2, Math.min(15, Math.round(liveState.collabWatchdogInterval)))
      : 4
    const now = Date.now()
    const cooledDown = now - st.lastWatchdogAt >= WATCHDOG_COOLDOWN_MS

    let triggerReason = ''
    if (risky) {
      triggerReason = `检测到前台执行高风险操作：${toolName}`
    } else if (st.consecutiveErrors >= 2 && (cooledDown || st.consecutiveErrors >= 3)) {
      triggerReason = `前台连续 ${st.consecutiveErrors} 次工具执行报错，疑似陷入踩坑或方向偏差`
    } else if (st.foregroundStepsSinceCheck >= interval && cooledDown) {
      triggerReason = `前台已累计执行 ${st.foregroundStepsSinceCheck} 步本地操作，触发周期性方案与质量巡检`
    }

    if (!triggerReason) {
      return { shouldTriggerWatchdog: false, triggerReason: '' }
    }

    return { shouldTriggerWatchdog: true, triggerReason }
  }

  markWatchdogStarted(sessionId) {
    const st = this.ensureSession(sessionId)
    if (!st) return
    st.watchdogInFlight = true
    st.foregroundStepsSinceCheck = 0
    st.lastWatchdogAt = Date.now()
    st.updatedAt = Date.now()
    this.#emit(sessionId)
  }

  applyWatchdogVerdict(sessionId, verdict) {
    const st = this.ensureSession(sessionId)
    if (!st) return null
    st.watchdogInFlight = false
    st.lastWatchdogVerdict = {
      ...verdict,
      ts: Date.now(),
    }
    if (verdict.decision === 'block') {
      st.pendingIntervention = {
        id: randomUUID(),
        severity: 'block',
        summary: verdict.summary || 'Antigravity 发现前台操作存在问题并阻止继续',
        reason: verdict.reason || '',
        suggestion: verdict.suggestion || '',
        betterPlan: verdict.betterPlan || '',
        delegateToAgy: verdict.delegateToAgy || '',
        ts: Date.now(),
        deliveredCount: 0,
      }
    }
    st.updatedAt = Date.now()
    this.#emit(sessionId)
    return st
  }

  markWatchdogFailed(sessionId) {
    const st = this.ensureSession(sessionId)
    if (!st) return
    st.watchdogInFlight = false
    st.updatedAt = Date.now()
    this.#emit(sessionId)
  }

  acknowledgeIntervention(sessionId, { response, nextPlan }) {
    const st = this.ensureSession(sessionId)
    if (!st) return { cleared: false, hadIntervention: false }
    const hadIntervention = Boolean(st.pendingIntervention)
    const prevSummary = st.pendingIntervention?.summary || ''
    st.pendingIntervention = null
    st.actions.push({
      seq: ++st.actionSeq,
      actor: 'dsh',
      toolName: 'antigravity_collab_ack',
      argsSummary: truncateText(response || nextPlan || '', 160),
      isError: false,
      risky: false,
      resultSummary: prevSummary ? `已响应拦截「${truncateText(prevSummary, 80)}」并调整计划` : '已确认协作调整计划',
      ts: Date.now(),
    })
    if (st.actions.length > MAX_ACTIONS_PER_SESSION) {
      st.actions.splice(0, st.actions.length - MAX_ACTIONS_PER_SESSION)
    }
    st.updatedAt = Date.now()
    this.#emit(sessionId)
    return { cleared: true, hadIntervention, prevSummary }
  }

  markSignoffStarted(sessionId) {
    const st = this.ensureSession(sessionId)
    if (!st) return
    st.signoff.inFlight = true
    st.signoff.status = 'reviewing'
    st.updatedAt = Date.now()
    this.#emit(sessionId)
  }

  applySignoffVerdict(sessionId, verdict) {
    const st = this.ensureSession(sessionId)
    if (!st) return null
    st.signoff.inFlight = false
    st.signoff.roundsUsed += 1
    st.signoff.lastSummary = verdict.summary || ''
    st.signoff.lastIssues = Array.isArray(verdict.issues) ? [...verdict.issues] : []
    if (verdict.decision === 'approved') {
      st.signoff.approved = true
      st.signoff.status = 'approved'
    } else {
      st.signoff.approved = false
      st.signoff.status = 'rejected'
    }
    st.updatedAt = Date.now()
    this.#emit(sessionId)
    return st
  }

  markSignoffSkippedOrError(sessionId, status, summary = '') {
    const st = this.ensureSession(sessionId)
    if (!st) return
    st.signoff.inFlight = false
    st.signoff.status = status
    if (summary) st.signoff.lastSummary = summary
    st.updatedAt = Date.now()
    this.#emit(sessionId)
  }

  disposeSession(sessionId) {
    if (!sessionId) return
    this.sessions.delete(sessionId)
  }

  getSnapshot(sessionId) {
    const st = this.sessions.get(sessionId)
    if (!st) return null
    return {
      sessionId: st.sessionId,
      turn: st.turn,
      agyStartedThisTurn: st.agyStartedThisTurn,
      agyDelegationsThisTurn: st.agyDelegationsThisTurn,
      actionCount: st.actions.length,
      consecutiveErrors: st.consecutiveErrors,
      watchdogInFlight: st.watchdogInFlight,
      lastWatchdogVerdict: st.lastWatchdogVerdict ? { ...st.lastWatchdogVerdict } : null,
      pendingIntervention: st.pendingIntervention ? { ...st.pendingIntervention } : null,
      signoff: {
        status: st.signoff.status,
        approved: st.signoff.approved,
        roundsUsed: st.signoff.roundsUsed,
        inFlight: st.signoff.inFlight,
        lastSummary: st.signoff.lastSummary,
        lastIssues: [...st.signoff.lastIssues],
      },
      updatedAt: st.updatedAt,
    }
  }

  listSnapshots() {
    const out = {}
    for (const sid of this.sessions.keys()) {
      const snap = this.getSnapshot(sid)
      if (snap) out[sid] = snap
    }
    return out
  }
}
