/**
 * Shared builders for session-event and HTTP tests.
 *
 * Kept out of the *.test.js glob so the runner never treats it as a suite.
 */

import { Readable } from 'node:stream'

let seq = 0
const nextSeq = () => seq++

/** Reset the global event counter so fixtures stay deterministic per test. */
export function resetSeq() {
  seq = 0
}

export function userMessage(text, { turn = 1, source = 'user' } = {}) {
  return {
    type: 'user/message',
    seq: nextSeq(),
    data: { role: 'user', source: { kind: source }, content: [{ type: 'text', text }] },
  }
}

export function assistantMessage(text, { turn = 1, interrupted = false, reasoning = 'PRIVATE_REASONING_TRACE' } = {}) {
  return {
    type: 'assistant/message',
    seq: nextSeq(),
    data: {
      turn,
      step: 1,
      ...(interrupted ? { interrupted: true } : {}),
      message: {
        role: 'assistant',
        content: [
          ...(reasoning ? [{ type: 'reasoning', text: reasoning }] : []),
          ...(text === null ? [] : [{ type: 'text', text }]),
        ],
      },
    },
  }
}

export function toolCall(name, args = {}, { callId = 'call-' + name, step = 1 } = {}) {
  return {
    type: 'tool/call',
    seq: nextSeq(),
    data: { callId, name, step, arguments: typeof args === 'string' ? args : JSON.stringify(args) },
  }
}

export function toolResult(callId, text = '', extra = {}) {
  return {
    type: 'tool/result',
    seq: nextSeq(),
    data: { message: { role: 'tool', toolCallId: callId, content: [{ type: 'text', text }] }, ...extra },
  }
}

/**
 * One completed turn with optional secrecy probes around it.
 * @param {{
 *   turn?: number,
 *   user?: string,
 *   reply?: string,
 *   tools?: Array<[string, object]>,
 *   end?: { kind: string },
 *   interrupted?: boolean,
 *   includeSystem?: boolean,
 *   rawToolOutput?: string,
 * }} options
 */
export function completedTurn(options = {}) {
  const {
    turn = 1,
    user = '帮我修复登录超时 bug',
    reply = '已修复登录超时重连逻辑，但尚未运行相关回归测试。',
    tools = [['read', {}], ['edit', {}], ['edit', {}]],
    end = { kind: 'completed' },
    interrupted = false,
    includeSystem = true,
    rawToolOutput = 'SECRET_RAW_TOOL_LOG_OUTPUT_SHOULD_NEVER_LEAK',
  } = options

  resetSeq()
  const events = []
  if (includeSystem) {
    events.push({
      type: 'system/message',
      seq: nextSeq(),
      data: { turn, step: 1, message: { role: 'system', content: [{ type: 'text', text: 'SYSTEM_PROMPT_SECRET' }] } },
    })
  }
  events.push({ type: 'turn/start', seq: nextSeq(), data: { turn } })
  events.push(userMessage(user + '<system-reminder>INTERNAL_REMINDER_DO_NOT_FORWARD</system-reminder>', { turn }))
  events.push({ type: 'step/start', seq: nextSeq(), data: { turn, step: 1 } })

  tools.forEach(([name, args], index) => {
    const callId = 'call_' + index
    events.push(toolCall(name, args, { callId }))
    events.push(toolResult(callId, rawToolOutput))
  })

  events.push(assistantMessage(reply, { turn, interrupted }))
  events.push({ type: 'step/end', seq: nextSeq(), data: { turn, step: 1 } })
  events.push({ type: 'turn/end', seq: nextSeq(), data: { turn, reason: end } })
  return events
}

/** Minimal streaming LLM stub: yields the given text as one block. */
export function llmStub({ text = '运行相关回归测试', calls = [], fail = null, finish = 'stop' } = {}) {
  return {
    async prepareCall(config, _signal, tune) {
      calls.push({ config, failure: false })
      if (fail) throw fail
      return {
        config,
        async *stream(options) {
          calls[calls.length - 1].options = options
          if (finish === 'stop') yield { type: 'text-delta', index: 0, text }
          yield { type: 'finish', reason: { kind: finish } }
        },
      }
    },
  }
}

/** Fake agent wrapper with an append spy. */
export function agentStub({ sessionId = 's1', events = [], status = 'idle', header = {}, node = null } = {}) {
  const appended = []
  const agent = {
    id: sessionId,
    status,
    inbox: { nextTurn: [], nextStep: [] },
    model: { current: () => ({ provider: 'deepseek', model: 'deepseek-chat' }) },
    session: {
      id: sessionId,
      header,
      snapshotEvents: () => events,
      append: (type, data) => appended.push({ type, data }),
    },
  }
  if (node) Object.assign(agent, node)
  return { agent, appended, setEvents: next => { events = next } }
}

/** Drive an HTTP handler without a real socket. */
export async function invoke(handler, { method = 'POST', headers = {}, body = '' } = {}) {
  const req = Readable.from(body === '' ? [] : [Buffer.from(body)])
  req.method = method
  req.headers = { 'content-type': 'application/json', ...headers }

  const chunks = []
  const res = {
    statusCode: 200,
    headers: {},
    setHeader(name, value) { this.headers[name.toLowerCase()] = value },
    end(payload) { if (payload !== undefined) chunks.push(String(payload)) },
  }

  await handler(req, res)
  const raw = chunks.join('')
  return { status: res.statusCode, headers: res.headers, raw, json: raw ? JSON.parse(raw) : null }
}
