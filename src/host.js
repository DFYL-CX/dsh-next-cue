/**
 * Host side of Next Cue: configuration, the single-flight suggestion
 * coordinator, and the two authenticated HTTP routes.
 */

import { SUGGESTION_SYSTEM_PROMPT, classifySuggestionOutput, extractTurnContext } from './context.js'
import { collectStageFacts, planSuggestion, suggestDelivery } from './stage.js'
import { implementationDraft } from './intent.js'
import { pendingVerificationDraft } from './local-fallback.js'
import { readReleaseContext } from './release-continuation.js'

export const SUGGEST_ROUTE_PATH = '/api/next-cue/suggest'
export const CONFIG_ROUTE_PATH = '/api/next-cue/config'

const LIMITS = {
  maxInputBytes: 12_000,
  maxOutputTokens: 4096,
  timeoutMs: 30_000,
}
const TIMEOUT_CEILING = 300_000
const CACHE_LIMIT = 200
const REQUEST_BODY_LIMIT = 16 * 1024
const CATALOG_TIMEOUT = 3000

export const DEFAULT_HOST_CONFIG = Object.freeze({ ...LIMITS })

/** Numeric settings, in the order they are validated. */
const NUMBER_FIELDS = ['maxInputBytes', 'maxOutputTokens', 'timeoutMs']
const ROUTE_FIELDS = ['provider', 'model']
const CONFIG_KEYS = new Set([...NUMBER_FIELDS, ...ROUTE_FIELDS])

const PREFIX = 'dsh-next-cue: '

function plainObject(raw) {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error(PREFIX + 'config must be an object')
  }
  return raw
}

/**
 * Resolve user configuration against defaults, rejecting unknown keys and
 * half-specified model routes.
 * @param {Record<string, unknown> | undefined} raw
 */
export function resolveHostConfig(raw = {}) {
  const input = plainObject(raw)
  for (const key of Object.keys(input)) {
    if (!CONFIG_KEYS.has(key)) throw new Error(PREFIX + 'unknown config key "' + key + '"')
  }

  const resolved = {}
  for (const field of NUMBER_FIELDS) {
    const value = input[field] ?? LIMITS[field]
    if (!Number.isInteger(value) || value <= 0) {
      throw new Error(PREFIX + field + ' must be a positive integer')
    }
    resolved[field] = value
  }
  if (resolved.timeoutMs > TIMEOUT_CEILING) {
    throw new Error(PREFIX + 'timeoutMs must not exceed ' + TIMEOUT_CEILING)
  }

  const hasProvider = input.provider !== undefined
  const hasModel = input.model !== undefined
  if (hasProvider !== hasModel) throw new Error(PREFIX + 'provider and model must be configured together')
  if (hasProvider) {
    if (typeof input.provider !== 'string' || input.provider.trim() === ''
      || typeof input.model !== 'string' || input.model.trim() === '') {
      throw new Error(PREFIX + 'provider and model must be non-empty strings')
    }
    resolved.provider = input.provider.trim()
    resolved.model = input.model.trim()
  }

  return Object.freeze(resolved)
}

/** Standard Schema v1 shape expected by the Cordis loader and config editor. */
export const HostConfigSchema = Object.freeze({
  '~standard': Object.freeze({
    version: 1,
    vendor: 'dsh-next-cue',
    validate(input) {
      try {
        return { value: resolveHostConfig(input) }
      } catch (error) {
        return { issues: [{ message: error instanceof Error ? error.message : String(error) }] }
      }
    },
  }),
})

/** Read a service from the Cordis context, tolerating a missing registry. */
function service(ctx, key) {
  const registered = typeof ctx?.get === 'function' ? ctx.get(key) : undefined
  return registered !== undefined ? registered : ctx?.[key]
}

function usableRoute(candidate) {
  return candidate
    && typeof candidate.provider === 'string' && candidate.provider.length > 0
    && typeof candidate.model === 'string' && candidate.model.length > 0
    ? { provider: candidate.provider, model: candidate.model }
    : null
}

/**
 * Decide which model answers a background suggestion: an explicit pin, then the
 * agent's own choice, then its request header, then the profile default.
 */
export function resolveModelRoute(ctx, agent, config) {
  if (config.provider !== undefined && config.model !== undefined) {
    return { provider: config.provider, model: config.model }
  }
  return usableRoute(agent?.model?.current?.())
    ?? usableRoute(agent?.session?.requestHeader?.()?.config)
    ?? usableRoute(service(ctx, 'agentDefaultModel')?.currentSelection?.())
    ?? null
}

/** True when a session is an ancestor of the candidate agent. */
function isAncestor(agents, candidate, ancestorId) {
  if (!candidate?.session) return false
  const seen = new Set([candidate.id])
  let header = candidate.session.header
  while (header?.origin === 'subagent' && typeof header.parentSession === 'string' && !seen.has(header.parentSession)) {
    if (header.parentSession === ancestorId) return true
    seen.add(header.parentSession)
    header = agents?.get?.(header.parentSession)?.session?.header
  }
  return false
}

function runningDescendant(ctx, sessionId) {
  const agents = service(ctx, 'agents')
  const all = typeof agents?.list === 'function' ? agents.list() : null
  if (!Array.isArray(all)) return false
  return all.some(candidate => candidate
    && candidate.id !== sessionId
    && candidate.status === 'running'
    && isAncestor(agents, candidate, sessionId))
}

function runningJob(ctx, sessionId) {
  const jobs = service(ctx, 'jobs')
  if (typeof jobs?.list !== 'function') return false
  const list = jobs.list(sessionId)
  return Array.isArray(list) && list.some(job => job?.status === 'running' || job?.status === 'stopping')
}

function armedGoal(ctx, agent) {
  try {
    // DSH 0.4 exposes the service as ctx.goals and returns the goal view directly;
    // earlier cores named it goal and nested the snapshot under view.goal.
    const registry = service(ctx, 'goals') ?? service(ctx, 'goal')
    const view = registry?.get?.(agent)
    return (view?.goal?.phase ?? view?.phase) === 'active' && view?.activation === 'armed'
  } catch {
    return false
  }
}

/** Ordered blockers; the first match explains why no suggestion may be made. */
const IDLE_BLOCKERS = [
  [agent => !agent?.session, 'agent-not-found'],
  [agent => agent.session.header?.origin === 'subagent', 'subagent'],
  [agent => agent.status !== 'idle', 'agent-running'],
  [agent => (agent.inbox?.nextTurn?.length ?? 0) > 0 || (agent.inbox?.nextStep?.length ?? 0) > 0, 'inbox-pending'],
  [(agent, ctx) => runningDescendant(ctx, agent.id), 'subagent-running'],
  [(agent, ctx) => runningJob(ctx, agent.id), 'background-job-running'],
  [(agent, ctx) => armedGoal(ctx, agent), 'goal-active'],
]

/** @returns {string | null} blocking reason, or null when the agent may be read. */
function idleBlocker(ctx, agent) {
  for (const [detects, reason] of IDLE_BLOCKERS) {
    if (detects(agent, ctx)) return reason
  }
  return null
}

function planActive(ctx, agent, events) {
  try {
    const view = service(ctx, 'planMode')?.get?.(agent)
    if (view) return (view.pending ?? view.active) === true
  } catch {
    // Fall through to the recorded state.
  }
  return events.findLast(event => event?.type === 'plan/mode')?.data?.active === true
}

function workingDirectory(ctx, agent, events) {
  try {
    const cwd = service(ctx, 'workingDirectory')?.get?.(agent.session)
    if (cwd) return cwd
  } catch {
    // Fall through to the recorded directory.
  }
  // DSH 0.4 records Host directory moves as workspace-root/change; earlier cores
  // wrote working-directory/change. Stored legacy events still carry a cwd hint.
  return events.findLast(event => event?.type === 'workspace-root/change')?.data?.cwd
    ?? events.findLast(event => event?.type === 'working-directory/change')?.data?.cwd
    ?? agent.session.header?.cwd
}

/**
 * Stream one tool-free completion and reduce it to a single suggestion.
 * Classify unusable results without exposing their contents.
 */
async function requestSuggestion(llm, route, promptInput, config, signal, timing) {
  signal.throwIfAborted()

  const callConfig = { provider: route.provider, model: route.model, maxTokens: config.maxOutputTokens }
  const prepared = typeof llm.prepareCall === 'function'
    ? await llm.prepareCall(callConfig, signal, (controls, modelInfo) => {
        const lowest = modelInfo?.reasoning?.efforts?.[0]?.id
        return lowest === undefined ? controls : { ...controls, reasoningEffort: lowest }
      })
    : { config: callConfig, stream: options => llm.stream(options) }

  signal.throwIfAborted()

  timing.prepareMs = Math.round(performance.now() - timing.started)
  timing.phase = 'stream'
  const textByBlock = new Map()
  const closedBlocks = []
  let finish = 'stop'

  for await (const chunk of prepared.stream(Object.freeze({
    ...prepared.config,
    system: SUGGESTION_SYSTEM_PROMPT,
    messages: [{ role: 'user', content: [{ type: 'text', text: promptInput }] }],
    signal,
  }))) {
    signal.throwIfAborted()
    if (!chunk || typeof chunk !== 'object') continue

    if (chunk.type === 'tool-call-delta') return { suggestion: null, reason: 'model-invalid-output' }
    if (chunk.type === 'block-start' && chunk.blockType === 'tool-call') return { suggestion: null, reason: 'model-invalid-output' }
    if (chunk.type === 'text-delta' && typeof chunk.text === 'string') {
      const index = typeof chunk.index === 'number' ? chunk.index : 0
      textByBlock.set(index, (textByBlock.get(index) ?? '') + chunk.text)
      continue
    }
    if (chunk.type === 'block-end') {
      if (chunk.block?.type === 'tool-call') return { suggestion: null, reason: 'model-invalid-output' }
      if (chunk.block?.type === 'text' && typeof chunk.block.text === 'string') closedBlocks.push(chunk.block.text)
      continue
    }
    if (chunk.type === 'finish') finish = chunk.reason?.kind ?? 'error'
  }

  signal.throwIfAborted()
  if (finish !== 'stop') {
    return { suggestion: null, reason: finish === 'error' ? 'model-error' : 'model-invalid-output' }
  }
  const text = textByBlock.size > 0
    ? [...textByBlock.entries()].sort((a, b) => a[0] - b[0]).map(([, part]) => part).join('')
    : closedBlocks.join('')
  return classifySuggestionOutput(text)
}

// Return on cancellation even when a provider does not honor AbortSignal.
async function raceAbort(signal, run) {
  let onAbort
  const aborted = new Promise((_, reject) => {
    onAbort = () => reject(signal.reason)
    if (signal.aborted) onAbort()
    else signal.addEventListener('abort', onAbort, { once: true })
  })
  try {
    return await Promise.race([aborted, Promise.resolve().then(() => {
      signal.throwIfAborted()
      return run()
    })])
  } finally {
    signal.removeEventListener('abort', onAbort)
  }
}

function logModelOutcome(ctx, route, timing, outcome) {
  const elapsedMs = Math.round(performance.now() - timing.started)
  const { phase, prepareMs } = timing
  ctx.logger?.info?.('next-cue model ' + JSON.stringify({
    provider: route.provider, model: route.model, phase, elapsedMs,
    ...(prepareMs !== undefined ? { prepareMs, streamMs: Math.max(0, elapsedMs - prepareMs) } : {}),
    outcome,
  }))
}

/**
 * Coordinator: one suggestion per completed turn, shared across concurrent
 * callers, invalidated when the turn, the session, or the plugin goes away.
 */
class Coordinator {
  #ctx
  #config
  #settled = new Map()
  #inflight = new Map()
  #liveTurns = new Map()
  #disposed = false

  constructor(ctx, rawConfig) {
    this.#ctx = ctx
    this.#config = resolveHostConfig(rawConfig)
  }

  get config() {
    return this.#config
  }

  /** Read-only counters used by tests and diagnostics. */
  stats() {
    return {
      settled: this.#settled.size,
      inflight: this.#inflight.size,
      liveCompleted: this.#liveTurns.size,
      disposed: this.#disposed,
    }
  }

  #remember(map, key, value) {
    map.delete(key)
    map.set(key, value)
    while (map.size > CACHE_LIMIT) {
      const oldest = map.keys().next().value
      if (oldest === undefined) break
      map.delete(oldest)
    }
  }

  markLiveTurnCompleted(sessionId, turn) {
    if (this.#disposed || typeof sessionId !== 'string' || typeof turn !== 'number') return
    this.#remember(this.#liveTurns, sessionId, turn)
  }

  clearLiveTurnCompleted(sessionId) {
    this.#liveTurns.delete(sessionId)
  }

  /** Drop pending work for a session; its late results become stale. */
  abortSessionInflight(sessionId) {
    this.clearLiveTurnCompleted(sessionId)
    for (const [key, call] of this.#inflight) {
      if (call.sessionId !== sessionId) continue
      call.invalidated = true
      call.abort.abort(new Error('SESSION_INVALIDATED'))
      this.#inflight.delete(key)
    }
  }

  purgeSession(sessionId) {
    this.abortSessionInflight(sessionId)
    for (const [key, entry] of this.#settled) {
      if (entry.sessionId === sessionId) this.#settled.delete(key)
    }
  }

  dispose() {
    this.#disposed = true
    for (const call of this.#inflight.values()) {
      call.invalidated = true
      call.abort.abort(new Error('PLUGIN_DISPOSED'))
    }
    this.#inflight.clear()
    this.#settled.clear()
    this.#liveTurns.clear()
  }

  updateConfig(nextConfig) {
    this.#config = resolveHostConfig(nextConfig)
    this.#settled.clear()
    return this.#config
  }

  /** Cheap rule answers that never reach the model. */
  #ruleAnswer(agent, events, extracted) {
    const facts = collectStageFacts(extracted.turnEvents)
    const planning = planActive(this.#ctx, agent, events)
    // Notification-triggered turns carry no intent; the draft builder itself also guards.
    const draft = planning || !extracted.intent ? null : implementationDraft(extracted.intent, facts)
    if (draft) return { suggestion: draft }
    const planned = planSuggestion(facts, extracted.chinese, planning)
    if (planned !== null) return { suggestion: planned, kind: 'plan' }
    return planning ? { stop: true } : { facts, planning }
  }

  /**
   * @param {string} sessionId
   * @param {number | undefined} expectedTurn
   * @param {{ requireLiveCompletion?: boolean }} [options]
   */
  async suggest(sessionId, expectedTurn, options = {}) {
    if (this.#disposed || typeof sessionId !== 'string' || sessionId.trim() === '') {
      return { status: 'ineligible', turn: null, suggestion: null, reason: 'invalid-session' }
    }

    const agent = service(this.#ctx, 'agents')?.get?.(sessionId)
    const blocked = idleBlocker(this.#ctx, agent)
    if (blocked) return { status: 'ineligible', turn: null, suggestion: null, reason: blocked }

    let events
    try {
      events = agent.session.snapshotEvents()
    } catch {
      return { status: 'ineligible', turn: null, suggestion: null, reason: 'unreadable-session' }
    }

    const extracted = extractTurnContext(events, this.#config.maxInputBytes)
    if (!extracted.eligible) {
      return { status: 'ineligible', turn: extracted.turn, suggestion: null, reason: extracted.reason }
    }

    const { turn } = extracted
    if (expectedTurn !== undefined && expectedTurn !== null && expectedTurn !== turn) {
      return { status: 'stale', turn, suggestion: null, reason: 'turn-mismatch' }
    }
    if (options.requireLiveCompletion === true && this.#liveTurns.get(sessionId) !== turn) {
      return { status: 'ineligible', turn, suggestion: null, reason: 'historical-turn' }
    }

    const ruled = this.#ruleAnswer(agent, events, extracted)
    if (ruled.suggestion !== undefined) {
      return { status: 'ready', turn, suggestion: ruled.suggestion, ...(ruled.kind ? { kind: ruled.kind } : {}) }
    }
    if (ruled.stop) return { status: 'none', turn, suggestion: null }

    const key = sessionId + ':' + String(turn)
    const cached = this.#settled.get(key)
    if (cached) return cached.outcome

    const running = this.#inflight.get(key)
    if (running) return running.promise

    const call = {
      sessionId,
      turn,
      abort: new AbortController(),
      invalidated: false,
      promise: null,
    }

    const timer = setTimeout(() => call.abort.abort(new Error('SUGGESTION_TIMEOUT')), this.#config.timeoutMs)
    timer.unref?.()

    const config = this.#config
    call.promise = (async () => {
      let result = { suggestion: null }
      let route = null
      let timing = null
      try {
        result = await raceAbort(call.abort.signal, async () => {
          const suggestion = await suggestDelivery(ruled.facts, {
            cwd: workingDirectory(this.#ctx, agent, events),
            chinese: extracted.chinese,
            intent: extracted.intent,
            releaseContext: () => readReleaseContext(events),
            signal: call.abort.signal,
          })
          call.abort.signal.throwIfAborted()
          if (suggestion !== null) return { suggestion }
          const llm = service(this.#ctx, 'llm')
          route = resolveModelRoute(this.#ctx, agent, config)
          if (!llm || !route) return { suggestion: null, reason: 'no-llm-route' }
          timing = { started: performance.now(), phase: 'prepare' }
          return requestSuggestion(llm, route, extracted.promptInput, config, call.abort.signal, timing)
        })
      } catch {
        result = {
          suggestion: null,
          reason: call.abort.signal.reason?.message === 'SUGGESTION_TIMEOUT' ? 'model-timeout' : 'model-error',
        }
      } finally {
        clearTimeout(timer)
        if (this.#inflight.get(key) === call) this.#inflight.delete(key)
      }
      if (timing) logModelOutcome(this.#ctx, route, timing, call.invalidated ? 'cancelled' : (result.reason ?? 'ready'))

      if (this.#disposed || call.invalidated) {
        return { status: 'stale', turn, suggestion: null, reason: 'invalidated' }
      }

      // The session may have moved on while the model was streaming.
      const current = service(this.#ctx, 'agents')?.get?.(sessionId)
      if (idleBlocker(this.#ctx, current)) {
        return { status: 'stale', turn, suggestion: null, reason: 'session-advanced' }
      }
      let latest
      try {
        latest = current.session.snapshotEvents()
      } catch {
        return { status: 'stale', turn, suggestion: null, reason: 'session-closed' }
      }
      const recheck = extractTurnContext(latest, this.#config.maxInputBytes)
      if (!recheck.eligible || recheck.turn !== turn) {
        return { status: 'stale', turn: recheck.turn, suggestion: null, reason: 'turn-advanced' }
      }
      if (planActive(this.#ctx, current, latest)) {
        return { status: 'none', turn, suggestion: null }
      }

      if (result.reason === 'model-timeout' || result.reason === 'model-error') {
        result.suggestion = pendingVerificationDraft(recheck.intent)
      }
      const outcome = { status: result.suggestion === null ? 'none' : 'ready', turn, ...result }
      this.#remember(this.#settled, key, { sessionId, outcome })
      return outcome
    })()

    this.#inflight.set(key, call)
    return call.promise
  }
}

function sendJson(res, status, payload) {
  res.statusCode = status
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.end(JSON.stringify(payload))
}

function methodOnly(res, allow) {
  res.statusCode = 405
  res.setHeader('allow', allow)
  res.end()
}

/**
 * Same-origin check for cores before 0.2.2-rc.2. Current WebServer enforces the
 * route's auth policy before calling the handler, so this is a no-op there.
 * Returns false when it already answered.
 */
function authorized(ctx, req, res) {
  const connection = service(ctx, 'connection')
  if (typeof connection?.requestRejection !== 'function') return true
  const rejection = connection.requestRejection(req)
  if (rejection === undefined) return true
  sendJson(res, rejection, { code: 'unauthorized', message: 'request rejected' })
  return false
}

function isJson(req) {
  return String(req.headers?.['content-type'] ?? '').split(';', 1)[0]?.trim().toLowerCase() === 'application/json'
}

function rejectNonJson(res) {
  sendJson(res, 415, { code: 'unsupported-media-type', message: 'content-type must be application/json' })
}

/**
 * Read a bounded JSON object body.
 * @returns {Promise<{ value: Record<string, unknown> } | { status: number, error: string }>}
 */
async function readJsonBody(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    size += buffer.byteLength
    if (size > REQUEST_BODY_LIMIT) return { status: 413, error: 'payload-too-large' }
    chunks.push(buffer)
  }
  try {
    const parsed = JSON.parse(Buffer.concat(chunks, size).toString('utf8'))
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { status: 400, error: 'invalid-json-object' }
    }
    return { value: parsed }
  } catch {
    return { status: 400, error: 'malformed-json' }
  }
}

/** Consume the body, or answer and return null. */
async function takeBody(req, res) {
  let result
  try {
    result = await readJsonBody(req)
  } catch {
    sendJson(res, 400, { code: 'bad-request', message: 'unreadable request body' })
    return null
  }
  if ('error' in result) {
    sendJson(res, result.status, { code: result.error })
    return null
  }
  return result.value
}

/**
 * POST /api/next-cue/suggest
 * @param {any} ctx
 * @param {import('./host.js').Coordinator} coordinator
 */
export function createSuggestRouteHandler(ctx, coordinator) {
  return async function handleSuggest(req, res) {
    if (!authorized(ctx, req, res)) return
    if (req.method !== 'POST') return methodOnly(res, 'POST')
    if (!isJson(req)) return rejectNonJson(res)

    const body = await takeBody(req, res)
    if (body === null) return

    const { sessionId, expectedTurn, requireLiveCompletion } = body
    if (typeof sessionId !== 'string' || sessionId.trim() === '') {
      sendJson(res, 400, { code: 'bad-request', message: 'sessionId must be a non-empty string' })
      return
    }
    if (expectedTurn !== undefined && expectedTurn !== null
      && (typeof expectedTurn !== 'number' || !Number.isInteger(expectedTurn) || expectedTurn < 0)) {
      sendJson(res, 400, { code: 'bad-request', message: 'expectedTurn must be a non-negative integer when provided' })
      return
    }

    const outcome = await coordinator.suggest(sessionId, expectedTurn ?? undefined, {
      requireLiveCompletion: requireLiveCompletion === true,
    })
    ctx.logger?.info?.('next-cue suggest ' + outcome.status + (outcome.reason ? ' (' + outcome.reason + ')' : ''))
    sendJson(res, 200, outcome)
  }
}

async function modelsOf(llm, providerId) {
  if (typeof llm?.listModels !== 'function') return []
  let timer = null
  try {
    const models = await Promise.race([
      Promise.resolve(llm.listModels(providerId)),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('CATALOG_TIMEOUT')), CATALOG_TIMEOUT)
        timer.unref?.()
      }),
    ])
    if (!Array.isArray(models)) return []
    return models
      .filter(model => model && typeof model.id === 'string' && model.id.trim() !== '')
      .map(model => ({
        id: model.id,
        name: typeof model.name === 'string' && model.name.trim() !== '' ? model.name : model.id,
      }))
  } catch {
    return []
  } finally {
    if (timer !== null) clearTimeout(timer)
  }
}

async function catalog(ctx) {
  const llm = service(ctx, 'llm')
  const providers = typeof llm?.listProviders === 'function' ? llm.listProviders() : []
  if (!Array.isArray(providers) || providers.length === 0) return []
  return Promise.all(
    providers
      .filter(provider => provider && typeof provider.id === 'string' && provider.id.trim() !== '')
      .map(async provider => ({
        id: provider.id,
        name: typeof provider.name === 'string' && provider.name.trim() !== '' ? provider.name : provider.id,
        models: await modelsOf(llm, provider.id),
      })),
  )
}

function publicConfig(resolved) {
  return {
    maxInputBytes: resolved.maxInputBytes,
    maxOutputTokens: resolved.maxOutputTokens,
    timeoutMs: resolved.timeoutMs,
    provider: resolved.provider ?? null,
    model: resolved.model ?? null,
  }
}

/** Whether this profile can persist plugin configuration from the UI. */
function editableEntry(ctx) {
  const entry = ctx?.fiber?.entry
  const editor = service(ctx, 'configEditor')
  if (entry === undefined || typeof editor?.edit !== 'function') return null
  if (typeof editor.entries === 'function' && !editor.entries().includes(entry)) return null
  return { entry, editor }
}

/**
 * GET / POST /api/next-cue/config
 * @param {any} ctx
 * @param {import('./host.js').Coordinator} coordinator
 */
export function createConfigRouteHandler(ctx, coordinator) {
  return async function handleConfig(req, res) {
    if (!authorized(ctx, req, res)) return

    if (req.method === 'GET') {
      const selection = service(ctx, 'agentDefaultModel')?.currentSelection?.()
      sendJson(res, 200, {
        config: publicConfig(coordinator.config),
        defaults: DEFAULT_HOST_CONFIG,
        maxTimeoutMs: TIMEOUT_CEILING,
        editable: editableEntry(ctx) !== null,
        providers: await catalog(ctx),
        defaultRoute: selection
          && typeof selection.provider === 'string' && selection.provider.length > 0
          && typeof selection.model === 'string' && selection.model.length > 0
          ? { provider: selection.provider, model: selection.model }
          : null,
      })
      return
    }

    if (req.method !== 'POST') return methodOnly(res, 'GET, POST')
    if (!isJson(req)) return rejectNonJson(res)

    const body = await takeBody(req, res)
    if (body === null) return

    const candidate = {}
    for (const [key, value] of Object.entries(body)) {
      if ((key === 'provider' || key === 'model') && value === null) continue
      candidate[key] = value
    }

    let resolved
    try {
      resolved = resolveHostConfig(candidate)
    } catch (error) {
      sendJson(res, 400, { code: 'invalid-config', message: error instanceof Error ? error.message : String(error) })
      return
    }

    const target = editableEntry(ctx)
    if (target === null) {
      sendJson(res, 409, {
        code: 'config-editor-unavailable',
        message: 'Configuration cannot be saved in this profile',
      })
      return
    }

    const persisted = {
      maxInputBytes: resolved.maxInputBytes,
      maxOutputTokens: resolved.maxOutputTokens,
      timeoutMs: resolved.timeoutMs,
      ...(resolved.provider !== undefined && resolved.model !== undefined
        ? { provider: resolved.provider, model: resolved.model }
        : {}),
    }

    try {
      await target.editor.edit(target.entry, () => ({ ...persisted }))
    } catch (error) {
      sendJson(res, 409, { code: 'save-rejected', message: error instanceof Error ? error.message : String(error) })
      return
    }

    coordinator.updateConfig(persisted)
    sendJson(res, 200, { ok: true, config: publicConfig(resolved) })
  }
}

/** Create the coordinator used by the plugin entry and both route handlers. */
export function createSuggestionCoordinator(ctx, rawConfig = {}) {
  return new Coordinator(ctx, rawConfig)
}
