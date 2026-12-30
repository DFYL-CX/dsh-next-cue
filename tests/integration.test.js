import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { dirname, resolve } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

import { apply as applyHostPlugin } from '../index.js'
import { generateClientBundle } from '../scripts/build-client.mjs'
import { SUGGESTION_CSS } from '../src/client-core.js'
import { createClientPlugin } from '../src/client-entry.js'
import { completedTurn } from './fixtures.js'
import { createComposerDom, createHarness, keyEvent } from './dom-harness.js'

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const read = relative => readFileSync(resolve(rootDir, relative), 'utf8')

test('the published bundle stays consistent with its sources', () => {
  assert.equal(read('client.js'), generateClientBundle())

  const pkg = JSON.parse(read('package.json'))
  assert.equal(pkg.name, 'dsh-next-cue')
  assert.equal(pkg.version, '0.2.2')
  assert.match(pkg.engines.dsh, /\^0\.4\.0-rc\.2/)
  assert.equal(pkg.dsh.bundle.patch, './cordis.patch.yml')
  assert.equal(pkg.dsh.client.platform, 'web')
  assert.equal(pkg.maintainers[0].name, 'DFYL-CX')

  // The bundle declares package dependencies; the runtime services live on the plugin object.
  assert.ok(Array.isArray(pkg.dsh.client.inject) && pkg.dsh.client.inject.length > 0)
  const declared = createClientPlugin({ createElement: () => null }).inject
  for (const service of ['slots', 'locale', 'sessions', 'jobs', 'layout', 'inputTriggers', 'commandUi']) {
    assert.ok(declared.includes(service), 'plugin must inject ' + service)
  }

  const zh = JSON.parse(read('locale/zh.json'))
  const en = JSON.parse(read('locale/en.json'))
  assert.equal(zh.meta.title, '下一招')
  assert.equal(en.meta.title, 'Next Cue')
  assert.ok(zh.meta.description.length > 200 && en.meta.description.length > 200)
  assert.match(read('docs/DETAIL.zh.md'), /Tab/)

  const icon = read('icon.svg')
  assert.match(icon, /viewBox="0 0 36 36"/)
  assert.doesNotMatch(icon, /<(?:script|style|text|image|foreignObject)\b/i)
  assert.match(read('cordis.patch.yml'), /maxInputBytes:\s*12000/)

  assert.doesNotMatch(SUGGESTION_CSS, /#[0-9a-fA-F]{3,8}\b|rgba?\(/u)
  assert.match(SUGGESTION_CSS, /var\(--dsw-/)
  assert.match(SUGGESTION_CSS, /\.dsh-cue-ghost\s*\{[\s\S]*?\bz-index:\s*([1-9]\d?)\s*;/u)
  assert.match(SUGGESTION_CSS, /\.dsh-cue-kbd\s*\{[\s\S]*?\bpointer-events:\s*auto\s*;/u)
  assert.match(SUGGESTION_CSS, /\.dsh-cue-cfg-control\s*\{/)
  assert.match(SUGGESTION_CSS, /\.dsh-cue-cfg-btn-primary\s*\{/)
})

test('client.js loads through the harness module loader', () => {
  let descriptor = null
  vm.runInNewContext(read('client.js'), {
    window: { __ModuleLoader__: { load: value => { descriptor = value } } },
    globalThis: {},
  })
  assert.ok(descriptor)
  assert.equal(descriptor.id, 'dsh-next-cue')
  assert.equal(typeof descriptor.factory, 'function')
  const plugin = descriptor.factory(() => ({}))
  assert.equal(plugin.name, 'next-cue')
})

test('a finished turn travels over real HTTP into an editable draft', async () => {
  const routes = new Map()
  // No tool evidence, so the request reaches the model path.
  const events = completedTurn({ tools: [] })
  const agent = {
    id: 'live-1',
    status: 'idle',
    inbox: { nextTurn: [], nextStep: [] },
    model: { current: () => ({ provider: 'deepseek', model: 'deepseek-chat' }) },
    session: { id: 'live-1', header: {}, snapshotEvents: () => events },
  }
  let modelCalls = 0

  applyHostPlugin({
    effect: fn => { const cleanup = fn(); return cleanup },
    on: () => () => {},
    connection: { requestRejection: () => undefined },
    webServer: { register: ({ path, handler }) => { routes.set(path, handler); return () => routes.delete(path) } },
    agents: { get: id => (id === 'live-1' ? agent : undefined) },
    llm: {
      async prepareCall(config) {
        modelCalls += 1
        return {
          config,
          async *stream() {
            yield { type: 'text-delta', index: 0, text: '运行相关回归测试' }
            yield { type: 'finish', reason: { kind: 'stop' } }
          },
        }
      },
    },
  }, { timeoutMs: 2000 })

  const server = createServer(async (req, res) => {
    const handler = routes.get(new URL(req.url ?? '/', 'http://127.0.0.1').pathname)
    if (!handler) { res.statusCode = 404; res.end(); return }
    await handler(req, res)
  })
  await new Promise(done => server.listen(0, '127.0.0.1', done))
  const baseUrl = 'http://127.0.0.1:' + server.address().port

  const harness = createHarness()
  const dom = createComposerDom()
  const effects = []
  let overlay = null
  const plugin = createClientPlugin(harness.React, {
    fetchImpl: (path, init) => fetch(baseUrl + path, init),
  })
  plugin.apply({
    effect(fn) { const cleanup = fn(); if (typeof cleanup === 'function') effects.push(cleanup); return cleanup },
    get: () => undefined,
    locale: { register: () => () => {} },
    slots: {
      inject: (_key, callback) => callback(),
      register: (_meta, component) => {
        if (_meta.name === 'conversation.input.overlay') overlay = component
        return () => { overlay = null }
      },
    },
  })

  const submitted = []
  const actions = {
    draft: '',
    setDraft(value) { this.draft = value },
    persistDraft() {},
    submit() { if (this.draft.trim() !== '') { submitted.push(this.draft); this.draft = '' } },
  }

  // The machine only treats a turn as live after seeing the session run.
  let running = true
  const paint = () => harness.render(overlay, {
    sessionId: 'live-1',
    useSession: select => select({ running, promptError: null, pendingSubmissions: [], subagent: null, removed: false }),
    useInput: select => select({ draft: actions.draft, draftRev: 0, attachmentIds: [], phase: 'plain', queue: [] }),
    inputActions: actions,
    useProjection: key => (key === 'turnOutline' ? [{ turn: 1 }] : null),
    usePanelInfo: select => select({ activePanelId: null }),
    useAccess: () => true,
  }, dom.anchor)

  try {
    paint()
    running = false

    let ghost = null
    const deadline = Date.now() + 2000
    while (Date.now() < deadline) {
      ghost = paint().children[0]
      if (ghost) break
      await new Promise(resolve => setTimeout(resolve, 20))
    }
    assert.ok(ghost, 'the overlay should render the HTTP suggestion')
    assert.equal(ghost.children[0].children[0], '运行相关回归测试')
    assert.equal(modelCalls, 1)

    dom.doc.activeElement = dom.editor
    const tab = keyEvent('Tab')
    dom.dispatchKey('keydown', tab)
    assert.equal(tab.defaultPrevented, true)
    assert.equal(actions.draft, '运行相关回归测试')
    assert.equal(submitted.length, 0)

    actions.submit()
    assert.deepEqual(submitted, ['运行相关回归测试'])
  } finally {
    harness.unmount()
    for (const cleanup of effects.splice(0)) cleanup()
    await new Promise(done => server.close(done))
  }
})

test('a failed suggestion request leaves the composer untouched', async () => {
  const harness = createHarness()
  const dom = createComposerDom()
  let overlay = null
  const plugin = createClientPlugin(harness.React, {
    fetchImpl: async () => ({ ok: false, status: 500, json: async () => ({}) }),
  })
  plugin.apply({
    effect: fn => { fn(); return () => {} },
    get: () => undefined,
    locale: { register: () => () => {} },
    slots: {
      inject: (_key, callback) => callback(),
      register: (_meta, component) => { overlay = component; return () => {} },
    },
  })

  const paint = () => harness.render(overlay, {
    sessionId: 's1',
    useSession: select => select({ running: false, promptError: null, pendingSubmissions: [], subagent: null, removed: false }),
    useInput: select => select({ draft: '', draftRev: 0, attachmentIds: [], phase: 'plain', queue: [] }),
    inputActions: { setDraft() {}, persistDraft() {}, submit() {} },
    useProjection: key => (key === 'turnOutline' ? [{ turn: 1 }] : null),
    usePanelInfo: select => select({ activePanelId: null }),
    useAccess: () => true,
  }, dom.anchor)

  try {
    paint()
    await new Promise(resolve => setTimeout(resolve, 60))
    assert.equal(paint().children[0], null)
    const tab = keyEvent('Tab')
    dom.dispatchKey('keydown', tab)
    assert.equal(tab.defaultPrevented, false)
  } finally {
    harness.unmount()
  }
})
