/**
 * Browser entry for Next Cue.
 *
 * Wires the suggestion machine to the composer overlay and the Plugins-page
 * configuration card. All DOM knowledge lives in ./composer-dom.js, all card
 * rendering in ./config-card.js; this file only connects services.
 */

import {
  CONFIG_ENDPOINT,
  LOCALES,
  LOCALE_NS,
  PLUGIN_ID,
  SUGGEST_ENDPOINT,
  SUGGESTION_CSS,
  createClientSuggestionMachine,
  makeTranslator,
} from './client-core.js'
import {
  composerCard,
  composerMutationOptions,
  editorAcceptsInput,
  editorIn,
  gateSignature,
  isFocusInside,
  readComposerGates,
} from './composer-dom.js'
import { createConfigCard } from './config-card.js'

const NOOP_SUBSCRIBE = () => () => {}
const ALWAYS_FALSE = () => false
const ALWAYS_NULL = () => null

/** Turn a popup store into a [subscribe, getSnapshot] pair for useSyncExternalStore. */
function popupStore(store) {
  if (!store || typeof store.subscribe !== 'function' || typeof store.getSnapshot !== 'function') {
    return [NOOP_SUBSCRIBE, ALWAYS_FALSE]
  }
  return [fn => store.subscribe(fn), () => Boolean(store.getSnapshot()?.open)]
}

/** POST the suggestion request; transport failures resolve to null. */
function createSuggestionClient(fetchFn) {
  return function requestSuggestion(sessionId, expectedTurn, signal, options) {
    const body = { sessionId }
    if (typeof expectedTurn === 'number') body.expectedTurn = expectedTurn
    if (options?.requireLiveCompletion === true) body.requireLiveCompletion = true

    return fetchFn(SUGGEST_ENDPOINT, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    }).then(res => (res && res.ok ? res.json() : null))
  }
}

/** GET the current config; a 404 means the route is not mounted yet. */
function createConfigLoader(fetchFn) {
  return function loadConfig(signal) {
    return fetchFn(CONFIG_ENDPOINT, { method: 'GET', credentials: 'same-origin', signal })
      .then(async res => {
        if (!res || !res.ok) {
          if (res?.status === 404) {
            const error = new Error('HTTP 404')
            error.code = 'ROUTE_NOT_READY'
            throw error
          }
          let message = ''
          try {
            const body = await res?.json?.()
            if (typeof body?.message === 'string') message = body.message
          } catch {
            // Non-JSON error bodies fall back to the status line.
          }
          throw new Error(message || 'HTTP ' + (res?.status ?? 'error'))
        }
        return res.json()
      })
  }
}

/** POST a full config object; rejections carry the Host message when present. */
function createConfigSaver(fetchFn) {
  return function saveConfig(payload) {
    return fetchFn(CONFIG_ENDPOINT, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    }).then(async res => {
      if (!res || !res.ok) {
        const detail = await res?.json?.().catch(() => null)
        const message = typeof detail?.message === 'string' && detail.message !== ''
          ? detail.message
          : 'HTTP ' + (res?.status ?? 'error')
        throw new Error(message)
      }
      return res.json()
    })
  }
}

/**
 * Build the Cordis client plugin definition.
 * @param {any} React
 * @param {{ fetchImpl?: typeof fetch }} [options]
 */
export function createClientPlugin(React, options = {}) {
  const h = React.createElement
  const fetchFn = options.fetchImpl ?? ((...args) => globalThis.fetch(...args))
  const requestSuggestion = createSuggestionClient(fetchFn)
  const loadConfig = createConfigLoader(fetchFn)
  const saveConfig = createConfigSaver(fetchFn)

  return {
    name: 'next-cue',
    inject: ['slots', 'locale', 'sessions', 'jobs', 'layout', 'inputTriggers', 'commandUi'],

    apply(ctx) {
      const machine = createClientSuggestionMachine({ fetchSuggestion: requestSuggestion })
      const ConfigCard = createConfigCard(React, { fetchConfig: loadConfig, saveConfig })

      ctx.effect(() => () => machine.dispose(), 'next-cue: machine')

      // Sidebar observation arms background-completed sessions before they are opened.
      ctx.effect(() => {
        const list = (ctx.get?.('sessions') ?? ctx.sessions)?.list
        if (!list || typeof list.subscribe !== 'function' || typeof list.getSnapshot !== 'function') {
          return () => {}
        }
        const scan = () => {
          const byId = list.getSnapshot()?.byId
          if (!byId || typeof byId !== 'object') return
          for (const [id, row] of Object.entries(byId)) {
            if (row?.running === true) machine.noteSessionRunning(id)
          }
        }
        scan()
        return list.subscribe(scan)
      }, 'next-cue: background session observer')

      ctx.effect(() => ctx.locale.register(LOCALE_NS, LOCALES), 'next-cue: dictionaries')

      ctx.effect(() => {
        if (typeof document === 'undefined' || !document.head) return () => {}
        const style = document.createElement('style')
        style.setAttribute('data-dsh-plugin', PLUGIN_ID)
        style.textContent = SUGGESTION_CSS
        document.head.appendChild(style)
        return () => style.remove()
      }, 'next-cue: styles')

      /** Ghost preview anchored to the composer. */
      function ComposerOverlay(props) {
        const { sessionId, useSession, useInput, inputActions, useProjection, usePanelInfo, useAccess, t } = props

        const anchorRef = React.useRef(null)
        const actionsRef = React.useRef(inputActions)
        actionsRef.current = inputActions

        const [, forceRender] = React.useReducer(count => count + 1, 0)
        const [topOffset, setTopOffset] = React.useState(8)

        React.useEffect(() => machine.subscribe(() => forceRender()), [])

        // Optional popup stores scoped to this session.
        const popups = React.useMemo(() => {
          const sessions = ctx.get?.('sessions') ?? ctx.sessions
          const scope = sessionId && sessions?.scope ? sessions.scope(sessionId) : undefined
          if (!scope) return { trigger: undefined, command: undefined }
          let trigger
          let command
          try {
            trigger = (ctx.get?.('inputTriggers') ?? ctx.inputTriggers)?.sessionOf?.(scope)?.menu
          } catch {
            // The retained scope may be retiring; the DOM gate still covers open menus.
          }
          try {
            // 0.4 narrows CommandPopup's public face to dismiss(); state remains the
            // picker controller's live store where available, and DOM gates cover the rest.
            command = (ctx.get?.('commandUi') ?? ctx.commandUi)?.popupFor?.(scope)?.state
          } catch {
            // popupFor throws once the retained Session scope is gone.
          }
          return {
            trigger,
            command,
          }
        }, [sessionId])

        const [watchTrigger, readTrigger] = popupStore(popups.trigger)
        const triggerOpen = React.useSyncExternalStore(watchTrigger, readTrigger, ALWAYS_FALSE)
        const [watchCommand, readCommand] = popupStore(popups.command)
        const commandOpen = React.useSyncExternalStore(watchCommand, readCommand, ALWAYS_FALSE)

        const layoutPanel = (ctx.get?.('layout') ?? ctx.layout)?.panelInfo
        const panelFromHook = typeof usePanelInfo === 'function'
          ? usePanelInfo(info => info?.activePanelId ?? null)
          : undefined
        const panelFromStore = React.useSyncExternalStore(
          layoutPanel?.subscribe ? fn => layoutPanel.subscribe(fn) : NOOP_SUBSCRIBE,
          layoutPanel?.getSnapshot ? () => layoutPanel.getSnapshot()?.activePanelId ?? null : ALWAYS_NULL,
          ALWAYS_NULL,
        )
        const activePanelId = panelFromHook !== undefined ? panelFromHook : panelFromStore

        const promptAllowed = typeof useAccess === 'function' ? useAccess('session/prompt') !== false : true

        const running = (typeof useSession === 'function' ? useSession(s => s?.running) : false) ?? false
        const promptError = (typeof useSession === 'function' ? useSession(s => s?.promptError) : null) ?? null
        const pendingCount = (typeof useSession === 'function' ? useSession(s => s?.pendingSubmissions?.length ?? 0) : 0) ?? 0
        const subagent = (typeof useSession === 'function' ? useSession(s => s?.subagent) : null) ?? null
        const removed = (typeof useSession === 'function' ? useSession(s => s?.removed) : false) ?? false

        const retryable = (typeof useProjection === 'function' ? useProjection('conversationContinuation') : null) ?? null
        const outline = typeof useProjection === 'function' ? useProjection('turnOutline') : undefined
        const turnHint = Array.isArray(outline) && outline.length > 0 ? outline[outline.length - 1]?.turn : undefined

        const input = typeof useInput === 'function' ? useInput(s => s) : undefined
        const draft = input?.draft ?? ''
        const draftRev = input?.draftRev ?? 0
        const hasAttachments = (input?.attachmentIds?.length ?? 0) > 0
        const hasStructured = (input?.occurrences?.length ?? 0) > 0 || (input?.quotes?.length ?? 0) > 0
        const phase = input?.phase ?? 'plain'
        const queueLen = input?.queue?.length ?? 0

        const plan = typeof useProjection === 'function' ? useProjection('plan') : undefined
        const planActive = Boolean(
          plan && typeof plan === 'object' ? (plan.pending ? !plan.active : plan.active) : plan === true,
        )
        const goal = typeof useProjection === 'function' ? useProjection('goal') : undefined
        const goalActive = Boolean(goal?.goal?.phase === 'active')

        const catalog = typeof useProjection === 'function' ? useProjection('subagentCatalog') : undefined
        const sessionsList = (ctx.get?.('sessions') ?? ctx.sessions)?.list
        const hasCatalogEntries = Array.isArray(catalog) && catalog.length > 0
        const watchSessions = React.useMemo(
          () => (sessionsList?.subscribe && hasCatalogEntries ? fn => sessionsList.subscribe(fn) : NOOP_SUBSCRIBE),
          [sessionsList, hasCatalogEntries],
        )
        const subagentRunning = React.useSyncExternalStore(
          watchSessions,
          () => {
            if (!hasCatalogEntries) return false
            if (catalog.some(entry => entry?.activity === 'running')) return true
            const byId = sessionsList?.getSnapshot?.()?.byId
            if (!byId || typeof byId !== 'object') return false
            return catalog.some(entry => entry?.id && byId[entry.id]?.running === true)
          },
          ALWAYS_FALSE,
        )

        const jobsService = ctx.get?.('jobs') ?? ctx.jobs
        const jobsState = jobsService?.state
        // 0.4 streams a session's job roster only while a consumer watches it.
        // Keep our own reference so background-job gating works with the panel closed.
        React.useEffect(() => {
          if (!sessionId || typeof jobsService?.watchRows !== 'function') return undefined
          const release = jobsService.watchRows(sessionId)
          return typeof release === 'function' ? release : undefined
        }, [jobsService, sessionId])
        const watchJobs = React.useMemo(
          () => (jobsState?.subscribe && sessionId ? fn => jobsState.subscribe(fn) : NOOP_SUBSCRIBE),
          [jobsState, sessionId],
        )
        const jobRunning = React.useSyncExternalStore(
          watchJobs,
          () => {
            if (!sessionId) return false
            const rows = jobsState?.getSnapshot?.()?.rows?.[sessionId]
            return Array.isArray(rows) && rows.some(row => row && (row.status === 'running' || row.status === 'stopping'))
          },
          ALWAYS_FALSE,
        )

        const buildEnv = anchorNode => {
          const gates = readComposerGates(anchorNode)
          return {
            sessionId: typeof sessionId === 'string' ? sessionId : '',
            foreground: activePanelId === null && !removed && subagent === null
              && input !== undefined && inputActions !== undefined,
            promptAllowed,
            editorEditable: gates.editable,
            composerTakenOver: gates.takenOver,
            planActive,
            goalActive,
            backgroundWorkRunning: subagentRunning || jobRunning,
            running,
            hasError: promptError !== null || retryable !== null,
            submissionPending: pendingCount > 0 || queueLen > 0,
            draft,
            draftRev,
            hasAttachments,
            hasInlineDecorators: hasStructured || gates.decorated,
            phase,
            popupOpen: triggerOpen || commandOpen || gates.popupOpen,
            composing: gates.composing,
            turnHint,
          }
        }

        const env = buildEnv(anchorRef.current)
        const buildRef = React.useRef(buildEnv)
        buildRef.current = buildEnv

        const acceptDraft = text => {
          const actions = actionsRef.current
          if (typeof actions?.setDraft !== 'function') return
          actions.setDraft(text)
          actions.persistDraft?.()
        }

        const focusComposer = () => {
          const editor = editorIn(composerCard(anchorRef.current))
          if (!editor || !editorAcceptsInput(editor)) return
          const card = composerCard(anchorRef.current)
          const active = card?.ownerDocument?.activeElement
            ?? (typeof document !== 'undefined' ? document.activeElement : null)
          if (active !== editor) {
            try {
              editor.focus({ preventScroll: true })
            } catch {
              editor.focus()
            }
          }
        }

        React.useEffect(() => {
          machine.sync(buildRef.current(anchorRef.current))
        })

        React.useLayoutEffect(() => {
          const card = composerCard(anchorRef.current)
          const scrollBox = card?.querySelector?.('[data-input-scroll]')
          if (!scrollBox) return undefined
          const measure = () => {
            if (typeof scrollBox.offsetTop === 'number') setTopOffset(scrollBox.offsetTop)
          }
          measure()
          if (typeof ResizeObserver !== 'function') return undefined
          const observer = new ResizeObserver(measure)
          observer.observe(card)
          return () => observer.disconnect()
        }, [sessionId])

        // DOM-only gates (blocked editor, inline chips, takeover) bypass React state.
        React.useEffect(() => {
          if (typeof MutationObserver !== 'function') return undefined
          const anchor = anchorRef.current
          const card = composerCard(anchor)
          if (!card) return undefined

          let lastSignature = gateSignature(anchor)
          const observer = new MutationObserver(() => {
            const next = gateSignature(anchor)
            if (next === lastSignature) return
            lastSignature = next
            forceRender()
          })

          const watch = composerMutationOptions(card)
          observer.observe(card, watch.main)
          if (watch.takeover) observer.observe(watch.takeover.target, watch.takeover.options)
          return () => observer.disconnect()
        }, [sessionId])

        React.useEffect(() => {
          const card = composerCard(anchorRef.current)
          if (!card) return undefined

          const onKeyDown = event => {
            if (event.key !== 'Tab' && event.key !== 'ArrowRight') return
            const liveEnv = buildRef.current(anchorRef.current)
            if (liveEnv.popupOpen || typeof actionsRef.current?.setDraft !== 'function') return
            const editor = editorIn(card)
            const active = card.ownerDocument?.activeElement
              ?? (typeof document !== 'undefined' ? document.activeElement : null)
            machine.handleKeyDown(event, {
              isEditorFocused: isFocusInside(editor, active),
              liveEnv,
              acceptDraft,
            })
          }

          card.addEventListener('keydown', onKeyDown, false)
          return () => card.removeEventListener('keydown', onKeyDown, false)
        }, [sessionId])

        const onBadgeMouseDown = event => {
          // Keep editor focus on press without cancelling the follow-up click on touch.
          event?.preventDefault?.()
          event?.stopPropagation?.()
        }

        const onBadgeClick = event => {
          event?.preventDefault?.()
          event?.stopPropagation?.()
          const liveEnv = buildRef.current(anchorRef.current)
          if (liveEnv.popupOpen) return
          machine.acceptSuggestion({ liveEnv, acceptDraft, focusEditor: focusComposer })
        }

        const text = machine.getVisibleSuggestion(env)
        const translate = makeTranslator(t)
        const acceptLabel = translate('accept.label')

        return h(
          'div',
          { ref: anchorRef, 'data-cue-anchor': '', style: { position: 'static', width: 0, height: 0 } },
          text === null
            ? null
            : h(
                'div',
                {
                  className: 'dsh-cue-ghost',
                  'data-next-cue-active': '',
                  style: { top: String(topOffset) + 'px' },
                  'aria-label': translate('preview.aria', { text }),
                },
                h('span', { className: 'dsh-cue-text' }, text),
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'dsh-cue-kbd',
                    'data-cue-accept': '',
                    tabIndex: -1,
                    'aria-label': acceptLabel,
                    title: acceptLabel,
                    onMouseDown: onBadgeMouseDown,
                    onClick: onBadgeClick,
                  },
                  translate('tab.hint'),
                ),
              ),
        )
      }

      ctx.effect(
        () => ctx.slots.inject('plugins.bundle.config', () =>
          ctx.slots.register(
            { name: 'plugins.bundle.config', key: PLUGIN_ID, locale: LOCALE_NS },
            ConfigCard,
          )),
        'next-cue: bundle config registration',
      )

      ctx.effect(
        () => ctx.slots.inject('conversation.input.overlay', () =>
          ctx.slots.register(
            { name: 'conversation.input.overlay', id: 'next-cue', order: 20, locale: LOCALE_NS },
            ComposerOverlay,
          )),
        'next-cue: slot registration',
      )
    },
  }
}
