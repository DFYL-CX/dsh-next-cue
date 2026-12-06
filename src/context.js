/**
 * Turn-context assembly and model-output triage.
 *
 * One direction only: a session snapshot goes in and a bounded prompt envelope
 * comes out; raw model text goes in and a single usable instruction (or null)
 * comes out. No I/O, no timers, no service lookups.
 */

const REMINDER = /<system-reminder>[\s\S]*?<\/system-reminder>/giu
const LIST_PREFIX = /^(?:[-*•]\s+|\d+[.)]\s+)/u
const MARKUP = /<\/?[a-z][^>]*>/iu
const HAN = /\p{Script=Han}/u
const KANA = /[\p{Script=Hiragana}\p{Script=Katakana}]/u
const TICK = String.fromCharCode(96)

/** Tools whose successful call means source files changed. */
const WRITE_TOOLS = new Set(['edit', 'write', 'apply_patch', 'str_replace_editor', 'fs-sandbox', 'tool-fs'])
const RUN_CODE_EDIT = /\btools\s*\.\s*(?:write|edit)\s*\(\s*\{?[^)]*?file_path\s*:\s*["']([^"']+)["']/gu
/** Tools that run a command line and therefore carry delivery evidence. */
const SHELL_TOOLS = new Set(['bash', 'pwsh', 'terminal'])

/** Ordered probes over one shell command; only a boolean escapes. */
const COMMAND_SIGNALS = [
  ['ranTests', /\b(?:(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?test\b|node\s+--test\b|pytest\b|vitest\b|jest\b|cargo\s+test\b|go\s+test\b)/iu],
  ['ranGitCommit', /\bgit\s+commit\b/iu],
  ['ranGitPush', /\bgit\s+push\b/iu],
]

/** A suggestion must sound like the user, not like the assistant offering help. */
const ASSISTANT_VOICE = /^(?:需要我|要我|是否需要我|要不要我|我可以帮|我可以继续|请问还需要|would you like me to|do you want me to|shall i\b|should i\b|i can help|let me know if\b|feel free to\b)/iu
const WAITING_ONLY = /^(?:继续等待|等待(?:子代理|子智能体|后台|任务|脚本|审查|结果)|先等(?:待|子代理|后台|一下)|请等待|(?:continue|keep)\s+waiting\b|wait\s+for\s+(?:the\s+)?(?:subagent|agent|background|job|task|review|result)\b)/iu
const NONE_WORDS = new Set(['none', 'n/a', 'null', 'nil', '无', '暂无', '没有', '不需要'])

/**
 * Human-only UI actions. This is the last-line filter, not the semantic decision:
 * only a suggestion that commands a manual browser step, or claims one happened,
 * is dropped, so test-writing advice that mentions clicking still survives.
 */
/** A "switch away and back" that is itself the bug being tested is not a manual step. */
const NOT_A_TEST = '(?:切走.{0,4}切回|切走\s*[/／]\s*切回)(?!\s*(?:的)?(?:场景|测试|用例))'
/** What may follow a bare refresh before it counts as a manual instruction. */
const AFTER_REFRESH = '(?:[。.!！?？]*$|(?:后|之后|并)?[，,、\s]*(?:然后)?(?:再)?(?:确认|检查|查看(?!按钮)|看看|验证|测试(?!用例)|再试|观察|截图(?:后|并)?\s*(?:发我|给我)|告诉我|反馈|发我))'

/** Chinese phrases naming something only a person in a browser can do. */
const MANUAL_STEPS_ZH = [
  '硬刷新',
  '刷新(?:一下)?(?:页面|浏览器|界面)' + AFTER_REFRESH,
  NOT_A_TEST,
  '点击.{0,10}(?:按钮|链接|页面|图标)',
  '观察(?:界面|页面)',
  '肉眼(?:看|检查|确认)',
]

/** The same idea in English. */
const MANUAL_STEPS_EN = [
  'hard[-\s]?refresh',
  'refresh\s+the\s+(?:page|browser)',
  'switch\s+away\s+and\s+back(?!\s+(?:scenario|test|case))',
  'switch\s+(?:away|back)\s+to\s+(?:(?:the|this)\s+)?(?:page|browser|ui|interface|session)\b',
  'click\s+(?:the|on)\s+\S+',
  'visually\s+(?:check|verify|inspect)',
  'observe\s+the\s+(?:ui|page|interface)',
]

const MANUAL_STEP = [...MANUAL_STEPS_ZH, ...MANUAL_STEPS_EN].join('|')
const POLITE_PREFIX = '(?:(?:请(?:你)?|麻烦(?:你)?|劳烦|please|kindly)\s*)?(?:先|首先|first(?:ly)?\s+)?'
const COMMANDS_UI_ACTION = new RegExp('^' + POLITE_PREFIX + '(?:' + MANUAL_STEP + ')', 'iu')
const CLAIMS_UI_ACTION = new RegExp(
  '^(?:(?:已(?:经)?|我(?:已经|已)?)(?:硬刷新|刷新(?:了)?(?:页面|浏览器|界面))'
    + '|(?:i(?:\s+have|\'ve|\s+)?\s*)?(?:hard[-\s]?refreshed|refreshed\s+the\s+(?:page|browser)))',
  'iu',
)
const ASKS_TO_CONFIRM = /(?:验证|确认|再试|检查|看看|verify|check|test|confirm|again)/iu

/** Rejections applied, in order, to an otherwise well-formed suggestion. */
const OUTPUT_REJECTIONS = [
  text => text.startsWith('/'),
  text => text.length < 2 || text.length > 200,
  text => MARKUP.test(text),
  text => ASSISTANT_VOICE.test(text),
  text => WAITING_ONLY.test(text),
  text => COMMANDS_UI_ACTION.test(text),
  text => CLAIMS_UI_ACTION.test(text) && ASKS_TO_CONFIRM.test(text),
]

/** Wrapper pairs peeled off a suggestion, outermost first. */
const WRAPPERS = [
  ['“', '”'], ['「', '」'], ['"', '"'], ["'", "'"], [TICK, TICK], ['*', '*'],
]

/** Shrinking ladder used when the full envelope exceeds the byte budget. */
const BUDGET_LADDER = [
  { arc: true, userHead: 600, userTail: 600, replyHead: 800, replyTail: 2000 },
  { arc: false, userHead: 400, userTail: 400, replyHead: 500, replyTail: 1200 },
  { arc: false, userHead: 200, userTail: 200, replyHead: 200, replyTail: 700 },
]

/**
 * Instructions for the fallback model call. The model only ever sees the
 * bounded turn summary; these rules keep its answer in the user's voice and
 * defer all delivery judgements to the host rules.
 */
export const SUGGESTION_SYSTEM_PROMPT = [
  'You are drafting the next message the human will send to their coding agent, based on the agent\'s latest reply.',
  'Write as the user giving an instruction — never as the agent offering help ("需要我…", "I can…", "Would you like me to…" are all wrong).',
  'Reply in the language the human has been using in this conversation.',
  'Pick the most concrete useful follow-up to the work just described: running the relevant tests, verifying a build, checking an edge case, and so on. If the change itself is done, name the natural verification step.',
  'Write one plain-text draft of one to three sentences. Name the concrete objects involved — file paths, commands, or steps from editedFilePaths, commandsRun, and todoItems in the summary — instead of generic references, and state how to verify completion. Do not repeat completed work. No quotes, Markdown, bullets, or slash commands.',
  'Answer with the single token NONE when any of these hold: the exchange is a pleasantry or small talk; the agent is waiting on a background subagent, job, or async task (do NOT suggest waiting — the user has nothing to send); there is no plausible instruction.',
  'NEVER tell the agent to do something only a human can do in a browser (hard refresh, clicking UI controls, watching the interface). If the agent asked the human to do such a step and report back, the human has not reported yet — answer NONE.',
  'The toolFeatures in the summary are hints, not proof. Committing, pushing, tagging, publishing, and pull requests are decided by host rules, not by you, and an option the user never chose must not be implemented. When in doubt, answer NONE.',
  'NEVER state that the human already did something ("已刷新", "I refreshed", "已测试") unless one of their own messages says so.',
].join('\n')

const bytes = text => Buffer.byteLength(text, 'utf8')

/** Remove injected reminder blocks and trim the surrounding whitespace. */
export function stripSystemReminders(text) {
  return typeof text === 'string' && text.length > 0 ? text.replace(REMINDER, '').trim() : ''
}

/** Join the plain-text blocks of a message, skipping reasoning, media and tool calls. */
export function extractTextBlocks(content) {
  if (!Array.isArray(content)) return ''
  const kept = []
  for (const block of content) {
    if (!block || typeof block !== 'object' || block.type !== 'text' || typeof block.text !== 'string') continue
    const text = stripSystemReminders(block.text)
    if (text) kept.push(text)
  }
  return kept.join('\n').trim()
}

/** Keep both ends of long text so a closing cue is never the part that gets cut. */
export function clipHeadTail(text, headChars, tailChars) {
  if (text.length <= headChars + tailChars) return text
  const head = headChars > 0 ? text.slice(0, headChars) : ''
  const tail = tailChars > 0 ? text.slice(text.length - tailChars) : ''
  if (!head) return '…' + tail
  if (!tail) return head + '…'
  return head + '\n…\n' + tail
}

/** Keep as much of the tail as fits, counting UTF-8 bytes rather than characters. */
function clampTailBytes(text, budget) {
  if (budget <= 0) return ''
  if (bytes(text) <= budget) return text
  let low = 0
  let high = text.length
  while (low < high) {
    const middle = Math.floor((low + high) / 2)
    if (bytes('…' + text.slice(middle)) <= budget) high = middle
    else low = middle + 1
  }
  const clipped = '…' + text.slice(low)
  return bytes(clipped) <= budget ? clipped : ''
}

/** Locate the newest completed turn and confirm nothing reopened it. */
function locateTurn(events) {
  let startIdx = -1
  let endIdx = -1
  for (let i = events.length - 1; i >= 0 && (startIdx < 0 || endIdx < 0); i--) {
    const type = events[i]?.type
    if (endIdx < 0 && type === 'turn/end') endIdx = i
    else if (startIdx < 0 && type === 'turn/start') startIdx = i
  }
  if (startIdx < 0) return { ok: false, turn: null, reason: 'no-turn' }

  const turn = events[startIdx]?.data?.turn
  if (typeof turn !== 'number') return { ok: false, turn: null, reason: 'invalid-turn' }
  if (endIdx < 0 || endIdx < startIdx) return { ok: false, turn, reason: 'turn-in-progress' }

  const end = events[endIdx]?.data
  if (end?.turn !== turn) return { ok: false, turn, reason: 'turn-mismatch' }
  const kind = end?.reason?.kind
  if (kind !== 'completed') return { ok: false, turn, reason: typeof kind === 'string' ? kind : 'non-completed' }

  for (let i = endIdx + 1; i < events.length; i++) {
    const type = events[i]?.type
    if (type === 'turn/start' || type === 'step/start') return { ok: false, turn, reason: 'turn-superseded' }
  }
  return { ok: true, turn, startIdx, endIdx }
}
/** Parse tool-call arguments into an object, tolerating strings and malformed JSON. */
function argsOf(raw) {
  if (typeof raw === 'string') {
    try { return JSON.parse(raw) } catch { return null }
  }
  return raw ?? null
}

/** Read the command of a shell call without trusting malformed JSON. */
function commandOf(rawArguments) {
  if (typeof rawArguments === 'string') {
    try {
      const parsed = JSON.parse(rawArguments)
      return typeof parsed?.command === 'string' ? parsed.command : ''
    } catch {
      return ''
    }
  }
  return typeof rawArguments?.command === 'string' ? rawArguments.command : ''
}

/** Fold one completed turn into the small set of facts the prompt may carry. */
function digestTurn(events, startIdx, endIdx) {
  const toolCounts = new Map()
  const features = { ranTests: false, ranGitCommit: false, ranGitPush: false, editedFiles: false }
  const editedFiles = []
  const commandsRun = []
  let todoItems = null
  let reply = ''
  let interrupted = false
  let toolErrors = 0

  for (let i = startIdx; i <= endIdx; i++) {
    const event = events[i]
    if (!event || typeof event !== 'object') continue

    if (event.type === 'todo/write') {
      if (Array.isArray(event.data?.todos) && event.data.todos.every(item =>
        typeof item?.content === 'string' && item.content.trim() && typeof item.status === 'string')) {
        todoItems = event.data.todos.map(item => ({ content: item.content.slice(0, 120), status: item.status }))
      }
      continue
    }
    if (event.type === 'assistant/message') {
      if (event.data?.interrupted === true) {
        interrupted = true
        continue
      }
      const text = extractTextBlocks(event.data?.message?.content)
      if (text) {
        reply = text
        interrupted = false
      }
      continue
    }

    if (event.type === 'tool/result') {
      if (event.data?.message?.isError === true || event.data?.error !== undefined) toolErrors++
      continue
    }

    if (event.type !== 'tool/call') continue
    const name = event.data?.name
    if (typeof name !== 'string' || !name) continue
    if (toolCounts.size < 12 || toolCounts.has(name)) toolCounts.set(name, (toolCounts.get(name) ?? 0) + 1)

    if (WRITE_TOOLS.has(name)) {
      features.editedFiles = true
      const args = argsOf(event.data?.arguments)
      const path = typeof args?.file_path === 'string' ? args.file_path : ''
      if (path && editedFiles.length < 10) editedFiles.push(path.slice(0, 200))
      continue
    }
    if (name === 'run_code') {
      const code = typeof argsOf(event.data?.arguments)?.code === 'string' ? argsOf(event.data?.arguments).code : ''
      if (code.length > 0 && code.length <= 16384 && RUN_CODE_EDIT.test(code)) {
        features.editedFiles = true
        for (const m of code.matchAll(RUN_CODE_EDIT)) {
          if (editedFiles.length < 10 && m[1]) editedFiles.push(m[1].slice(0, 200))
        }
      }
      continue
    }
    if (!SHELL_TOOLS.has(name)) continue
    const command = commandOf(event.data?.arguments)
    if (!command) continue
    if (commandsRun.length < 8) commandsRun.push(command.slice(0, 200).replace(/\b[A-Z_][A-Z0-9_]{2,}=?\S*/gu, '[env]'))
    for (const [flag, probe] of COMMAND_SIGNALS) {
      if (probe.test(command)) features[flag] = true
    }
  }

  return { reply, interrupted, toolErrors, toolCounts, features, editedFiles, commandsRun, todoItems }
}

/** Pick the latest human prompt, its predecessor, and the reply before the turn. */
function pickConversation(events, endIdx) {
  const prompts = []
  let currentIdx = -1
  for (let i = endIdx; i >= 0 && prompts.length < 3; i--) {
    const event = events[i]
    if (event?.type !== 'user/message' || event.data?.source?.kind !== 'user') continue
    const text = extractTextBlocks(event.data.content)
    if (!text) continue
    if (currentIdx < 0) currentIdx = i
    prompts.unshift(text)
  }

  let priorReply = ''
  for (let i = currentIdx - 1; i >= 0 && currentIdx - i <= 120; i--) {
    const event = events[i]
    if (event?.type === 'user/message' && event.data?.source?.kind === 'user') break
    if (event?.type !== 'assistant/message' || event.data?.interrupted) continue
    priorReply = extractTextBlocks(event.data?.message?.content).slice(0, 4800)
    if (priorReply) break
  }

  return { prompts, currentIdx, priorReply }
}

/** Build the exact envelope shape the model receives. */
function envelope(step, parts) {
  const current = clipHeadTail(parts.prompts.at(-1) ?? '', step.userHead, step.userTail)
  const arc = step.arc && parts.prompts.length > 1
    ? parts.prompts.slice(0, -1).map(p => clipHeadTail(p, 300, 300))
    : undefined
  return 'Recent completed turn summary (JSON):\n' + JSON.stringify({
    ...(arc ? { earlierUserPrompts: arc } : {}),
    userPrompt: current,
    ...(parts.editedFiles.length > 0 ? { editedFilePaths: parts.editedFiles } : {}),
    ...(parts.commandsRun.length > 0 ? { commandsRun: parts.commandsRun } : {}),
    ...(parts.todoItems ? { todoItems: parts.todoItems } : {}),
    ...(parts.toolCounts.length > 0 ? { toolsUsed: parts.toolCounts } : {}),
    ...(parts.toolErrors > 0 ? { toolErrorsInTurn: parts.toolErrors } : {}),
    toolFeatures: parts.features,
    assistantFinalReply: clipHeadTail(parts.reply, step.replyHead, step.replyTail),
  })
}

/**
 * Assemble the prompt input for the newest completed turn.
 * @param {readonly Record<string, any>[]} events
 * @param {number} maxInputBytes
 */
export function extractTurnContext(events, maxInputBytes) {
  if (!Array.isArray(events) || events.length === 0) return { eligible: false, turn: null, reason: 'empty-session' }

  const located = locateTurn(events)
  if (!located.ok) return { eligible: false, turn: located.turn, reason: located.reason }
  const digest = digestTurn(events, located.startIdx, located.endIdx)
  if (digest.interrupted || !digest.reply) {
    return { eligible: false, turn: located.turn, reason: 'no-final-assistant-text' }
  }

  const conversation = pickConversation(events, located.endIdx)
  if (conversation.prompts.length === 0) {
    return { eligible: false, turn: located.turn, reason: 'no-human-prompt' }
  }

  const parts = {
    prompts: conversation.prompts,
    reply: digest.reply,
    editedFiles: digest.editedFiles,
    commandsRun: digest.commandsRun,
    todoItems: digest.todoItems,
    toolCounts: [...digest.toolCounts].slice(0, 8).map(([tool, count]) => ({ tool, count })),
    toolErrors: digest.toolErrors,
    features: digest.features,
  }

  let promptInput = ''
  for (const step of BUDGET_LADDER) {
    const candidate = envelope(step, parts)
    if (bytes(candidate) <= maxInputBytes) {
      promptInput = candidate
      break
    }
  }

  if (!promptInput) {
    const empty = envelope({ previous: false, userHead: 0, userTail: 0, replyHead: 0, replyTail: 0 }, parts)
    const room = Math.max(64, maxInputBytes - bytes(empty) - 64)
    const userRoom = Math.floor(room * 0.3)
    promptInput = 'Recent completed turn summary (JSON):\n' + JSON.stringify({
      userPrompt: clampTailBytes(conversation.prompts.at(-1), userRoom),
      ...(parts.toolCounts.length > 0 ? { toolsUsed: parts.toolCounts } : {}),
      ...(parts.toolErrors > 0 ? { toolErrorsInTurn: parts.toolErrors } : {}),
      toolFeatures: parts.features,
      assistantFinalReply: clampTailBytes(digest.reply, room - userRoom),
    })
  }

  if (bytes(promptInput) > maxInputBytes) {
    return { eligible: false, turn: located.turn, reason: 'context-budget-exceeded' }
  }

  const currentPrompt = conversation.prompts.at(-1)
  return {
    eligible: true,
    turn: located.turn,
    promptInput,
    turnEvents: events.slice(located.startIdx, located.endIdx + 1),
    intent: conversation.currentIdx >= located.startIdx
      ? {
          userText: currentPrompt.length <= 1600 ? currentPrompt : '',
          previousReply: conversation.priorReply,
          previousUserText: conversation.prompts.length === 2 && conversation.prompts[0].length <= 1600
            ? conversation.prompts[0]
            : '',
          finalReply: digest.reply.slice(0, 4800),
        }
      : null,
    chinese: HAN.test(currentPrompt) && !KANA.test(currentPrompt),
  }
}

/** Peel matching wrapper pairs, repeatedly, while the inner text stays single-line. */
function unwrap(text) {
  let current = text
  for (let pass = 0; pass < 3; pass++) {
    const pair = WRAPPERS.find(([open, close]) =>
      current.length > open.length + close.length && current.startsWith(open) && current.endsWith(close))
    if (!pair) break
    const inner = current.slice(pair[0].length, current.length - pair[1].length).trim()
    if (!inner || inner.includes('\n')) break
    current = inner
  }
  return current
}

/** True when the model wrapped its answer in a fenced block. */
const FENCED = new RegExp(TICK + '{3}', 'u')

/**
 * Reduce raw model text to one sendable instruction, or null when nothing usable remains.
 * @param {string} rawText
 */
export function parseSuggestionOutput(rawText) {
  return classifySuggestionOutput(rawText).suggestion
}

export function classifySuggestionOutput(rawText) {
  const invalid = { suggestion: null, reason: 'model-invalid-output' }
  if (typeof rawText !== 'string' || FENCED.test(rawText)) return invalid

  const line = rawText.split(/\r?\n/u).map(part => part.trim()).find(part => part.length > 0)
  if (!line) return invalid

  const candidate = unwrap(line.replace(LIST_PREFIX, '').trim()).replace(/\s+/gu, ' ').trim()
  if (!candidate) return invalid
  if (NONE_WORDS.has(candidate.toLowerCase())) return { suggestion: null, reason: 'model-none' }
  for (const rejects of OUTPUT_REJECTIONS) {
    if (rejects(candidate)) return invalid
  }
  return { suggestion: candidate }
}