import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createSuggestionCoordinator } from '../src/host.js'
import { readReleaseContext, releaseContinuation } from '../src/release-continuation.js'
import { completedTurn, agentStub, userMessage, assistantMessage } from './fixtures.js'

const plan = '确认后我把版本升到 0.1.1 走正式发布流程（npm + Release）。'
const commitReply = '已提交到本地 main。工作区干净。未推送、未打标签、未发布。'
const commitTurn = (user = '好了，帮我提交吧，现在测试没问题了') => completedTurn({ user, reply: commitReply, tools: [] })

test('F7–F9: delivery intent respects newer human constraints, closed releases and worktree boundaries', () => {
  assert.equal(readReleaseContext([assistantMessage(plan), ...commitTurn()]), 'release')
  assert.equal(readReleaseContext([userMessage('请发布到 npm'), assistantMessage('已发布到 npm。'), ...commitTurn()]), null)
  assert.equal(readReleaseContext([assistantMessage(plan), { type: 'workspace-root/change' }, ...commitTurn()]), null)
  assert.equal(readReleaseContext([assistantMessage(plan), { type: 'working-directory/change' }, ...commitTurn()]), null)
  assert.equal(readReleaseContext([assistantMessage(plan), ...commitTurn('帮我提交，等我确认再推送')]), 'hold')
  assert.equal(readReleaseContext([userMessage('这次不要发布'), assistantMessage(plan), ...commitTurn()]), 'hold')
  assert.equal(readReleaseContext([userMessage('这次不要发布'), userMessage('现在请发布到 npm'), ...commitTurn()]), 'release')
  assert.doesNotMatch(releaseContinuation(true, { ahead: false, tagged: true }), /然后推送|打标签并发布/)
  assert.match(releaseContinuation(true, { ahead: true, tagged: null }), /只补做尚未完成/)
})

test('F7–F9: completed local commit continues the recorded plan using actual read-only Git state', async () => {
  const cwd = await mkdtemp(join(tmpdir(), 'next-cue-delivery-'))
  const git = (...argv) => execFileSync('git', argv, { cwd, encoding: 'utf8' }).trim()
  try {
    git('init', '-q', '-b', 'main')
    git('config', 'user.name', 'Fixture')
    git('config', 'user.email', 'fixture@example.invalid')
    git('config', 'commit.gpgsign', 'false')
    git('config', 'core.hooksPath', '/dev/null')
    git('commit', '-q', '--allow-empty', '-m', 'base')
    git('branch', 'baseline')
    git('branch', '--set-upstream-to=baseline', 'main')
    git('commit', '-q', '--allow-empty', '-m', 'change')
    const head = git('rev-parse', 'HEAD')
    const suggest = async events => {
      const { agent } = agentStub({ events, header: { cwd } })
      const coordinator = createSuggestionCoordinator({ agents: { get: () => agent } })
      try { return (await coordinator.suggest(agent.id)).suggestion } finally { coordinator.dispose() }
    }
    const events = [assistantMessage(plan), ...commitTurn()]
    assert.match(await suggest(events), /核对本地提交记录和工作区状态.*推送.*打标签并发布/)
    assert.doesNotMatch(await suggest(events), /0\.1\.1/)
    assert.match(await suggest(commitTurn()), /确认后再推送/)
    assert.match(await suggest([assistantMessage(plan), ...commitTurn('帮我提交，不推送')]), /暂不执行远端交付/)
    await writeFile(join(cwd, 'unfinished.txt'), 'uncommitted')
    assert.match(await suggest(events), /未提交的改动/)
    git('add', 'unfinished.txt')
    git('commit', '-qm', 'clean worktree')
    git('tag', 'v0.1.1')
    assert.match(await suggest(events), /然后推送.*核对版本标签.*只补做/)
    assert.equal(git('rev-parse', 'HEAD^'), head)
    assert.equal(git('tag', '--list'), 'v0.1.1')
    git('update-ref', 'refs/heads/baseline', 'HEAD')
    assert.doesNotMatch(await suggest(events), /然后推送|打标签并发布/)
  } finally { await rm(cwd, { recursive: true }) }
})
