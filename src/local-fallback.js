// A narrowly scoped fallback: recognize explicit status statements, not requests,
// quotations or hypothetical instructions. Never reuse model output as evidence.
const PENDING_ZH = /^(?:(?:本轮)?已(?:经)?(?:修改|修复|更新|完成)[^，。！？；]{0,80}[，,]\s*但\s*)?(?:本轮|目前|当前)?\s*(?:尚未|还没(?:有)?|未)\s*(?:运行|执行|跑)(?:过)?\s*(?:相关)?回归测试[。.!！]?$/u
const PENDING_EN = /^(?:(?:I|we) (?:have not|haven't|did not|didn't) (?:run|execute) (?:the |relevant )?regression tests|(?:the )?regression tests (?:were not run|have not been run|haven't been run|are still pending))[.!]?$/iu

export function pendingVerificationDraft(intent) {
  const reply = intent?.finalReply
  if (typeof reply !== 'string' || !reply || reply.length >= 4800) return null
  // Skip fenced code and quoted text, and only recognize the last nonempty line.
  // A later correction or a scope change must not be overridden by earlier prose.
  const line = reply.trim().split(/\r?\n/u).at(-1)?.trim().replace(/^[-*]\s+/u, '')
  if (!line || /(?:\x60{3}|~{3})/u.test(reply)) return null
  if (PENDING_ZH.test(line)) return '运行相关回归测试，并汇总验证结果。'
  if (PENDING_EN.test(line)) return 'Run the relevant regression tests and summarize the results.'
  return null
}
