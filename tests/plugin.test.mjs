import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { pathToFileURL } from 'node:url'
import vm from 'node:vm'
import {
  ConcurrencyLimiter,
  buildAgyPrintArgs,
  parseAgyJsonOutput,
  parseAgyModels,
  parseAgyStreamLine,
  parseAgyUsage,
  resolveAgyBinary,
} from '../src/agy-runner.js'
import {
  CollabCoordinator,
  createCollabNoticeMessage,
  isCasualGreetingPrompt,
  isRiskyToolAction,
  parseDiscussVerdict,
  parseSignoffVerdict,
  parseWatchdogVerdict,
} from '../src/collab-coordinator.js'
import { RunTracker, summarizeToolCall } from '../src/run-tracker.js'
import { RoutingStateStore } from '../src/state-store.js'
import { apply, inject, name } from '../src/index.js'

const DSHSD_RESOURCES_ROOT =
  process.env.DSHSD_ROOT ||
  join(process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local'), 'Programs', 'DSHSD', 'resources', 'dsh')
const DSH_TOOLS_PATH = join(DSHSD_RESOURCES_ROOT, 'node_modules', '@deepseek-ai', 'dsh-tools', 'lib', 'index.js')
const DSH_VALUES_PATH = join(DSHSD_RESOURCES_ROOT, 'node_modules', '@deepseek-ai', 'dsh-util-values', 'lib', 'index.js')

function createMockCtx() {
  const registeredTools = new Map()
  const registeredProviders = new Map()
  const registeredContexts = []
  const registeredSections = []
  const registeredCommands = new Map()
  const registeredRoutes = new Map()
  const preExecuteHandlers = []
  const postExecuteHandlers = []
  const turnStoppingHandlers = []
  const sessionEventHandlers = []
  const sessionDisposedHandlers = []

  const tools = {
    register(def) {
      registeredTools.set(def.name, def)
      return () => registeredTools.delete(def.name)
    },
    get(toolName) {
      return registeredTools.get(toolName)
    },
  }

  const subagents = {
    registerProvider(provider) {
      registeredProviders.set(provider.name, provider)
      return () => registeredProviders.delete(provider.name)
    },
    getProvider(providerName) {
      return registeredProviders.get(providerName)
    },
    async startActivation(spec) {
      const provider = registeredProviders.get(spec.provider)
      const run = await provider.start({
        prompt: spec.prompt,
        cwd: spec.cwd,
        parent: spec.parent,
        label: spec.label,
        signal: spec.signal,
      })
      return { name: 'agent-bg-1', childId: run.id, result: run.result, dispose: run.dispose }
    },
  }

  const systemPrompt = {
    getSectionOrder() {
      return 600
    },
    getContextOrder() {
      return 600
    },
    context(entry) {
      registeredContexts.push(entry)
      return () => {}
    },
    section(entry) {
      registeredSections.push(entry)
      return () => {}
    },
  }

  const commands = {
    register(cmd) {
      registeredCommands.set(cmd.name, cmd)
      return () => registeredCommands.delete(cmd.name)
    },
  }

  const webServer = {
    register(route) {
      registeredRoutes.set(route.path, route)
      return () => registeredRoutes.delete(route.path)
    },
  }

  const workingDirectory = {
    async ensure() {
      return process.cwd()
    },
    get() {
      return process.cwd()
    },
  }

  const services = { tools, subagents, systemPrompt, commands, webServer, workingDirectory }
  const ctx = {
    tools,
    subagents,
    systemPrompt,
    commands,
    webServer,
    workingDirectory,
    logger: { info() {}, warn() {}, error() {} },
    get(key) {
      return services[key]
    },
    effect(fn) {
      return fn()
    },
    on(event, handler) {
      if (event === 'tools/pre-execute') preExecuteHandlers.push(handler)
      if (event === 'tools/post-execute') postExecuteHandlers.push(handler)
      if (event === 'agent/turn-stopping') turnStoppingHandlers.push(handler)
      if (event === 'session/event') sessionEventHandlers.push(handler)
      if (event === 'session/disposed') sessionDisposedHandlers.push(handler)
      return () => {}
    },
  }

  return {
    ctx,
    registeredTools,
    registeredProviders,
    registeredContexts,
    registeredSections,
    registeredCommands,
    registeredRoutes,
    preExecuteHandlers,
    postExecuteHandlers,
    turnStoppingHandlers,
    sessionEventHandlers,
    sessionDisposedHandlers,
  }
}

async function invokeRoute(route, { method = 'GET', url, body } = {}) {
  const req = Readable.from(body !== undefined ? [Buffer.from(JSON.stringify(body), 'utf8')] : [])
  req.method = method
  req.url = url || route.path

  let statusCode = 200
  let headers = {}
  let responseBody = ''
  const res = {
    writableEnded: false,
    writeHead(code, h) {
      statusCode = code
      headers = h || {}
    },
    end(chunk) {
      if (chunk) responseBody += String(chunk)
      this.writableEnded = true
    },
  }

  await new Promise((resolveDone, rejectDone) => {
    const origEnd = res.end.bind(res)
    res.end = (chunk) => {
      origEnd(chunk)
      resolveDone()
    }
    try {
      route.handler(req, res)
    } catch (err) {
      rejectDone(err)
    }
  })

  return { statusCode, headers, json: responseBody ? JSON.parse(responseBody) : null }
}

test('unit: buildAgyPrintArgs handles modes, safety in plan mode, and options', () => {
  const { args: planArgs } = buildAgyPrintArgs({
    prompt: 'Analyze repo',
    mode: 'plan',
    autoApprove: true,
    model: 'gemini-4-neon-high',
    effort: 'high',
    conversationId: 'conv-123',
    addDirs: ['D:/extra'],
    timeoutSeconds: 120,
  })
  assert.ok(planArgs.includes('--dangerously-skip-permissions'), 'headless plan mode needs autoApprove to avoid soft-deny crash on read-only commands')
  assert.equal(planArgs[planArgs.indexOf('--mode') + 1], 'plan')

  const { args: manualPlanArgs } = buildAgyPrintArgs({
    prompt: 'Analyze repo',
    mode: 'plan',
    autoApprove: false,
  })
  assert.ok(!manualPlanArgs.includes('--dangerously-skip-permissions'), 'autoApprove:false must omit --dangerously-skip-permissions')
  assert.equal(planArgs[planArgs.indexOf('--model') + 1], 'gemini-4-neon-high')
  assert.equal(planArgs[planArgs.indexOf('--effort') + 1], 'high')
  assert.equal(planArgs[planArgs.indexOf('--conversation') + 1], 'conv-123')
  assert.equal(planArgs[planArgs.indexOf('--print-timeout') + 1], '120s')

  const { args: editArgs } = buildAgyPrintArgs({
    prompt: 'Edit file',
    mode: 'accept-edits',
    autoApprove: true,
    outputFormat: 'stream-json',
  })
  assert.ok(editArgs.includes('--dangerously-skip-permissions'))
  assert.equal(editArgs[editArgs.indexOf('--mode') + 1], 'accept-edits')
  assert.equal(editArgs[editArgs.indexOf('--output-format') + 1], 'stream-json')
})

test('unit: RunTracker tracks stream-json lifecycle, tool summaries, and cancellation', () => {
  const tracker = new RunTracker()
  const received = []
  const unsub = tracker.subscribe((snap) => received.push(snap))

  const { runId, controller } = tracker.createRun({
    callId: 'call-1',
    sessionId: 'sess-1',
    description: 'Inspect repo',
    prompt: 'Check package.json',
    model: 'gemini-4-neon-high',
    mode: 'plan',
  })
  assert.equal(tracker.getRun(runId).status, 'queued')

  tracker.markRunning(runId)
  assert.equal(tracker.getRun(runId).status, 'running')

  tracker.handleStreamEvent(runId, parseAgyStreamLine('{"event":"init","conversation_id":"conv-9","init":{"model":"gemini-4-neon-high"}}'))
  tracker.handleStreamEvent(runId, {
    event: 'step_update',
    step_update: {
      step_index: 2,
      state: 'ACTIVE',
      step_type: 'tool',
      tool_name: 'read_file',
      tool_info: { name: 'read_file', parameters: { Path: 'D:/repo/package.json', StartLine: 1, EndLine: 50 } },
    },
  })
  let snap = tracker.getRun(runId)
  assert.equal(snap.conversationId, 'conv-9')
  assert.equal(snap.steps.length, 1)
  assert.match(snap.steps[0].summary, /read_file: package\.json \(L1-L50\)/)
  assert.match(snap.currentStep, /正在执行 read_file/)

  tracker.handleStreamEvent(runId, {
    event: 'step_update',
    step_update: {
      step_index: 2,
      state: 'DONE',
      step_type: 'tool',
      tool_name: 'read_file',
      duration_seconds: 0.42,
      tool_info: { name: 'read_file', parameters: { Path: 'D:/repo/package.json', StartLine: 1, EndLine: 50 } },
    },
  })
  tracker.handleStreamEvent(runId, {
    event: 'step_update',
    step_update: { step_index: 3, state: 'DONE', step_type: 'agent_response', text_delta: 'Hello world' },
  })
  snap = tracker.getRun(runId)
  assert.equal(snap.steps[0].state, 'DONE')
  assert.equal(snap.steps[0].durationSeconds, 0.42)
  assert.equal(snap.responsePreview, 'Hello world')

  assert.equal(tracker.cancelRun(runId), true)
  assert.equal(controller.signal.aborted, true)

  tracker.finishRun(runId, { status: 'ABORTED', duration_seconds: 6886.07, stderr_tail: 'cancelled' })
  assert.equal(tracker.getRun(runId).status, 'aborted')
  assert.ok(tracker.getRun(runId).durationSeconds < 10, 'inflated cumulative duration_seconds must be clamped to turn wall time')
  assert.equal(tracker.listRuns({ callId: 'call-1' }).length, 1)
  assert.match(summarizeToolCall('run_command', { CommandLine: 'node --test' }), /run_command: node --test/)
  assert.ok(received.length >= 4)
  unsub()
})

test('unit: parsers and ConcurrencyLimiter dynamic maxConcurrent', async () => {
  const parsed = parseAgyJsonOutput('warning: notice\n{"conversation_id":"abc","status":"SUCCESS","response":"done"}\n')
  assert.equal(parsed.conversation_id, 'abc')

  const models = parseAgyModels('Fetching...\ngemini-4-neon-high\tGemini 4 Neon (High)\n')
  assert.deepEqual(models, [{ id: 'gemini-4-neon-high', name: 'Gemini 4 Neon (High)' }])

  const usage = parseAgyUsage('Gemini Models\tWeekly Limit Remaining\t98%\t2026-12-14T08:35:06Z\n')
  assert.equal(usage[0].remaining, '98%')

  const limiter = new ConcurrencyLimiter(1)
  const release1 = await limiter.acquire()
  let acquired2 = false
  const p2 = limiter.acquire().then((rel) => {
    acquired2 = true
    return rel
  })
  limiter.setMaxConcurrent(2)
  const release2 = await p2
  assert.equal(acquired2, true)
  release1()
  release2()
  assert.equal(limiter.active, 0)
})

test('unit: RoutingStateStore supports 3 tiers, legacy migration, applyToAllSessions, and per-session overrides', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-agy-state-'))
  const file = join(dir, 'state.json')
  try {
    // Legacy state migration: routeAllToAntigravity: true -> routingMode: 'work'
    writeFileSync(file, JSON.stringify({ routeAllToAntigravity: true }), 'utf8')
    const migrated = new RoutingStateStore({}, file)
    assert.equal(migrated.getState().routingMode, 'work')
    assert.equal(migrated.getState().applyToAllSessions, true)
    assert.equal(migrated.resolveEffectiveRoutingMode('im-auto-session-1'), 'work')

    // Switch to full + all sessions
    migrated.update({
      routingMode: 'full',
      applyToAllSessions: true,
      preserveResponseVerbatim: true,
      defaultModel: 'gemini-4-neon-high',
      defaultEffort: 'high',
      defaultMode: 'plan',
      maxConcurrent: 5,
      defaultTimeoutSeconds: 900,
      routeAllAllowTools: ['wa_group_admin'],
      extraAddDirs: ['D:/extra'],
    })
    // Override one desktop session to off while IM Bot session inherits full
    migrated.setSessionOverride('desktop-sess', 'off')
    migrated.setSessionConversation('im-auto-session-1', 'agy-conv-1')

    const reloaded = new RoutingStateStore({}, file)
    assert.equal(reloaded.resolveEffectiveRoutingMode('im-auto-session-1'), 'full')
    assert.equal(reloaded.resolveEffectiveRoutingMode('brand-new-im-session'), 'full')
    assert.equal(reloaded.resolveEffectiveRoutingMode('desktop-sess'), 'off')
    assert.deepEqual(reloaded.getState().routeAllAllowTools, ['wa_group_admin'])
    assert.deepEqual(reloaded.getState().extraAddDirs, ['D:/extra'])
    assert.equal(reloaded.getState().maxConcurrent, 5)

    // Turn applyToAllSessions OFF -> brand-new sessions default to off, overrides still honored
    reloaded.update({ applyToAllSessions: false })
    reloaded.setSessionOverride('explicit-sess', 'full')
    assert.equal(reloaded.resolveEffectiveRoutingMode('brand-new-im-session'), 'off')
    assert.equal(reloaded.resolveEffectiveRoutingMode('explicit-sess'), 'full')

    reloaded.clearSessionOverrides()
    assert.equal(reloaded.getState().sessionOverrideCount, 0)
    reloaded.resetDefaults()
    assert.equal(reloaded.getState().routingMode, 'off')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('contract: 3-tier routing gate, per-session context prompt, slash commands, HTTP API, and DSH schemas', async () => {
  assert.equal(name, 'dsh-antigravity')
  assert.deepEqual(inject, ['tools'])

  const dir = mkdtempSync(join(tmpdir(), 'dsh-agy-contract-'))
  const stateFile = join(dir, 'state.json')
  try {
    const {
      ctx,
      registeredTools,
      registeredProviders,
      registeredContexts,
      registeredCommands,
      registeredRoutes,
      preExecuteHandlers,
    } = createMockCtx()
    apply(ctx, { enabled: true, stateFile })

    assert.ok(registeredTools.has('antigravity_agent'))
    assert.ok(registeredProviders.has('antigravity'))
    assert.equal(registeredContexts.length, 1)
    assert.equal(registeredContexts[0].interpolate, false)
    assert.ok(registeredCommands.has('agy-mode-off'))
    assert.ok(registeredCommands.has('agy-mode-collab'))
    assert.ok(registeredCommands.has('agy-mode-work'))
    assert.ok(registeredCommands.has('agy-mode-full'))
    assert.ok(registeredRoutes.has('/dsh-antigravity/state'))
    assert.ok(registeredRoutes.has('/dsh-antigravity/session-override'))
    assert.ok(registeredRoutes.has('/dsh-antigravity/session-overrides/clear'))
    assert.ok(registeredRoutes.has('/dsh-antigravity/reset'))
    assert.ok(registeredRoutes.has('/dsh-antigravity/runs'))
    assert.ok(registeredRoutes.has('/dsh-antigravity/runs/cancel'))
    assert.ok(registeredRoutes.has('/dsh-antigravity/runs/stream'))
    assert.ok(registeredCommands.has('agy-runs'))

    const preExec = preExecuteHandlers[0]
    const ctxPrompt = registeredContexts[0]
    const imAutoAgent = { id: 'a-im', session: { id: 'im-bot-auto-1', header: { origin: 'user', delegationDepth: 0 } } }
    const desktopAgent = { id: 'a-desk', session: { id: 'desktop-1', header: { origin: 'user', delegationDepth: 0 } } }
    const childAgent = { id: 'a-child', session: { id: 'child-1', header: { origin: 'subagent', delegationDepth: 1 } } }
    const pass = () => ({ kind: 'allow' })

    // Default `off`
    assert.deepEqual(await preExec({ name: 'pwsh', agent: imAutoAgent }, pass), { kind: 'allow' })
    assert.match(ctxPrompt.text({ agent: imAutoAgent }), /Google Antigravity Subagent/)

    // Enable `full` globally with applyToAllSessions=true via HTTP API + custom allow tool
    const postRes = await invokeRoute(registeredRoutes.get('/dsh-antigravity/state'), {
      method: 'POST',
      body: {
        routingMode: 'full',
        applyToAllSessions: true,
        preserveResponseVerbatim: true,
        routeAllAllowTools: ['wa_group_admin'],
      },
    })
    assert.equal(postRes.statusCode, 200)
    assert.equal(postRes.json.state.routingMode, 'full')

    // IM Bot auto-created session automatically gets `full` routing!
    const deniedIm = await preExec({ name: 'pwsh', agent: imAutoAgent }, pass)
    assert.equal(deniedIm.kind, 'deny')
    assert.match(deniedIm.reason, /完全路由/)
    assert.deepEqual(await preExec({ name: 'wa_group_admin', agent: imAutoAgent }, pass), { kind: 'allow' })
    assert.deepEqual(await preExec({ name: 'antigravity_agent', agent: imAutoAgent }, pass), { kind: 'allow' })

    const fullPrompt = ctxPrompt.text({ agent: imAutoAgent })
    assert.match(fullPrompt, /完全路由模式（已开启）/)
    assert.match(fullPrompt, /原样保留 Antigravity \/ Gemini 回复风格/)

    // Subagents are never blocked and get empty prompt
    assert.deepEqual(await preExec({ name: 'pwsh', agent: childAgent }, pass), { kind: 'allow' })
    assert.equal(ctxPrompt.text({ agent: childAgent }), '')

    // Override only desktop-1 to `off` via HTTP API; IM Bot stays `full`
    const ovRes = await invokeRoute(registeredRoutes.get('/dsh-antigravity/session-override'), {
      method: 'POST',
      body: { sessionId: 'desktop-1', mode: 'off' },
    })
    assert.equal(ovRes.statusCode, 200)
    assert.deepEqual(await preExec({ name: 'pwsh', agent: desktopAgent }, pass), { kind: 'allow' })
    assert.equal((await preExec({ name: 'pwsh', agent: imAutoAgent }, pass)).kind, 'deny')

    // Slash command `/agy-route` inside desktop-1 ONLY affects desktop-1, cycling off -> collab -> work -> full -> off!
    const deskInv = { agent: desktopAgent }
    registeredCommands.get('agy-mode-off').handler(deskInv)
    assert.equal((await preExec({ name: 'pwsh', agent: desktopAgent }, pass)).kind, 'allow')
    assert.equal((await preExec({ name: 'pwsh', agent: imAutoAgent }, pass)).kind, 'deny')

    // Step 1: off -> collab (mandatory startup gate blocks local tools BEFORE antigravity_agent starts!)
    assert.equal(registeredCommands.get('agy-route').handler(deskInv).text.includes('协作模式'), true)
    const collabPreStart = await preExec({ name: 'pwsh', agent: desktopAgent }, pass)
    assert.equal(collabPreStart.kind, 'deny')
    assert.match(collabPreStart.reason, /开局启动门禁/)
    assert.deepEqual(await preExec({ name: 'antigravity_agent', agent: desktopAgent }, pass), { kind: 'allow' })
    assert.match(ctxPrompt.text({ agent: desktopAgent }), /强监督协作模式（collab · 已开启）/)

    // Switch collabStyle via HTTP API and verify prompt reflects agy-architect strategy
    await invokeRoute(registeredRoutes.get('/dsh-antigravity/state'), {
      method: 'POST',
      body: { collabStyle: 'agy-architect' },
    })
    assert.match(ctxPrompt.text({ agent: desktopAgent }), /Antigravity 架构监督/)

    // Step 2 & 3 & 4: collab -> work -> full -> off
    assert.equal(registeredCommands.get('agy-route').handler(deskInv).text.includes('工作路由'), true)
    assert.equal((await preExec({ name: 'pwsh', agent: desktopAgent }, pass)).kind, 'deny')
    assert.equal(registeredCommands.get('agy-route').handler(deskInv).text.includes('完全路由'), true)
    assert.equal(registeredCommands.get('agy-route').handler(deskInv).text.includes('无路由'), true)
    // imAutoAgent remained untouched (`full`) throughout
    assert.match(ctxPrompt.text({ agent: imAutoAgent }), /完全路由模式（已开启）/)

    // Reset desktop-1 back to inherit global (`full`)
    assert.equal(registeredCommands.get('agy-mode-inherit').handler(deskInv).text.includes('跟随全局'), true)
    assert.equal((await preExec({ name: 'pwsh', agent: desktopAgent }, pass)).kind, 'deny')

    // Validate all tool schemas & lossless presentationMeta against real DSHSD packages
    if (existsSync(DSH_TOOLS_PATH)) {
      const dshTools = await import(pathToFileURL(DSH_TOOLS_PATH).href)
      for (const [toolName, def] of registeredTools) {
        assert.doesNotThrow(() => dshTools.assertObjectJsonSchema(def.parameters), `${toolName} parameters invalid`)
        assert.doesNotThrow(() => dshTools.assertSupportedJsonSchema(def.output.schema), `${toolName} output schema invalid`)
      }
    }
    if (existsSync(DSH_VALUES_PATH)) {
      const dshValues = await import(pathToFileURL(DSH_VALUES_PATH).href)
      const agentDef = registeredTools.get('antigravity_agent')
      const cases = [
        [{ prompt: 'x' }, { status: 'ERROR', run_id: 'r-1', subagent_name: '', model: 'default', conversation_id: '', duration_seconds: 1.2 }],
        [{ prompt: 'x', description: 'test' }, { status: 'SUCCESS', run_id: 'r-2', subagent_name: '', model: 'gemini-4-neon-high', conversation_id: 'c-1', duration_seconds: 2.5 }],
        [{ prompt: 'x', description: 'bg' }, { status: 'STARTED_BACKGROUND', run_id: 'r-3', subagent_name: 'agent-1', model: 'gemini-4-neon-high', conversation_id: '', duration_seconds: 0 }],
        [{ prompt: 'x', description: '' }, { status: 'TIMEOUT', run_id: '', subagent_name: '', model: 'default', conversation_id: '', duration_seconds: Number.NaN }],
      ]
      for (const [args, value] of cases) {
        const meta = agentDef.output.presentationMeta(args, value)
        assert.notEqual(
          dshValues.snapshotJsonValue(meta),
          undefined,
          `presentationMeta must be strictly lossless JSON, got: ${JSON.stringify(meta)}`
        )
      }
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('client.js: loads cleanly, registers dedicated Settings page and composer quick menu, and renders without error', () => {
  const code = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  let loadedDef = null
  let injectedCss = ''
  const sandbox = {
    document: {
      createElement() {
        return {
          setAttribute() {},
          set textContent(v) {
            injectedCss = String(v || '')
          },
          remove() {},
        }
      },
      head: {
        appendChild() {},
      },
    },
    window: {
      __ModuleLoader__: {
        load(def) {
          loadedDef = def
        },
      },
      location: { origin: 'http://127.0.0.1:3080' },
      addEventListener() {},
      removeEventListener() {},
      dispatchEvent() {},
    },
    CustomEvent: class CustomEvent {
      constructor(type, init) {
        this.type = type
        this.detail = init?.detail
      }
    },
    URL,
  }

  vm.runInNewContext(code, sandbox, { filename: 'client.js' })
  assert.ok(loadedDef)
  assert.equal(loadedDef.id, 'dsh-antigravity')

  const mockReact = {
    Fragment: Symbol('Fragment'),
    createElement(type, props, ...children) {
      return { type, props, children }
    },
    useState(init) {
      return [typeof init === 'function' ? init() : init, () => {}]
    },
    useEffect() {},
    useCallback(fn) {
      return fn
    },
    useRef(init) {
      return { current: init }
    },
  }
  const mod = loadedDef.factory((id) => {
    if (id === 'react') return mockReact
    throw new Error(`unexpected require: ${id}`)
  })
  assert.equal(mod.name, 'dsh-antigravity')
  assert.deepEqual([...mod.inject], ['slots', 'locale'])

  const registeredSlots = []
  const registeredLocales = []
  const mockClientCtx = {
    effect(fn) {
      return fn()
    },
    locale: {
      register(ns, dicts) {
        registeredLocales.push({ ns, dicts })
      },
      bind() {
        return (k) => k
      },
    },
    slots: {
      inject(_name, fn) {
        return fn()
      },
      register(meta, component) {
        registeredSlots.push({ meta, component })
      },
    },
  }

  mod.apply(mockClientCtx)
  assert.equal(registeredLocales.length, 1)
  assert.ok(registeredLocales[0].dicts.zh.modeCollab)
  assert.ok(registeredLocales[0].dicts.zh.modeFull)
  assert.ok(registeredLocales[0].dicts.zh.applyAllTitle)

  const settingsSlot = registeredSlots.find((s) => s.meta.name === 'settings.section' && s.meta.id === 'antigravity-router')
  const quickSlot = registeredSlots.find((s) => s.meta.name === 'conversation.input.right' && s.meta.id === 'antigravity-route-toggle')
  const toolviewSlot = registeredSlots.find((s) => s.meta.name === 'tool.call.toolview' && s.meta.key === 'antigravity_agent')
  const dockSlot = registeredSlots.find((s) => s.meta.name === 'conversation.composer.dock' && s.meta.id === 'antigravity-live-dock')
  assert.ok(settingsSlot, 'dedicated settings.section must be registered')
  assert.ok(quickSlot, 'conversation.input.right quick toggle must be registered')
  assert.ok(toolviewSlot, 'tool.call.toolview for antigravity_agent must be registered')
  assert.ok(dockSlot, 'conversation.composer.dock live progress bar must be registered')

  // Smoke render all React components (including active & settled toolview states)
  assert.doesNotThrow(() => settingsSlot.component(settingsSlot.meta.inject()))
  assert.doesNotThrow(() => quickSlot.component(quickSlot.meta.inject('test-session-id')))
  assert.doesNotThrow(() => dockSlot.component(dockSlot.meta.inject('test-session-id')))
  assert.doesNotThrow(() =>
    toolviewSlot.component({
      ...toolviewSlot.meta.inject('test-session-id'),
      callId: 'call-active',
      phase: 'start',
      block: { callId: 'call-active', argsRaw: JSON.stringify({ description: 'Live task', prompt: 'Do work' }) },
    })
  )
  assert.doesNotThrow(() =>
    toolviewSlot.component({
      ...toolviewSlot.meta.inject('test-session-id'),
      callId: 'call-done',
      phase: 'result',
      block: {
        kind: 'tool_result',
        callId: 'call-done',
        call: { callId: 'call-done', argsRaw: JSON.stringify({ description: 'Done task', prompt: 'Did work' }) },
        meta: { status: 'SUCCESS', model: 'gemini-4-neon-high', durationSeconds: 3.2 },
        content: [{ type: 'text', text: 'Done!' }],
      },
    })
  )

  // Regression guard: multi-task / multi-session isolation in client.js
  assert.ok(
    code.includes('props.callId') && code.includes('block.callId'),
    'AntigravityToolView must read DSH callId from props.callId / block.callId'
  )
  assert.ok(
    !code.includes('runs.find((r) => r.status === "running" || r.status === "queued")'),
    'AntigravityToolView must never fall back to an unrelated active run from another call/session'
  )
  assert.ok(
    code.includes('r.sessionId === sessionId') && !code.includes('!r.sessionId || r.sessionId === sessionId'),
    'AntigravityLiveDock must strictly filter by exact sessionId'
  )

  // Theme alignment regression guard: must use DSH host --dsw-alias-* tokens, not undefined --bg-* / dark hex fallbacks
  assert.match(injectedCss, /--dsw-alias-label-primary/)
  assert.match(injectedCss, /--dsw-alias-bg-layer-1/)
  assert.match(injectedCss, /--dsw-alias-button-floating-fill/)
  assert.match(injectedCss, /--dsw-alias-border-l2/)
  assert.doesNotMatch(injectedCss, /--bg-primary|--bg-elevated|#18181b|#1f2937/i)
})

test('unit & contract: supervised collab mode (startup gate, watchdog block/advise, ack unlock, dual sign-off)', async () => {
  // 1. Verdict parsers & safety helpers
  assert.equal(isCasualGreetingPrompt('你好！'), true)
  assert.equal(isCasualGreetingPrompt('请帮我重构登录模块并补齐单元测试'), false)
  assert.equal(isRiskyToolAction('pwsh', { command: 'rm -rf /tmp/foo' }), true)
  assert.equal(isRiskyToolAction('pwsh', { command: 'node --test' }), false)

  const parsedBlock = parseWatchdogVerdict(
    '分析完成。\n<<<COLLAB_VERDICT\n{"decision":"block","summary":"前台在暴力删测试","reason":"直接删除失败用例","suggestion":"修复真实 bug","better_plan":"先定位根因","delegate_to_agy":"重写状态机"}\n>>>'
  )
  assert.equal(parsedBlock.decision, 'block')
  assert.equal(parsedBlock.delegateToAgy, '重写状态机')

  const parsedReject = parseSignoffVerdict(
    '<<<COLLAB_VERDICT\n{"decision":"rejected","summary":"缺少边界测试","issues":["未覆盖并发竞态"],"suggestions":"补单测并重跑"}\n>>>'
  )
  assert.equal(parsedReject.decision, 'rejected')
  assert.deepEqual(parsedReject.issues, ['未覆盖并发竞态'])

  const parsedApprove = parseSignoffVerdict(
    '<<<COLLAB_VERDICT\n{"decision":"approved","summary":"代码与测试均已验证通过","issues":[],"suggestions":"","delegate_to_agy":""}\n>>>'
  )
  assert.equal(parsedApprove.decision, 'approved')

  // Validate lossless JSON notice message against real DSHSD snapshotJsonValue
  const noticeMsg = createCollabNoticeMessage('test body', 'test summary')
  assert.equal(noticeMsg.role, 'user')
  assert.equal(noticeMsg.source.kind, 'dsh-antigravity')
  assert.equal(noticeMsg.source.form, 'notice')
  assert.equal(Object.isFrozen(noticeMsg), true)
  if (existsSync(DSH_VALUES_PATH)) {
    const { snapshotJsonValue } = await import(pathToFileURL(DSH_VALUES_PATH).href)
    assert.doesNotThrow(() => snapshotJsonValue(noticeMsg))
  }

  // 2. End-to-end supervised collab lifecycle with stubbed runner
  const dir = mkdtempSync(join(tmpdir(), 'dsh-agy-collab-'))
  const stateFile = join(dir, 'state.json')
  try {
    const runnerCalls = []
    let nextScriptedResponses = []
    const stubRunner = {
      getBinaryPath: () => 'C:\\mock\\agy.exe',
      updateConfig: () => {},
      async runTask(opts) {
        runnerCalls.push(opts)
        opts.onStart?.()
        const resp = nextScriptedResponses.shift() || '{"decision":"ok","summary":"ok"}'
        return {
          status: 'SUCCESS',
          conversation_id: 'agy-collab-conv-1',
          model: 'gemini-4-neon-high',
          cwd: opts.cwd || process.cwd(),
          response: resp,
          duration_seconds: 0.5,
          num_turns: 1,
          usage: { input_tokens: 10, output_tokens: 10, thinking_tokens: 0, cache_read_tokens: 0, total_tokens: 20 },
          exit_code: 0,
          stderr_tail: '',
        }
      },
    }

    const {
      ctx,
      registeredTools,
      registeredRoutes,
      preExecuteHandlers,
      postExecuteHandlers,
      turnStoppingHandlers,
      sessionEventHandlers,
    } = createMockCtx()

    apply(ctx, {
      enabled: true,
      stateFile,
      routingMode: 'collab',
      applyToAllSessions: true,
      collabRequireStartFirst: true,
      collabWatchdogEnabled: true,
      collabWatchdogInterval: 4,
      collabRequireDualSignoff: true,
      collabMaxSignoffRounds: 2,
      _runner: stubRunner,
    })

    assert.ok(registeredTools.has('antigravity_collab_ack'))
    assert.ok(registeredTools.has('antigravity_collab_discuss'))

    const injectedMessages = []
    const sessionEvents = [
      {
        type: 'user/message',
        data: {
          role: 'user',
          source: { kind: 'user' },
          content: [{ type: 'text', text: '请帮我重构支付状态机并补齐测试' }],
        },
      },
      {
        type: 'assistant/message',
        data: {
          message: {
            role: 'assistant',
            content: [{ type: 'text', text: '我已经改好了支付状态机。' }],
          },
        },
      },
    ]
    const mockSession = {
      id: 'collab-sess-1',
      header: { id: 'collab-sess-1', origin: 'user', delegationDepth: 0, cwd: process.cwd() },
      snapshotEvents: () => sessionEvents,
    }
    const mockAgent = {
      id: 'collab-sess-1',
      status: 'running',
      session: mockSession,
      inject(msg) {
        injectedMessages.push(msg)
      },
    }

    const preExec = preExecuteHandlers[0]
    const postExec = postExecuteHandlers[0]
    const turnStopping = turnStoppingHandlers[0]
    const onSessionEvent = sessionEventHandlers[0]
    const allowNext = () => ({ kind: 'allow' })
    const acceptNext = () => ({ kind: 'accept' })

    // Turn 1 starts
    onSessionEvent(mockSession, { type: 'turn/start', data: { turn: 1 } })

    // Gate 1: Local tools blocked BEFORE antigravity_agent starts
    const blockedBeforeStart = await preExec({ name: 'pwsh', agent: mockAgent }, allowNext)
    assert.equal(blockedBeforeStart.kind, 'deny')
    assert.match(blockedBeforeStart.reason, /开局启动门禁/)

    // Launch antigravity_agent -> unlocks local tools immediately!
    nextScriptedResponses.push('架构方案已就绪：先拆状态迁移表再写测试。')
    const agyRes = await registeredTools.get('antigravity_agent').execute(
      { prompt: '设计支付状态机重构方案', mode: 'plan', description: '开局架构方案' },
      { callId: 'c-start', signal: new AbortController().signal, agent: mockAgent }
    )
    assert.equal(agyRes.status, 'SUCCESS')
    assert.deepEqual(await preExec({ name: 'pwsh', agent: mockAgent }, allowNext), { kind: 'allow' })

    // Gate 2: Foreground executes a risky command -> triggers async watchdog which returns BLOCK
    nextScriptedResponses.push(
      '<<<COLLAB_VERDICT\n{"decision":"block","summary":"禁止用 rm -rf 清目录","reason":"高危删文件操作","suggestion":"改用定向清理","better_plan":"只删除构建产物","delegate_to_agy":"核心迁移交给我"}\n>>>'
    )
    await postExec(
      { name: 'pwsh', args: { command: 'rm -rf ./src' }, agent: mockAgent },
      { isError: false, content: [{ type: 'text', text: 'ok' }] },
      acceptNext
    )
    // Wait a tick for async watchdog promise to settle
    await new Promise((r) => setTimeout(r, 30))

    assert.equal(injectedMessages.length, 1, 'watchdog BLOCK must inject notice into running foreground agent')
    assert.match(injectedMessages[0].content[0].text, /Antigravity 监视器已拦截前台操作/)
    assert.match(injectedMessages[0].content[0].text, /禁止用 rm -rf 清目录/)

    // Subsequent local tool is HARD-DENIED while block is active, while antigravity_collab_discuss stays ALLOWED!
    const blockedByWatchdog = await preExec({ name: 'edit_file', agent: mockAgent }, allowNext)
    assert.equal(blockedByWatchdog.kind, 'deny')
    assert.match(blockedByWatchdog.reason, /Antigravity 监视器已阻止/)
    assert.deepEqual(await preExec({ name: 'antigravity_collab_discuss', agent: mockAgent }, allowNext), {
      kind: 'allow',
    })

    // Bidirectional debate: Round 1 `continue` keeps block; Round 2 `consensus` unlocks automatically!
    const discussTool = registeredTools.get('antigravity_collab_discuss')
    nextScriptedResponses.push(
      '<<<COLLAB_DISCUSS\n{"status":"continue","agreed_plan":"","reply":"直接删除整个目录风险过高，请提供受影响文件清单。","counter_proposal":"仅删除 dist 产物目录并保留 src","delegate_to_agy":"","user_question":""}\n>>>'
    )
    const d1 = await discussTool.execute(
      {
        topic: '清理构建残留的方式',
        my_position: '我想快速清理旧文件避免构建污染',
        evidence: '上次构建报错提示缓存冲突',
      },
      { callId: 'c-disc-1', signal: new AbortController().signal, agent: mockAgent }
    )
    assert.equal(d1.status, 'continue')
    assert.equal(d1.unlocked, false)
    assert.equal((await preExec({ name: 'edit_file', agent: mockAgent }, allowNext)).kind, 'deny')

    nextScriptedResponses.push(
      '<<<COLLAB_DISCUSS\n{"status":"consensus","agreed_plan":"只清理 dist/ 缓存目录，绝不碰 src/，核心状态机迁移交由 antigravity_agent","reply":"收到你的报错日志，只清 dist/ 既安全又解决冲突，达成一致。","counter_proposal":"","delegate_to_agy":"实现状态机迁移","user_question":""}\n>>>'
    )
    const d2 = await discussTool.execute(
      {
        topic: '清理构建残留的方式',
        my_position: '同意不动 src/，只删 dist/ 缓存目录，并把核心状态机迁移交给你',
        proposed_consensus: '仅删 dist/，核心状态机迁移交由 antigravity_agent',
      },
      { callId: 'c-disc-2', signal: new AbortController().signal, agent: mockAgent }
    )
    assert.equal(d2.status, 'consensus')
    assert.equal(d2.unlocked, true)
    assert.match(d2.agreed_plan, /只清理 dist\//)
    // Consensus automatically unlocked local tools!
    assert.deepEqual(await preExec({ name: 'edit_file', agent: mockAgent }, allowNext), { kind: 'allow' })

    // Verify lossless presentationMeta on discuss tool
    if (existsSync(DSH_VALUES_PATH)) {
      const { snapshotJsonValue } = await import(pathToFileURL(DSH_VALUES_PATH).href)
      assert.doesNotThrow(() =>
        snapshotJsonValue(discussTool.output.presentationMeta({ topic: '清理构建残留的方式' }, d2))
      )
    }

    // Verify discuss verdict parser directly for escalate_user
    const esc = parseDiscussVerdict(
      '<<<COLLAB_DISCUSS\n{"status":"escalate_user","agreed_plan":"","reply":"是否破坏向后兼容需用户决定","counter_proposal":"","delegate_to_agy":"","user_question":"是否允许破坏 v1 API 兼容？"}\n>>>'
    )
    assert.equal(esc.status, 'escalate_user')
    assert.match(esc.userQuestion, /破坏 v1 API/)

    // Foreground acknowledges via antigravity_collab_ack as well (now no active block)
    const ackOut = await registeredTools.get('antigravity_collab_ack').execute(
      { response: '已达成共识', next_plan: '按双方共识只清理 dist/ 目录' },
      { agent: mockAgent }
    )
    assert.equal(ackOut.cleared, true)
    assert.equal(ackOut.had_intervention, false)
    assert.deepEqual(await preExec({ name: 'edit_file', agent: mockAgent }, allowNext), { kind: 'allow' })

    // Gate 3: Dual sign-off — Round 1 REJECTED keeps turn open via agent.inject()
    const injectedBeforeSignoff = injectedMessages.length
    nextScriptedResponses.push(
      '<<<COLLAB_VERDICT\n{"decision":"rejected","summary":"单元测试未运行","issues":["尚未执行测试验证"],"suggestions":"运行 node --test 并确认全绿"}\n>>>'
    )
    await turnStopping({ agent: mockAgent, turn: 1, signal: new AbortController().signal })
    assert.equal(injectedMessages.length, injectedBeforeSignoff + 1, 'rejected dual sign-off must inject next-step notice to keep turn open')
    assert.match(injectedMessages.at(-1).content[0].text, /双签验收未通过/)

    // Gate 3: Dual sign-off — Round 2 APPROVED lets turn finish cleanly without injecting
    const injectedBeforeApprove = injectedMessages.length
    nextScriptedResponses.push(
      '<<<COLLAB_VERDICT\n{"decision":"approved","summary":"测试已全绿，符合所有需求","issues":[],"suggestions":"","delegate_to_agy":""}\n>>>'
    )
    await turnStopping({ agent: mockAgent, turn: 1, signal: new AbortController().signal })
    assert.equal(injectedMessages.length, injectedBeforeApprove, 'approved dual sign-off must not inject anything')

    // Verify HTTP /runs exposes live collab session snapshot
    const runsRes = await invokeRoute(registeredRoutes.get('/dsh-antigravity/runs'), { method: 'GET' })
    assert.equal(runsRes.statusCode, 200)
    assert.equal(runsRes.json.collab['collab-sess-1'].signoff.approved, true)
    assert.equal(runsRes.json.collab['collab-sess-1'].signoff.roundsUsed, 2)

    // Verify new turn resets startup gate cleanly
    onSessionEvent(mockSession, { type: 'turn/start', data: { turn: 2 } })
    assert.equal((await preExec({ name: 'pwsh', agent: mockAgent }, allowNext)).kind, 'deny')

    // Verify pure casual greeting skips sign-off without calling runner
    const callsBeforeGreeting = runnerCalls.length
    const greetSession = {
      id: 'collab-greet-1',
      header: { id: 'collab-greet-1', origin: 'user', delegationDepth: 0, cwd: process.cwd() },
      snapshotEvents: () => [
        { type: 'user/message', data: { role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: '你好' }] } },
      ],
    }
    const greetAgent = { id: 'collab-greet-1', status: 'running', session: greetSession, inject() { throw new Error('should not inject on greeting') } }
    onSessionEvent(greetSession, { type: 'turn/start', data: { turn: 1 } })
    await turnStopping({ agent: greetAgent, turn: 1, signal: new AbortController().signal })
    assert.equal(runnerCalls.length, callsBeforeGreeting)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('live: local official agy.exe integration works with updated state store', async (t) => {
  const bin = resolveAgyBinary()
  if (!bin) {
    t.skip('agy CLI not installed on this machine')
    return
  }

  const dir = mkdtempSync(join(tmpdir(), 'dsh-agy-live-'))
  const stateFile = join(dir, 'state.json')
  try {
    const { ctx, registeredTools, registeredRoutes } = createMockCtx()
    apply(ctx, { enabled: true, stateFile })

    const stRes = await invokeRoute(registeredRoutes.get('/dsh-antigravity/state'), { method: 'GET' })
    assert.equal(stRes.statusCode, 200)
    assert.equal(stRes.json.cli.available, true)

    const agentTool = registeredTools.get('antigravity_agent')
    const out = await agentTool.execute(
      {
        description: 'Live stream-json smoke',
        prompt: 'Reply with exactly the word READY and nothing else.',
        model: 'gemini-4-hydrogen-low',
        mode: 'plan',
        timeout_seconds: 60,
      },
      {
        callId: 'live-call-1',
        signal: new AbortController().signal,
        agent: { session: { id: 'dsh-live-session-1', header: { cwd: process.cwd() } } },
      }
    )
    assert.equal(out.status, 'SUCCESS')
    assert.match(out.response, /READY/i)
    assert.ok(out.conversation_id.length > 0)

    const runsRes = await invokeRoute(registeredRoutes.get('/dsh-antigravity/runs'), {
      method: 'GET',
      url: '/dsh-antigravity/runs?callId=live-call-1',
    })
    assert.equal(runsRes.statusCode, 200)
    assert.equal(runsRes.json.runs.length, 1)
    assert.equal(runsRes.json.runs[0].status, 'success')
    assert.equal(runsRes.json.runs[0].conversationId, out.conversation_id)
    assert.match(runsRes.json.runs[0].responsePreview, /READY/i)

    // Test true async `run_in_background: true` returns immediately while agy runs in parallel
    const t0 = Date.now()
    const bgOut = await agentTool.execute(
      {
        description: 'Async parallel collab test',
        prompt: 'Reply with exactly PARALLEL_OK and nothing else.',
        model: 'gemini-4-hydrogen-low',
        mode: 'plan',
        run_in_background: true,
        timeout_seconds: 60,
      },
      {
        callId: 'live-call-bg-1',
        signal: new AbortController().signal,
        agent: { session: { id: 'dsh-live-session-bg', header: { cwd: process.cwd() } } },
      }
    )
    const bgReturnMs = Date.now() - t0
    assert.equal(bgOut.status, 'STARTED_BACKGROUND')
    assert.ok(bgOut.run_id.startsWith('agyrun-'))
    assert.equal(bgOut.subagent_name, 'agent-bg-1')
    assert.ok(bgReturnMs < 1500, `run_in_background must return immediately, took ${bgReturnMs}ms`)
    // Cleanly cancel the live smoke background run so test exits promptly
    await invokeRoute(registeredRoutes.get('/dsh-antigravity/runs/cancel'), {
      method: 'POST',
      body: { runId: bgOut.run_id },
    })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
