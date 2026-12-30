import assert from 'node:assert/strict'
import test from 'node:test'

import {
  CONFIG_ROUTE_PATH,
  HostConfigSchema,
  createConfigRouteHandler,
  createSuggestionCoordinator,
  createSuggestRouteHandler,
  DEFAULT_HOST_CONFIG,
  resolveHostConfig,
  resolveModelRoute,
} from '../src/host.js'
import { apply as applyHostPlugin, Config as ExportedConfig } from '../index.js'
import { agentStub, completedTurn, invoke, llmStub } from './fixtures.js'

/** Cordis-like context with the services the coordinator reads. */
function hostContext(overrides = {}) {
  const cleanups = []
  const routes = new Map()
  const ctx = {
    effect(fn) {
      const cleanup = fn()
      if (typeof cleanup === 'function') cleanups.push(cleanup)
      return cleanup
    },
    on() { return () => {} },
    connection: { requestRejection: () => undefined },
    webServer: { register: route => { routes.set(route.path, route); return () => routes.delete(route.path) } },
    ...overrides,
  }
  return { ctx, cleanups, routes }
}

test('configuration is validated against a strict whitelist', () => {
  assert.deepEqual(resolveHostConfig({}), DEFAULT_HOST_CONFIG)
  assert.equal(DEFAULT_HOST_CONFIG.maxInputBytes, 12000)
  assert.deepEqual(resolveHostConfig({ timeoutMs: 5000 }).timeoutMs, 5000)
  assert.deepEqual(resolveHostConfig({ provider: ' deepseek ', model: ' chat ' }).provider, 'deepseek')

  for (const bad of [
    [{ maxInputBytes: 0 }, /positive integer/],
    [{ maxOutputTokens: 1.5 }, /positive integer/],
    [{ timeoutMs: 300001 }, /must not exceed 300000/],
    [{ provider: 'deepseek' }, /configured together/],
    [{ provider: '', model: 'x' }, /non-empty strings/],
    [{ unknown: true }, /unknown config key "unknown"/],
    [null, /config must be an object/],
  ]) {
    assert.throws(() => resolveHostConfig(bad[0]), bad[1])
  }

  assert.equal(ExportedConfig, HostConfigSchema)
  assert.equal(HostConfigSchema['~standard'].version, 1)
  assert.deepEqual(HostConfigSchema['~standard'].validate({ timeoutMs: 10 }).value.timeoutMs, 10)
  assert.match(HostConfigSchema['~standard'].validate({ nope: 1 }).issues[0].message, /unknown config key/)
})

test('the model route falls back through agent, header, then profile default', () => {
  const config = resolveHostConfig({})
  assert.deepEqual(
    resolveModelRoute({}, { model: { current: () => ({ provider: 'p', model: 'm' }) } }, config),
    { provider: 'p', model: 'm' },
  )
  assert.deepEqual(
    resolveModelRoute({}, { session: { requestHeader: () => ({ config: { provider: 'h', model: 'hm' } }) } }, config),
    { provider: 'h', model: 'hm' },
  )
  assert.deepEqual(
    resolveModelRoute({ get: key => (key === 'agentDefaultModel' ? { currentSelection: () => ({ provider: 'd', model: 'dm' }) } : undefined) }, {}, config),
    { provider: 'd', model: 'dm' },
  )
  assert.equal(resolveModelRoute({}, {}, config), null)

  const pinned = resolveHostConfig({ provider: 'pin', model: 'pinm' })
  assert.deepEqual(resolveModelRoute({}, {}, pinned), { provider: 'pin', model: 'pinm' })
})

test('a completed turn yields one suggestion and one model call at most', async () => {
  const calls = []
  // No tool activity: the rule layer has nothing to say, so the model path runs.
  const { agent, appended, setEvents } = agentStub({ events: completedTurn({ tools: [] }) })
  const { ctx } = hostContext({ agents: { get: () => agent }, llm: llmStub({ calls }) })
  const coordinator = createSuggestionCoordinator(ctx, {})
  try {
    const [first, second] = await Promise.all([coordinator.suggest('s1'), coordinator.suggest('s1')])
    assert.equal(first.status, 'ready')
    assert.equal(second.status, 'ready')
    assert.equal(calls.length, 1, 'concurrent callers share one request')
    assert.equal(calls[0].options.tools, undefined, 'the suggestion call declares no tools')
    assert.match(calls[0].options.system, /NEVER/)
    assert.equal(appended.length, 0, 'nothing is written to the session log')

    const cached = await coordinator.suggest('s1')
    assert.equal(cached.suggestion, first.suggestion)
    assert.equal(calls.length, 1, 'a settled turn is cached')

    setEvents([...completedTurn({ turn: 2, tools: [] })])
    await coordinator.suggest('s1', 2)
    assert.equal(calls.length, 2)
  } finally {
    coordinator.dispose()
  }
})

test('an in-flight request is abandoned when the session starts a new turn', async () => {
  let release
  const gate = new Promise(resolve => { release = resolve })
  const llm = {
    prepareCall: async config => ({
      config,
      async *stream() {
        await gate
        yield { type: 'text-delta', index: 0, text: '迟到的建议' }
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    }),
  }
  const { agent } = agentStub({ events: completedTurn({ tools: [] }) })
  const { ctx } = hostContext({ agents: { get: () => agent }, llm })
  const coordinator = createSuggestionCoordinator(ctx, {})
  try {
    const pending = coordinator.suggest('s1')
    coordinator.abortSessionInflight('s1')
    release()
    const outcome = await pending
    assert.equal(outcome.status, 'stale')
    assert.equal(outcome.reason, 'invalidated')
    assert.equal(coordinator.stats().inflight, 0)
  } finally {
    coordinator.dispose()
  }
})


test('a notification-triggered turn yields a suggestion without throwing', async () => {
  // The in-turn trigger is a job notice (source.kind is not 'user'); the latest
  // real human prompt predates the turn, so extracted.intent is null.
  const base = completedTurn({ tools: [] })
  base.find(event => event.type === 'user/message').data.source.kind = 'job'
  const events = [
    { type: 'user/message', seq: 0, data: { role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: '之前的人工消息' }] } },
    ...base,
  ]
  const { agent } = agentStub({ events })
  const calls = []
  const { ctx } = hostContext({ agents: { get: () => agent }, llm: llmStub({ calls, text: '继续检查结果' }) })
  const coordinator = createSuggestionCoordinator(ctx, {})
  try {
    const outcome = await coordinator.suggest('s1')
    assert.equal(outcome.status, 'ready')
    assert.equal(outcome.suggestion, '继续检查结果')
    assert.equal(calls.length, 1, 'falls back to the model when no rule hits')
  } finally {
    coordinator.dispose()
  }
})

test('an idle-but-busy agent is refused with a specific reason', async () => {
  const { ctx } = hostContext({ agents: { get: () => undefined } })
  const coordinator = createSuggestionCoordinator(ctx, {})
  try {
    assert.equal((await coordinator.suggest('missing')).reason, 'agent-not-found')
    assert.equal((await coordinator.suggest('')).reason, 'invalid-session')
  } finally {
    coordinator.dispose()
  }

  const running = agentStub({ status: 'running' })
  const busy = hostContext({ agents: { get: () => running.agent } })
  const second = createSuggestionCoordinator(busy.ctx, {})
  try {
    assert.equal((await second.suggest('s1')).reason, 'agent-running')
  } finally {
    second.dispose()
  }
})

test('an armed goal blocks suggestions through the 0.4 goals service and the legacy goal shape', async () => {
  const calls = []
  const active = { phase: 'active', activation: 'armed' }
  const { agent } = agentStub({ events: completedTurn({ tools: [] }) })
  const { ctx } = hostContext({
    agents: { get: () => agent },
    goals: { get: () => active },
    llm: llmStub({ calls }),
  })
  const blocked = createSuggestionCoordinator(ctx, {})
  try {
    const outcome = await blocked.suggest('s1')
    assert.equal(outcome.status, 'ineligible')
    assert.equal(outcome.reason, 'goal-active')
    assert.equal(calls.length, 0)
  } finally {
    blocked.dispose()
  }

  const disarmed = createSuggestionCoordinator({ ...ctx, goals: { get: () => ({ ...active, activation: 'disarmed' }) } }, {})
  try {
    assert.equal((await disarmed.suggest('s1')).status, 'ready')
    assert.equal(calls.length, 1)
  } finally {
    disarmed.dispose()
  }

  const legacy = createSuggestionCoordinator(
    hostContext({ agents: { get: () => agent }, goal: { get: () => ({ goal: { phase: 'active' }, activation: 'armed' }) } }).ctx,
    {},
  )
  try {
    assert.equal((await legacy.suggest('s1')).reason, 'goal-active')
  } finally {
    legacy.dispose()
  }
})

test('live completion gates historical turns', async () => {
  const calls = []
  const { agent } = agentStub({ events: completedTurn() })
  const { ctx } = hostContext({ agents: { get: () => agent }, llm: llmStub({ calls }) })
  const coordinator = createSuggestionCoordinator(ctx, {})
  try {
    const cold = await coordinator.suggest('s1', 1, { requireLiveCompletion: true })
    assert.equal(cold.status, 'ineligible')
    assert.equal(cold.reason, 'historical-turn')

    coordinator.markLiveTurnCompleted('s1', 1)
    const live = await coordinator.suggest('s1', 1, { requireLiveCompletion: true })
    assert.equal(live.status, 'ready')

    coordinator.clearLiveTurnCompleted('s1')
    assert.equal((await coordinator.suggest('s1', 1, { requireLiveCompletion: true })).status, 'ineligible')
  } finally {
    coordinator.dispose()
  }
})

test('the suggest route enforces auth, method, media type and body shape', async () => {
  const coordinator = { suggest: async () => ({ status: 'ready', turn: 1, suggestion: 'ok' }) }
  const handler = createSuggestRouteHandler({ connection: { requestRejection: () => 403 } }, coordinator)
  assert.equal((await invoke(handler)).status, 403)

  const open = createSuggestRouteHandler({}, coordinator)
  assert.equal((await invoke(open, { method: 'GET' })).status, 405)
  assert.equal((await invoke(open, { headers: { 'content-type': 'text/plain' } })).status, 415)
  assert.equal((await invoke(open, { body: '{bad' })).status, 400)
  assert.equal((await invoke(open, { body: '[]' })).status, 400)
  assert.equal((await invoke(open, { body: JSON.stringify({ sessionId: '' }) })).status, 400)
  assert.equal((await invoke(open, { body: JSON.stringify({ sessionId: 's', expectedTurn: -1 }) })).status, 400)

  const ok = await invoke(open, { body: JSON.stringify({ sessionId: 's', expectedTurn: 1, requireLiveCompletion: true }) })
  assert.equal(ok.status, 200)
  assert.deepEqual(ok.json, { status: 'ready', turn: 1, suggestion: 'ok' })
})

test('the config route reads, validates and persists through the editor', async () => {
  const edits = []
  const editor = { edit: async (entry, build) => { edits.push({ entry, value: build() }) }, entries: () => ['entry-1'] }
  const ctx = {
    fiber: { entry: 'entry-1' },
    get: key => (key === 'configEditor' ? editor : key === 'llm' ? { listProviders: () => [{ id: 'deepseek', name: 'DeepSeek' }], listModels: async () => [{ id: 'chat', name: 'Chat' }] } : undefined),
  }
  const coordinator = createSuggestionCoordinator(hostContext({}).ctx, {})
  const handler = createConfigRouteHandler(ctx, coordinator)
  try {
    const read = await invoke(handler, { method: 'GET' })
    assert.equal(read.status, 200)
    assert.equal(read.json.editable, true)
    assert.equal(read.json.providers[0].models[0].id, 'chat')
    assert.equal(read.json.config.timeoutMs, DEFAULT_HOST_CONFIG.timeoutMs)

    assert.equal((await invoke(handler, { method: 'PUT' })).status, 405)
    assert.equal((await invoke(handler, { body: JSON.stringify({ timeoutMs: 0 }) })).status, 400)

    const saved = await invoke(handler, { body: JSON.stringify({ timeoutMs: 9000, provider: 'deepseek', model: 'chat' }) })
    assert.equal(saved.status, 200)
    assert.equal(saved.json.config.timeoutMs, 9000)
    assert.equal(edits.length, 1)
    assert.equal(edits[0].value.timeoutMs, 9000)
    assert.equal(coordinator.config.timeoutMs, 9000)
  } finally {
    coordinator.dispose()
  }

  const locked = createConfigRouteHandler({ fiber: {} }, coordinator)
  assert.equal((await invoke(locked, { body: JSON.stringify({ timeoutMs: 9000 }) })).status, 409)
})

test('applying the plugin mounts both routes and disposes cleanly', () => {
  const { ctx, cleanups, routes } = hostContext({ agents: { get: () => undefined } })
  applyHostPlugin(ctx, {})
  assert.ok(routes.has('/api/next-cue/suggest'))
  assert.ok(routes.has('/api/next-cue/config'))
  assert.equal(routes.size, 2)
  assert.equal(routes.get('/api/next-cue/suggest').auth, 'required')
  assert.equal(routes.get('/api/next-cue/config').auth, 'required')
  for (const cleanup of cleanups) cleanup()
})

const pendingTests = '尚未运行相关回归测试。'

async function checkModelOutcome({ llm, reply = pendingTests, reason, suggestion = null }) {
  const { agent } = agentStub({ events: completedTurn({ tools: [], reply }) })
  const records = []
  let calls = 0
  const { ctx } = hostContext({
    agents: { get: () => agent },
    logger: { info: line => records.push(line) },
    llm: { prepareCall: (...args) => { calls++; return llm.prepareCall(...args) } },
  })
  const machine = createSuggestionCoordinator(ctx, { timeoutMs: 20 })
  try {
    const handler = createSuggestRouteHandler(ctx, machine)
    const { status, json } = await invoke(handler, { body: JSON.stringify({ sessionId: agent.id }) })
    assert.equal(status, 200)
    assert.deepEqual(json, { status: suggestion ? 'ready' : 'none', turn: 1, suggestion, reason })
    assert.deepEqual(await machine.suggest(agent.id), json)
    assert.equal(calls, 1)
    const trace = JSON.parse(records.find(line => line.startsWith('next-cue model ')).slice('next-cue model '.length))
    assert.equal(trace.provider, 'deepseek')
    assert.equal(trace.model, 'deepseek-chat')
    assert.equal(trace.outcome, reason)
    assert.ok(trace.elapsedMs >= 0)
    assert.doesNotMatch(records.join(' '), /运行相关回归测试|PRIVATE_PROVIDER_ERROR|PRIVATE_MODEL_TEXT|s1/)
    return trace
  } finally { machine.dispose() }
}

test('F4: model NONE and filtered output remain distinct and suppress fallback', async () => {
  await checkModelOutcome({ llm: llmStub({ text: 'NONE' }), reason: 'model-none' })
  await checkModelOutcome({ llm: llmStub({ text: '/PRIVATE_MODEL_TEXT' }), reason: 'model-invalid-output' })
})

test('F4–F6: a stuck stream returns at the deadline with a cached evidence-based draft', { timeout: 1000 }, async () => {
  // Keep Node alive while the production unref-ed deadline is exercised.
  const keepAlive = setTimeout(() => {}, 1000)
  try {
    const trace = await checkModelOutcome({
      llm: { async prepareCall(config) { return { config, async *stream() { await new Promise(() => {}) } } } },
      reason: 'model-timeout', suggestion: '运行相关回归测试，并汇总验证结果。',
    })
    assert.equal(trace.phase, 'stream')
    assert.ok(trace.prepareMs >= 0 && trace.streamMs >= 0)
  } finally { clearTimeout(keepAlive) }
})

test('F5–F6: preparation failures are redacted and fallback requires explicit evidence', async () => {
  const llm = llmStub({ fail: new Error('PRIVATE_PROVIDER_ERROR') })
  const trace = await checkModelOutcome({ llm, reason: 'model-error', suggestion: '运行相关回归测试，并汇总验证结果。' })
  assert.equal(trace.phase, 'prepare')
  await checkModelOutcome({ llm, reply: '回归测试已经通过。', reason: 'model-error' })
  await checkModelOutcome({ llm, reply: '如果尚未运行相关回归测试，请先运行。', reason: 'model-error' })
})

test('F5: fallback respects natural status wording and discards superseded results', async () => {
  await checkModelOutcome({ llm: llmStub({ fail: new Error('PRIVATE_PROVIDER_ERROR') }), reply: '已修复登录超时重连逻辑，但尚未运行相关回归测试。', reason: 'model-error', suggestion: '运行相关回归测试，并汇总验证结果。' })
  for (const changed of ['turn', 'plan']) {
    const { agent, setEvents } = agentStub({ events: completedTurn({ tools: [], reply: pendingTests }) })
    let planning = false
    const entered = Promise.withResolvers()
    const failure = Promise.withResolvers()
    const { ctx } = hostContext({
      agents: { get: () => agent },
      planMode: { get: () => ({ active: planning }) },
      llm: { prepareCall() { entered.resolve(); return failure.promise } },
    })
    const coordinator = createSuggestionCoordinator(ctx, {})
    try {
      const work = coordinator.suggest(agent.id)
      await entered.promise
      if (changed === 'turn') setEvents(completedTurn({ turn: 2, tools: [], reply: pendingTests }))
      else planning = true
      failure.reject(new Error('simulated late model failure'))
      const outcome = await work
      assert.equal(outcome.suggestion, null)
      assert.equal(outcome.status, changed === 'turn' ? 'stale' : 'none')
    } finally { coordinator.dispose() }
  }
})
