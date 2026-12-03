import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createSuggestionCoordinator } from '../src/host.js'
import { createClientSuggestionMachine } from '../src/client-core.js'

const samples = [
  '好的，帮我提交到 2.4.0 分支，提交信息写清楚本次批量实体注解化改造的范围和验证结论',
  '帮我把这次的所有改动提交到 2.4.0 分支，提交信息按仓库惯例写清楚本次实体注解机制改造的内容（AST 变换修复、Team 纯注解化、@DbType 补齐），提交前先列一下变更文件清单让我确认。',
  '好的，就按方案一执行：帮我把 Team.groovy 的重复配置去掉改为纯注解声明，补齐 @DbType 注解支持，并修正 Mapping.groovy 里过时的优先级注释，完成后跑一下相关测试验证。',
]
const evt = (type, data) => ({ type, data })
const content = text => [{ type: 'text', text }]
const user = text => evt('user/message', { source: { kind: 'user' }, content: content(text) })
const reply = text => evt('assistant/message', { message: { content: content(text) } })
const run = (command, code = 0, cwd) => [
  evt('tool/call', { name: 'bash', step: 2, callId: 't', arguments: { command } }),
  evt('tool/result', { message: { toolCallId: 't', content: content('[Command finished with exit code ' + code + ']') }, ...(cwd ? { meta: { cwd } } : {}) }),
]
const options = [
  '### 方案一：纯注解化',
  '- 去掉 Team.groovy 的重复配置',
  '- 补齐 @DbType 并修正 Mapping.groovy 优先级注释',
  '### 方案二：兼容旧配置',
  '- 保留 Legacy.groovy',
].join('\n')

async function request({ text, previous, previousUser, final = '已整理执行要点，准备下一步。', cwd, signals = [], plan = false }) {
  const events = [
    ...(previousUser ? [user(previousUser)] : []),
    ...(previous ? [reply(previous)] : []),
    evt('turn/start', { turn: 1 }), user(text), ...signals, reply(final),
    evt('turn/end', { turn: 1, reason: { kind: 'completed' } }),
  ]
  let calls = 0
  const agent = { id: 's', status: 'idle', session: { header: { cwd }, snapshotEvents: () => events } }
  const coordinator = createSuggestionCoordinator({
    agents: { get: () => agent }, planMode: { get: () => ({ active: plan }) },
    get llm() { calls++; return undefined },
  })
  try { return { ...(await coordinator.suggest('s', 1)), calls } } finally { coordinator.dispose() }
}

async function withRepo(fn) {
  const cwd = await mkdtemp(join(tmpdir(), 'dsh-next-intent-'))
  try {
    const git = (...args) => execFileSync('git', args, { cwd, stdio: 'pipe' }).toString().trim()
    git('init', '-q', '-b', 'working-branch')
    git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', '-c', 'core.hooksPath=/dev/null', '-c', 'commit.gpgsign=false', 'commit', '--allow-empty', '-qm', 'base')
    const head = git('rev-parse', 'HEAD')
    await writeFile(join(cwd, 'Team.groovy'), '// task change')
    await writeFile(join(cwd, 'unrelated.txt'), 'not part of task')
    await fn(cwd, git)
    assert.equal(git('branch', '--show-current'), 'working-branch')
    assert.equal(git('rev-parse', 'HEAD'), head)
    assert.equal(git('diff', '--cached', '--name-only'), '')
  } finally { await rm(cwd, { recursive: true, force: true }) }
}

test('AC6 sample 1: names target branch, topic and verification in a confirmation-first draft', () => withRepo(async cwd => {
  const { suggestion, calls } = await request({ text: samples[0], cwd, signals: run('npm test', 0, cwd) })
  assert.match(suggestion, /先列出本次批量实体注解化改造.*等我确认后再提交到 2[.]4[.]0/)
  assert.match(suggestion, /按仓库惯例.*实际验证结论/)
  assert.doesNotMatch(suggestion, /working-branch|测试全绿|推送/)
  assert.equal(calls, 0)
}))

test('AC6 sample 2: preserves the three change items without including unrelated changes', () => withRepo(async cwd => {
  const { suggestion, calls } = await request({ text: samples[1], cwd, signals: run('npm test', 0, cwd) })
  assert.match(suggestion, /变更文件清单，排除无关改动，等我确认后再提交到 2[.]4[.]0/)
  assert.match(suggestion, /AST 变换修复、Team 纯注解化、@DbType 补齐/)
  assert.doesNotMatch(suggestion, /所有改动|unrelated[.]txt/)
  assert.equal(calls, 0)
}))

test('AC6 sample 3: takes the explicitly selected implementation scope and verification', () => withRepo(async cwd => {
  const { suggestion, calls } = await request({ text: samples[2], cwd, previous: options })
  assert.match(suggestion, /按方案一实施.*Team[.]groovy.*@DbType.*Mapping[.]groovy.*相关测试/u)
  assert.doesNotMatch(suggestion, /Legacy|提交/)
  assert.equal(calls, 0)
}))

test('AC6: a short selection expands only its preceding option; ambiguous and stale selections are skipped', async () => {
  const chosen = await request({ text: '就按方案一', previous: options })
  assert.match(chosen.suggestion, /Team[.]groovy.*@DbType.*Mapping[.]groovy.*相关测试/u)
  assert.doesNotMatch(chosen.suggestion, /Legacy/)
  for (const input of [
    { text: '方案一和方案二哪个好？', previous: options },
    { text: '按方案三来', previous: options },
    { text: '按方案一，但先别实施', previous: options },
    { text: '按方案一这办法执行，还是先讨论？', previous: options },
    { text: '按方案一', previous: options, final: '已完成修改。' },
    { text: '按方案一', previous: options, plan: true },
    { text: '按方案一', previous: '~~~markdown\n方案一：修复旧任务\n~~~' },
  ]) assert.equal((await request(input)).suggestion, null, input.text)
  const edited = await request({ text: '按方案一', previous: options, signals: [
    evt('tool/call', { name: 'edit', callId: 'e', step: 1 }),
    evt('tool/result', { message: { toolCallId: 'e', content: content('edited') } }),
  ] })
  assert.match(edited.suggestion, /回归测试/)
  assert.doesNotMatch(edited.suggestion, /按方案一实施/)
})

test('AC6: unchosen options stay neutral unless the current reply explicitly recommends one', async () => {
  const input = { text: '比较一下两种改造方案', final: options }
  assert.equal((await request(input)).suggestion, null)
  const final = options + '\n推荐方案一。'
  const offered = await request({ ...input, final })
  assert.match(offered.suggestion, /按方案一实施.*Team[.]groovy/)
  assert.doesNotMatch(offered.suggestion, /Legacy/)
  assert.equal(offered.calls, 0)
  assert.equal((await request({ text: '只讨论，不实施', final })).suggestion, null)
  assert.equal((await request({ ...input, final: '推荐方案一。', previous: options })).suggestion, null)
})

test('AC7: verification gates, explicit opt-out and missing target branch prevent overreach', () => withRepo(async (cwd, git) => {
  for (const [signals, expected] of [[run('npm test', 2, cwd), /验证失败/], [run('npm test || true', 0, cwd), /确认实际退出码/]]) {
    const outcome = await request({ text: samples[1], cwd, signals })
    assert.match(outcome.suggestion, expected)
    assert.doesNotMatch(outcome.suggestion, /再提交到/)
  }
  const suggest = (text, previousUser) => request({ text, previousUser, cwd, signals: run('npm test', 0, cwd) })
  assert.match((await suggest('先不要提交，只汇总测试')).suggestion, /暂不提交/)
  const followUp = (await suggest('再跑回归测试', samples[1])).suggestion
  assert.match(followUp, /本次实体注解机制改造.*AST 变换修复/)
  assert.doesNotMatch(followUp, /2[.]4[.]0|working-branch/)
  const otherDir = await request({ text: samples[1], cwd, signals: run('npm test', 0, '/another/repo') })
  assert.match(otherDir.suggestion, /当前工作目录/)
  git('clean', '-f', '--', 'Team.groovy', 'unrelated.txt')
  assert.doesNotMatch((await suggest(samples[1])).suggestion ?? '', /变更文件清单/)
}))

test('AC8: a long structured suggestion is accepted intact as an editable draft, not sent', async () => {
  const { suggestion } = await request({ text: samples[2] })
  assert.ok(suggestion.length > 90)
  const machine = createClientSuggestionMachine({ fetchSuggestion: async () => ({ status: 'ready', turn: 1, suggestion }) })
  try {
    const env = { sessionId: 's', foreground: true, phase: 'plain', draft: '', turnHint: 1 }
    machine.sync(env)
    await new Promise(resolve => setImmediate(resolve))
    let draft
    assert.equal(machine.handleKeyDown({ key: 'Tab' }, { isEditorFocused: true, liveEnv: env, acceptDraft: text => { draft = text } }), true)
    assert.equal(draft, suggestion)
    assert.match(draft, /相关测试验证。$/)
  } finally { machine.dispose() }
})

test('F10: a concrete confirmation offer becomes a complete user-voice draft', async () => {
  const final = '当前 Controller 按类型注入，不依赖 Bean 名。\n唯一需要同步的是 SysEntityAnnotationConfigTest.testUserInfo 中的断言。\n需要我现在按「补 @ServiceName(UserInfoService.class) + 同步测试断言」这个最小改动执行吗？'
  const outcome = await request({ text: '不配注解有什么影响？', final })
  assert.equal(outcome.suggestion, '好的，帮我补上 @ServiceName(UserInfoService.class)，并同步测试断言。')
  assert.equal(outcome.calls, 0)
  const english = await request({ text: 'What does the missing annotation affect?', final: 'Would you like me to add @ServiceName(UserInfoService.class) and update the test assertions and run the regression tests?' })
  assert.equal(english.suggestion, 'Yes, please add @ServiceName(UserInfoService.class), then update the test assertions, then run the regression tests.')
  assert.equal(english.calls, 0)
})

test('F11: do not turn ambiguous, read-only, or risky proposals into confirmation drafts', async () => {
  const final = '需要我现在按「补 @ServiceName(UserInfoService.class) + 同步测试断言」这个最小改动执行吗？'
  for (const input of [
    { text: '只分析，不改代码', final },
    { text: '解释影响', final, plan: true },
    { text: '解释影响', final: '需要我现在处理吗？' },
    { text: '解释影响', final: '需要我补 @ServiceName() 或者补 @ServiceName(UserInfoService.class) 吗？' },
    { text: '解释影响', final: '需要我补 @ServiceName() 并推送吗？' },
    { text: '解释影响', final: '~~~text\n' + final },
    { text: '解释影响', final: '>' + final },
  ]) {
    const outcome = await request(input)
    assert.equal(outcome.suggestion, null, input.final)
  }
  const edited = await request({ text: '分析状态', final, signals: [evt('tool/call', { name: 'edit', callId: 'e', arguments: {} }), evt('tool/result', { message: { toolCallId: 'e', content: content('saved') } })] })
  assert.doesNotMatch(edited.suggestion ?? '', /好的，帮我补上/)
})
