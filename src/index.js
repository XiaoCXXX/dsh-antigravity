/**
 * dsh-antigravity — Terms-compliant Google Antigravity plugin for DSH / DSHSD.
 *
 * Strictly adheres to Google Antigravity Additional Terms of Service Section 6:
 *   - Runs ONLY the unmodified local official `agy` CLI (`agy -p` / `models` / `usage`).
 *   - NEVER reads, extracts, stores, or proxies OAuth tokens or Google credentials.
 *   - NEVER repurposes Antigravity as a raw model proxy for DSH's own agent loop.
 *
 * Three routing tiers (global all-sessions default + optional per-session override):
 *   - `off`  (无路由): Normal DSH mode; call `antigravity_agent` only on demand.
 *   - `work` (工作路由): Hard-denies local do-work tools and routes all substantive work
 *            to `antigravity_agent`; DSH may still handle pure greetings / summaries.
 *   - `full` (完全路由): Hard-denies local do-work tools AND routes every user turn
 *            (including conversation, Q&A, chat, IM Bot messages) directly to
 *            `antigravity_agent`, preserving Antigravity/Gemini's native voice verbatim.
 *
 * Zero static imports of `@deepseek-ai/*` so the plugin activates cleanly when linked
 * or installed under DSH 0.2.2+ / DSHSD.
 */

import { randomUUID } from 'node:crypto'
import { existsSync, statSync } from 'node:fs'
import { isAbsolute, resolve } from 'node:path'
import { AgyRunner, VALID_EFFORTS, VALID_MODES } from './agy-runner.js'
import {
  COLLAB_BOOTSTRAP_ALLOW,
  CollabCoordinator,
  buildDiscussPrompt,
  buildSignoffPrompt,
  buildWatchdogPrompt,
  createCollabNoticeMessage,
  extractTurnContextFromSession,
  formatDiscussResultText,
  formatInterventionNotice,
  formatSignoffRejectionNotice,
  isCasualGreetingPrompt,
  parseDiscussVerdict,
  parseSignoffVerdict,
  parseWatchdogVerdict,
  summarizeToolResult,
} from './collab-coordinator.js'
import { RunTracker } from './run-tracker.js'
import { COLLAB_STYLES, ROUTING_MODES, RoutingStateStore } from './state-store.js'

export const name = 'dsh-antigravity'
export const inject = ['tools']

const DEFAULT_CONFIG = Object.freeze({
  enabled: true,
  agyPath: '',
  defaultModel: '',
  defaultEffort: '',
  defaultMode: 'accept-edits',
  autoApprove: true,
  autoReuseConversation: true,
  routingMode: 'off',
  applyToAllSessions: true,
  preserveResponseVerbatim: true,
  collabStyle: 'balanced',
  collabRequireStartFirst: true,
  collabWatchdogEnabled: true,
  collabWatchdogInterval: 4,
  collabRequireDualSignoff: true,
  collabMaxSignoffRounds: 3,
  collabMaxDiscussRounds: 3,
  routeAllToAntigravity: false,
  sandbox: false,
  defaultTimeoutSeconds: 600,
  maxConcurrent: 3,
  enableTools: true,
  enableSubagentProvider: true,
  providerName: 'antigravity',
  stateFile: '',
  routeAllAllowTools: [],
  extraAddDirs: [],
})

const ROUTE_DEFAULT_ALLOW = Object.freeze([
  'antigravity_agent',
  'antigravity_collab_ack',
  'antigravity_collab_discuss',
  'antigravity_models',
  'antigravity_usage',
  'ask_user_question',
  'todo_write',
  'exit_plan_mode',
  'present',
  'list_agents',
  'send_message',
  'interrupt_agent',
])

const MODE_LABELS = Object.freeze({
  off: '无路由（off）',
  collab: '协作模式（collab）',
  work: '工作路由（work）',
  full: '完全路由（full）',
})

const COLLAB_STYLE_LABELS = Object.freeze({
  balanced: '均衡协作（按专长分工 + 交叉复核）',
  'agy-architect': 'Antigravity 架构与代码审查 + DSH 主力编码',
  'agy-coder': 'Antigravity 主力编码 + DSH 测试与集成验收',
})

const MAX_HTTP_BODY_BYTES = 64 * 1024

function normalizeConfig(rawConfig) {
  const cfg = rawConfig && typeof rawConfig === 'object' ? rawConfig : {}
  const defaultMode = VALID_MODES.includes(cfg.defaultMode) ? cfg.defaultMode : DEFAULT_CONFIG.defaultMode
  const defaultEffort =
    typeof cfg.defaultEffort === 'string' && VALID_EFFORTS.includes(cfg.defaultEffort)
      ? cfg.defaultEffort
      : ''
  const routingMode =
    typeof cfg.routingMode === 'string' && ROUTING_MODES.includes(cfg.routingMode)
      ? cfg.routingMode
      : cfg.routeAllToAntigravity === true
        ? 'work'
        : DEFAULT_CONFIG.routingMode

  return {
    enabled: cfg.enabled !== false,
    agyPath: typeof cfg.agyPath === 'string' ? cfg.agyPath.trim() : '',
    defaultModel: typeof cfg.defaultModel === 'string' ? cfg.defaultModel.trim() : '',
    defaultEffort,
    defaultMode,
    autoApprove: cfg.autoApprove !== false,
    autoReuseConversation: cfg.autoReuseConversation !== false,
    routingMode,
    applyToAllSessions: cfg.applyToAllSessions !== false,
    preserveResponseVerbatim: cfg.preserveResponseVerbatim !== false,
    collabStyle:
      typeof cfg.collabStyle === 'string' && COLLAB_STYLES.includes(cfg.collabStyle)
        ? cfg.collabStyle
        : DEFAULT_CONFIG.collabStyle,
    collabRequireStartFirst: cfg.collabRequireStartFirst !== false,
    collabWatchdogEnabled: cfg.collabWatchdogEnabled !== false,
    collabWatchdogInterval:
      typeof cfg.collabWatchdogInterval === 'number' && Number.isFinite(cfg.collabWatchdogInterval)
        ? Math.min(15, Math.max(2, Math.round(cfg.collabWatchdogInterval)))
        : DEFAULT_CONFIG.collabWatchdogInterval,
    collabRequireDualSignoff: cfg.collabRequireDualSignoff !== false,
    collabMaxSignoffRounds:
      typeof cfg.collabMaxSignoffRounds === 'number' && Number.isFinite(cfg.collabMaxSignoffRounds)
        ? Math.min(5, Math.max(1, Math.round(cfg.collabMaxSignoffRounds)))
        : DEFAULT_CONFIG.collabMaxSignoffRounds,
    collabMaxDiscussRounds:
      typeof cfg.collabMaxDiscussRounds === 'number' && Number.isFinite(cfg.collabMaxDiscussRounds)
        ? Math.min(5, Math.max(1, Math.round(cfg.collabMaxDiscussRounds)))
        : DEFAULT_CONFIG.collabMaxDiscussRounds,
    sandbox: cfg.sandbox === true,
    defaultTimeoutSeconds:
      typeof cfg.defaultTimeoutSeconds === 'number' && Number.isFinite(cfg.defaultTimeoutSeconds) && cfg.defaultTimeoutSeconds > 0
        ? Math.round(cfg.defaultTimeoutSeconds)
        : DEFAULT_CONFIG.defaultTimeoutSeconds,
    maxConcurrent:
      typeof cfg.maxConcurrent === 'number' && Number.isFinite(cfg.maxConcurrent) && cfg.maxConcurrent >= 1
        ? Math.floor(cfg.maxConcurrent)
        : DEFAULT_CONFIG.maxConcurrent,
    enableTools: cfg.enableTools !== false,
    enableSubagentProvider: cfg.enableSubagentProvider !== false,
    providerName:
      typeof cfg.providerName === 'string' && cfg.providerName.trim()
        ? cfg.providerName.trim()
        : DEFAULT_CONFIG.providerName,
    stateFile: typeof cfg.stateFile === 'string' ? cfg.stateFile.trim() : '',
    routeAllAllowTools: Array.isArray(cfg.routeAllAllowTools)
      ? cfg.routeAllAllowTools.filter((item) => typeof item === 'string' && item.trim()).map((item) => item.trim())
      : [],
    extraAddDirs: Array.isArray(cfg.extraAddDirs)
      ? cfg.extraAddDirs.filter((item) => typeof item === 'string' && item.trim()).map((item) => item.trim())
      : [],
  }
}

function isSubagent(agent) {
  const header = agent?.session?.header
  if (!header) return false
  return header.origin === 'subagent' || (typeof header.delegationDepth === 'number' && header.delegationDepth > 0)
}

function sessionIdOf(agent) {
  return agent?.session?.id || agent?.session?.header?.id || ''
}

function syncRunnerFromState(runner, stateStore) {
  const live = stateStore.getState()
  runner.updateConfig({
    agyPath: live.agyPath,
    defaultModel: live.defaultModel,
    defaultMode: live.defaultMode,
    autoApprove: live.autoApprove,
    sandbox: live.sandbox,
    defaultTimeoutSeconds: live.defaultTimeoutSeconds,
    maxConcurrent: live.maxConcurrent,
  })
}

async function resolveWorkingDir(ctx, exec, requestedCwd) {
  let baseDir = process.cwd()
  const wd = ctx.get?.('workingDirectory')
  if (wd && exec?.agent) {
    try {
      if (typeof wd.ensure === 'function') {
        baseDir = await wd.ensure(exec.agent, exec.signal)
      } else if (typeof wd.get === 'function' && exec.agent.session) {
        baseDir = wd.get(exec.agent.session)
      }
    } catch {
      if (exec.agent?.session?.header?.cwd) {
        baseDir = exec.agent.session.header.cwd
      }
    }
  } else if (exec?.agent?.session?.header?.cwd) {
    baseDir = exec.agent.session.header.cwd
  }

  const target =
    typeof requestedCwd === 'string' && requestedCwd.trim()
      ? isAbsolute(requestedCwd.trim())
        ? resolve(requestedCwd.trim())
        : resolve(baseDir, requestedCwd.trim())
      : resolve(baseDir)

  if (!existsSync(target) || !statSync(target).isDirectory()) {
    throw new Error(`Working directory does not exist or is not a directory: ${target}`)
  }
  return target
}

function extractPromptText(prompt) {
  if (typeof prompt === 'string') return prompt
  if (!Array.isArray(prompt)) return String(prompt ?? '')
  return prompt
    .map((part) => {
      if (typeof part === 'string') return part
      if (part && typeof part === 'object' && typeof part.text === 'string') return part.text
      return ''
    })
    .filter(Boolean)
    .join('\n\n')
}

function formatAgentResultText(value) {
  if (value.status === 'STARTED_BACKGROUND') {
    const label = value.subagent_name ? ` (${value.subagent_name})` : ''
    return (
      `▸ Antigravity 已在后台并行启动${label} | model: ${value.model} | run_id: ${value.run_id}\n\n` +
      '你可以立即继续执行其他独立工作（不要 sleep 或轮询）。Antigravity 完成后，系统会自动把完整结果推送回本会话。'
    )
  }
  const metaParts = [
    `status: ${value.status}`,
    `model: ${value.model}`,
    `turns: ${value.num_turns}`,
    `duration: ${value.duration_seconds}s`,
  ]
  if (value.conversation_id) {
    metaParts.push(`conversation_id: ${value.conversation_id}`)
  }
  const header = `▸ Antigravity (${metaParts.join(' | ')})`
  const sections = [header]

  if (value.response && value.response.trim()) {
    sections.push(value.response.trim())
  } else if (value.status !== 'SUCCESS') {
    sections.push('(No response body returned by Antigravity CLI)')
  }

  if (value.status !== 'SUCCESS' && value.stderr_tail) {
    sections.push(`[stderr]\n${value.stderr_tail}`)
  }

  return sections.join('\n\n')
}

function buildRoutingPromptText(effectiveMode, live) {
  if (effectiveMode === 'full') {
    const lines = [
      '## Google Antigravity 完全路由模式（已开启）',
      '用户已开启「完全路由（full）」：说话风格与完整响应本身也是工作的一部分。作为顶层会话入口，你必须严格遵守以下规则：',
      '1. **每一条用户消息都必须立刻调用 `antigravity_agent`**：无论用户是在闲聊、提问、讨论观点、脑暴、发 IM 消息，还是布置编程/文件/系统任务，**绝不要绕过 `antigravity_agent` 自己直接作答**。',
      '2. **直接转交用户原意**：将用户的原始消息（及必要的上下文/路径）完整交给 `antigravity_agent`，由本地官方未修改的 `agy` 自主运行完整 Agent 循环并生成最终回复。不要在本地调用任何干活工具（已被拦截）。',
      live.autoReuseConversation
        ? '3. **会话记忆已自动续接**：同一 DSH 会话会自动复用同一个 Antigravity `conversation_id`，持续保持多轮记忆与一致语境（仅当用户明确要求开启全新对话时传 `fresh_conversation: true`）。'
        : '3. **按需续接会话**：如需延续上一轮 Antigravity 上下文，请回传上一次返回的 `conversation_id`。',
    ]
    if (live.preserveResponseVerbatim) {
      lines.push(
        '4. **原样保留 Antigravity / Gemini 回复风格**：收到 `antigravity_agent` 的 `response` 后，**直接、完整、忠实地输出其正文内容**——不要用你自己的口吻改写、不要摘要压缩、不要加“我已通过 Antigravity 为你处理/Antigravity 回复如下”之类的前缀或后缀（仅在调用失败报错时如实说明错误）。'
      )
    } else {
      lines.push('4. **简洁转述结果**：收到 `antigravity_agent` 返回结果后，清晰准确地回复给用户。')
    }
    return lines.join('\n')
  }

  if (effectiveMode === 'work') {
    return [
      '## Google Antigravity 工作路由模式（已开启）',
      '用户已开启「工作路由（work）」。作为顶层会话入口，你必须遵守以下规则：',
      '1. **所有实质性任务一律委派给 `antigravity_agent`**：包括编码、读写文件、执行命令、代码审查、联网调研、信息分析与 IM 委派任务；本地干活工具已被拦截，不要尝试调用。',
      '2. **端到端委派，不做裸模型代理**：把完整目标、路径与验收标准直接交给 `antigravity_agent`，由官方原版 `agy` 独立跑完整个流程。',
      live.autoReuseConversation
        ? '3. **会话连续性已自动接管**：同一 DSH 会话会自动续接同一个 Antigravity `conversation_id`（需要全新上下文时传 `fresh_conversation: true`）。'
        : '3. **按需续接会话**：延续上下文时回传上一次返回的 `conversation_id`。',
      '4. **清晰汇报**：拿到 `antigravity_agent` 结果后，整理并直接汇报给用户；纯寒暄或需要澄清需求时可直接与用户沟通。',
    ].join('\n')
  }

  if (effectiveMode === 'collab') {
    const style = COLLAB_STYLES.includes(live.collabStyle) ? live.collabStyle : 'balanced'
    const roleGuidance =
      style === 'agy-architect'
        ? [
            '- **当前分工偏好（Antigravity 架构监督 + 高难度编码接管）**：Antigravity 负责架构设计、全程监视与高难度模块攻关；前台负责外围辅助与测试验证。',
          ]
        : style === 'agy-coder'
          ? [
              '- **当前分工偏好（Antigravity 主力编码 + DSH 测试集成）**：将核心与高难度编码任务全部委派给 Antigravity（`mode: "accept-edits"`），前台负责上下文整理、构建测试与结果验收。',
            ]
          : [
              '- **当前分工偏好（双端协同 · 监督 + 攻坚）**：Antigravity 既是你的首席架构监督员，也承接所有高难度编码任务；你负责快速探索、简单改动、跑测试构建与并行推进。',
            ]

    const rules = [
      '## Google Antigravity 强监督协作模式（collab · 已开启）',
      '当前会话处于「协作模式（强监督 + 双签验收）」：DSH 前台与本地官方 Antigravity（`antigravity_agent`）深度协同，必须严格遵守以下硬性规则：',
      ...roleGuidance,
    ]
    if (live.collabRequireStartFirst !== false) {
      rules.push(
        '1. **开局必须先启动 Antigravity（代码级门禁）**：每轮任务开始时，前台本地干活工具默认处于锁定状态。你必须**第一步先调用 `antigravity_agent`**（强烈建议传 `run_in_background: true` 并按需选 `mode: "plan"` 做方案规划与监督，或直接把高难度编码任务交给它）。调用 `antigravity_agent` 后本地工具会立刻解锁，你即可与 Antigravity 真正并行工作。'
      )
    }
    if (live.collabWatchdogEnabled !== false) {
      rules.push(
        '2. **全程接受 Antigravity 监视与纠偏，并可随时平等讨论**：Antigravity 监视器会持续审查你的前台操作轨迹。若它给出建议、更优方案或触发拦截（`block`），你可以：(a) 调用 `antigravity_agent` 将难题移交 Antigravity（自动解锁）；(b) 若认同建议，调用 `antigravity_collab_ack` 说明采纳后的计划解锁；(c) **若你存在不同意见、掌握新证据或想共同权衡方案**，调用 **`antigravity_collab_discuss`** 与 Antigravity 展开讨论（最多 ' +
          (live.collabMaxDiscussRounds || 3) +
          ' 轮），双方达成共识后自动解锁继续推进；如属产品取舍分歧则用 `ask_user_question` 请用户拍板。'
      )
    } else {
      rules.push(
        '2. **双端平等沟通与共识协商**：遇到架构权衡、方案分歧或不确定点时，随时调用 **`antigravity_collab_discuss`** 与 Antigravity 讨论达成共识后再动工。'
      )
    }
    rules.push(
      '3. **所有高难度编码任务必须交给 Antigravity**：复杂算法、多文件架构重构、棘手并发/状态机 Bug、复杂 UI/协议实现等高难度编码工作，禁止前台硬啃或敷衍修改，务必直接调用 `antigravity_agent`（`mode: "accept-edits"`，可设 `run_in_background: true` 并行）端到端实现。'
    )
    if (live.collabRequireDualSignoff !== false) {
      rules.push(
        `4. **双签验收才能结束本轮会话（代码级门禁）**：当你准备结束本轮回答时，系统会自动触发 Antigravity 独立复核（最多 ${live.collabMaxSignoffRounds || 3} 轮）。**必须 Antigravity 与你双方都认可任务真正完成，本轮才会结束**；若 Antigravity 驳回并指出缺陷或更优方案，系统会自动续跑本轮让你继续修复直到双签通过。`
      )
    }
    rules.push(
      '5. **真正并行与防文件冲突**：有可同时推进的独立工作时传 `run_in_background: true`（不要 sleep/轮询）；Antigravity 以 `accept-edits` 写文件时，前台不要并发修改同一批文件；分析/审查优先传 `mode: "plan"`。',
      live.autoReuseConversation
        ? '6. **协作上下文自动续接**：同一会话对 `antigravity_agent` 的多轮协作会自动续接同一个 `conversation_id`（需要全新独立视角时传 `fresh_conversation: true`）。'
        : '6. **按需续接上下文**：同一任务多轮返工时可传回上次的 `conversation_id`。'
    )
    return rules.join('\n')
  }

  return [
    '## Google Antigravity Subagent (`antigravity_agent`)',
    'You have access to the local unmodified Google Antigravity CLI via `antigravity_agent`, `antigravity_models`, and `antigravity_usage`.',
    '- Delegate **complete, self-contained tasks** (e.g., implementing a feature, debugging a bug, refactoring a module, or deep codebase analysis) so Antigravity runs its own independent end-to-end agent loop.',
    '- Do NOT use `antigravity_agent` as a raw single-turn chat completion proxy for your own loop.',
    '- Pass `mode: "plan"` for read-only analysis or planning tasks; call `antigravity_models` before specifying an explicit `model`.',
  ].join('\n')
}

function createAntigravityAgentTool(ctx, runner, config, stateStore, runTracker, pendingBackgroundSpecs, collabCoordinator) {
  return {
    name: 'antigravity_agent',
    description:
      'Delegate a complete, self-contained task (or full user turn in full-routing mode) to the unmodified local official Google Antigravity CLI (`agy -p`). ' +
      'Antigravity runs its own independent end-to-end agent loop (reading files, editing code, running commands, conversing) ' +
      'and returns the final result plus a `conversation_id` for multi-turn continuation. ' +
      'Set `run_in_background: true` to launch Antigravity asynchronously so you can keep working in parallel; its result is automatically delivered to you upon completion.',
    parameters: {
      type: 'object',
      properties: {
        prompt: {
          type: 'string',
          description:
            'Complete task instructions or user message for Antigravity. Include context, target files/paths, constraints, and clear goals.',
        },
        description: {
          type: 'string',
          description: 'Optional short 3-8 word summary for display in logs/cards.',
        },
        cwd: {
          type: 'string',
          description:
            'Working directory for Antigravity. Relative paths resolve against your current working directory; omit to inherit your current working directory.',
        },
        model: {
          type: 'string',
          description:
            'Optional Antigravity model ID (call `antigravity_models` first to inspect exact IDs such as `gemini-4-neon-high` or `claude-opus-5-5-high`). Omit to use the configured default.',
        },
        effort: {
          type: 'string',
          enum: [...VALID_EFFORTS],
          description: 'Optional reasoning effort level (`low`, `medium`, `high`, `xhigh`, `max`).',
        },
        mode: {
          type: 'string',
          enum: [...VALID_MODES],
          description:
            'Execution mode: `accept-edits` (allows edits), `plan` (read-only analysis/planning without modifying files), `auto`, or `default`.',
        },
        sandbox: {
          type: 'boolean',
          description: 'Optional: pass `--sandbox` to Antigravity CLI for terminal restrictions (OS-dependent).',
        },
        conversation_id: {
          type: 'string',
          description:
            'Optional Antigravity `conversation_id` returned by a previous `antigravity_agent` call to resume that session. When omitted and auto-reuse is enabled, the session-bound conversation is resumed automatically.',
        },
        fresh_conversation: {
          type: 'boolean',
          description: 'Set true to force a brand-new Antigravity conversation instead of resuming the session-bound one.',
        },
        add_dirs: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional additional workspace directories to grant Antigravity access to (`--add-dir`).',
        },
        timeout_seconds: {
          type: 'integer',
          description: `Optional timeout in seconds (10 to 3600; defaults to ${config.defaultTimeoutSeconds}).`,
        },
        run_in_background: {
          type: 'boolean',
          description:
            'Set true to launch Antigravity asynchronously in the background and return immediately so you can keep working in parallel. When Antigravity finishes, its result is automatically delivered to your session.',
        },
      },
      required: ['prompt'],
      additionalProperties: false,
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          status: { type: 'string' },
          run_id: { type: 'string' },
          subagent_name: { type: 'string' },
          conversation_id: { type: 'string' },
          model: { type: 'string' },
          cwd: { type: 'string' },
          response: { type: 'string' },
          duration_seconds: { type: 'number' },
          num_turns: { type: 'integer' },
          exit_code: { type: 'integer' },
          stderr_tail: { type: 'string' },
          usage: {
            type: 'object',
            additionalProperties: false,
            properties: {
              input_tokens: { type: 'integer' },
              output_tokens: { type: 'integer' },
              thinking_tokens: { type: 'integer' },
              cache_read_tokens: { type: 'integer' },
              total_tokens: { type: 'integer' },
            },
            required: ['input_tokens', 'output_tokens', 'thinking_tokens', 'cache_read_tokens', 'total_tokens'],
          },
        },
        required: [
          'status',
          'run_id',
          'subagent_name',
          'conversation_id',
          'model',
          'cwd',
          'response',
          'duration_seconds',
          'num_turns',
          'exit_code',
          'stderr_tail',
          'usage',
        ],
      },
      render(_args, value) {
        return [{ type: 'text', text: formatAgentResultText(value) }]
      },
      presentationMeta(args, value) {
        const meta = {
          provider: 'antigravity',
          status: String(value?.status || 'UNKNOWN'),
          model: String(value?.model || 'default'),
          durationSeconds: Number.isFinite(value?.duration_seconds) ? value.duration_seconds : 0,
        }
        if (typeof value?.run_id === 'string' && value.run_id.trim()) {
          meta.runId = value.run_id.trim()
        }
        if (typeof value?.subagent_name === 'string' && value.subagent_name.trim()) {
          meta.subagentName = value.subagent_name.trim()
        }
        if (typeof args?.description === 'string' && args.description.trim()) {
          meta.description = args.description.trim()
        }
        if (typeof value?.conversation_id === 'string' && value.conversation_id.trim()) {
          meta.conversationId = value.conversation_id.trim()
        }
        return meta
      },
    },
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      if (!args || typeof args.prompt !== 'string' || !args.prompt.trim()) {
        throw new Error('antigravity_agent requires a non-empty `prompt` string')
      }
      const live = stateStore.getState()
      const cwd = await resolveWorkingDir(ctx, exec, args.cwd)

      const mergedDirs = [
        ...live.extraAddDirs,
        ...(Array.isArray(args.add_dirs) ? args.add_dirs : []),
      ]
      const uniqueAddDirs = [...new Set(mergedDirs.map((d) => (isAbsolute(d) ? resolve(d) : resolve(cwd, d))))]

      const dshSessionId = sessionIdOf(exec?.agent)
      if (dshSessionId && collabCoordinator && !isSubagent(exec?.agent)) {
        collabCoordinator.markAgyStarted(dshSessionId, {
          description: args.description || '',
          prompt: args.prompt,
          runInBackground: args.run_in_background === true,
        })
      }
      const effectiveModel = args.model ?? (live.defaultModel || undefined)
      const effectiveEffort = args.effort ?? (live.defaultEffort || undefined)
      const effectiveMode = args.mode ?? live.defaultMode
      const effectiveSandbox = args.sandbox ?? live.sandbox
      const effectiveTimeoutSec = args.timeout_seconds ?? live.defaultTimeoutSeconds
      let effectiveConversationId = typeof args.conversation_id === 'string' ? args.conversation_id.trim() : ''
      if (!effectiveConversationId && args.fresh_conversation !== true && live.autoReuseConversation && dshSessionId) {
        effectiveConversationId = stateStore.getSessionConversation(dshSessionId)
      }

      const callId = typeof exec?.callId === 'string' ? exec.callId : ''

      const subagents = ctx.get?.('subagents')
      if (
        args.run_in_background === true &&
        exec?.agent &&
        subagents &&
        typeof subagents.startActivation === 'function' &&
        typeof subagents.getProvider === 'function' &&
        subagents.getProvider(config.providerName) !== undefined
      ) {
        const tracked = runTracker.createRun({
          callId,
          sessionId: dshSessionId,
          description: args.description || '',
          prompt: args.prompt,
          model: effectiveModel || 'default',
          mode: effectiveMode,
          cwd,
          conversationId: effectiveConversationId || '',
        })
        const promptParts = [{ type: 'text', text: args.prompt }]
        pendingBackgroundSpecs.set(promptParts, {
          tracked,
          dshSessionId,
          model: effectiveModel,
          effort: effectiveEffort,
          mode: effectiveMode,
          autoApprove: live.autoApprove,
          sandbox: effectiveSandbox,
          conversationId: effectiveConversationId || undefined,
          addDirs: uniqueAddDirs.length > 0 ? uniqueAddDirs : undefined,
          timeoutSeconds: effectiveTimeoutSec,
          autoReuseConversation: live.autoReuseConversation,
        })

        let receipt
        try {
          receipt = await subagents.startActivation({
            provider: config.providerName,
            label: args.description || args.prompt.slice(0, 60),
            cwd,
            prompt: promptParts,
            parent: exec.agent,
            signal: exec.signal,
            delivery: 'parent',
          })
        } catch (err) {
          pendingBackgroundSpecs.delete(promptParts)
          runTracker.finishRun(tracked.runId, {
            status: 'ERROR',
            stderr_tail: err?.message || String(err),
          })
          throw err
        }

        return {
          status: 'STARTED_BACKGROUND',
          run_id: tracked.runId,
          subagent_name: String(receipt?.name || ''),
          conversation_id: effectiveConversationId || '',
          model: effectiveModel || 'default',
          cwd,
          response: '',
          duration_seconds: 0,
          num_turns: 0,
          exit_code: 0,
          stderr_tail: '',
          usage: {
            input_tokens: 0,
            output_tokens: 0,
            thinking_tokens: 0,
            cache_read_tokens: 0,
            total_tokens: 0,
          },
        }
      }

      const tracked = runTracker.createRun({
        callId,
        sessionId: dshSessionId,
        description: args.description || '',
        prompt: args.prompt,
        model: effectiveModel || 'default',
        mode: effectiveMode,
        cwd,
        conversationId: effectiveConversationId || '',
      })

      const combinedSignal = exec?.signal
        ? AbortSignal.any([exec.signal, tracked.controller.signal])
        : tracked.controller.signal

      let result
      try {
        result = await runner.runTask({
          prompt: args.prompt,
          cwd,
          model: effectiveModel,
          effort: effectiveEffort,
          mode: effectiveMode,
          autoApprove: live.autoApprove,
          sandbox: effectiveSandbox,
          conversationId: effectiveConversationId || undefined,
          addDirs: uniqueAddDirs.length > 0 ? uniqueAddDirs : undefined,
          timeoutSeconds: effectiveTimeoutSec,
          signal: combinedSignal,
          onStart: () => runTracker.markRunning(tracked.runId),
          onEvent: (evt) => runTracker.handleStreamEvent(tracked.runId, evt),
        })
      } catch (err) {
        const failed = {
          status: combinedSignal.aborted || err?.name === 'AbortError' ? 'ABORTED' : 'ERROR',
          conversation_id: effectiveConversationId || '',
          model: effectiveModel || 'default',
          cwd,
          response: '',
          duration_seconds: 0,
          num_turns: 0,
          usage: { input_tokens: 0, output_tokens: 0, thinking_tokens: 0, cache_read_tokens: 0, total_tokens: 0 },
          exit_code: -1,
          stderr_tail: err?.message || String(err),
        }
        runTracker.finishRun(tracked.runId, failed)
        throw err
      }

      runTracker.finishRun(tracked.runId, result)

      if (dshSessionId && result.conversation_id && live.autoReuseConversation && result.status === 'SUCCESS') {
        stateStore.setSessionConversation(dshSessionId, result.conversation_id)
      }

      return {
        ...result,
        run_id: tracked.runId,
        subagent_name: '',
      }
    },
  }
}

function createAntigravityCollabAckTool(collabCoordinator) {
  return {
    name: 'antigravity_collab_ack',
    description:
      'Acknowledge an Antigravity watchdog intervention block in collaboration mode, explaining how you adopted Antigravity’s improvement advice or better plan so your local tools can resume.',
    parameters: {
      type: 'object',
      properties: {
        response: {
          type: 'string',
          description: 'Brief response addressing the issue Antigravity watchdog flagged.',
        },
        next_plan: {
          type: 'string',
          description: 'Your concrete adjusted execution plan after adopting Antigravity’s suggestions.',
        },
      },
      required: ['response', 'next_plan'],
      additionalProperties: false,
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          cleared: { type: 'boolean' },
          had_intervention: { type: 'boolean' },
          message: { type: 'string' },
        },
        required: ['cleared', 'had_intervention', 'message'],
      },
      render(_args, value) {
        return [{ type: 'text', text: value.message }]
      },
    },
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      const sid = sessionIdOf(exec?.agent)
      if (!sid) {
        return {
          cleared: false,
          had_intervention: false,
          message: '当前调用缺少会话上下文，无法更新协作拦截状态。',
        }
      }
      const res = collabCoordinator.acknowledgeIntervention(sid, {
        response: typeof args?.response === 'string' ? args.response.trim() : '',
        nextPlan: typeof args?.next_plan === 'string' ? args.next_plan.trim() : '',
      })
      return {
        cleared: res.cleared,
        had_intervention: res.hadIntervention,
        message: res.hadIntervention
          ? `已记录你对 Antigravity 监督拦截（「${res.prevSummary || '改进建议'}」）的响应与新计划，本地工具已解锁。请严格按改进方案推进，高难度编码任务请优先交由 \`antigravity_agent\`。`
          : '当前没有处于锁定状态的 Antigravity 监督拦截，已将你的协作计划记录在案。',
      }
    },
  }
}

function createAntigravityCollabDiscussTool(ctx, runner, stateStore, runTracker, collabCoordinator) {
  return {
    name: 'antigravity_collab_discuss',
    description:
      'Discuss a technical disagreement, design trade-off, watchdog block, or sign-off rejection directly with Antigravity (read-only plan mode) so both agents can evaluate evidence and reach consensus before continuing.',
    parameters: {
      type: 'object',
      properties: {
        topic: {
          type: 'string',
          description: 'Concise topic of the discussion or disagreement.',
        },
        my_position: {
          type: 'string',
          description: 'Your current position, reasoning, or counter-argument to share with Antigravity.',
        },
        evidence: {
          type: 'string',
          description: 'Optional concrete evidence (file paths, command/test output, constraints) supporting your position.',
        },
        proposed_consensus: {
          type: 'string',
          description: 'Optional concrete compromise or agreed execution plan you propose.',
        },
        cwd: {
          type: 'string',
          description: 'Optional working directory; omit to inherit the current session working directory.',
        },
      },
      required: ['topic', 'my_position'],
      additionalProperties: false,
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          status: { type: 'string' },
          round: { type: 'integer' },
          max_rounds: { type: 'integer' },
          unlocked: { type: 'boolean' },
          agreed_plan: { type: 'string' },
          reply: { type: 'string' },
          counter_proposal: { type: 'string' },
          delegate_to_agy: { type: 'string' },
          user_question: { type: 'string' },
          run_id: { type: 'string' },
          conversation_id: { type: 'string' },
          rendered: { type: 'string' },
        },
        required: [
          'status',
          'round',
          'max_rounds',
          'unlocked',
          'agreed_plan',
          'reply',
          'counter_proposal',
          'delegate_to_agy',
          'user_question',
          'run_id',
          'conversation_id',
          'rendered',
        ],
      },
      render(_args, value) {
        return [{ type: 'text', text: value.rendered || value.reply || '' }]
      },
      presentationMeta(args, value) {
        const meta = {
          provider: 'antigravity',
          status: value?.status === 'consensus' ? 'SUCCESS' : 'DISCUSSING',
          model: 'plan',
          durationSeconds: 0,
        }
        if (typeof value?.run_id === 'string' && value.run_id.trim()) {
          meta.runId = value.run_id.trim()
        }
        if (typeof args?.topic === 'string' && args.topic.trim()) {
          meta.description = `[双端讨论] ${args.topic.trim()}`
        }
        if (typeof value?.conversation_id === 'string' && value.conversation_id.trim()) {
          meta.conversationId = value.conversation_id.trim()
        }
        return meta
      },
    },
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      const topic = typeof args?.topic === 'string' ? args.topic.trim() : ''
      const myPosition = typeof args?.my_position === 'string' ? args.my_position.trim() : ''
      if (!topic || !myPosition) {
        throw new Error('antigravity_collab_discuss requires non-empty `topic` and `my_position`')
      }
      const evidence = typeof args?.evidence === 'string' ? args.evidence.trim() : ''
      const proposedConsensus = typeof args?.proposed_consensus === 'string' ? args.proposed_consensus.trim() : ''

      const sid = sessionIdOf(exec?.agent)
      const live = stateStore.getState()
      const maxRounds = Math.max(1, Math.min(5, Number(live.collabMaxDiscussRounds) || 3))
      const st = sid ? collabCoordinator.ensureSession(sid) : null
      const used = st ? st.discussRoundsUsed : 0

      if (used >= maxRounds) {
        const msg =
          `⚠️【双端讨论已达本轮上限（${maxRounds}/${maxRounds} 轮）】\n` +
          '为避免无限拉锯消耗额度，请不要继续发起新讨论：若可接受折中方案，请调用 `antigravity_collab_ack` 或 `antigravity_agent` 执行；若仍存在关键取舍分歧，请调用 `ask_user_question` 交由用户拍板。'
        return {
          status: 'max_rounds',
          round: used,
          max_rounds: maxRounds,
          unlocked: false,
          agreed_plan: st?.activeConsensus?.agreedPlan || '',
          reply: msg,
          counter_proposal: '',
          delegate_to_agy: '',
          user_question: '',
          run_id: '',
          conversation_id: '',
          rendered: msg,
        }
      }

      const nextRound = used + 1
      const hadBlockBefore = Boolean(st?.pendingIntervention?.severity === 'block')
      const extracted = extractTurnContextFromSession(exec?.agent?.session)
      const userPrompt = extracted.userPrompt || st?.userPrompt || ''

      if (sid) collabCoordinator.markDiscussStarted(sid, topic)

      const prompt = buildDiscussPrompt({
        userPrompt,
        actions: st?.actions || [],
        pendingIntervention: st?.pendingIntervention || null,
        lastSignoff: st?.signoff || null,
        discussions: st?.discussions || [],
        topic,
        myPosition,
        evidence,
        proposedConsensus,
        round: nextRound,
        maxRounds,
      })

      let review
      try {
        review = await runCollabReviewTask({
          ctx,
          runner,
          stateStore,
          runTracker,
          agent: exec?.agent,
          sessionId: sid,
          callId: typeof exec?.callId === 'string' ? exec.callId : '',
          requestedCwd: typeof args?.cwd === 'string' ? args.cwd : '',
          description: `[双端讨论 #${nextRound}/${maxRounds}] ${topic.slice(0, 48)}`,
          prompt,
          signal: exec?.signal,
        })
      } catch (err) {
        if (sid) collabCoordinator.markDiscussFailed(sid)
        throw err
      }

      const result = review.result
      if (!result || result.status !== 'SUCCESS') {
        if (sid) collabCoordinator.markDiscussFailed(sid)
        const errMsg = `Antigravity 讨论调用未成功（status=${result?.status || 'ERROR'}）：${result?.stderr_tail || '请稍后重试'}`
        return {
          status: 'error',
          round: nextRound,
          max_rounds: maxRounds,
          unlocked: false,
          agreed_plan: '',
          reply: errMsg,
          counter_proposal: '',
          delegate_to_agy: '',
          user_question: '',
          run_id: review.runId || '',
          conversation_id: result?.conversation_id || '',
          rendered: errMsg,
        }
      }

      const verdict = parseDiscussVerdict(result.response)
      if (sid) {
        collabCoordinator.applyDiscussVerdict(sid, { topic, myPosition, verdict })
      }
      const reachedCap = nextRound >= maxRounds && verdict.status === 'continue'
      const rendered = formatDiscussResultText(verdict, nextRound, maxRounds, reachedCap)
      const unlocked = verdict.status === 'consensus' && hadBlockBefore

      return {
        status: verdict.status,
        round: nextRound,
        max_rounds: maxRounds,
        unlocked,
        agreed_plan: verdict.agreedPlan || '',
        reply: verdict.reply || '',
        counter_proposal: verdict.counterProposal || '',
        delegate_to_agy: verdict.delegateToAgy || '',
        user_question: verdict.userQuestion || '',
        run_id: review.runId || '',
        conversation_id: result.conversation_id || '',
        rendered,
      }
    },
  }
}

function createAntigravityModelsTool(runner) {
  return {
    name: 'antigravity_models',
    description:
      'List models currently available to your locally signed-in Google Antigravity CLI (`agy models`). ' +
      'Call this before passing an explicit `model` ID to `antigravity_agent`.',
    parameters: {
      type: 'object',
      properties: {
        refresh: {
          type: 'boolean',
          description: 'Set true to bypass the 60s cache and query `agy models` freshly.',
        },
      },
      additionalProperties: false,
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          binary: { type: 'string' },
          models: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                id: { type: 'string' },
                name: { type: 'string' },
              },
              required: ['id', 'name'],
            },
          },
        },
        required: ['binary', 'models'],
      },
      render(_args, value) {
        const lines =
          value.models.length === 0
            ? ['(No models returned by `agy models`)']
            : value.models.map((m) => `- \`${m.id}\` — ${m.name}`)
        return [
          {
            type: 'text',
            text: `Antigravity CLI models (${value.models.length}) via ${value.binary}:\n${lines.join('\n')}`,
          },
        ]
      },
    },
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      const binary = runner.requireBinaryPath()
      const models = await runner.listModels({ refresh: args?.refresh === true, signal: exec?.signal })
      return { binary, models }
    },
  }
}

function createAntigravityUsageTool(runner) {
  return {
    name: 'antigravity_usage',
    description: 'Check current Google Antigravity subscription quota remaining via local official `agy usage`.',
    parameters: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          binary: { type: 'string' },
          rows: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                group: { type: 'string' },
                window: { type: 'string' },
                remaining: { type: 'string' },
                reset_at: { type: 'string' },
              },
              required: ['group', 'window', 'remaining', 'reset_at'],
            },
          },
          raw: { type: 'string' },
        },
        required: ['binary', 'rows', 'raw'],
      },
      render(_args, value) {
        if (value.rows.length === 0) {
          return [{ type: 'text', text: value.raw || '(No usage data returned by `agy usage`)' }]
        }
        const lines = value.rows.map(
          (r) => `- ${r.group} | ${r.window}: **${r.remaining}**${r.reset_at ? ` (resets: ${r.reset_at})` : ''}`
        )
        return [{ type: 'text', text: `Antigravity quota (${value.binary}):\n${lines.join('\n')}` }]
      },
    },
    isConcurrencySafe: () => true,
    async execute(_args, exec) {
      const binary = runner.requireBinaryPath()
      const { rows, raw } = await runner.getUsage({ signal: exec?.signal })
      return {
        binary,
        rows: rows.map((r) => ({
          group: r.group,
          window: r.window,
          remaining: r.remaining,
          reset_at: r.resetAt || '',
        })),
        raw,
      }
    },
  }
}

function createAntigravitySubagentProvider(runner, config, stateStore, runTracker, pendingBackgroundSpecs) {
  return {
    name: config.providerName,
    capabilities: {
      agentOptions: false,
      agentPreset: false,
      outputSchema: true,
      depthLimit: false,
    },
    inheritsParentContext: false,
    async start(request) {
      const childId = `antigravity-${randomUUID()}`
      const live = stateStore.getState()
      const promptText = extractPromptText(request.prompt)

      const spec =
        pendingBackgroundSpecs && request.prompt && pendingBackgroundSpecs.has(request.prompt)
          ? pendingBackgroundSpecs.get(request.prompt)
          : null
      if (spec) pendingBackgroundSpecs.delete(request.prompt)

      const tracked = spec
        ? spec.tracked
        : runTracker
          ? runTracker.createRun({
              callId: childId,
              sessionId: sessionIdOf(request.parent),
              description: request.label || '',
              prompt: promptText,
              model: live.defaultModel || 'default',
              mode: live.defaultMode,
              cwd: request.cwd || '',
            })
          : { runId: '', controller: new AbortController() }

      const combinedSignal = request.signal
        ? AbortSignal.any([request.signal, tracked.controller.signal])
        : tracked.controller.signal

      const taskPromise = runner
        .runTask({
          prompt: promptText,
          cwd: request.cwd,
          model: spec ? spec.model : live.defaultModel || undefined,
          effort: spec ? spec.effort : live.defaultEffort || undefined,
          mode: spec ? spec.mode : live.defaultMode,
          autoApprove: spec ? spec.autoApprove : live.autoApprove,
          sandbox: spec ? spec.sandbox : live.sandbox,
          conversationId: spec ? spec.conversationId : undefined,
          addDirs: spec ? spec.addDirs : live.extraAddDirs.length > 0 ? live.extraAddDirs : undefined,
          timeoutSeconds: spec ? spec.timeoutSeconds : live.defaultTimeoutSeconds,
          jsonSchema: request.outputSchema,
          signal: combinedSignal,
          onStart: runTracker ? () => runTracker.markRunning(tracked.runId) : undefined,
          onEvent: runTracker ? (evt) => runTracker.handleStreamEvent(tracked.runId, evt) : undefined,
        })
        .then((res) => {
          runTracker?.finishRun(tracked.runId, res)
          if (spec?.dshSessionId && res.conversation_id && spec.autoReuseConversation && res.status === 'SUCCESS') {
            stateStore.setSessionConversation(spec.dshSessionId, res.conversation_id)
          }
          const stopReason =
            res.status === 'SUCCESS'
              ? 'completed'
              : res.status === 'ABORTED'
                ? 'aborted'
                : 'error'
          const text = formatAgentResultText(res)
          return {
            output: text ? [{ type: 'text', text }] : [],
            stopReason,
          }
        })
        .catch((err) => {
          const isAborted = combinedSignal.aborted || err?.name === 'AbortError'
          runTracker?.finishRun(tracked.runId, {
            status: isAborted ? 'ABORTED' : 'ERROR',
            stderr_tail: err?.message || String(err),
          })
          if (isAborted) {
            return {
              output: [{ type: 'text', text: 'Antigravity subagent was cancelled.' }],
              stopReason: 'aborted',
            }
          }
          return {
            output: [{ type: 'text', text: `Antigravity subagent failed: ${err?.message || String(err)}` }],
            stopReason: 'error',
          }
        })

      return {
        id: childId,
        result: taskPromise,
        async dispose() {
          if (!tracked.controller.signal.aborted) {
            tracked.controller.abort('disposed')
          }
          await taskPromise.catch(() => void 0)
        },
      }
    },
  }
}

async function readJsonBody(req) {
  const chunks = []
  let total = 0
  for await (const chunk of req) {
    total += chunk.length
    if (total > MAX_HTTP_BODY_BYTES) {
      throw new Error('Request body too large')
    }
    chunks.push(chunk)
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim()
  if (!raw) return {}
  return JSON.parse(raw)
}

function sendJson(res, statusCode, payload) {
  if (res.writableEnded) return
  res.writeHead(statusCode, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  })
  res.end(JSON.stringify(payload))
}

function registerWebRoutes(ctx, runner, config, stateStore, runTracker, collabCoordinator) {
  const mount = (webServer) => {
    if (!webServer || typeof webServer.register !== 'function') return

    const registerRoute = (path, handler) => {
      const handlerWrapper = (req, res) => {
        Promise.resolve(handler(req, res)).catch((err) => {
          ctx.logger?.warn?.(`[dsh-antigravity] HTTP ${path} error: ${err?.message || err}`)
          sendJson(res, 500, { ok: false, error: err?.message || String(err) })
        })
      }
      if (typeof ctx.effect === 'function') {
        ctx.effect(() => webServer.register({ kind: 'exact', path, handler: handlerWrapper }), `dsh-antigravity:${path}`)
      } else {
        webServer.register({ kind: 'exact', path, handler: handlerWrapper })
      }
    }

    const buildStatePayload = async () => {
      const binary = runner.getBinaryPath() || ''
      let version = ''
      let available = false
      if (binary) {
        try {
          version = await runner.getVersion()
          available = true
        } catch {
          available = false
        }
      }
      const st = stateStore.getState()
      return {
        ok: true,
        state: st,
        cli: {
          available,
          binary,
          version,
        },
        config: {
          enableTools: config.enableTools,
          enableSubagentProvider: config.enableSubagentProvider,
          providerName: config.providerName,
          stateFile: stateStore.filePath,
          defaultAllowTools: [...ROUTE_DEFAULT_ALLOW],
        },
      }
    }

    registerRoute('/dsh-antigravity/state', async (req, res) => {
      const method = String(req.method || 'GET').toUpperCase()
      if (method === 'GET') {
        sendJson(res, 200, await buildStatePayload())
        return
      }
      if (method === 'POST') {
        let body
        try {
          body = await readJsonBody(req)
        } catch (err) {
          sendJson(res, 400, { ok: false, error: `Invalid JSON body: ${err?.message || err}` })
          return
        }
        stateStore.update(body)
        syncRunnerFromState(runner, stateStore)
        sendJson(res, 200, await buildStatePayload())
        return
      }
      sendJson(res, 405, { ok: false, error: `Method ${method} not allowed` })
    })

    registerRoute('/dsh-antigravity/session-override', async (req, res) => {
      const method = String(req.method || 'POST').toUpperCase()
      if (method !== 'POST') {
        sendJson(res, 405, { ok: false, error: `Method ${method} not allowed` })
        return
      }
      let body
      try {
        body = await readJsonBody(req)
      } catch (err) {
        sendJson(res, 400, { ok: false, error: `Invalid JSON body: ${err?.message || err}` })
        return
      }
      if (!body || typeof body.sessionId !== 'string' || !body.sessionId.trim()) {
        sendJson(res, 400, { ok: false, error: 'Missing required `sessionId`' })
        return
      }
      stateStore.setSessionOverride(body.sessionId.trim(), body.mode)
      sendJson(res, 200, await buildStatePayload())
    })

    registerRoute('/dsh-antigravity/session-overrides/clear', async (req, res) => {
      const method = String(req.method || 'POST').toUpperCase()
      if (method !== 'POST') {
        sendJson(res, 405, { ok: false, error: `Method ${method} not allowed` })
        return
      }
      stateStore.clearSessionOverrides()
      sendJson(res, 200, await buildStatePayload())
    })

    registerRoute('/dsh-antigravity/sessions/clear', async (req, res) => {
      const method = String(req.method || 'POST').toUpperCase()
      if (method !== 'POST') {
        sendJson(res, 405, { ok: false, error: `Method ${method} not allowed` })
        return
      }
      stateStore.clearSessionConversations()
      sendJson(res, 200, await buildStatePayload())
    })

    registerRoute('/dsh-antigravity/reset', async (req, res) => {
      const method = String(req.method || 'POST').toUpperCase()
      if (method !== 'POST') {
        sendJson(res, 405, { ok: false, error: `Method ${method} not allowed` })
        return
      }
      stateStore.resetDefaults()
      syncRunnerFromState(runner, stateStore)
      sendJson(res, 200, await buildStatePayload())
    })

    registerRoute('/dsh-antigravity/models', async (req, res) => {
      const url = new URL(req.url || '/dsh-antigravity/models', 'http://127.0.0.1')
      const refresh = url.searchParams.get('refresh') === '1' || url.searchParams.get('refresh') === 'true'
      const binary = runner.getBinaryPath() || ''
      if (!binary) {
        sendJson(res, 200, { ok: false, binary: '', models: [], error: 'agy CLI not found' })
        return
      }
      const models = await runner.listModels({ refresh })
      sendJson(res, 200, { ok: true, binary, models })
    })

    registerRoute('/dsh-antigravity/usage', async (_req, res) => {
      const binary = runner.getBinaryPath() || ''
      if (!binary) {
        sendJson(res, 200, { ok: false, binary: '', rows: [], raw: '', error: 'agy CLI not found' })
        return
      }
      const { rows, raw } = await runner.getUsage()
      sendJson(res, 200, { ok: true, binary, rows, raw })
    })

    registerRoute('/dsh-antigravity/runs', async (req, res) => {
      const url = new URL(req.url || '/dsh-antigravity/runs', 'http://127.0.0.1')
      const sessionId = url.searchParams.get('sessionId') || undefined
      const callId = url.searchParams.get('callId') || undefined
      const activeOnly = url.searchParams.get('activeOnly') === '1' || url.searchParams.get('activeOnly') === 'true'
      sendJson(res, 200, {
        ok: true,
        runs: runTracker.listRuns({ sessionId, callId, activeOnly }),
        collab: collabCoordinator ? collabCoordinator.listSnapshots() : {},
      })
    })

    registerRoute('/dsh-antigravity/runs/cancel', async (req, res) => {
      const method = String(req.method || 'POST').toUpperCase()
      if (method !== 'POST') {
        sendJson(res, 405, { ok: false, error: `Method ${method} not allowed` })
        return
      }
      let body
      try {
        body = await readJsonBody(req)
      } catch (err) {
        sendJson(res, 400, { ok: false, error: `Invalid JSON body: ${err?.message || err}` })
        return
      }
      const runId = typeof body?.runId === 'string' ? body.runId.trim() : ''
      if (!runId) {
        sendJson(res, 400, { ok: false, error: 'Missing required `runId`' })
        return
      }
      const cancelled = runTracker.cancelRun(runId)
      sendJson(res, 200, { ok: true, cancelled, run: runTracker.getRun(runId) })
    })

    registerRoute('/dsh-antigravity/runs/stream', (req, res) => {
      res.writeHead(200, {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-cache, no-transform',
        connection: 'keep-alive',
        'x-accel-buffering': 'no',
      })
      const writeEvent = (eventName, payload) => {
        if (res.writableEnded) return
        try {
          res.write(`event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`)
        } catch {
          // Ignore closed connection
        }
      }
      writeEvent('snapshot', {
        runs: runTracker.listRuns(),
        collab: collabCoordinator ? collabCoordinator.listSnapshots() : {},
      })
      const unsubscribeRuns = runTracker.subscribe((runSnap) => {
        writeEvent('run', runSnap)
      })
      const unsubscribeCollab = collabCoordinator
        ? collabCoordinator.subscribe((collabSnap) => {
            writeEvent('collab', collabSnap)
          })
        : () => {}
      const heartbeat = setInterval(() => {
        if (res.writableEnded) return
        try {
          res.write(': ping\n\n')
        } catch {
          // Ignore
        }
      }, 15_000)
      heartbeat.unref?.()
      const cleanup = () => {
        clearInterval(heartbeat)
        unsubscribeRuns()
        unsubscribeCollab()
      }
      req.on?.('close', cleanup)
      res.on?.('close', cleanup)
    })
  }

  const existing = ctx.get?.('webServer')
  if (existing) {
    mount(existing)
  } else if (typeof ctx.inject === 'function') {
    ctx.inject(['webServer'], (webCtx) => {
      mount(webCtx.webServer)
    })
  }
}

function invocationSessionId(invocation) {
  return (
    invocation?.agent?.session?.id ||
    invocation?.agent?.session?.header?.id ||
    invocation?.session?.id ||
    invocation?.agent?.id ||
    ''
  )
}

function registerSlashCommands(ctx, runner, config, stateStore, runTracker) {
  const commands = ctx.get?.('commands')
  if (!commands || typeof commands.register !== 'function') return

  const formatSessionRouteStatus = (sid, st) => {
    if (sid) {
      const hasOverride = Object.hasOwn(st.sessionOverrides || {}, sid)
      const eff = stateStore.resolveEffectiveRoutingMode(sid)
      const effLabel = MODE_LABELS[eff] || eff
      const globalEff = st.applyToAllSessions ? st.routingMode : 'off'
      const sourceText = hasOverride
        ? '仅作用于当前会话（不影响其他会话或全局默认）'
        : `跟随全局设置（全局：${MODE_LABELS[globalEff] || globalEff}）`
      return `当前会话 Antigravity 路由：**${effLabel}**\n- 作用域：${sourceText}\n- 默认模型：${st.defaultModel || '跟随 agy 默认'}（模式：${st.defaultMode}）`
    }
    const label = MODE_LABELS[st.routingMode] || st.routingMode
    const scopeText = st.applyToAllSessions
      ? '所有会话自动生效（含 IM Bot 新建会话）'
      : '仅对手动开启覆盖的单会话生效'
    return `全局 Antigravity 路由档位：**${label}**\n- 作用域：${scopeText}\n- 默认模型：${st.defaultModel || '跟随 agy 默认'}（模式：${st.defaultMode}）`
  }

  const applySessionOrGlobalMode = (invocation, nextMode) => {
    const sid = invocationSessionId(invocation)
    if (sid) {
      const next = stateStore.setSessionOverride(sid, nextMode)
      return { kind: 'success', text: formatSessionRouteStatus(sid, next) }
    }
    const modeToSet = nextMode === 'inherit' ? 'off' : nextMode
    const next = stateStore.update({ routingMode: modeToSet })
    return { kind: 'success', text: formatSessionRouteStatus('', next) }
  }

  commands.register({
    name: 'agy-route',
    description: '在当前会话内循环切换「无路由 → 协作模式 → 工作路由 → 完全路由」（不影响其他会话）',
    handler: (invocation) => {
      const sid = invocationSessionId(invocation)
      const currentMode = sid
        ? stateStore.resolveEffectiveRoutingMode(sid)
        : stateStore.getState().routingMode
      const idx = ROUTING_MODES.indexOf(currentMode)
      const nextMode = ROUTING_MODES[(idx + 1) % ROUTING_MODES.length]
      return applySessionOrGlobalMode(invocation, nextMode)
    },
  })

  commands.register({
    name: 'agy-mode-off',
    description: '将当前会话切换为「无路由」（仅作用于本会话）',
    handler: (invocation) => applySessionOrGlobalMode(invocation, 'off'),
  })

  commands.register({
    name: 'agy-mode-collab',
    description: '将当前会话切换为「协作模式」（DSH 与 Antigravity 双端协同开发，仅作用于本会话）',
    handler: (invocation) => applySessionOrGlobalMode(invocation, 'collab'),
  })

  commands.register({
    name: 'agy-mode-work',
    description: '将当前会话切换为「工作路由」（仅作用于本会话）',
    handler: (invocation) => applySessionOrGlobalMode(invocation, 'work'),
  })

  commands.register({
    name: 'agy-mode-full',
    description: '将当前会话切换为「完全路由」（仅作用于本会话）',
    handler: (invocation) => applySessionOrGlobalMode(invocation, 'full'),
  })

  commands.register({
    name: 'agy-mode-inherit',
    description: '清除当前会话的单独覆盖，恢复跟随全局 Antigravity 设置',
    handler: (invocation) => applySessionOrGlobalMode(invocation, 'inherit'),
  })

  // Backward-compatible aliases (scoped to current session)
  commands.register({
    name: 'agy-route-on',
    description: '快捷将当前会话开启「完全路由」（仅作用于本会话）',
    handler: (invocation) => applySessionOrGlobalMode(invocation, 'full'),
  })

  commands.register({
    name: 'agy-route-off',
    description: '快捷将当前会话切回「无路由」（仅作用于本会话）',
    handler: (invocation) => applySessionOrGlobalMode(invocation, 'off'),
  })

  commands.register({
    name: 'agy-status',
    description: '检查本地 Google Antigravity CLI (`agy`) 连接与当前会话/全局路由状态',
    handler: async (invocation) => {
      const bin = runner.getBinaryPath()
      const st = stateStore.getState()
      const sid = invocationSessionId(invocation)
      const effMode = sid ? stateStore.resolveEffectiveRoutingMode(sid) : (st.applyToAllSessions ? st.routingMode : 'off')
      if (!bin) {
        return {
          kind: 'error',
          text: '未找到官方 Antigravity CLI (`agy`)。请先安装并登录官方 `agy`，或在设置页中填写 `agy` 路径。',
        }
      }
      try {
        const version = await runner.getVersion()
        return {
          kind: 'success',
          text: [
            'Google Antigravity CLI 已就绪（合规子代理模式）：',
            ...(sid
              ? [
                  `- 当前会话路由：${MODE_LABELS[effMode] || effMode}（${Object.hasOwn(st.sessionOverrides || {}, sid) ? '本会话单独设置' : '跟随全局'}）`,
                ]
              : []),
            `- 全局默认路由：${MODE_LABELS[st.routingMode] || st.routingMode}`,
            `- 协作分工偏好：${COLLAB_STYLE_LABELS[st.collabStyle] || st.collabStyle}`,
            `- 协作监督门禁：开局必启=${st.collabRequireStartFirst ? '开' : '关'} | 监视纠偏=${st.collabWatchdogEnabled ? `开(每${st.collabWatchdogInterval}步)` : '关'} | 双端讨论上限=${st.collabMaxDiscussRounds}轮 | 双签验收=${st.collabRequireDualSignoff ? `开(上限${st.collabMaxSignoffRounds}轮)` : '关'}`,
            `- 所有会话自动开启（含 IM Bot）：${st.applyToAllSessions ? '✅ 是' : '⚪ 否（仅单会话覆盖）'}`,
            `- 完全路由原样保真输出：${st.preserveResponseVerbatim ? '开启' : '关闭'}`,
            `- 二进制路径：${bin}（v${version}）`,
            `- 默认模型：${st.defaultModel || '跟随 agy 默认'}（effort: ${st.defaultEffort || '默认'}）`,
            `- 默认执行模式：${st.defaultMode}（autoApprove=${st.autoApprove}, sandbox=${st.sandbox}）`,
            `- 会话自动续接：${st.autoReuseConversation ? '开启' : '关闭'}（已绑定 ${st.sessionConversationCount} 个会话，单会话覆盖 ${st.sessionOverrideCount} 个）`,
            `- 最大并发：${st.maxConcurrent}，默认超时：${st.defaultTimeoutSeconds}s`,
          ].join('\n'),
        }
      } catch (err) {
        return {
          kind: 'error',
          text: `检测到 ${bin}，但查询版本失败：${err?.message || String(err)}`,
        }
      }
    },
  })

  commands.register({
    name: 'agy-models',
    description: '查看当前 Antigravity 账号可用模型列表（agy models）',
    handler: async () => {
      try {
        const models = await runner.listModels({ refresh: true })
        const lines = models.map((m) => `- ${m.id} — ${m.name}`)
        return {
          kind: 'success',
          text: lines.length > 0 ? `Antigravity 可用模型（${models.length}）：\n${lines.join('\n')}` : '未返回可用模型，请确认已登录 `agy`。',
        }
      } catch (err) {
        return { kind: 'error', text: `获取 Antigravity 模型列表失败：${err?.message || String(err)}` }
      }
    },
  })

  commands.register({
    name: 'agy-runs',
    description: '查看当前正在运行和最近完成的 Antigravity 工作进程与步骤',
    handler: () => {
      const runs = runTracker.listRuns().slice(0, 8)
      if (runs.length === 0) {
        return { kind: 'success', text: '当前没有运行中或最近的 Antigravity 任务记录。' }
      }
      const lines = runs.map((r) => {
        const title = r.description || r.promptPreview || r.runId
        return `- [${r.status}] ${title} (${r.model}, ${r.elapsedSeconds}s, ${r.steps.length}步) — ${r.currentStep}`
      })
      return { kind: 'success', text: `Antigravity 工作进程（最近 ${runs.length} 条）：\n${lines.join('\n')}` }
    },
  })

  commands.register({
    name: 'agy-usage',
    description: '查看当前 Antigravity 账号配额余量（agy usage）',
    handler: async () => {
      try {
        const { rows, raw } = await runner.getUsage()
        if (rows.length === 0) {
          return { kind: 'success', text: raw || '未返回配额信息。' }
        }
        const lines = rows.map(
          (r) => `- ${r.group} | ${r.window}: ${r.remaining}${r.resetAt ? ` (reset: ${r.resetAt})` : ''}`
        )
        return { kind: 'success', text: `Antigravity 配额余量：\n${lines.join('\n')}` }
      } catch (err) {
        return { kind: 'error', text: `获取 Antigravity 配额失败：${err?.message || String(err)}` }
      }
    },
  })
}

async function runCollabReviewTask({
  ctx,
  runner,
  stateStore,
  runTracker,
  agent,
  sessionId,
  callId = '',
  requestedCwd = '',
  description,
  prompt,
  signal,
}) {
  const live = stateStore.getState()
  const cwd = await resolveWorkingDir(ctx, { agent, signal }, requestedCwd)
  const mergedDirs = [...live.extraAddDirs]
  const uniqueAddDirs = [...new Set(mergedDirs.map((d) => (isAbsolute(d) ? resolve(d) : resolve(cwd, d))))]

  // Avoid concurrent `--conversation <sameId>` mutation if another agy task is already active in this session
  const hasOtherActiveRun = sessionId ? runTracker.listRuns({ sessionId, activeOnly: true }).length > 0 : false
  const boundConvId =
    sessionId && live.autoReuseConversation && !hasOtherActiveRun ? stateStore.getSessionConversation(sessionId) : ''

  const tracked = runTracker.createRun({
    callId: callId || `collab-${randomUUID()}`,
    sessionId: sessionId || '',
    description,
    prompt,
    model: live.defaultModel || 'default',
    mode: 'plan',
    cwd,
    conversationId: boundConvId || '',
  })

  const combinedSignal = signal
    ? AbortSignal.any([signal, tracked.controller.signal])
    : tracked.controller.signal

  let result
  try {
    result = await runner.runTask({
      prompt,
      cwd,
      model: live.defaultModel || undefined,
      effort: live.defaultEffort || undefined,
      mode: 'plan',
      autoApprove: live.autoApprove,
      sandbox: live.sandbox,
      conversationId: boundConvId || undefined,
      addDirs: uniqueAddDirs.length > 0 ? uniqueAddDirs : undefined,
      timeoutSeconds: Math.min(live.defaultTimeoutSeconds, 240),
      signal: combinedSignal,
      onStart: () => runTracker.markRunning(tracked.runId),
      onEvent: (evt) => runTracker.handleStreamEvent(tracked.runId, evt),
    })
  } catch (err) {
    runTracker.finishRun(tracked.runId, {
      status: combinedSignal.aborted || err?.name === 'AbortError' ? 'ABORTED' : 'ERROR',
      stderr_tail: err?.message || String(err),
    })
    throw err
  }

  runTracker.finishRun(tracked.runId, result)
  if (sessionId && result.conversation_id && live.autoReuseConversation && result.status === 'SUCCESS' && !stateStore.getSessionConversation(sessionId)) {
    stateStore.setSessionConversation(sessionId, result.conversation_id)
  }
  return { result, runId: tracked.runId }
}

export function apply(ctx, rawConfig = {}) {
  const config = normalizeConfig(rawConfig)
  if (!config.enabled) {
    ctx.logger?.info?.('[dsh-antigravity] disabled by config')
    return
  }

  const stateStore = new RoutingStateStore(
    {
      routingMode: config.routingMode,
      applyToAllSessions: config.applyToAllSessions,
      preserveResponseVerbatim: config.preserveResponseVerbatim,
      collabStyle: config.collabStyle,
      collabRequireStartFirst: config.collabRequireStartFirst,
      collabWatchdogEnabled: config.collabWatchdogEnabled,
      collabWatchdogInterval: config.collabWatchdogInterval,
      collabRequireDualSignoff: config.collabRequireDualSignoff,
      collabMaxSignoffRounds: config.collabMaxSignoffRounds,
      collabMaxDiscussRounds: config.collabMaxDiscussRounds,
      agyPath: config.agyPath,
      defaultModel: config.defaultModel,
      defaultEffort: config.defaultEffort,
      defaultMode: config.defaultMode,
      autoApprove: config.autoApprove,
      sandbox: config.sandbox,
      defaultTimeoutSeconds: config.defaultTimeoutSeconds,
      maxConcurrent: config.maxConcurrent,
      autoReuseConversation: config.autoReuseConversation,
      routeAllAllowTools: config.routeAllAllowTools,
      extraAddDirs: config.extraAddDirs,
    },
    config.stateFile || undefined
  )

  const runner =
    rawConfig && typeof rawConfig === 'object' && rawConfig._runner && typeof rawConfig._runner.runTask === 'function'
      ? rawConfig._runner
      : new AgyRunner(config)
  const runTracker = new RunTracker()
  const collabCoordinator = new CollabCoordinator()
  const pendingBackgroundSpecs = new WeakMap()
  if (typeof runner.updateConfig === 'function') {
    syncRunnerFromState(runner, stateStore)
  }

  const detectedBin = typeof runner.getBinaryPath === 'function' ? runner.getBinaryPath() : ''
  if (detectedBin) {
    ctx.logger?.info?.(`[dsh-antigravity] detected official agy CLI at ${detectedBin}`)
  } else {
    ctx.logger?.warn?.('[dsh-antigravity] agy CLI not found at startup; tools will re-check on invocation')
  }

  if (config.enableTools) {
    ctx.tools.register(
      createAntigravityAgentTool(ctx, runner, config, stateStore, runTracker, pendingBackgroundSpecs, collabCoordinator)
    )
    ctx.tools.register(createAntigravityCollabAckTool(collabCoordinator))
    ctx.tools.register(createAntigravityCollabDiscussTool(ctx, runner, stateStore, runTracker, collabCoordinator))
    ctx.tools.register(createAntigravityModelsTool(runner))
    ctx.tools.register(createAntigravityUsageTool(runner))
  }

  if (config.enableSubagentProvider) {
    const mountProvider = (subagents) => {
      if (!subagents || typeof subagents.registerProvider !== 'function') return
      subagents.registerProvider(
        createAntigravitySubagentProvider(runner, config, stateStore, runTracker, pendingBackgroundSpecs)
      )
    }
    const existingSubagents = ctx.get?.('subagents')
    if (existingSubagents) {
      mountProvider(existingSubagents)
    } else if (typeof ctx.inject === 'function') {
      ctx.inject(['subagents'], (subCtx) => {
        mountProvider(subCtx.subagents)
      })
    }
  }

  // Trigger asynchronous Antigravity watchdog review of recent foreground actions
  const launchWatchdogAsync = (agent, sid, triggerReason, live) => {
    const st = collabCoordinator.ensureSession(sid)
    if (!st || st.watchdogInFlight || st.signoff.inFlight || st.discussInFlight) return
    collabCoordinator.markWatchdogStarted(sid)

    const extracted = extractTurnContextFromSession(agent?.session)
    const userPrompt = extracted.userPrompt || st.userPrompt
    const prompt = buildWatchdogPrompt({
      userPrompt,
      actions: st.actions,
      collabStyle: live.collabStyle,
      triggerReason,
      activeConsensus: st.activeConsensus,
    })

    runCollabReviewTask({
      ctx,
      runner,
      stateStore,
      runTracker,
      agent,
      sessionId: sid,
      description: `[监视审查] ${triggerReason.slice(0, 42)}`,
      prompt,
    })
      .then(({ result: res }) => {
        if (!res || res.status !== 'SUCCESS') {
          collabCoordinator.markWatchdogFailed(sid)
          return
        }
        const verdict = parseWatchdogVerdict(res.response)
        collabCoordinator.applyWatchdogVerdict(sid, verdict)
        if (verdict.decision === 'block' || verdict.decision === 'advise') {
          const isBlock = verdict.decision === 'block'
          const noticeText = formatInterventionNotice(verdict, isBlock)
          const summary = isBlock
            ? `Antigravity 已拦截前台：${verdict.summary || '请按建议调整'}`
            : `Antigravity 建议：${verdict.summary || '提供更优方案'}`
          if (agent && typeof agent.inject === 'function' && agent.status === 'running') {
            try {
              agent.inject(createCollabNoticeMessage(noticeText, summary))
            } catch (injectErr) {
              ctx.logger?.warn?.(`[dsh-antigravity] watchdog inject failed: ${injectErr?.message || injectErr}`)
            }
          }
        }
      })
      .catch((err) => {
        collabCoordinator.markWatchdogFailed(sid)
        ctx.logger?.warn?.(`[dsh-antigravity] watchdog failed: ${err?.message || err}`)
      })
  }

  if (typeof ctx.on === 'function') {
    // Track turn boundaries & real user prompts per session
    ctx.on('session/event', (session, event) => {
      if (!session || !event || typeof event !== 'object') return
      const header = session.header
      if (header?.origin === 'subagent' || (typeof header?.delegationDepth === 'number' && header.delegationDepth > 0)) {
        return
      }
      const sid = session.id || header?.id || ''
      if (!sid) return
      if (event.type === 'turn/start') {
        const extracted = extractTurnContextFromSession(session)
        collabCoordinator.beginTurn(sid, event.data?.turn, extracted.userPrompt)
      } else if (event.type === 'user/message' && event.data?.source?.kind === 'user') {
        const blocks = Array.isArray(event.data.content) ? event.data.content : []
        const text = blocks
          .filter((b) => b && b.type === 'text' && typeof b.text === 'string' && b.text.trim())
          .map((b) => b.text.trim())
          .join('\n\n')
        if (text) collabCoordinator.setUserPrompt(sid, text)
      }
    })

    ctx.on('session/disposed', (session) => {
      const sid = session?.id || session?.header?.id || ''
      if (sid) collabCoordinator.disposeSession(sid)
    })

    // Hard routing gate for `work`/`full` AND startup + watchdog block gates for `collab`.
    ctx.on('tools/pre-execute', async (exec, next) => {
      const toolName = exec?.name
      if (typeof toolName !== 'string' || !toolName) return next()
      const agent = exec?.agent
      if (agent === undefined || isSubagent(agent)) return next()

      const sid = sessionIdOf(agent)
      const effectiveMode = stateStore.resolveEffectiveRoutingMode(sid)
      const live = stateStore.getState()

      if (effectiveMode === 'collab') {
        const collabDenial = collabCoordinator.checkPreExecuteGate(sid, toolName, live)
        if (collabDenial) return collabDenial
        return next()
      }

      if (effectiveMode !== 'work' && effectiveMode !== 'full') return next()

      const allowSet = new Set([...ROUTE_DEFAULT_ALLOW, ...live.routeAllAllowTools])
      if (allowSet.has(toolName)) return next()

      const label = effectiveMode === 'full' ? '完全路由' : '工作路由'
      return {
        kind: 'deny',
        reason:
          `【Antigravity ${label}已开启】当前会话处于「${label}」模式，禁止在 DSH 本地直接执行 \`${toolName}\`。` +
          '请直接调用 `antigravity_agent` 将完整请求/任务委派给原版 Antigravity 端到端执行。',
      }
    })

    // Observe foreground tool executions in `collab` mode and launch async watchdog when needed
    ctx.on('tools/post-execute', async (exec, result, next) => {
      const downstream = await next()
      try {
        const agent = exec?.agent
        if (agent && !isSubagent(agent) && typeof exec?.name === 'string') {
          const sid = sessionIdOf(agent)
          if (sid && stateStore.resolveEffectiveRoutingMode(sid) === 'collab') {
            const live = stateStore.getState()
            const { shouldTriggerWatchdog, triggerReason } = collabCoordinator.recordForegroundAction(
              sid,
              {
                toolName: exec.name,
                args: exec.args,
                isError: Boolean(result?.isError),
                resultSummary: summarizeToolResult(result),
              },
              live
            )
            if (shouldTriggerWatchdog) {
              launchWatchdogAsync(agent, sid, triggerReason, live)
            }
          }
        }
      } catch (err) {
        ctx.logger?.warn?.(`[dsh-antigravity] post-execute collab observe error: ${err?.message || err}`)
      }
      return downstream
    })

    // Dual sign-off completion gate in `collab` mode:
    // Both foreground DSH AND Antigravity must agree the task is truly complete before the turn ends.
    ctx.on('agent/turn-stopping', async ({ agent, turn, signal }) => {
      if (!agent || isSubagent(agent) || signal?.aborted) return
      const sid = sessionIdOf(agent)
      if (!sid) return
      if (stateStore.resolveEffectiveRoutingMode(sid) !== 'collab') return

      const live = stateStore.getState()
      if (live.collabRequireDualSignoff === false) return

      // If foreground intentionally yielded while a background Antigravity work task is still running,
      // let this turn settle so DSH wakes the parent automatically when the background subagent delivers.
      const activeWorkRuns = runTracker
        .listRuns({ sessionId: sid, activeOnly: true })
        .filter(
          (r) =>
            !String(r.description || '').startsWith('[监视审查]') &&
            !String(r.description || '').startsWith('[双签验收') &&
            !String(r.description || '').startsWith('[双端讨论')
        )
      if (activeWorkRuns.length > 0) return

      const st = collabCoordinator.ensureSession(sid)
      if (!st) return
      if (st.signoff.approved) return

      const extracted = extractTurnContextFromSession(agent.session)
      const userPrompt = extracted.userPrompt || st.userPrompt
      const assistantResponse = extracted.assistantResponse || ''

      // Skip dual sign-off on ultra-short pure greetings with zero work done
      if (st.actions.length === 0 && !st.agyStartedThisTurn && isCasualGreetingPrompt(userPrompt)) {
        return
      }

      const maxRounds = Math.max(1, Math.min(5, Number(live.collabMaxSignoffRounds) || 3))
      if (st.signoff.roundsUsed >= maxRounds) {
        collabCoordinator.markSignoffSkippedOrError(
          sid,
          'max_rounds',
          `已达最大双签轮次上限（${maxRounds} 轮），自动放行结束`
        )
        return
      }

      const nextRound = st.signoff.roundsUsed + 1
      collabCoordinator.markSignoffStarted(sid)

      const signoffPrompt = buildSignoffPrompt({
        userPrompt,
        actions: st.actions,
        assistantResponse,
        round: nextRound,
        maxRounds,
        activeConsensus: st.activeConsensus,
      })

      let result
      try {
        const review = await runCollabReviewTask({
          ctx,
          runner,
          stateStore,
          runTracker,
          agent,
          sessionId: sid,
          description: `[双签验收 #${nextRound}/${maxRounds}] 复核任务是否完成`,
          prompt: signoffPrompt,
          signal,
        })
        result = review.result
      } catch (err) {
        if (signal?.aborted) {
          collabCoordinator.markSignoffSkippedOrError(sid, 'idle', '')
          return
        }
        collabCoordinator.markSignoffSkippedOrError(
          sid,
          'error',
          `双签验收调用异常（已安全放行）：${err?.message || String(err)}`
        )
        ctx.logger?.warn?.(`[dsh-antigravity] dual sign-off failed (fail-open): ${err?.message || err}`)
        return
      }

      if (signal?.aborted) {
        collabCoordinator.markSignoffSkippedOrError(sid, 'idle', '')
        return
      }

      if (!result || result.status !== 'SUCCESS') {
        collabCoordinator.markSignoffSkippedOrError(
          sid,
          'error',
          `双签验收未返回成功状态（${result?.status || 'ERROR'}，已安全放行）`
        )
        return
      }

      const verdict = parseSignoffVerdict(result.response)
      collabCoordinator.applySignoffVerdict(sid, verdict)

      if (verdict.decision === 'approved') {
        return
      }

      // Rejected: inject Antigravity's exact critique & fix plan into next-step so DSH keeps the turn open!
      if (typeof agent.inject === 'function') {
        const rejectionText = formatSignoffRejectionNotice(verdict, nextRound, maxRounds)
        const summary = `Antigravity 双签驳回(#${nextRound})：${verdict.summary || '需继续完善'}`
        try {
          agent.inject(createCollabNoticeMessage(rejectionText, summary))
        } catch (injectErr) {
          ctx.logger?.warn?.(`[dsh-antigravity] sign-off inject failed: ${injectErr?.message || injectErr}`)
        }
      }
    })
  }

  // Dynamic routing prompt: prefer `systemPrompt.context` (which receives `context.agent`
  // so per-session overrides & subagent skipping work cleanly), falling back to `section`.
  const systemPrompt = ctx.get?.('systemPrompt')
  if (config.enableTools && systemPrompt) {
    if (typeof systemPrompt.context === 'function') {
      const order =
        typeof systemPrompt.getContextOrder === 'function'
          ? systemPrompt.getContextOrder('SUBAGENT_DELEGATION') + 1
          : 650
      systemPrompt.context({
        name: 'tool:antigravity:routing',
        order,
        interpolate: false,
        text: (context) => {
          if (ctx.tools.get?.('antigravity_agent', context?.scope) === undefined) return ''
          if (context?.agent && isSubagent(context.agent)) return ''
          const live = stateStore.getState()
          const effectiveMode = stateStore.resolveEffectiveRoutingMode(sessionIdOf(context?.agent))
          return buildRoutingPromptText(effectiveMode, live)
        },
      })
    } else if (typeof systemPrompt.section === 'function') {
      const order =
        typeof systemPrompt.getSectionOrder === 'function'
          ? systemPrompt.getSectionOrder('TOOL_SUBAGENT') + 1
          : 650
      systemPrompt.section({
        name: 'tool:antigravity',
        order,
        interpolate: false,
        text: (context) => {
          if (ctx.tools.get?.('antigravity_agent', context?.scope) === undefined) return ''
          const live = stateStore.getState()
          const effectiveMode = live.applyToAllSessions ? live.routingMode : 'off'
          return buildRoutingPromptText(effectiveMode, live)
        },
      })
    }
  }

  registerWebRoutes(ctx, runner, config, stateStore, runTracker, collabCoordinator)
  registerSlashCommands(ctx, runner, config, stateStore, runTracker)
}

export {
  AgyRunner,
  COLLAB_BOOTSTRAP_ALLOW,
  COLLAB_STYLES,
  CollabCoordinator,
  ROUTING_MODES,
  RoutingStateStore,
  RunTracker,
  normalizeConfig,
  createAntigravityCollabAckTool,
  createAntigravityCollabDiscussTool,
  createAntigravitySubagentProvider,
  buildRoutingPromptText,
}
