/**
 * Host entry for Next Cue.
 *
 * The plugin owns one coordinator per profile and wires it to three harness
 * signals: session events (turn boundaries), agent status (subagent lineage),
 * and session disposal. Everything else lives behind the coordinator.
 */

import {
  CONFIG_ROUTE_PATH,
  SUGGEST_ROUTE_PATH,
  HostConfigSchema,
  createConfigRouteHandler,
  createSuggestionCoordinator,
  createSuggestRouteHandler,
} from './src/host.js'

export const name = 'next-cue'
export const inject = ['webServer', 'connection', 'agents', 'llm']
export const Config = HostConfigSchema

/** Walk the subagent ancestry of a starting session id. */
function* lineage(ctx, agent) {
  const seen = new Set()
  let current = agent
  while (current?.session?.header?.origin === 'subagent'
    && typeof current.session.header.parentSession === 'string'
    && !seen.has(current.session.header.parentSession)) {
    const parentId = current.session.header.parentSession
    seen.add(parentId)
    yield parentId
    current = ctx.agents?.get?.(parentId)
  }
}

/**
 * @param {any} ctx - Host Cordis context.
 * @param {Record<string, unknown> | undefined} config - Optional plugin configuration.
 */
export function apply(ctx, config) {
  const coordinator = createSuggestionCoordinator(ctx, config)

  ctx.effect(() => () => coordinator.dispose(), 'next-cue: coordinator')

  const routes = [
    [SUGGEST_ROUTE_PATH, createSuggestRouteHandler(ctx, coordinator)],
    [CONFIG_ROUTE_PATH, createConfigRouteHandler(ctx, coordinator)],
  ]
  for (const [path, handler] of routes) {
    ctx.effect(
      // WebServer defaults to required authentication; state it explicitly so the
      // two routes keep asking for a live Peer on 0.4 while older cores ignore it.
      () => ctx.webServer.register({ kind: 'exact', path, handler, auth: 'required' }),
      'next-cue: route ' + path,
    )
  }

  ctx.on('session/event', (session, event) => {
    const id = session?.id
    if (typeof id !== 'string' || session?.header?.origin === 'subagent') return

    if (event?.type === 'turn/start') {
      coordinator.abortSessionInflight(id)
    } else if (event?.type === 'turn/end') {
      const turn = event.data?.turn
      if (event.data?.reason?.kind === 'completed' && typeof turn === 'number') {
        coordinator.markLiveTurnCompleted(id, turn)
      } else {
        coordinator.clearLiveTurnCompleted(id)
      }
    }
  })

  ctx.on('agent/status', (payload) => {
    if (payload?.status !== 'running') return
    const started = payload.agent
    if (typeof started?.id !== 'string') return
    coordinator.abortSessionInflight(started.id)
    // A subagent starting work invalidates its ancestors' idle assumption too.
    for (const ancestorId of lineage(ctx, started)) coordinator.abortSessionInflight(ancestorId)
  })

  ctx.on('session/disposed', (session) => {
    if (typeof session?.id === 'string') coordinator.purgeSession(session.id)
  })
}
