import { spawn, execFileSync } from 'node:child_process'
import { accessSync, constants, existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

const DEFAULT_TIMEOUT_SECONDS = 600
const MAX_TIMEOUT_SECONDS = 3600
const MIN_TIMEOUT_SECONDS = 10
const STDERR_TAIL_LIMIT = 4000
const MODELS_CACHE_TTL_MS = 60_000

export const VALID_EFFORTS = Object.freeze(['low', 'medium', 'high', 'xhigh', 'max'])
export const VALID_MODES = Object.freeze(['default', 'accept-edits', 'plan', 'auto'])

function isExecutableFile(filePath) {
  if (!filePath || typeof filePath !== 'string') return false
  try {
    accessSync(filePath, process.platform === 'win32' ? constants.F_OK : constants.X_OK)
    return existsSync(filePath)
  } catch {
    return false
  }
}

/**
 * Locate the unmodified local official `agy` binary.
 * Resolution order:
 *   1. Explicit config `agyPath`
 *   2. `AGY_PATH` environment variable
 *   3. `agy` on system PATH (`where.exe` / `which`)
 *   4. Standard local install locations on Windows / POSIX
 */
export function resolveAgyBinary(configuredPath) {
  const candidates = []
  if (configuredPath && typeof configuredPath === 'string' && configuredPath.trim()) {
    candidates.push(configuredPath.trim())
  }
  if (process.env.AGY_PATH && process.env.AGY_PATH.trim()) {
    candidates.push(process.env.AGY_PATH.trim())
  }

  for (const candidate of candidates) {
    if (isExecutableFile(candidate)) return resolve(candidate)
  }

  // Check PATH
  try {
    const locator = process.platform === 'win32' ? 'where.exe' : 'which'
    const out = execFileSync(locator, ['agy'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 3000,
    })
    for (const line of out.split(/\r?\n/)) {
      const trimmed = line.trim()
      if (trimmed && isExecutableFile(trimmed)) return trimmed
    }
  } catch {
    // Not on PATH; continue to known install paths
  }

  const home = homedir()
  const localAppData = process.env.LOCALAPPDATA || join(home, 'AppData', 'Local')
  const appData = process.env.APPDATA || join(home, 'AppData', 'Roaming')

  const fallbacks =
    process.platform === 'win32'
      ? [
          join(localAppData, 'antigravity-cli', 'agy.exe'),
          join(localAppData, 'Programs', 'antigravity-cli', 'agy.exe'),
          join(home, '.local', 'bin', 'agy.exe'),
          join(home, '.gemini', 'antigravity-cli', 'bin', 'agy.exe'),
          join(appData, 'npm', 'agy.cmd'),
        ]
      : [
          join(home, '.local', 'bin', 'agy'),
          '/usr/local/bin/agy',
          '/opt/homebrew/bin/agy',
          join(home, '.gemini', 'antigravity-cli', 'bin', 'agy'),
        ]

  for (const fallback of fallbacks) {
    if (isExecutableFile(fallback)) return fallback
  }

  return undefined
}

/**
 * Terminate a spawned child process and its descendants cleanly across platforms.
 */
export function killProcessTree(child) {
  if (!child || child.killed || child.exitCode !== null) return
  const pid = child.pid
  if (pid === undefined) return

  if (process.platform === 'win32') {
    try {
      const killer = spawn('taskkill', ['/PID', String(pid), '/T', '/F'], {
        stdio: 'ignore',
        windowsHide: true,
      })
      killer.unref?.()
    } catch {
      try {
        child.kill('SIGKILL')
      } catch {
        // Ignore already exited
      }
    }
    return
  }

  try {
    child.kill('SIGTERM')
  } catch {
    // Ignore
  }
}

/**
 * Simple FIFO concurrency semaphore to prevent runaway parallel `agy` processes.
 */
export class ConcurrencyLimiter {
  constructor(maxConcurrent = 3) {
    this.maxConcurrent = Math.max(1, Math.floor(Number(maxConcurrent) || 3))
    this.active = 0
    this.queue = []
  }

  setMaxConcurrent(nextMax) {
    const clamped = Math.max(1, Math.floor(Number(nextMax) || 3))
    this.maxConcurrent = clamped
    while (this.queue.length > 0 && this.active < this.maxConcurrent) {
      const next = this.queue.shift()
      if (next.signal && next.onAbort) {
        next.signal.removeEventListener('abort', next.onAbort)
      }
      if (next.signal?.aborted) {
        next.reject(createAbortError(next.signal.reason))
        continue
      }
      this.active += 1
      next.resolve(this.#releaseOnce())
    }
  }

  async acquire(signal) {
    if (signal?.aborted) {
      throw createAbortError(signal.reason)
    }
    if (this.active < this.maxConcurrent) {
      this.active += 1
      return this.#releaseOnce()
    }
    return new Promise((resolveAcquire, rejectAcquire) => {
      const entry = { resolve: resolveAcquire, reject: rejectAcquire, signal, onAbort: null }
      if (signal) {
        entry.onAbort = () => {
          const idx = this.queue.indexOf(entry)
          if (idx !== -1) this.queue.splice(idx, 1)
          rejectAcquire(createAbortError(signal.reason))
        }
        signal.addEventListener('abort', entry.onAbort, { once: true })
      }
      this.queue.push(entry)
    })
  }

  #releaseOnce() {
    let released = false
    return () => {
      if (released) return
      released = true
      this.active = Math.max(0, this.active - 1)
      while (this.queue.length > 0 && this.active < this.maxConcurrent) {
        const next = this.queue.shift()
        if (next.signal && next.onAbort) {
          next.signal.removeEventListener('abort', next.onAbort)
        }
        if (next.signal?.aborted) {
          next.reject(createAbortError(next.signal.reason))
          continue
        }
        this.active += 1
        next.resolve(this.#releaseOnce())
      }
    }
  }
}

function createAbortError(reason) {
  if (reason instanceof Error && reason.name === 'AbortError') return reason
  const err = new Error(typeof reason === 'string' && reason ? reason : 'Antigravity task was cancelled')
  err.name = 'AbortError'
  return err
}

function clampTimeoutSeconds(value, fallback = DEFAULT_TIMEOUT_SECONDS) {
  const num = Number(value)
  if (!Number.isFinite(num) || num <= 0) return fallback
  return Math.min(MAX_TIMEOUT_SECONDS, Math.max(MIN_TIMEOUT_SECONDS, Math.round(num)))
}

function tailText(str, maxChars = STDERR_TAIL_LIMIT) {
  if (!str) return ''
  const trimmed = str.trim()
  if (trimmed.length <= maxChars) return trimmed
  return '...\n' + trimmed.slice(trimmed.length - maxChars)
}

/**
 * Parse JSON output from `agy -p ... --output-format json`.
 * Tolerates occasional leading/trailing non-JSON diagnostic lines.
 */
export function parseAgyJsonOutput(stdout) {
  const trimmed = (stdout || '').trim()
  if (!trimmed) return null

  try {
    return JSON.parse(trimmed)
  } catch {
    // Fallback: scan lines from the end for a valid JSON object
    const lines = trimmed.split(/\r?\n/)
    for (let i = lines.length - 1; i >= 0; i--) {
      const line = lines[i].trim()
      if (!line.startsWith('{') || !line.endsWith('}')) continue
      try {
        return JSON.parse(line)
      } catch {
        // continue
      }
    }
    // Last fallback: slice between first '{' and last '}'
    const first = trimmed.indexOf('{')
    const last = trimmed.lastIndexOf('}')
    if (first !== -1 && last > first) {
      try {
        return JSON.parse(trimmed.slice(first, last + 1))
      } catch {
        return null
      }
    }
    return null
  }
}

/**
 * Build CLI arguments for an unmodified `agy -p` headless agent run.
 */
export function buildAgyPrintArgs(options) {
  const outputFormat = options.outputFormat === 'stream-json' ? 'stream-json' : 'json'
  const args = ['-p', options.prompt, '--output-format', outputFormat]

  if (options.model && options.model.trim()) {
    args.push('--model', options.model.trim())
  }
  if (options.effort && VALID_EFFORTS.includes(options.effort)) {
    args.push('--effort', options.effort)
  }

  const mode = options.mode && VALID_MODES.includes(options.mode) ? options.mode : 'default'
  if (mode !== 'default') {
    args.push('--mode', mode)
  }

  if (options.sandbox === true) {
    args.push('--sandbox')
  }

  // In headless `-p` print mode there is no interactive TTY to confirm tools; omitting
  // `--dangerously-skip-permissions` causes `agy` to soft-deny & cancel the entire cascade
  // even on read-only inspection commands in `--mode plan`. Keep `--mode plan` as the
  // read-only planning guard while honoring `autoApprove` in headless mode.
  if (options.autoApprove === true) {
    args.push('--dangerously-skip-permissions')
  }

  if (options.conversationId && options.conversationId.trim()) {
    args.push('--conversation', options.conversationId.trim())
  }

  if (Array.isArray(options.addDirs)) {
    for (const dir of options.addDirs) {
      if (typeof dir === 'string' && dir.trim()) {
        args.push('--add-dir', dir.trim())
      }
    }
  }

  if (options.jsonSchema !== undefined) {
    const schemaStr = typeof options.jsonSchema === 'string' ? options.jsonSchema : JSON.stringify(options.jsonSchema)
    args.push('--json-schema', schemaStr)
  }

  const timeoutSec = clampTimeoutSeconds(options.timeoutSeconds, DEFAULT_TIMEOUT_SECONDS)
  args.push('--print-timeout', `${timeoutSec}s`)

  return { args, timeoutSec }
}

/**
 * Parse tab-separated lines emitted by `agy models`.
 */
export function parseAgyModels(stdout) {
  const models = []
  for (const rawLine of (stdout || '').split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || /^Fetching\b/i.test(line)) continue
    const tabIdx = line.indexOf('\t')
    if (tabIdx !== -1) {
      const id = line.slice(0, tabIdx).trim()
      const name = line.slice(tabIdx + 1).trim()
      if (id) models.push({ id, name: name || id })
    } else {
      const parts = line.split(/\s{2,}/)
      const id = parts[0]?.trim()
      const name = parts.slice(1).join(' ').trim()
      if (id) models.push({ id, name: name || id })
    }
  }
  return models
}

/**
 * Parse tab-separated lines emitted by `agy usage`.
 */
export function parseAgyUsage(stdout) {
  const rows = []
  for (const rawLine of (stdout || '').split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line) continue
    const parts = line.split('\t').map((p) => p.trim())
    if (parts.length >= 3) {
      rows.push({
        group: parts[0],
        window: parts[1],
        remaining: parts[2],
        resetAt: parts[3] || null,
      })
    }
  }
  return rows
}

/**
 * Parse a single NDJSON line from `agy -p ... --output-format stream-json`.
 */
export function parseAgyStreamLine(line) {
  const trimmed = (line || '').trim()
  if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) return null
  try {
    const parsed = JSON.parse(trimmed)
    return parsed && typeof parsed === 'object' ? parsed : null
  } catch {
    return null
  }
}

/**
 * Execute a raw `agy` command and capture stdout/stderr with AbortSignal, timeout, and optional line streaming.
 */
export function execAgyCommand(binaryPath, args, options = {}) {
  const { cwd, signal, timeoutMs = 60_000, env, onStdoutLine } = options

  return new Promise((resolveExec, rejectExec) => {
    if (signal?.aborted) {
      rejectExec(createAbortError(signal.reason))
      return
    }

    let child
    try {
      child = spawn(binaryPath, args, {
        cwd: cwd || process.cwd(),
        env: env ? { ...process.env, ...env } : process.env,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      })
    } catch (err) {
      rejectExec(err)
      return
    }

    let stdout = ''
    let stderr = ''
    let lineBuffer = ''
    let settled = false
    let timedOut = false
    let aborted = false

    const flushLineBuffer = (flushRemainder) => {
      if (!onStdoutLine) return
      let nlIdx
      while ((nlIdx = lineBuffer.indexOf('\n')) !== -1) {
        const rawLine = lineBuffer.slice(0, nlIdx).replace(/\r$/, '')
        lineBuffer = lineBuffer.slice(nlIdx + 1)
        if (rawLine) {
          try {
            onStdoutLine(rawLine)
          } catch {
            // Do not break subprocess capture if listener throws
          }
        }
      }
      if (flushRemainder && lineBuffer.trim()) {
        const rem = lineBuffer.replace(/\r$/, '')
        lineBuffer = ''
        try {
          onStdoutLine(rem)
        } catch {
          // Ignore
        }
      }
    }

    const cleanup = () => {
      if (timer) clearTimeout(timer)
      if (signal) signal.removeEventListener('abort', onAbort)
    }

    const onAbort = () => {
      aborted = true
      killProcessTree(child)
    }

    if (signal) {
      signal.addEventListener('abort', onAbort, { once: true })
    }

    const timer =
      timeoutMs > 0
        ? setTimeout(() => {
            timedOut = true
            killProcessTree(child)
          }, timeoutMs)
        : null

    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', (chunk) => {
      stdout += chunk
      if (onStdoutLine) {
        lineBuffer += chunk
        flushLineBuffer(false)
      }
    })
    child.stderr.on('data', (chunk) => {
      stderr += chunk
    })

    child.on('error', (err) => {
      if (settled) return
      settled = true
      cleanup()
      rejectExec(err)
    })

    child.on('close', (code, exitSignal) => {
      if (settled) return
      settled = true
      flushLineBuffer(true)
      cleanup()
      resolveExec({
        exitCode: code,
        exitSignal,
        stdout,
        stderr,
        timedOut,
        aborted,
      })
    })
  })
}

/**
 * High-level runner managing local unmodified `agy` invocations, caching, and concurrency.
 */
export class AgyRunner {
  constructor(config = {}) {
    this.config = { ...config }
    this.limiter = new ConcurrencyLimiter(config.maxConcurrent ?? 3)
    this.modelsCache = null
  }

  updateConfig(patch = {}) {
    const prevPath = this.config.agyPath
    Object.assign(this.config, patch)
    if (patch.maxConcurrent !== undefined) {
      this.limiter.setMaxConcurrent(patch.maxConcurrent)
    }
    if (patch.agyPath !== undefined && patch.agyPath !== prevPath) {
      this.modelsCache = null
    }
  }

  getBinaryPath() {
    return resolveAgyBinary(this.config.agyPath)
  }

  requireBinaryPath() {
    const bin = this.getBinaryPath()
    if (!bin) {
      throw new Error(
        'Antigravity CLI (`agy`) was not found. Install the official Antigravity CLI, sign in with `agy`, or set `agyPath` / `AGY_PATH`.'
      )
    }
    return bin
  }

  async getVersion(signal) {
    const bin = this.requireBinaryPath()
    const res = await execAgyCommand(bin, ['--version'], { signal, timeoutMs: 10_000 })
    const raw = (res.stdout || res.stderr || '').trim()
    return raw.split(/\r?\n/)[0]?.trim() || 'unknown'
  }

  async listModels({ refresh = false, signal } = {}) {
    if (!refresh && this.modelsCache && Date.now() - this.modelsCache.fetchedAt < MODELS_CACHE_TTL_MS) {
      return this.modelsCache.models
    }
    const bin = this.requireBinaryPath()
    const res = await execAgyCommand(bin, ['models'], { signal, timeoutMs: 30_000 })
    if (res.aborted) throw createAbortError(signal?.reason)
    if (res.timedOut) throw new Error('Timed out while running `agy models`.')
    const models = parseAgyModels(res.stdout)
    if (models.length === 0 && res.exitCode !== 0) {
      throw new Error(`agy models failed (exit ${res.exitCode}): ${tailText(res.stderr || res.stdout)}`)
    }
    this.modelsCache = { fetchedAt: Date.now(), models }
    return models
  }

  async getUsage({ signal } = {}) {
    const bin = this.requireBinaryPath()
    const res = await execAgyCommand(bin, ['usage'], { signal, timeoutMs: 30_000 })
    if (res.aborted) throw createAbortError(signal?.reason)
    if (res.timedOut) throw new Error('Timed out while running `agy usage`.')
    const rows = parseAgyUsage(res.stdout)
    if (rows.length === 0 && res.exitCode !== 0) {
      throw new Error(`agy usage failed (exit ${res.exitCode}): ${tailText(res.stderr || res.stdout)}`)
    }
    return { rows, raw: (res.stdout || '').trim() }
  }

  /**
   * Run a complete, self-contained task in the unmodified official Antigravity CLI (`agy -p`).
   * Uses `--output-format stream-json` when `onEvent` is provided so callers can observe
   * real-time progress (tool calls, thinking, streaming response deltas).
   */
  async runTask(options) {
    const bin = this.requireBinaryPath()
    const release = await this.limiter.acquire(options.signal)
    const startedAt = Date.now()
    try {
      options.onStart?.()
      const effectiveMode = options.mode ?? this.config.defaultMode ?? 'accept-edits'
      const effectiveModel = options.model ?? (this.config.defaultModel || undefined)
      const effectiveSandbox = options.sandbox ?? this.config.sandbox ?? false
      const effectiveAutoApprove = options.autoApprove ?? this.config.autoApprove ?? true
      const effectiveTimeoutSec = clampTimeoutSeconds(
        options.timeoutSeconds,
        this.config.defaultTimeoutSeconds ?? DEFAULT_TIMEOUT_SECONDS
      )
      const useStreamJson = typeof options.onEvent === 'function' || options.outputFormat === 'stream-json'

      const { args, timeoutSec } = buildAgyPrintArgs({
        prompt: options.prompt,
        model: effectiveModel,
        effort: options.effort,
        mode: effectiveMode,
        sandbox: effectiveSandbox,
        autoApprove: effectiveAutoApprove,
        conversationId: options.conversationId,
        addDirs: options.addDirs,
        jsonSchema: options.jsonSchema,
        timeoutSeconds: effectiveTimeoutSec,
        outputFormat: useStreamJson ? 'stream-json' : 'json',
      })

      let streamResult = null
      let streamConversationId = ''
      let streamModel = ''
      let streamTextAccum = ''

      // Give Node a small grace window beyond `--print-timeout` so `agy` can flush its final JSON cleanly.
      const res = await execAgyCommand(bin, args, {
        cwd: options.cwd,
        signal: options.signal,
        timeoutMs: (timeoutSec + 15) * 1000,
        onStdoutLine: useStreamJson
          ? (line) => {
              const evt = parseAgyStreamLine(line)
              if (!evt) return
              if (evt.conversation_id) streamConversationId = String(evt.conversation_id)
              if (evt.event === 'init' && evt.init?.model) streamModel = String(evt.init.model)
              if (evt.event === 'step_update' && evt.step_update?.step_type === 'agent_response') {
                if (typeof evt.step_update.text_delta === 'string') {
                  streamTextAccum += evt.step_update.text_delta
                }
              }
              if (evt.event === 'result' && evt.result && typeof evt.result === 'object') {
                streamResult = evt.result
              }
              options.onEvent?.(evt)
            }
          : undefined,
      })

      const elapsedSec = Math.round(((Date.now() - startedAt) / 1000) * 100) / 100
      const parsed = streamResult || parseAgyJsonOutput(res.stdout)
      const stderrTail = tailText(res.stderr)
      const resolvedModel = effectiveModel || streamModel || 'default'

      if (res.aborted) {
        return {
          status: 'ABORTED',
          conversation_id: parsed?.conversation_id || streamConversationId || options.conversationId || '',
          model: resolvedModel,
          cwd: options.cwd || process.cwd(),
          response: parsed?.response || streamTextAccum || '',
          duration_seconds: parsed?.duration_seconds ?? elapsedSec,
          num_turns: parsed?.num_turns ?? 0,
          usage: normalizeUsage(parsed?.usage),
          exit_code: res.exitCode ?? -1,
          stderr_tail: stderrTail || 'Task was cancelled by caller.',
        }
      }

      if (res.timedOut) {
        return {
          status: 'TIMEOUT',
          conversation_id: parsed?.conversation_id || streamConversationId || options.conversationId || '',
          model: resolvedModel,
          cwd: options.cwd || process.cwd(),
          response: parsed?.response || streamTextAccum || '',
          duration_seconds: parsed?.duration_seconds ?? elapsedSec,
          num_turns: parsed?.num_turns ?? 0,
          usage: normalizeUsage(parsed?.usage),
          exit_code: res.exitCode ?? -1,
          stderr_tail: stderrTail || `Antigravity CLI timed out after ${timeoutSec}s.`,
        }
      }

      if (parsed && typeof parsed === 'object') {
        const rawStatus = String(parsed.status || (res.exitCode === 0 ? 'SUCCESS' : 'ERROR')).toUpperCase()
        const responseText =
          typeof parsed.response === 'string'
            ? parsed.response
            : parsed.response !== undefined
              ? JSON.stringify(parsed.response)
              : streamTextAccum
        const reportedDuration =
          typeof parsed.duration_seconds === 'number' && Number.isFinite(parsed.duration_seconds)
            ? Math.round(parsed.duration_seconds * 100) / 100
            : null
        // On resumed conversations (`--conversation`), agy may report cumulative conversation lifetime
        // duration rather than this single turn's elapsed time; prefer wall-clock elapsedSec when inflated.
        const turnDuration =
          reportedDuration !== null && reportedDuration <= elapsedSec + 2 ? reportedDuration : elapsedSec
        return {
          status: rawStatus,
          conversation_id: String(parsed.conversation_id || streamConversationId || options.conversationId || ''),
          model: resolvedModel,
          cwd: options.cwd || process.cwd(),
          response: responseText,
          duration_seconds: turnDuration,
          num_turns: typeof parsed.num_turns === 'number' ? parsed.num_turns : 0,
          usage: normalizeUsage(parsed.usage),
          exit_code: res.exitCode ?? 0,
          stderr_tail: stderrTail,
        }
      }

      const fallbackText = streamTextAccum || (res.stdout || '').trim()
      return {
        status: res.exitCode === 0 ? 'SUCCESS' : 'ERROR',
        conversation_id: streamConversationId || options.conversationId || '',
        model: resolvedModel,
        cwd: options.cwd || process.cwd(),
        response: fallbackText,
        duration_seconds: elapsedSec,
        num_turns: 0,
        usage: normalizeUsage(null),
        exit_code: res.exitCode ?? -1,
        stderr_tail: stderrTail,
      }
    } finally {
      release()
    }
  }
}

function normalizeUsage(usage) {
  if (!usage || typeof usage !== 'object') {
    return {
      input_tokens: 0,
      output_tokens: 0,
      thinking_tokens: 0,
      cache_read_tokens: 0,
      total_tokens: 0,
    }
  }
  return {
    input_tokens: Number(usage.input_tokens) || 0,
    output_tokens: Number(usage.output_tokens) || 0,
    thinking_tokens: Number(usage.thinking_tokens) || 0,
    cache_read_tokens: Number(usage.cache_read_tokens) || 0,
    total_tokens: Number(usage.total_tokens) || 0,
  }
}
