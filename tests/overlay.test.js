import assert from 'node:assert/strict'
import test from 'node:test'

import { createClientSuggestionMachine } from '../src/client-core.js'
import { resolveInitialState } from '../src/config-card.js'
import { createClientPlugin } from '../src/client-entry.js'
import { createComposerDom, createHarness, installMutationObserver, keyEvent } from './dom-harness.js'

/** Mount the plugin's overlay with a controllable session/input state. */
function mountOverlay({ suggestion = '运行相关回归测试', services = {} } = {}) {
  const harness = createHarness()
  const dom = createComposerDom()
  const effects = []
  let overlay = null
  let requests = 0

  const plugin = createClientPlugin(harness.React, {
    fetchImpl: async () => {
      requests += 1
      return { ok: true, json: async () => ({ status: 'ready', turn: 1, suggestion }) }
    },
  })

  plugin.apply({
    effect(fn) {
      const cleanup = fn()
      if (typeof cleanup === 'function') effects.push(cleanup)
      return cleanup
    },
    get: () => undefined,
    locale: { register: () => () => {} },
    ...services,
    slots: {
      inject: (_key, callback) => callback(),
      register: (_meta, component) => {
        if (_meta.name === 'conversation.input.overlay') overlay = component
        return () => { overlay = null }
      },
    },
  })

  const state = {
    running: false,
    draft: '',
    rev: 0,
    plan: null,
    promptError: null,
  }
  const submitted = []
  const actions = {
    setDraft(value) { state.draft = value; state.rev += 1 },
    persistDraft() {},
    submit() {
      if (state.draft.trim() === '') return
      submitted.push(state.draft)
      state.draft = ''
      state.rev += 1
    },
  }

  const paint = () => harness.render(overlay, {
    sessionId: 's1',
    useSession: select => select({
      running: state.running,
      promptError: state.promptError,
      pendingSubmissions: [],
      subagent: null,
      removed: false,
    }),
    useInput: select => select({ draft: state.draft, draftRev: state.rev, attachmentIds: [], phase: 'plain', queue: [] }),
    inputActions: actions,
    useProjection: key => {
      if (key === 'turnOutline') return [{ turn: 1 }]
      if (key === 'plan') return state.plan
      return null
    },
    usePanelInfo: select => select({ activePanelId: null }),
    useAccess: () => true,
  }, dom.anchor)

  return {
    dom, harness, paint, state, submitted, actions,
    requests: () => requests,
    cleanup: () => { harness.unmount(); for (const c of effects.splice(0)) c() },
    ghost: () => paint().children[0],
    badge: () => paint().children[0]?.children[1],
  }
}

const flush = () => new Promise(resolve => setImmediate(resolve))

test('a finished turn shows the ghost and Tab fills the draft without sending', async () => {
  const ui = mountOverlay()
  ui.paint()
  await flush()
  const ghost = ui.ghost()
  assert.ok(ghost, 'ghost should render after the turn completes')
  assert.equal(ghost.props['data-next-cue-active'], '')
  assert.equal(ghost.children[0].children[0], '运行相关回归测试')
  assert.equal(ui.requests(), 1)

  ui.dom.doc.activeElement = ui.dom.editor
  const tab = keyEvent('Tab')
  ui.dom.dispatchKey('keydown', tab)
  assert.equal(tab.defaultPrevented, true)
  assert.equal(ui.state.draft, '运行相关回归测试')
  assert.equal(ui.submitted.length, 0, 'accept must never submit')
  ui.cleanup()
})

test('ArrowRight accepts on an empty composer while Enter stays with the host', async () => {
  const ui = mountOverlay()
  ui.paint()
  await flush()
  ui.dom.doc.activeElement = ui.dom.editor

  const enter = keyEvent('Enter')
  ui.dom.dispatchKey('keydown', enter)
  assert.equal(enter.defaultPrevented, false)

  const arrow = keyEvent('ArrowRight')
  ui.dom.dispatchKey('keydown', arrow)
  assert.equal(arrow.defaultPrevented, true)
  assert.equal(ui.state.draft, '运行相关回归测试')
  ui.cleanup()
})

test('typing hides the ghost and clearing restores it without another request', async () => {
  const ui = mountOverlay()
  ui.paint()
  await flush()
  assert.ok(ui.ghost())

  ui.state.draft = '我在写点别的'
  ui.state.rev += 1
  assert.equal(ui.ghost(), null)

  ui.state.draft = ''
  ui.state.rev += 1
  assert.ok(ui.ghost())
  assert.equal(ui.requests(), 1)
  ui.cleanup()
})

test('the ghost yields to popups, unfocused editors and IME while composing', async () => {
  const ui = mountOverlay()
  ui.paint()
  await flush()

  ui.dom.setPopup(true)
  assert.equal(ui.ghost(), null)
  const blocked = keyEvent('Tab')
  ui.dom.dispatchKey('keydown', blocked)
  assert.equal(blocked.defaultPrevented, false)
  ui.dom.setPopup(false)

  ui.dom.doc.activeElement = null
  const unfocused = keyEvent('Tab')
  ui.dom.dispatchKey('keydown', unfocused)
  assert.equal(unfocused.defaultPrevented, false)

  ui.dom.doc.activeElement = ui.dom.editor
  const composing = keyEvent('Tab', { isComposing: true })
  ui.dom.dispatchKey('keydown', composing)
  assert.equal(composing.defaultPrevented, false)

  const shifted = keyEvent('Tab', { shiftKey: true })
  ui.dom.dispatchKey('keydown', shifted)
  assert.equal(shifted.defaultPrevented, false)
  ui.cleanup()
})

test('an open command picker hides the ghost through the DOM gate', async () => {
  const ui = mountOverlay()
  ui.paint()
  await flush()
  assert.ok(ui.ghost())

  ui.dom.setPopup(true, 'command')
  assert.equal(ui.ghost(), null)
  const blocked = keyEvent('Tab')
  ui.dom.dispatchKey('keydown', blocked)
  assert.equal(blocked.defaultPrevented, false)

  ui.dom.setPopup(false)
  assert.ok(ui.ghost())
  assert.equal(ui.requests(), 1)
  ui.cleanup()
})

test('background jobs are watched through the jobs service and hide the ghost', async () => {
  const watched = []
  const released = []
  const listeners = new Set()
  let row = { status: 'running' }
  const jobs = {
    watchRows(sessionId) {
      watched.push(sessionId)
      return () => { released.push(sessionId) }
    },
    state: {
      getSnapshot: () => ({ rows: { s1: row ? [row] : [] }, observed: {} }),
      subscribe(listener) {
        listeners.add(listener)
        return () => { listeners.delete(listener) }
      },
    },
  }
  const ui = mountOverlay({ services: { jobs } })
  ui.paint()
  await flush()
  assert.deepEqual(watched, ['s1'])
  assert.equal(ui.requests(), 0, 'a running background job defers the request')
  assert.equal(ui.ghost(), null)

  row = null
  for (const listener of listeners) listener()
  await flush()
  assert.equal(ui.requests(), 1)
  assert.equal(ui.ghost()?.children[0]?.children[0], '运行相关回归测试')

  ui.cleanup()
  assert.deepEqual(released, ['s1'])
})

test('the settings card falls back to the 12000-byte default', () => {
  const state = resolveInitialState({ config: {}, providers: [] })
  assert.equal(state.defaults.maxInputBytes, 12000)
  assert.equal(state.draft.maxInputBytes, '12000')
})

test('the badge accepts by click and restores editor focus', async () => {
  const ui = mountOverlay()
  ui.paint()
  await flush()

  const badge = ui.badge()
  assert.equal(badge.type, 'button')
  assert.equal(badge.props.tabIndex, -1)
  assert.equal(badge.children[0], 'Tab')

  ui.dom.doc.activeElement = null
  let prevented = false
  badge.props.onClick({ preventDefault() { prevented = true }, stopPropagation() {} })
  assert.equal(prevented, true)
  assert.equal(ui.state.draft, '运行相关回归测试')
  assert.equal(ui.submitted.length, 0)
  assert.ok(ui.dom.focusCount() > 0, 'click should focus the editor')
  ui.cleanup()
})

test('a DOM gate change re-renders without a new request', async () => {
  const observers = installMutationObserver()
  try {
    const ui = mountOverlay()
    ui.paint()
    await flush()

    ui.state.draft = '占位'
    ui.state.rev += 1
    assert.equal(ui.ghost(), null)

    ui.state.draft = ''
    ui.state.rev += 1
    assert.ok(ui.ghost())

    observers.fire()
    assert.ok(ui.ghost())
    assert.equal(ui.requests(), 1)
    ui.cleanup()
  } finally {
    observers.restore()
  }
})

test('plan mode only shows a plan-backed suggestion', async () => {
  const machine = createClientSuggestionMachine({
    fetchSuggestion: async () => ({ status: 'ready', turn: 1, suggestion: '继续验证登录', kind: 'plan' }),
  })
  const base = { sessionId: 's', draft: '', phase: 'plain', turnHint: 1, foreground: true }
  try {
    machine.sync({ ...base, planActive: true })
    await flush()
    assert.equal(machine.getVisibleSuggestion(), '继续验证登录')

    machine.sync({ ...base, planActive: false })
    assert.equal(machine.getVisibleSuggestion(), '继续验证登录')
  } finally {
    machine.dispose()
  }

  const plain = createClientSuggestionMachine({
    fetchSuggestion: async () => ({ status: 'ready', turn: 1, suggestion: '运行测试' }),
  })
  try {
    plain.sync({ ...base, planActive: false })
    await flush()
    assert.equal(plain.getVisibleSuggestion(), '运行测试')
    plain.sync({ ...base, planActive: true })
    assert.equal(plain.getVisibleSuggestion(), null, 'ordinary advice is hidden in plan mode')
  } finally {
    plain.dispose()
  }
})

test('sessions stay isolated and a superseded request is dropped', async () => {
  const seen = []
  let releaseFirst
  const machine = createClientSuggestionMachine({
    fetchSuggestion: (sessionId, turn) => {
      seen.push({ sessionId, turn })
      if (sessionId === 'a') return new Promise(resolve => { releaseFirst = resolve })
      return Promise.resolve({ status: 'ready', turn, suggestion: '会话 B 的建议' })
    },
  })
  const env = (sessionId, turn) => ({ sessionId, draft: '', phase: 'plain', turnHint: turn, foreground: true })

  try {
    machine.sync(env('a', 1))
    machine.sync(env('b', 5))
    await flush()
    assert.equal(machine.getVisibleSuggestion(), '会话 B 的建议')

    releaseFirst({ status: 'ready', turn: 1, suggestion: '会话 A 的迟到建议' })
    await flush()
    assert.equal(machine.getVisibleSuggestion(), '会话 B 的建议', 'no cross-session leak')

    machine.sync(env('a', 1))
    assert.equal(machine.getVisibleSuggestion(), '会话 A 的迟到建议', 'background results stay with their own session')
    assert.equal(seen.length, 2)
  } finally {
    machine.dispose()
  }
})

test('a new turn clears the suggestion and re-arms a single request', async () => {
  let calls = 0
  let turn = 1
  const machine = createClientSuggestionMachine({
    fetchSuggestion: async () => {
      calls += 1
      return { status: 'ready', turn, suggestion: '建议 ' + calls }
    },
  })
  const env = overrides => ({ sessionId: 's', draft: '', phase: 'plain', turnHint: turn, foreground: true, ...overrides })
  try {
    machine.sync(env({ running: true }))
    machine.sync(env({}))
    await flush()
    assert.equal(machine.getVisibleSuggestion(), '建议 1')

    turn = 2
    machine.sync(env({ running: true }))
    assert.equal(machine.getVisibleSuggestion(), null)
    machine.sync(env({}))
    await flush()
    assert.equal(machine.getVisibleSuggestion(), '建议 2')
    assert.equal(calls, 2)

    machine.sync(env({ draft: 'x' }))
    assert.equal(machine.getVisibleSuggestion(), null)
    machine.sync(env({}))
    assert.equal(machine.getVisibleSuggestion(), '建议 2', 'cached per turn, no extra call')
    assert.equal(calls, 2)
  } finally {
    machine.dispose()
  }
})
