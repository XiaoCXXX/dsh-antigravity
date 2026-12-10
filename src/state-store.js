import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { VALID_EFFORTS, VALID_MODES } from './agy-runner.js'

export const ROUTING_MODES = Object.freeze(['off', 'collab', 'work', 'full'])
export const COLLAB_STYLES = Object.freeze(['balanced', 'agy-architect', 'agy-coder'])

const MAX_SESSION_ENTRIES = 200
const MIN_TIMEOUT_SECONDS = 10
const MAX_TIMEOUT_SECONDS = 3600
const MIN_CONCURRENT = 1
const MAX_CONCURRENT = 10
const MIN_WATCHDOG_INTERVAL = 2
const MAX_WATCHDOG_INTERVAL = 15
const MIN_SIGNOFF_ROUNDS = 1
const MAX_SIGNOFF_ROUNDS = 5
const MIN_DISCUSS_ROUNDS = 1
const MAX_DISCUSS_ROUNDS = 5

export function resolveStateFilePath(customPath) {
  if (typeof customPath === 'string' && customPath.trim()) {
    return customPath.trim()
  }
  const dshHome =
    process.env.DSH_HOME && process.env.DSH_HOME.trim()
      ? process.env.DSH_HOME.trim()
      : join(homedir(), '.dsh')
  return join(dshHome, 'dsh-antigravity', 'state.json')
}

function sanitizeStringList(value, fallback = []) {
  const source = Array.isArray(value) ? value : fallback
  if (!Array.isArray(source)) return []
  const seen = new Set()
  const out = []
  for (const item of source) {
    if (typeof item !== 'string') continue
    const trimmed = item.trim()
    if (!trimmed || seen.has(trimmed)) continue
    seen.add(trimmed)
    out.push(trimmed)
  }
  return out
}

function clampInt(value, min, max, fallback) {
  const num = Number(value)
  if (!Number.isFinite(num)) return fallback
  return Math.min(max, Math.max(min, Math.round(num)))
}

function sanitizeState(raw, defaults) {
  const obj = raw && typeof raw === 'object' ? raw : {}

  // Backward compatibility: migrate legacy `routeAllToAntigravity: true` -> `routingMode: 'work'`
  let routingMode
  if (typeof obj.routingMode === 'string' && ROUTING_MODES.includes(obj.routingMode)) {
    routingMode = obj.routingMode
  } else if (typeof obj.routeAllToAntigravity === 'boolean') {
    routingMode = obj.routeAllToAntigravity ? 'work' : 'off'
  } else if (typeof defaults.routingMode === 'string' && ROUTING_MODES.includes(defaults.routingMode)) {
    routingMode = defaults.routingMode
  } else if (defaults.routeAllToAntigravity === true) {
    routingMode = 'work'
  } else {
    routingMode = 'off'
  }

  const applyToAllSessions =
    typeof obj.applyToAllSessions === 'boolean'
      ? obj.applyToAllSessions
      : defaults.applyToAllSessions !== false

  const preserveResponseVerbatim =
    typeof obj.preserveResponseVerbatim === 'boolean'
      ? obj.preserveResponseVerbatim
      : defaults.preserveResponseVerbatim !== false

  const collabStyle =
    typeof obj.collabStyle === 'string' && COLLAB_STYLES.includes(obj.collabStyle)
      ? obj.collabStyle
      : typeof defaults.collabStyle === 'string' && COLLAB_STYLES.includes(defaults.collabStyle)
        ? defaults.collabStyle
        : 'balanced'

  const collabRequireStartFirst =
    typeof obj.collabRequireStartFirst === 'boolean'
      ? obj.collabRequireStartFirst
      : defaults.collabRequireStartFirst !== false

  const collabWatchdogEnabled =
    typeof obj.collabWatchdogEnabled === 'boolean'
      ? obj.collabWatchdogEnabled
      : defaults.collabWatchdogEnabled !== false

  const collabWatchdogInterval = clampInt(
    obj.collabWatchdogInterval,
    MIN_WATCHDOG_INTERVAL,
    MAX_WATCHDOG_INTERVAL,
    clampInt(defaults.collabWatchdogInterval, MIN_WATCHDOG_INTERVAL, MAX_WATCHDOG_INTERVAL, 4)
  )

  const collabRequireDualSignoff =
    typeof obj.collabRequireDualSignoff === 'boolean'
      ? obj.collabRequireDualSignoff
      : defaults.collabRequireDualSignoff !== false

  const collabMaxSignoffRounds = clampInt(
    obj.collabMaxSignoffRounds,
    MIN_SIGNOFF_ROUNDS,
    MAX_SIGNOFF_ROUNDS,
    clampInt(defaults.collabMaxSignoffRounds, MIN_SIGNOFF_ROUNDS, MAX_SIGNOFF_ROUNDS, 3)
  )

  const collabMaxDiscussRounds = clampInt(
    obj.collabMaxDiscussRounds,
    MIN_DISCUSS_ROUNDS,
    MAX_DISCUSS_ROUNDS,
    clampInt(defaults.collabMaxDiscussRounds, MIN_DISCUSS_ROUNDS, MAX_DISCUSS_ROUNDS, 3)
  )

  const defaultMode = VALID_MODES.includes(obj.defaultMode)
    ? obj.defaultMode
    : VALID_MODES.includes(defaults.defaultMode)
      ? defaults.defaultMode
      : 'accept-edits'

  const defaultEffort =
    typeof obj.defaultEffort === 'string' && (obj.defaultEffort === '' || VALID_EFFORTS.includes(obj.defaultEffort))
      ? obj.defaultEffort
      : typeof defaults.defaultEffort === 'string' && VALID_EFFORTS.includes(defaults.defaultEffort)
        ? defaults.defaultEffort
        : ''

  const agyPath =
    typeof obj.agyPath === 'string'
      ? obj.agyPath.trim()
      : typeof defaults.agyPath === 'string'
        ? defaults.agyPath.trim()
        : ''

  const defaultModel =
    typeof obj.defaultModel === 'string'
      ? obj.defaultModel.trim()
      : typeof defaults.defaultModel === 'string'
        ? defaults.defaultModel.trim()
        : ''

  const autoApprove =
    typeof obj.autoApprove === 'boolean'
      ? obj.autoApprove
      : defaults.autoApprove !== false

  const sandbox =
    typeof obj.sandbox === 'boolean'
      ? obj.sandbox
      : defaults.sandbox === true

  const defaultTimeoutSeconds = clampInt(
    obj.defaultTimeoutSeconds,
    MIN_TIMEOUT_SECONDS,
    MAX_TIMEOUT_SECONDS,
    clampInt(defaults.defaultTimeoutSeconds, MIN_TIMEOUT_SECONDS, MAX_TIMEOUT_SECONDS, 600)
  )

  const maxConcurrent = clampInt(
    obj.maxConcurrent,
    MIN_CONCURRENT,
    MAX_CONCURRENT,
    clampInt(defaults.maxConcurrent, MIN_CONCURRENT, MAX_CONCURRENT, 3)
  )

  const autoReuseConversation =
    typeof obj.autoReuseConversation === 'boolean'
      ? obj.autoReuseConversation
      : defaults.autoReuseConversation !== false

  const routeAllAllowTools = sanitizeStringList(
    obj.routeAllAllowTools !== undefined ? obj.routeAllAllowTools : defaults.routeAllAllowTools
  )

  const extraAddDirs = sanitizeStringList(
    obj.extraAddDirs !== undefined ? obj.extraAddDirs : defaults.extraAddDirs
  )

  const rawSessions =
    obj.sessionConversations && typeof obj.sessionConversations === 'object'
      ? obj.sessionConversations
      : {}
  const sessionConversations = {}
  for (const [k, v] of Object.entries(rawSessions)
    .filter(([k, v]) => typeof k === 'string' && k && typeof v === 'string' && v)
    .slice(-MAX_SESSION_ENTRIES)) {
    sessionConversations[k] = v
  }

  const rawOverrides =
    obj.sessionOverrides && typeof obj.sessionOverrides === 'object'
      ? obj.sessionOverrides
      : {}
  const sessionOverrides = {}
  for (const [k, v] of Object.entries(rawOverrides)
    .filter(([k, v]) => typeof k === 'string' && k && typeof v === 'string' && ROUTING_MODES.includes(v))
    .slice(-MAX_SESSION_ENTRIES)) {
    sessionOverrides[k] = v
  }

  return {
    routingMode,
    applyToAllSessions,
    preserveResponseVerbatim,
    collabStyle,
    collabRequireStartFirst,
    collabWatchdogEnabled,
    collabWatchdogInterval,
    collabRequireDualSignoff,
    collabMaxSignoffRounds,
    collabMaxDiscussRounds,
    agyPath,
    defaultModel,
    defaultEffort,
    defaultMode,
    autoApprove,
    sandbox,
    defaultTimeoutSeconds,
    maxConcurrent,
    autoReuseConversation,
    routeAllAllowTools,
    extraAddDirs,
    sessionConversations,
    sessionOverrides,
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : '',
  }
}

export class RoutingStateStore {
  constructor(defaults = {}, filePath) {
    this.defaults = defaults
    this.filePath = resolveStateFilePath(filePath)
    this.state = this.#load()
  }

  #load() {
    try {
      const raw = readFileSync(this.filePath, 'utf8')
      return sanitizeState(JSON.parse(raw), this.defaults)
    } catch {
      return sanitizeState({}, this.defaults)
    }
  }

  #persist() {
    try {
      mkdirSync(dirname(this.filePath), { recursive: true })
      const tmp = `${this.filePath}.${process.pid}.tmp`
      writeFileSync(tmp, `${JSON.stringify(this.state, null, 2)}\n`, 'utf8')
      renameSync(tmp, this.filePath)
    } catch {
      // Best-effort persistence; in-memory state remains authoritative
    }
  }

  getState() {
    return {
      routingMode: this.state.routingMode,
      routeAllToAntigravity: this.state.applyToAllSessions && (this.state.routingMode === 'work' || this.state.routingMode === 'full'),
      applyToAllSessions: this.state.applyToAllSessions,
      preserveResponseVerbatim: this.state.preserveResponseVerbatim,
      collabStyle: this.state.collabStyle,
      collabRequireStartFirst: this.state.collabRequireStartFirst,
      collabWatchdogEnabled: this.state.collabWatchdogEnabled,
      collabWatchdogInterval: this.state.collabWatchdogInterval,
      collabRequireDualSignoff: this.state.collabRequireDualSignoff,
      collabMaxSignoffRounds: this.state.collabMaxSignoffRounds,
      collabMaxDiscussRounds: this.state.collabMaxDiscussRounds,
      agyPath: this.state.agyPath,
      defaultModel: this.state.defaultModel,
      defaultEffort: this.state.defaultEffort,
      defaultMode: this.state.defaultMode,
      autoApprove: this.state.autoApprove,
      sandbox: this.state.sandbox,
      defaultTimeoutSeconds: this.state.defaultTimeoutSeconds,
      maxConcurrent: this.state.maxConcurrent,
      autoReuseConversation: this.state.autoReuseConversation,
      routeAllAllowTools: [...this.state.routeAllAllowTools],
      extraAddDirs: [...this.state.extraAddDirs],
      sessionConversationCount: Object.keys(this.state.sessionConversations).length,
      sessionOverrideCount: Object.keys(this.state.sessionOverrides).length,
      sessionOverrides: { ...this.state.sessionOverrides },
      updatedAt: this.state.updatedAt,
    }
  }

  resolveEffectiveRoutingMode(dshSessionId) {
    if (dshSessionId && typeof dshSessionId === 'string' && Object.hasOwn(this.state.sessionOverrides, dshSessionId)) {
      return this.state.sessionOverrides[dshSessionId]
    }
    return this.state.applyToAllSessions ? this.state.routingMode : 'off'
  }

  update(patch = {}) {
    if (!patch || typeof patch !== 'object') return this.getState()
    const next = { ...this.state }

    if (typeof patch.routingMode === 'string' && ROUTING_MODES.includes(patch.routingMode)) {
      next.routingMode = patch.routingMode
    } else if (typeof patch.routeAllToAntigravity === 'boolean') {
      next.routingMode = patch.routeAllToAntigravity ? 'work' : 'off'
    }

    if (typeof patch.applyToAllSessions === 'boolean') {
      next.applyToAllSessions = patch.applyToAllSessions
    }
    if (typeof patch.preserveResponseVerbatim === 'boolean') {
      next.preserveResponseVerbatim = patch.preserveResponseVerbatim
    }
    if (typeof patch.collabStyle === 'string' && COLLAB_STYLES.includes(patch.collabStyle)) {
      next.collabStyle = patch.collabStyle
    }
    if (typeof patch.collabRequireStartFirst === 'boolean') {
      next.collabRequireStartFirst = patch.collabRequireStartFirst
    }
    if (typeof patch.collabWatchdogEnabled === 'boolean') {
      next.collabWatchdogEnabled = patch.collabWatchdogEnabled
    }
    if (patch.collabWatchdogInterval !== undefined) {
      next.collabWatchdogInterval = clampInt(
        patch.collabWatchdogInterval,
        MIN_WATCHDOG_INTERVAL,
        MAX_WATCHDOG_INTERVAL,
        next.collabWatchdogInterval
      )
    }
    if (typeof patch.collabRequireDualSignoff === 'boolean') {
      next.collabRequireDualSignoff = patch.collabRequireDualSignoff
    }
    if (patch.collabMaxSignoffRounds !== undefined) {
      next.collabMaxSignoffRounds = clampInt(
        patch.collabMaxSignoffRounds,
        MIN_SIGNOFF_ROUNDS,
        MAX_SIGNOFF_ROUNDS,
        next.collabMaxSignoffRounds
      )
    }
    if (patch.collabMaxDiscussRounds !== undefined) {
      next.collabMaxDiscussRounds = clampInt(
        patch.collabMaxDiscussRounds,
        MIN_DISCUSS_ROUNDS,
        MAX_DISCUSS_ROUNDS,
        next.collabMaxDiscussRounds
      )
    }
    if (typeof patch.agyPath === 'string') {
      next.agyPath = patch.agyPath.trim()
    }
    if (typeof patch.defaultModel === 'string') {
      next.defaultModel = patch.defaultModel.trim()
    }
    if (typeof patch.defaultEffort === 'string' && (patch.defaultEffort === '' || VALID_EFFORTS.includes(patch.defaultEffort))) {
      next.defaultEffort = patch.defaultEffort
    }
    if (typeof patch.defaultMode === 'string' && VALID_MODES.includes(patch.defaultMode)) {
      next.defaultMode = patch.defaultMode
    }
    if (typeof patch.autoApprove === 'boolean') {
      next.autoApprove = patch.autoApprove
    }
    if (typeof patch.sandbox === 'boolean') {
      next.sandbox = patch.sandbox
    }
    if (patch.defaultTimeoutSeconds !== undefined) {
      next.defaultTimeoutSeconds = clampInt(
        patch.defaultTimeoutSeconds,
        MIN_TIMEOUT_SECONDS,
        MAX_TIMEOUT_SECONDS,
        next.defaultTimeoutSeconds
      )
    }
    if (patch.maxConcurrent !== undefined) {
      next.maxConcurrent = clampInt(
        patch.maxConcurrent,
        MIN_CONCURRENT,
        MAX_CONCURRENT,
        next.maxConcurrent
      )
    }
    if (typeof patch.autoReuseConversation === 'boolean') {
      next.autoReuseConversation = patch.autoReuseConversation
    }
    if (Array.isArray(patch.routeAllAllowTools)) {
      next.routeAllAllowTools = sanitizeStringList(patch.routeAllAllowTools)
    }
    if (Array.isArray(patch.extraAddDirs)) {
      next.extraAddDirs = sanitizeStringList(patch.extraAddDirs)
    }

    next.updatedAt = new Date().toISOString()
    this.state = sanitizeState(next, this.defaults)
    this.#persist()
    return this.getState()
  }

  setSessionOverride(dshSessionId, mode) {
    if (!dshSessionId || typeof dshSessionId !== 'string') return this.getState()
    const nextOverrides = { ...this.state.sessionOverrides }
    if (mode === null || mode === '' || mode === 'inherit') {
      delete nextOverrides[dshSessionId]
    } else if (typeof mode === 'string' && ROUTING_MODES.includes(mode)) {
      nextOverrides[dshSessionId] = mode
      const keys = Object.keys(nextOverrides)
      if (keys.length > MAX_SESSION_ENTRIES) {
        for (const k of keys.slice(0, keys.length - MAX_SESSION_ENTRIES)) {
          delete nextOverrides[k]
        }
      }
    } else {
      return this.getState()
    }
    this.state = {
      ...this.state,
      sessionOverrides: nextOverrides,
      updatedAt: new Date().toISOString(),
    }
    this.#persist()
    return this.getState()
  }

  clearSessionOverrides() {
    this.state = {
      ...this.state,
      sessionOverrides: {},
      updatedAt: new Date().toISOString(),
    }
    this.#persist()
    return this.getState()
  }

  getSessionConversation(dshSessionId) {
    if (!dshSessionId || typeof dshSessionId !== 'string') return ''
    return this.state.sessionConversations[dshSessionId] || ''
  }

  setSessionConversation(dshSessionId, agyConversationId) {
    if (!dshSessionId || typeof dshSessionId !== 'string') return
    if (!agyConversationId || typeof agyConversationId !== 'string') return
    if (this.state.sessionConversations[dshSessionId] === agyConversationId) return
    const nextMap = { ...this.state.sessionConversations, [dshSessionId]: agyConversationId }
    const keys = Object.keys(nextMap)
    if (keys.length > MAX_SESSION_ENTRIES) {
      for (const k of keys.slice(0, keys.length - MAX_SESSION_ENTRIES)) {
        delete nextMap[k]
      }
    }
    this.state = {
      ...this.state,
      sessionConversations: nextMap,
      updatedAt: new Date().toISOString(),
    }
    this.#persist()
  }

  clearSessionConversations() {
    this.state = {
      ...this.state,
      sessionConversations: {},
      updatedAt: new Date().toISOString(),
    }
    this.#persist()
    return this.getState()
  }

  resetDefaults() {
    this.state = sanitizeState(
      {
        sessionConversations: this.state.sessionConversations,
        updatedAt: new Date().toISOString(),
      },
      this.defaults
    )
    this.#persist()
    return this.getState()
  }
}
