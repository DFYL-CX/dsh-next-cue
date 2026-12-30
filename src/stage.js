import { execFile } from 'node:child_process'
import { isAbsolute, resolve } from 'node:path'
import { promisify } from 'node:util'
import { blocksCommitSuggestion, commitConfirmationDraft } from './intent.js'
import { holdsDelivery, releaseContinuation, reportedLocalCommit } from './release-continuation.js'

const exec = promisify(execFile)
const edits = new Set(['write', 'edit', 'apply_patch', 'str_replace_editor'])
const shells = new Set(['bash', 'pwsh', 'terminal'])
const validation = /^(?:(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?(?:test(?=[:\s]|$)|build(?=[:\s]|$)|lint(?=[:\s]|$)|typecheck(?=[:\s]|$))|(?:python3?\s+-m\s+)?pytest\b|node\s+--test\b|(?:cargo|go)\s+test\b|(?:vitest|jest)\b)/u
const statuses = new Set(['pending', 'in_progress', 'completed'])

function argsOf(raw) {
  if (typeof raw === 'string') {
    try { return JSON.parse(raw) } catch { return null }
  }
  return raw
}

function commandKind(command) {
  // Only accept a single bounded command with no shell operators, substitution, globs, or redirects.
  // RTK's explicit test wrapper is unwrapped for classification, never executed by the plugin.
  const wrapped = /^rtk\s+test\s+--cmd\s+(["'])([^"']+)\1$/u.exec(command)
  const simple = (wrapped?.[2] ?? command.replace(/^rtk\s+proxy\s+/u, '')).trim()
  const compound = !/^[\w ./:=@+\-,]+$/u.test(simple)
  if (!compound && /^git\s+commit(?:\s|$)/u.test(simple) && !/--(?:dry-run|help)\b/u.test(simple)) return 'commit'
  // Typical git commit -m uses quotes; a quoted message is not a compound command.
  if (/^git\s+commit\s+-m\s+(?:"[^"$\r\n\\]*"|'[^'\r\n]*')$/u.test(simple)) return 'commit'
  // A push with arbitrary refspecs is not evidence that this branch was synchronized.
  if (/^git\s+push(?:\s+-u\s+[\w.-]+\s+HEAD)?$/u.test(simple)) return 'push'
  if (validation.test(simple)) {
    return compound || /(?:^|\s)(?:--help|--version|--list|--listTests|--collect-only|--watch|--passWithNoTests|-h|-V)(?:\s|$)/iu.test(simple)
      ? 'ambiguous-validation' : 'validation'
  }
  if (simple.split(/[;&|\n]/u).some(part => validation.test(part.trim()))) return 'ambiguous-validation'
  return 'other'
}

function resultStatus(data) {
  if (data.error !== undefined || data.message?.isError === true) return 'unknown'
  const text = data.message?.content?.at?.(-1)?.text
  if (typeof text !== 'string') return 'unknown'
  const tail = text.slice(-2000).trimEnd()
  if (/(?:^|\n)\[(?:timed out|Command timed out|stopped:|killed by signal:|sandbox:|still running|shell exited|shell killed)/iu.test(tail)) return 'unknown'
  const code = /(?:^|\n)\[(?:Command finished with exit code |exit code: )(-?\d+)\]$/u.exec(tail)
  if (code) return Number(code[1]) === 0 ? 'passed' : 'failed'
  // Non-persistent DSH bash records the actual cwd as presentation metadata and appends a marker
  // to every nonzero exit. Do not infer success from an unmarked persistent-shell result.
  if (typeof data.meta?.cwd === 'string' && !/^started background job\b/u.test(text)) return 'passed'
  return 'unknown'
}

/** Fold only this completed turn; pair result and call IDs, never forward raw arguments/results. */
export function collectStageFacts(events) {
  let todos = null
  const editedFileList = []
  let change = -1
  let changeStep
  let verification = null
  let commit = null
  let push = null
  const calls = new Map()
  for (const [index, event] of events.entries()) {
    const data = event?.data
    if (!data) continue
    if (event.type === 'todo/write') {
      todos = Array.isArray(data.todos) && data.todos.every(item =>
        typeof item?.content === 'string' && item.content.trim() && statuses.has(item.status)) ? data.todos : null
    } else if (event.type === 'working-directory/change' || event.type === 'workspace-root/change') {
      // Existing operations in a different working directory aren't delivery evidence here.
      change = -1
      changeStep = undefined
      verification = commit = push = null
      calls.clear()
    } else if (event.type === 'tool/call' && typeof data.callId === 'string') {
      if (edits.has(data.name)) {
        calls.set(data.callId, { kind: 'edit', index, step: data.step })
        const fp = argsOf(data.arguments)?.file_path
        if (typeof fp === 'string' && fp && editedFileList.length < 10) editedFileList.push(fp.slice(0, 200))
      }
      else if (data.name === 'run_code') {
        // PTC-preset sessions wrap every SDK tool call inside run_code; the inner
        // write/edit never becomes its own tool/call event. Detect the call in the
        // program source so evidence-based rules still see real file edits.
        const args = argsOf(data.arguments)
        const code = typeof args?.code === 'string' ? args.code : ''
        if (code.length > 0 && code.length <= 8192 && /\btools\s*\.\s*(?:write|edit)\s*\(/u.test(code)) {
          calls.set(data.callId, { kind: 'edit', index, step: data.step })
          for (const m of code.matchAll(/\btools\s*\.\s*(?:write|edit)\s*\(\s*\{?[^)]*?file_path\s*:\s*["']([^"']+)["']/gu)) {
            if (editedFileList.length < 10 && m[1]) editedFileList.push(m[1].slice(0, 200))
          }
        }
      }
      else if (shells.has(data.name)) {
        const args = argsOf(data.arguments)
        const cmd = args?.command
        if (typeof cmd !== 'string' || cmd.length > 4096) continue
        const kind = commandKind(cmd.trim())
        if (kind !== 'other') calls.set(data.callId, { kind, index, step: data.step, workdir: args.workdir })
        if (kind === 'validation' || kind === 'ambiguous-validation') {
          // Missing results and compound commands invalidate earlier success instead of reusing it.
          verification = { index, step: data.step, status: 'unknown' }
        }
      }
    } else if (event.type === 'tool/result') {
      const id = data.message?.toolCallId ?? data.message?.source?.callId
      const call = calls.get(id)
      if (!call) continue
      calls.delete(id)
      if (call.kind === 'edit') {
        if (data.error === undefined && data.message?.isError !== true) {
          change = index
          changeStep = call.step
        }
        continue
      }
      const evidence = { index: call.index, step: call.step, status: resultStatus(data), cwd: data.meta?.cwd, workdir: call.workdir }
      if (call.kind === 'validation' && verification?.index === call.index) verification = evidence
      // An ambiguous command never confirms success, but should still supersede earlier runs.
      if (call.kind === 'ambiguous-validation' && verification?.index === call.index) verification = { ...evidence, status: 'unknown' }
      if (call.kind === 'commit') commit = evidence
      if (call.kind === 'push') push = evidence
    }
  }
  return { todos, editedFileList, change, changeStep, verification, commit, push }
}

export function planSuggestion(facts, chinese, planActive) {
  const pending = facts.todos?.filter(item => item.status !== 'completed') ?? []
  const next = pending.find(item => item.status === 'in_progress') ?? pending[0]
  if (!next) return null
  const title = next.content.trim().replace(/[\s\p{Cc}\p{Cf}]+/gu, ' ').replace(/[「」“”]/gu, '')
  if (!title.trim()) return null
  const remaining = Array.from(title)
  const label = remaining.length > 55 ? remaining.slice(0, 55).join('') + '…' : title
  return chinese
    ? `还剩 ${pending.length} 项：${planActive ? '继续完善计划中的' : '先继续'}「${label}」。`
    : `${pending.length} remaining: ${planActive ? 'refine the plan for' : 'continue with'} “${label}”.`
}

function sameWorkdir(evidence, cwd) {
  if (!evidence || !cwd) return false
  const actual = evidence.cwd ?? evidence.workdir
  return typeof actual !== 'string' || resolve(cwd, actual) === resolve(cwd)
}

export function parseGitStatus(output) {
  const lines = output.split('\n')
  const match = /^## (.+)$/u.exec(lines.shift() ?? '')
  if (!match || /^(?:HEAD \(|No commits yet|Initial commit)/u.test(match[1])) return null
  const tracking = /\.\.\.[^\s]+(?: \[(?:(?:ahead (\d+)(?:, behind (\d+))?)|(?:behind (\d+)))\])?$/u.exec(match[1])
  const dirty = lines.some(Boolean)
  const conflicted = lines.some(line => /^(?:DD|AU|UD|UA|DU|AA|UU) /u.test(line))
  return { dirty, conflicted, tracking: Boolean(tracking), ahead: Number(tracking?.[1] ?? 0), behind: Number(tracking?.[2] ?? tracking?.[3] ?? 0) }
}

/** Fixed argv, no shell/network, no optional writes or repository fsmonitor hook. */
export async function readGitStatus(cwd, signal) {
  if (typeof cwd !== 'string' || !isAbsolute(cwd)) return null
  try {
    const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')))
    const { stdout } = await exec('git', ['--no-optional-locks', '-c', 'core.fsmonitor=false', '-c', 'core.untrackedCache=false', 'status', '--porcelain=v1', '--branch', '--untracked-files=normal', '--ignore-submodules=none'], {
      cwd, signal, timeout: 1200, maxBuffer: 256 * 1024, env: { ...env, LC_ALL: 'C', GIT_TERMINAL_PROMPT: '0' },
    })
    return parseGitStatus(stdout)
  } catch {
    return null
  }
}

async function releaseTagAtHead(cwd, signal) {
  try {
    const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')))
    const { stdout } = await exec('git', ['--no-optional-locks', 'tag', '--points-at', 'HEAD'], {
      cwd, signal, timeout: 1200, maxBuffer: 64 * 1024, env: { ...env, LC_ALL: 'C' },
    })
    return stdout.split(/\r?\n/u).some(tag => /^v?\d+\.\d+\.\d+(?:[-+].+)?$/u.test(tag))
  } catch {
    return null
  }
}

export async function suggestDelivery(facts, { cwd, chinese, intent, releaseContext, signal }) {
  const say = (zh, en) => chinese ? zh : en
  const { change, changeStep, verification, commit, push } = facts
  const localCommit = commit?.status === 'passed' || (!commit && reportedLocalCommit(intent))
  const context = (localCommit || push?.status === 'passed') ? releaseContext?.() : null
  const hold = holdsDelivery(intent) || context === 'hold'
  if (change < 0 && !verification && !localCommit && push?.status !== 'passed') return null
  if (change >= 0 && (!verification || change >= verification.index || (changeStep !== undefined && changeStep === verification.step))) {
    const files = facts.editedFileList ?? []
    const hint = files.length === 0 ? '' : files.length <= 3
      ? (chinese ? '（' + files.join('、') + '）' : ' (' + files.join(', ') + ')')
      : (chinese ? '（共 ' + files.length + ' 个文件）' : ' (' + files.length + ' files)')
    return say('先跑与这次代码改动相关' + hint + '的回归测试，把结果给我。',
      'Run the regression tests for ' + (files.length <= 3 && files.length > 0 ? files.join(', ') : 'these changes') + ' and report the results.')
  }
  if (verification?.status === 'failed') return say('先定位这次验证失败的原因，修复后重跑。', 'Investigate the failed verification, fix the cause, and rerun it.')
  if (verification?.status === 'unknown') return say('单独重跑相关验证，确认实际退出码和结果。', 'Rerun the relevant checks separately and confirm their results and exit codes.')
  if ((verification && !sameWorkdir(verification, cwd)) || (commit && !sameWorkdir(commit, cwd)) || (push && !sameWorkdir(push, cwd))) {
    return say('先在当前工作目录确认改动和验证结果。', 'Confirm the changes and verification results in the current working directory.')
  }
  const git = await readGitStatus(cwd, signal)
  if (!git) return verification?.status === 'passed'
    ? say('验证已通过，先核对改动范围和交付状态。', 'The check passed; review the change scope and delivery status.') : null
  if (git.conflicted || git.behind > 0) return say('先检查本地分支与上游的差异和冲突，暂不推送。', 'Inspect branch divergence or conflicts before pushing.')
  if (git.dirty && intent && blocksCommitSuggestion(intent)) {
    return say('先核对并汇总本次改动和验证结果，暂不提交。', 'Review and summarize the changes and checks without committing.')
  }
  if (git.dirty && verification?.status === 'passed' && intent && commit?.status !== 'passed') {
    return commitConfirmationDraft(intent, chinese)
  }
  if (git.dirty && verification?.status === 'passed') return say('验证已通过，先检查差异，确认哪些改动应该提交。', 'The check passed; review the diff and confirm what belongs in the commit.')
  if (git.dirty) return say('先核对未提交的改动，并确认相关测试已通过。', 'Review the uncommitted changes and confirm the relevant tests passed.')
  if (!git.tracking) return say('先确认当前分支应该跟踪哪个远端分支。', 'Confirm which remote branch this branch should track.')
  if (hold) return say('核对本地提交和工作区状态，暂不执行远端交付操作。', 'Verify the local commit and working tree without taking remote delivery actions.')
  if (context === 'release') {
    const tagged = await releaseTagAtHead(cwd, signal)
    return releaseContinuation(chinese, { ahead: git.ahead > 0, tagged })
  }
  if (git.ahead > 0) return say(
    '检查待推送的 ' + git.ahead + ' 个提交和目标分支，确认后再推送。',
    'Review the ' + git.ahead + ' outgoing commit(s) and target branch before pushing.',
  )
  if (push?.status === 'passed') return say('检查本次变更是否已有 PR/MR，再决定是否新建。', 'Check whether these changes already have a PR/MR before opening one.')
  return null
}
