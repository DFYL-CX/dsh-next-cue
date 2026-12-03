import assert from 'node:assert/strict'
import test from 'node:test'

import { extractTurnContext, parseSuggestionOutput } from '../src/context.js'
import { assistantMessage, completedTurn, toolCall } from './fixtures.js'

test('extraction keeps bounded recent context and never forwards secrets', () => {
  const result = extractTurnContext(completedTurn(), 6000)
  assert.equal(result.eligible, true)
  assert.equal(result.turn, 1)
  assert.match(result.promptInput, /修复登录超时 bug/)
  assert.match(result.promptInput, /尚未运行相关回归测试/)
  assert.match(result.promptInput, /"tool":"edit","count":2/)
  assert.doesNotMatch(result.promptInput, /SECRET_RAW_TOOL_LOG_OUTPUT_SHOULD_NEVER_LEAK/)
  assert.doesNotMatch(result.promptInput, /SYSTEM_PROMPT_SECRET/)
  assert.doesNotMatch(result.promptInput, /PRIVATE_REASONING_TRACE/)
  assert.doesNotMatch(result.promptInput, /INTERNAL_REMINDER_DO_NOT_FORWARD/)
  assert.doesNotMatch(result.promptInput, /huge_secret_arg/)
})

test('only a normally completed turn is eligible', () => {
  const inProgress = completedTurn().slice(0, -1)
  assert.deepEqual(extractTurnContext(inProgress, 6000), {
    eligible: false,
    turn: 1,
    reason: 'turn-in-progress',
  })

  for (const kind of ['aborted', 'error', 'max-tokens', 'blocked']) {
    const verdict = extractTurnContext(completedTurn({ end: { kind } }), 6000)
    assert.equal(verdict.eligible, false)
    assert.equal(verdict.reason, kind)
  }

  assert.equal(extractTurnContext(completedTurn({ interrupted: true }), 6000).eligible, false)
  assert.equal(extractTurnContext([], 6000).reason, 'empty-session')
  assert.equal(extractTurnContext([{ type: 'step/start', data: {} }], 6000).reason, 'no-turn')
})

test('a step or turn reopening after the end is refused', () => {
  const stepAfterEnd = completedTurn()
  stepAfterEnd.push({ type: 'step/start', seq: 99, data: { turn: 1, step: 2 } })
  assert.equal(extractTurnContext(stepAfterEnd, 6000).reason, 'turn-superseded')

  // A brand-new turn that has not finished yet is in progress, not superseded.
  const newTurn = completedTurn()
  newTurn.push({ type: 'turn/start', seq: 98, data: { turn: 2 } })
  assert.equal(extractTurnContext(newTurn, 6000).reason, 'turn-in-progress')
})

test('the byte budget trims the middle but keeps the closing cue', () => {
  const prefix = '修改详情说明。'.repeat(800)
  const cue = '最后提醒：尚未运行相关回归测试，建议下一步执行测试套件。'
  const extracted = extractTurnContext(completedTurn({ reply: prefix + '\n' + cue }), 1200)
  assert.equal(extracted.eligible, true)
  assert.ok(Buffer.byteLength(extracted.promptInput, 'utf8') <= 1200)
  assert.match(extracted.promptInput, /尚未运行相关回归测试/)
})

test('a reply without human prompt text is not eligible', () => {
  const events = completedTurn({ includeSystem: false }).filter(event => event.type !== 'user/message')
  assert.equal(extractTurnContext(events, 6000).reason, 'no-human-prompt')
})

test('tool features are booleans and never carry command text', () => {
  const events = completedTurn({
    user: '修复测试并提交推送',
    tools: [
      ['edit', {}],
      ['bash', { command: 'TOKEN=TOP_SECRET_VAL npm test && git commit -m "fix" && git push' }],
    ],
    includeSystem: false,
  })
  const result = extractTurnContext(events, 6000)
  assert.equal(result.eligible, true)
  for (const flag of ['ranTests', 'ranGitCommit', 'ranGitPush', 'editedFiles']) {
    assert.match(result.promptInput, new RegExp('"' + flag + '":true'))
  }
  assert.doesNotMatch(result.promptInput, /TOP_SECRET_VAL/)

  // Malformed JSON must not be scanned for prose fields; oversized valid JSON still counts.
  const edge = [
    { type: 'turn/start', seq: 0, data: { turn: 2 } },
    {
      type: 'user/message',
      seq: 1,
      data: { role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: '生成长脚本并测试' }] },
    },
    toolCall('bash', '{"description":"Do not git push yet","command":"incomplete', { callId: 'broken' }),
    toolCall('bash', { command: 'echo "' + 'x'.repeat(5000) + '" && npm test' }, { callId: 'big' }),
    assistantMessage('长脚本测试已通过。', { turn: 2 }),
    { type: 'turn/end', seq: 9, data: { turn: 2, reason: { kind: 'completed' } } },
  ]
  const verdict = extractTurnContext(edge, 6000)
  assert.equal(verdict.eligible, true)
  assert.match(verdict.promptInput, /"ranTests":true/)
  assert.match(verdict.promptInput, /"ranGitPush":false/)
})

test('output triage unwraps markup and rejects every unusable shape', () => {
  const fence = String.fromCharCode(96).repeat(3)

  assert.equal(parseSuggestionOutput('“运行相关回归测试，并总结失败原因”\n附注会被忽略'), '运行相关回归测试，并总结失败原因')
  assert.equal(parseSuggestionOutput('1. 补充回归测试'), '补充回归测试')
  assert.equal(parseSuggestionOutput('**继续修复失败用例**'), '继续修复失败用例')

  const rejected = [
    'NONE',
    '无',
    '/compact',
    fence + 'sh\nnpm test\n' + fence,
    '需要我继续优化吗？',
    '继续等待子任务完成',
    '请硬刷新页面后确认',
    'x',
  ]
  for (const value of rejected) {
    assert.equal(parseSuggestionOutput(value), null, 'should reject: ' + value)
  }
})

test('manual browser steps are refused while bug reports mentioning them survive', () => {
  assert.equal(parseSuggestionOutput('请硬刷新页面后告诉我结果'), null)
  assert.equal(parseSuggestionOutput('已硬刷新，再确认一次'), null)
  assert.equal(parseSuggestionOutput('给切走再切回的场景补一个回归测试'), '给切走再切回的场景补一个回归测试')
  assert.equal(parseSuggestionOutput('Write a Playwright test that can click the Save button'), 'Write a Playwright test that can click the Save button')
})
