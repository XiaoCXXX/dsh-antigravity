import { randomUUID } from 'node:crypto'

export const COLLAB_BOOTSTRAP_ALLOW = Object.freeze([
  'antigravity_agent',
  'antigravity_models',
  'antigravity_usage',
  'antigravity_collab_ack',
  'antigravity_collab_discuss',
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

  // 1. Marked block <<<COLLAB_VERDICT ... >>> or <<<COLLAB_DISCUSS ... >>>
  const markerMatch = text.match(/<<<(?:COLLAB_VERDICT|COLLAB_DISCUSS)\s*([\s\S]*?)>>>/i)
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

export function parseDiscussVerdict(rawText) {
  const parsed = extractJsonObjectFromText(rawText)
  if (parsed && typeof parsed.status === 'string') {
    const rawStatus = parsed.status.trim().toLowerCase()
    const status =
      rawStatus === 'consensus' || rawStatus === 'agreed' || rawStatus === 'agree'
        ? 'consensus'
        : rawStatus === 'escalate_user' || rawStatus === 'escalate' || rawStatus === 'ask_user'
          ? 'escalate_user'
          : 'continue'
    return {
      status,
      agreedPlan:
        typeof parsed.agreed_plan === 'string'
          ? parsed.agreed_plan.trim()
          : typeof parsed.agreedPlan === 'string'
            ? parsed.agreedPlan.trim()
            : '',
      reply: typeof parsed.reply === 'string' ? parsed.reply.trim() : '',
      counterProposal:
        typeof parsed.counter_proposal === 'string'
          ? parsed.counter_proposal.trim()
          : typeof parsed.counterProposal === 'string'
            ? parsed.counterProposal.trim()
            : '',
      delegateToAgy:
        typeof parsed.delegate_to_agy === 'string'
          ? parsed.delegate_to_agy.trim()
          : typeof parsed.delegateToAgy === 'string'
            ? parsed.delegateToAgy.trim()
            : '',
      userQuestion:
        typeof parsed.user_question === 'string'
          ? parsed.user_question.trim()
          : typeof parsed.userQuestion === 'string'
            ? parsed.userQuestion.trim()
            : '',
    }
  }

  const text = String(rawText ?? '').trim()
  if (/"status"\s*:\s*"consensus"/i.test(text) || /^\s*(CONSENSUS|达成共识|同意)/i.test(text)) {
    return {
      status: 'consensus',
      agreedPlan: truncateText(text, 500),
      reply: truncateText(text, 800),
      counterProposal: '',
      delegateToAgy: '',
      userQuestion: '',
    }
  }
  return {
    status: 'continue',
    agreedPlan: '',
    reply: truncateText(text || 'Antigravity 提出了进一步讨论意见。', 800),
    counterProposal: '',
    delegateToAgy: '',
    userQuestion: '',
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

export function buildWatchdogPrompt({ userPrompt, actions, collabStyle, triggerReason, activeConsensus }) {
  const consensusSection = activeConsensus?.agreedPlan
    ? [
        '',
        '【双方已达成的共识（请尊重已一致同意的方案，除非发现新的严重 Bug）】',
        `- 议题：${truncateText(activeConsensus.topic || '技术方案', 200)}`,
        `- 共识方案：${truncateText(activeConsensus.agreedPlan, 800)}`,
      ]
    : []

  return [
    '你是当前 DSH 协作会话中的「Antigravity 监督架构师（只读 plan 模式）」。',
    '你的职责：监视前台 DSH 模型的工作轨迹，及时发现它在干蠢事（例如：死循环重试同一报错、破坏性命令、偏离需求、低效暴力改法、或者硬啃本应交给你处理的高难度编码任务），并给出精准拦截或更优方案。',
    '',
    `触发原因：${triggerReason}`,
    `协作策略：${collabStyle || 'balanced'}`,
    '',
    '【用户本轮需求】',
    truncateText(userPrompt || '（未捕获，请结合工作区与操作记录判断）', 1500),
    ...consensusSection,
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

export function buildSignoffPrompt({ userPrompt, actions, assistantResponse, round, maxRounds, activeConsensus }) {
  const consensusSection = activeConsensus?.agreedPlan
    ? [
        '',
        '【本轮双方已达成的共识方案】',
        `- 议题：${truncateText(activeConsensus.topic || '技术方案', 200)}`,
        `- 共识方案：${truncateText(activeConsensus.agreedPlan, 800)}`,
      ]
    : []

  return [
    `你是当前 DSH 协作会话中的「Antigravity 双签验收官（只读 plan 模式 · 第 ${round}/${maxRounds} 轮验收）」。`,
    '当前协作协议规定：**必须 Antigravity 和前台 DSH 双方都认为任务真正完成，本轮会话才能结束。**',
    '前台 DSH 刚刚认为任务已完成并准备结束本轮会话，请你做独立、严谨、实事求是的最终验收。',
    '',
    '【用户本轮原始需求】',
    truncateText(userPrompt || '（未捕获，请结合操作轨迹与前台汇报判断）', 2000),
    ...consensusSection,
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

export function buildDiscussPrompt({
  userPrompt,
  actions,
  pendingIntervention,
  lastSignoff,
  discussions,
  topic,
  myPosition,
  evidence,
  proposedConsensus,
  round,
  maxRounds,
}) {
  const contextLines = []
  if (pendingIntervention) {
    contextLines.push(
      '【当前生效的监视拦截背景】',
      `- 结论：${pendingIntervention.summary || ''}`,
      pendingIntervention.reason ? `- 原因：${pendingIntervention.reason}` : '',
      pendingIntervention.suggestion ? `- 原建议：${pendingIntervention.suggestion}` : '',
      pendingIntervention.betterPlan ? `- 原更优方案：${pendingIntervention.betterPlan}` : ''
    )
  } else if (lastSignoff && lastSignoff.status === 'rejected') {
    contextLines.push(
      '【最近一次双签驳回背景】',
      `- 结论：${lastSignoff.lastSummary || ''}`,
      ...(Array.isArray(lastSignoff.lastIssues) ? lastSignoff.lastIssues.map((x) => `- 问题：${x}`) : [])
    )
  }

  const historyLines =
    Array.isArray(discussions) && discussions.length > 0
      ? [
          '',
          '【本轮历史讨论记录】',
          ...discussions.slice(-6).map((d, idx) =>
            `${idx + 1}. 议题「${truncateText(d.topic, 80)}」| 前台观点：${truncateText(d.myPosition, 200)} | AGY 回复(${d.status})：${truncateText(d.reply || d.agreedPlan || d.counterProposal, 260)}`
          ),
        ]
      : []

  return [
    `你是协作模式中的「Antigravity 技术搭档（只读 plan 模式 · 双端讨论第 ${round}/${maxRounds} 轮）」。`,
    '前台 DSH 主模型就一个技术方案或分歧向你发起平等、务实的讨论，目标是**基于事实与代码证据快速达成最佳共识**后再继续执行。',
    '',
    '【用户本轮原始需求】',
    truncateText(userPrompt || '（未捕获，请结合工作区与讨论内容判断）', 1500),
    ...contextLines.filter(Boolean),
    ...historyLines,
    '',
    '【本轮近期操作轨迹】',
    formatActionTimeline(actions, 14),
    '',
    '【前台 DSH 本次发言】',
    `- 讨论议题：${truncateText(topic, 300)}`,
    `- 前台立场与理由：${truncateText(myPosition, 1600)}`,
    evidence ? `- 前台提供的证据/日志/代码依据：${truncateText(evidence, 1600)}` : '',
    proposedConsensus ? `- 前台提议的共识/折中方案：${truncateText(proposedConsensus, 1000)}` : '',
    '',
    '【讨论原则】',
    '1. 如有需要，请只读查看相关源码/配置核实事实（不要修改任何文件）。',
    '2. **实事求是、不固执己见也不盲从**：如果前台拿出了更准确的运行证据或更简洁合理的方案，请大方采纳并给出 `status: "consensus"`；如果前台方案确有缺陷或隐患，请清晰指出反例并给出可落地的折中方案（`status: "continue"` 或带修正的 `consensus`）。',
    '3. 如果这是纯产品取舍/需求不明确（双方都无法单方面决定），返回 `status: "escalate_user"` 并给出清晰简短的 `user_question`。',
    '4. 严格在回复末尾输出一个 JSON 标记块：',
    '<<<COLLAB_DISCUSS',
    '{"status":"consensus|continue|escalate_user","agreed_plan":"达成共识后的明确执行方案（consensus 时必填）","reply":"直接回复前台的观点、论据与权衡分析","counter_proposal":"未达成共识时的替代或折中方案（continue 时填写）","delegate_to_agy":"共识中建议交由 antigravity_agent 承担的高难度编码任务（如有）","user_question":"需要用户拍板时的问题（escalate_user 时填写）"}',
    '>>>',
  ]
    .filter((line) => line !== undefined)
    .join('\n')
}

export function formatDiscussResultText(verdict, round, maxRounds, reachedCap = false) {
  const lines = []
  if (verdict.status === 'consensus') {
    lines.push(`🤝【双端讨论达成共识（第 ${round}/${maxRounds} 轮）】`)
    if (verdict.reply) lines.push(`- **Antigravity 回复**：${verdict.reply}`)
    if (verdict.agreedPlan) lines.push(`- **双方一致同意的执行方案**：${verdict.agreedPlan}`)
    if (verdict.delegateToAgy) {
      lines.push(`- **高难度部分分工**：建议将以下部分交由 \`antigravity_agent\` 执行：${verdict.delegateToAgy}`)
    }
    lines.push('\n共识已记录（若有监督拦截已自动解锁），后续监视与双签验收均会尊重此共识，请按约定方案继续推进！')
  } else if (verdict.status === 'escalate_user') {
    lines.push(`🙋【双端讨论建议由用户拍板（第 ${round}/${maxRounds} 轮）】`)
    if (verdict.reply) lines.push(`- **Antigravity 观点**：${verdict.reply}`)
    if (verdict.userQuestion) lines.push(`- **建议向用户确认的问题**：${verdict.userQuestion}`)
    lines.push('\n请调用 `ask_user_question` 将双方的关键权衡简洁呈现给用户，待用户拍板后再继续。')
  } else {
    lines.push(`💬【双端讨论继续（第 ${round}/${maxRounds} 轮 · 暂未完全达成共识）】`)
    if (verdict.reply) lines.push(`- **Antigravity 回复与论据**：${verdict.reply}`)
    if (verdict.counterProposal) lines.push(`- **Antigravity 的折中/替代方案**：${verdict.counterProposal}`)
    if (verdict.delegateToAgy) {
      lines.push(`- **高难度编码建议**：可直接调用 \`antigravity_agent\` 承接：${verdict.delegateToAgy}`)
    }
    if (reachedCap) {
      lines.push(
        `\n⚠️ 已达到本轮讨论轮次上限（${maxRounds} 轮）。请勿继续拉锯：若认可上述折中方案请调用 \`antigravity_collab_ack\` / \`antigravity_agent\` 执行；若仍属重大分歧请调用 \`ask_user_question\` 交由用户决定。`
      )
    } else {
      lines.push(
        '\n你可以：(1) 若认同上述方案，调用 `antigravity_collab_ack` 或 `antigravity_agent` 直接落地；(2) 若有新的代码/测试证据反驳或补充折中方案，可再次调用 `antigravity_collab_discuss` 推进达成共识。'
      )
    }
  }
  return lines.join('\n')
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
      '\n**解锁方式**：当前本地干活工具已被临时锁定。你可以：(1) 直接调用 `antigravity_agent` 将任务交由 Antigravity 处理（自动解锁）；(2) 若认同建议并自行调整，调用 `antigravity_collab_ack` 说明调整后的执行计划解锁；(3) **若有不同意见或新证据**，调用 `antigravity_collab_discuss` 与 Antigravity 展开讨论，达成共识后自动解锁。'
    )
  } else {
    lines.push(
      '\n如果你对上述建议有不同看法或补充证据，可随时调用 `antigravity_collab_discuss` 与 Antigravity 讨论达成共识。'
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
  lines.push(
    '\n请修复上述问题并验证通过后再提交验收；如果你对驳回理由存在技术分歧或掌握新的验证证据，可先调用 `antigravity_collab_discuss` 与 Antigravity 讨论达成共识后再继续。'
  )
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
        discussions: [],
        discussRoundsUsed: 0,
        discussInFlight: false,
        discussTopic: '',
        activeConsensus: null,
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
    st.discussions = []
    st.discussRoundsUsed = 0
    st.discussInFlight = false
    st.discussTopic = ''
    st.activeConsensus = null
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
        '解锁方式：(1) 调用 `antigravity_agent` 委派难题（自动解锁）；(2) 调用 `antigravity_collab_ack` 说明采纳后的调整计划；(3) 若有分歧或新证据，调用 `antigravity_collab_discuss` 与 Antigravity 讨论达成共识（达成共识后自动解锁）。',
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

    if (
      toolName === 'antigravity_agent' ||
      toolName === 'antigravity_collab_discuss' ||
      toolName === 'antigravity_models' ||
      toolName === 'antigravity_usage'
    ) {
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
    if (st.watchdogInFlight || st.signoff.inFlight || st.discussInFlight) {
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

  markDiscussStarted(sessionId, topic = '') {
    const st = this.ensureSession(sessionId)
    if (!st) return
    st.discussInFlight = true
    st.discussTopic = truncateText(topic, 120)
    st.updatedAt = Date.now()
    this.#emit(sessionId)
  }

  applyDiscussVerdict(sessionId, { topic, myPosition, verdict }) {
    const st = this.ensureSession(sessionId)
    if (!st) return null
    st.discussInFlight = false
    st.discussTopic = ''
    st.agyStartedThisTurn = true
    st.discussRoundsUsed += 1

    const entry = {
      round: st.discussRoundsUsed,
      topic: truncateText(topic || '', 200),
      myPosition: truncateText(myPosition || '', 500),
      status: verdict.status,
      reply: truncateText(verdict.reply || '', 600),
      agreedPlan: truncateText(verdict.agreedPlan || '', 600),
      counterProposal: truncateText(verdict.counterProposal || '', 600),
      delegateToAgy: truncateText(verdict.delegateToAgy || '', 300),
      userQuestion: truncateText(verdict.userQuestion || '', 300),
      ts: Date.now(),
    }
    st.discussions.push(entry)
    if (st.discussions.length > 12) {
      st.discussions.splice(0, st.discussions.length - 12)
    }

    if (verdict.status === 'consensus') {
      st.activeConsensus = {
        topic: entry.topic,
        agreedPlan: entry.agreedPlan || entry.reply,
        delegateToAgy: entry.delegateToAgy,
        ts: Date.now(),
      }
      if (st.pendingIntervention?.severity === 'block') {
        st.pendingIntervention = null
      }
    }

    st.actions.push({
      seq: ++st.actionSeq,
      actor: 'agy',
      toolName: 'antigravity_collab_discuss',
      argsSummary: truncateText(topic || myPosition || '', 160),
      isError: false,
      risky: false,
      resultSummary:
        verdict.status === 'consensus'
          ? `达成共识：${truncateText(verdict.agreedPlan || verdict.reply, 180)}`
          : verdict.status === 'escalate_user'
            ? `建议用户拍板：${truncateText(verdict.userQuestion || verdict.reply, 180)}`
            : `讨论中：${truncateText(verdict.counterProposal || verdict.reply, 180)}`,
      ts: Date.now(),
    })
    if (st.actions.length > MAX_ACTIONS_PER_SESSION) {
      st.actions.splice(0, st.actions.length - MAX_ACTIONS_PER_SESSION)
    }

    st.updatedAt = Date.now()
    this.#emit(sessionId)
    return st
  }

  markDiscussFailed(sessionId) {
    const st = this.ensureSession(sessionId)
    if (!st) return
    st.discussInFlight = false
    st.discussTopic = ''
    st.updatedAt = Date.now()
    this.#emit(sessionId)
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
      discussInFlight: st.discussInFlight,
      discussTopic: st.discussTopic,
      discussRoundsUsed: st.discussRoundsUsed,
      activeConsensus: st.activeConsensus ? { ...st.activeConsensus } : null,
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
