import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { collectStageFacts, planSuggestion, suggestDelivery, readGitStatus, parseGitStatus } from '../src/stage.js'
import { createSuggestionCoordinator } from '../src/host.js'
import { createClientSuggestionMachine } from '../src/client-core.js'
import { agentStub } from './fixtures.js'

const event = (type, data) => ({ type, data })
const todo = (...todos) => event('todo/write', { todos })
const task = (content, status) => ({ content, status })
const call = (callId, name, command, step, extra) => event('tool/call', { callId, name, step, arguments: { command, ...extra } })
const result = (toolCallId, text = '', extra) => event('tool/result', { message: { toolCallId, content: [{ type: 'text', text }] }, ...extra })
const edit = [call('edit', 'apply_patch', '', 1), result('edit')]
const verify = (command, output, extra) => [call('test', 'bash', command, 2), result('test', output, extra)]
const context = { chinese: true, cwd: '/not-a-plugin-test-repository' }

test('F1: latest durable todo snapshot wins; invalid snapshots and completed plans do not invent work', () => {
  const facts = collectStageFacts([todo(task('旧任务', 'pending')), todo(task('写文档', 'pending'), task('修复登录', 'in_progress'), task('已做', 'completed'))])
  assert.match(planSuggestion(facts, true, false), /还剩 2 项.*修复登录/)
  assert.match(planSuggestion(facts, false, true), /2 remaining.*refine the plan/)
  for (const snapshot of [todo(), todo(task('校验', 'completed')), todo(task('', 'pending')), todo(task('校验', 'invalid'))]) {
    assert.equal(planSuggestion(collectStageFacts([todo(task('旧任务', 'pending')), snapshot]), true, true), null)
  }
})

test('F2: command results, not the assistant summary or the call name, decide verification', async () => {
  const suggest = async events => suggestDelivery(collectStageFacts(events), context)
  assert.match(await suggest(edit), /回归测试/)
  assert.match(await suggest([...edit, ...verify('npm test', 'failure\n[exit code: 2]')]), /验证失败/)
  assert.match(await suggest([...edit, ...verify('pnpm test || true', '[Command finished with exit code 0]')]), /实际退出码/)
  assert.match(await suggest([...edit, ...verify('npm test', 'partial\n[still running after 100ms; moved to background job 1]', { meta: { cwd: context.cwd } })]), /实际退出码/)
  assert.match(await suggest([...edit, ...verify('npm test', 'printed success')]), /实际退出码/)
  assert.match(await suggest([...edit, ...verify('npm test', 'ignored\n[Command finished with exit code 0]', { error: { code: 'TOOL_ABORTED' } })]), /实际退出码/)
  assert.match(await suggest([...edit, verify('npm test', '')[0], result('unrelated', '[Command finished with exit code 0]')]), /实际退出码/)
  assert.match(await suggest([...edit, ...verify('rtk test --cmd "npm test"', '[Command finished with exit code 0]')]), /验证已通过/)
  assert.match(await suggest([...verify('npm test', '[Command finished with exit code 0]'), ...edit]), /回归测试/)
  assert.match(await suggest([...edit, ...verify('npm test', 'all tests passed', { meta: { cwd: '/different-project' } })]), /当前工作目录/)
  assert.equal(await suggest([edit[0], result('edit', 'denied', { error: { code: 'POLICY' } })]), null)
})

test('F3: a real temporary repository distinguishes uncommitted, ahead, divergent and synchronized states', async () => {
  const cwd = await mkdtemp(join(tmpdir(), 'dsh-next-stage-'))
  try {
    const git = (...argv) => execFileSync('git', argv, { cwd, stdio: 'pipe' })
    git('init', '-q', '-b', 'work')
    git('config', 'user.name', 'Plugin test')
    git('config', 'user.email', 'plugin-test@example.invalid')
    git('config', 'commit.gpgsign', 'false')
    git('config', 'core.hooksPath', '/dev/null')
    await writeFile(join(cwd, 'example.txt'), 'initial')
    git('add', 'example.txt')
    git('commit', '-qm', 'initial')
    const opts = { cwd, chinese: true }
    const tested = collectStageFacts(verify('npm test', 'tests passed', { meta: { cwd } }))
    assert.match(await suggestDelivery(tested, opts), /跟踪哪个远端/)
    git('branch', 'baseline')
    git('branch', '--set-upstream-to=baseline', 'work')
    await writeFile(join(cwd, 'example.txt'), 'updated')
    assert.match(await suggestDelivery(tested, opts), /哪些改动应该提交/)
    git('add', 'example.txt')
    git('commit', '-qm', 'change')
    assert.equal((await readGitStatus(cwd)).ahead, 1)
    assert.match(await suggestDelivery(tested, opts), /1 个提交.*确认后再推送/)
    await writeFile(join(cwd, 'extra.txt'), 'untracked')
    assert.match(await suggestDelivery(tested, opts), /哪些改动应该提交/)
    git('add', 'extra.txt')
    git('commit', '-qm', 'second change')
    git('switch', '-q', 'baseline')
    await writeFile(join(cwd, 'other.txt'), 'other change')
    git('add', 'other.txt')
    git('commit', '-qm', 'upstream change')
    git('switch', '-q', 'work')
    assert.match(await suggestDelivery(tested, opts), /暂不推送/)
    git('branch', '--set-upstream-to=baseline', 'work')
    git('update-ref', 'refs/heads/baseline', 'HEAD')
    const pushed = collectStageFacts([call('p', 'bash', 'git push', 3), result('p', '[Command finished with exit code 0]')])
    assert.match(await suggestDelivery(pushed, opts), /是否已有 PR[/]MR/)
    assert.equal(await suggestDelivery(tested, opts), null)
  } finally {
    await rm(cwd, { recursive: true, force: true })
  }
  assert.equal(parseGitStatus('## HEAD (no branch)\n'), null)
  assert.equal(parseGitStatus('## main...origin/main [gone]\n').tracking, false)
  assert.equal(parseGitStatus('## main...origin/main [ahead 1]\nUU example.txt\n').conflicted, true)
})

test('F4: coordinator returns rule results without an LLM route; Plan Mode never falls back to the model', async () => {
  let calls = 0
  const session = { snapshotEvents: () => events }
  const agent = { id: 's', status: 'idle', session }
  const start = event('turn/start', { turn: 1 })
  const ask = event('user/message', { source: { kind: 'user' }, content: [{ type: 'text', text: '继续开发' }] })
  const reply = event('assistant/message', { message: { content: [{ type: 'text', text: '已更新。' }] } })
  const end = event('turn/end', { turn: 1, reason: { kind: 'completed' } })
  let events = [start, ask, ...edit, reply, end]
  const coord = createSuggestionCoordinator({ agents: { get: () => agent }, get llm() { calls++; return null } })
  try {
    assert.match((await coord.suggest('s', 1)).suggestion, /回归测试/)
    events = [start, ask, event('plan/mode', { active: true }), ...edit, reply, end]
    assert.equal((await coord.suggest('s', 1)).status, 'none')
    events.splice(3, 0, todo(task('验证登录', 'in_progress')))
    const plan = await coord.suggest('s', 1)
    assert.equal(plan.kind, 'plan')
    assert.match(plan.suggestion, /验证登录/)
    assert.equal(calls, 0)
  } finally { coord.dispose() }
})

test('F5: Tab fills the visible plan suggestion; Enter and blocked keystrokes pass through', async () => {
  const machine = createClientSuggestionMachine({ fetchSuggestion: async () => ({ status: 'ready', turn: 1, kind: 'plan', suggestion: '继续验证登录' }) })
  const env = { sessionId: 's', draft: '', phase: 'plain', turnHint: 1, foreground: true, planActive: true }
  machine.sync(env)
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(machine.getVisibleSuggestion(), '继续验证登录')
  let draft = ''
  const key = (options = {}, overrides = {}) => {
    let prevented = false
    const consumed = machine.handleKeyDown({ key: 'Tab', preventDefault() { prevented = true }, ...options }, {
      isEditorFocused: true, liveEnv: { ...env, draft, ...overrides }, acceptDraft: text => { draft = text },
    })
    assert.equal(consumed, prevented)
    return consumed
  }
  assert.equal(key({ isComposing: true }), false)
  assert.equal(key({}, { popupOpen: true }), false)
  assert.equal(key({ shiftKey: true }), false)
  assert.equal(key({ key: 'Enter' }), false)
  assert.equal(key({ repeat: true }), false)
  assert.equal(draft, '')
  assert.equal(key(), true)
  assert.equal(draft, '继续验证登录')
  assert.equal(key({ key: 'Enter', repeat: true }), false)
  assert.equal(key(), false)
  assert.equal(key({ repeat: true }), false)
  machine.dispose()
})

test('F2: a run_code program that writes files counts as an edit for the rule layer', async () => {
  const build = code => [
    event('turn/start', { turn: 1 }),
    event('user/message', { source: { kind: 'user' }, content: [{ type: 'text', text: '帮我创建一个示例文件' }] }),
    event('step/start', { turn: 1, step: 1 }),
    event('tool/call', { callId: 'rc', name: 'run_code', step: 1, arguments: { code } }),
    result('rc', 'done'),
    event('assistant/message', { message: { content: [{ type: 'text', text: '已处理。' }] } }),
    event('turn/end', { turn: 1, reason: { kind: 'completed' } }),
  ]
  const suggest = async evs => suggestDelivery(collectStageFacts(evs), context)
  assert.match(await suggest(build('await tools.write({file_path: "demo.md", content: "hi"})')), /回归测试/)
  assert.match(await suggest(build('await tools.edit({file_path: "demo.md", old_string: "a", new_string: "b"})')), /回归测试/)
  assert.equal(await suggest(build('console.log(await tools.read({file_path: "a.md"}))')), null)
  assert.equal(await suggest(build('const name = "tools.write"; console.log(name)')), null)
})

test('F10: directory moves reset delivery evidence for both event names', () => {
  for (const type of ['workspace-root/change', 'working-directory/change']) {
    const facts = collectStageFacts([
      ...edit,
      ...verify('npm test', '[Command finished with exit code 0]'),
      event(type, { cwd: '/elsewhere' }),
    ])
    assert.equal(facts.change, -1, type + ' clears earlier edits')
    assert.equal(facts.verification, null, type + ' clears earlier verification')
  }
})

test('F10: the workspace-root/change event supplies the cwd when no workingDirectory service is mounted', async () => {
  const cwd = await mkdtemp(join(tmpdir(), 'next-cue-cwd-'))
  try {
    const git = (...argv) => execFileSync('git', argv, { cwd, stdio: 'pipe' })
    git('init', '-q', '-b', 'work')
    git('config', 'user.name', 'Plugin test')
    git('config', 'user.email', 'plugin-test@example.invalid')
    git('config', 'commit.gpgsign', 'false')
    git('config', 'core.hooksPath', '/dev/null')
    await writeFile(join(cwd, 'example.txt'), 'initial')
    git('add', 'example.txt')
    git('commit', '-qm', 'initial')
    await writeFile(join(cwd, 'dirty.txt'), 'uncommitted')

    const events = [
      event('turn/start', { turn: 1 }),
      event('user/message', { source: { kind: 'user' }, content: [{ type: 'text', text: '帮我修复登录超时问题' }] }),
      event('step/start', { turn: 1, step: 1 }),
      event('workspace-root/change', { cwd }),
      ...edit,
      ...verify('npm test', '[Command finished with exit code 0]', { meta: { cwd } }),
      event('assistant/message', { turn: 1, step: 2, message: { content: [{ type: 'text', text: '已修复，测试通过。' }] } }),
      event('turn/end', { turn: 1, reason: { kind: 'completed' } }),
    ]
    const { agent } = agentStub({ events, header: { cwd: '/definitely/not/the/repo' } })
    const coordinator = createSuggestionCoordinator({ agents: { get: () => agent } })
    try {
      const outcome = await coordinator.suggest('s1')
      assert.equal(outcome.status, 'ready')
      assert.match(outcome.suggestion, /变更文件清单|检查差异/)
      assert.doesNotMatch(outcome.suggestion, /交付状态/)
    } finally {
      coordinator.dispose()
    }
  } finally {
    await rm(cwd, { recursive: true, force: true })
  }
})
