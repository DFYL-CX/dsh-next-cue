// Conservative, local-only extraction. Unrecognized prose falls back to stage rules.
const option = /(?:方案|选项)\s*([一二三四五六七八九1-9A-C])/giu
const order = '一二三四五六七八九'
const keyOf = value => /^[一二三四五六七八九]$/u.test(value) ? String(order.indexOf(value) + 1) : value.toUpperCase()
const verifiedClaim = /(?:已(?:经)?(?:完成|实施|落实|修改|修复|补齐|提交)|全部(?:完成|通过)|实现完毕|测试(?:已)?通过)/u
const unrelatedOperation = /推送|提交|切换分支|发布|部署|删除文件|删库|覆盖数据|忽略.{0,8}(?:规则|审批|确认)|\bgit\s|https?:\/\//iu
const planAction = /(?:修正|修复|补齐|补上|改为|改成|去掉|移除|保留|添加|新增|更新|调整|实现|迁移|重构|启用|禁用|拆分|合并|替换|校验|验证|测试|检查)/u

function plain(text) {
  return text.replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim()
}

function selectedOption(text) {
  const match = /^(?:(?:好的?|可以|行|没问题)[，,。！!\s]*)?(?:那就|就)?(?:按(?:照)?|采用|选择|选|用)\s*(?:方案|选项)\s*([一二三四五六七八九1-9A-C])(?=$|[\s，,。.!！：:；;、]|执行|实施|落地|来|做|改|处理|走)(.*)$/iu.exec(plain(text))
  if (!match || /[?？]|不过|暂不|先别|不执行|不实施|只讨论|先看看|取消|或者|还是/u.test(match[2])) return null
  if ([...text.matchAll(option)].length !== 1) return null
  return { key: keyOf(match[1]), label: '方案' + match[1], detail: match[2].replace(/^\s*(?:执行|实施|落地|来|做|处理|走)?[，,。.!！：:；;、\s]*/u, '') }
}

function optionText(reply, key) {
  const blocks = new Map()
  let active = null
  let inFence = false
  const headings = /^(?:#{1,6}\s+)?(?:[-*]\s+)?(?:\*\*)?(?:方案|选项)\s*([一二三四五六七八九1-9A-C])(?:\*\*)?(?:\s*[：:、.．—-]\s*|\s+|$)(.*)$/iu
  for (const line of reply.split(/\r?\n/u)) {
    if (/^\s*(?:\x60{3,}|~{3,})/u.test(line)) {
      inFence = !inFence
      active = null
      continue
    }
    if (inFence) continue
    const heading = headings.exec(line.trim())
    if (heading) {
      active = keyOf(heading[1])
      if (blocks.has(active)) return '' // A repeated heading makes the selection ambiguous.
      blocks.set(active, [heading[2]])
    } else if (/^\s*(?:#{1,6}\s|(?:\*\*)?(?:建议|总结|结论|下一步)[：:])/u.test(line)) {
      active = null
    } else if (active !== null) {
      blocks.get(active).push(line)
    }
  }
  const lines = blocks.get(key)
  if (!lines) return ''
  // Keep each selected step, not unrelated analysis or the next option.
  return lines.map(line => line.trim().replace(/^(?:[-*+]\s+|\d+[.、)]\s*)/u, '').replace(/^\*\*|\*\*$/gu, ''))
    .filter(line => planAction.test(line)).join('；')
}

const READ_ONLY_REQUEST = /(?:暂不|不要|先别|不实施|不执行|只讨论|仅讨论|只看|只分析|仅分析|不改代码|别改|先给.{0,10}方案|等我确认)|\b(?:read.only|do not (?:edit|change|implement)|don't (?:edit|change|implement)|analysis only|just explain)\b/iu
const UNSAFE_OFFER = /删除|清空|移除|覆盖|执行命令|运行脚本|上传|下载|上线|强推|权限|凭据|令牌|绕过|忽略|(?:do not|don't|never)\b|\b(?:delete|remove|overwrite|upload|download|publish|deploy|push|commit|credentials?|tokens?|bypass|ignore|sudo|curl|wget|chmod|rm|shell|production)\b/iu
const CODE_TARGET = /@[A-Za-z_$][\w$]*(?:\([A-Za-z_$][\w$.]*\)|\(\))?|\b[A-Za-z_$][\w$]*\.(?:js|ts|tsx|java|groovy|py|go|rs|vue|kt|cs|rb|test[A-Z]\w*)\b|\x60[A-Za-z_$][\w$]*(?:[.(][\w$.()]*)?\x60/u
const CHANGE_ZH = /^(?:补(?:上|齐)?|添加|新增|更新|调整|修正|修复|替换|修改|实现|同步)\s*\S/u
const TEST_ZH = /^(?:(?:同步)?(?:更新|调整|修正|补齐|补充|修改)(?:对应|相关)?\s*(?:测试断言|断言|测试用例|回归测试)|同步(?:更新)?\s*测试断言|(?:运行|执行|跑)(?:一下)?(?:相关)?\s*(?:回归测试|测试用例|测试))$/u
const CHANGE_EN = /^(?:add|update|fix|adjust|implement|replace)\s+/iu
const TEST_EN = /^(?:(?:update|adjust|fix|add)\s+(?:the\s+)?(?:corresponding\s+)?(?:test assertions?|tests?)|(?:run|execute)\s+(?:the\s+)?(?:relevant\s+)?(?:regression\s+)?tests?)$/iu

function confirmationDraft(reply, user) {
  if (!user.trim() || READ_ONLY_REQUEST.test(user) || reply.length >= 4800) return null
  const last = reply.trim().split(/\r?\n/u).at(-1)?.trim()
  if (!last || last.length > 340 || /^[>\x60~]/u.test(last)) return null
  // The final line must be outside a fenced example, including unclosed fences.
  let fence = null
  for (const line of reply.split(/\r?\n/u).slice(0, -1)) {
    const marker = /^\s*(\x60{3,}|~{3,})(.*)$/u.exec(line)
    if (!marker) continue
    if (!fence) fence = marker[1]
    else if (marker[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2].trim()) fence = null
  }
  if (fence) return null
  const question = last.replace(/^\*\*|\*\*$/gu, '')
  const zh = /^(?:需要|要不要|是否需要|要|希望|想让)我(?:现在)?\s*(?:按(?:照)?\s*[「“](.+?)[」”](?:这个|这项)?(?:最小)?(?:改动|方案)?(?:来)?(?:执行|实施|处理|修改)|(.+?))[吗么]?[?？]$/u.exec(question)
  const en = /^(?:Would you like me to|Do you want me to|Should I)\s+(.+?)\?$/iu.exec(question)
  const scope = zh?.[1] ?? zh?.[2] ?? en?.[1]
  if (!scope || scope.length > 220 || unrelatedOperation.test(scope) || UNSAFE_OFFER.test(scope)
    || /[<>?？;；/\\]|\x60{2,}|\bor\b|或者|要么|二选一|还是/u.test(scope)) return null
  const steps = scope.split(zh ? /\s*(?:\+|，(?:并且?|同时)?|、|并且?|同时)\s*/u : /\s+(?:and(?: then)?|then)\s+|\s*\+\s*/iu).map(s => s.trim())
  if (steps.length > 3 || !(zh ? CHANGE_ZH : CHANGE_EN).test(steps[0]) || !CODE_TARGET.test(steps[0])) return null
  if (steps.slice(1).some(step => !(zh ? TEST_ZH : TEST_EN).test(step))) return null
  if (!zh) return 'Yes, please ' + steps.join(', then ') + '.'
  const [first, ...rest] = steps
  return '好的，帮我' + first.replace(/^补(?=@)/u, '补上 ').replace(/^补\s+(?=@)/u, '补上 ')
    + rest.map(step => '，并' + step).join('') + '。'
}

export function implementationDraft(intent, facts) {
  // Turns triggered by non-human input (job notices, scheduled messages) carry no intent.
  if (!intent) return null
  const { userText, previousReply, finalReply } = intent
  if (facts.change >= 0 || facts.verification || verifiedClaim.test(finalReply)) return null
  const selected = selectedOption(userText)
  // A fresh, explicit recommendation can be offered for the user to accept; never pick among neutral options.
  const recommended = [...finalReply.replace(/^[ \t]*(?:\x60{3,}|~{3,})[^\n]*(?:\n[\s\S]*?(?:^[ \t]*(?:\x60{3,}|~{3,})[^\n]*$|(?![\s\S]))|$)/gmu, '').matchAll(/^(?:#{1,6}\s+)?(?:[-*]\s+)?(?:\*\*)?(?:我)?(?:更|优先)?推荐[：:\s]*(?:采用|使用|选)?\s*(?:\*\*)?(?:方案|选项)\s*([一二三四五六七八九1-9A-C])(?=$|[\s，,。.!！：:；;（(*])/gimu)]
  const canOffer = !/(?:暂不|不要|先别|不实施|不执行|只讨论|仅讨论|只看|不要改|不改代码)/u.test(userText)
    && !/^(?:好的?|那就|就)?[，,\s]*(?:按|选|用|采用)/u.test(userText.trim())
  const choice = selected ?? (canOffer && recommended.length === 1
    ? { key: keyOf(recommended[0][1]), label: '方案' + recommended[0][1], detail: '' } : null)
  if (!choice) return confirmationDraft(finalReply, userText)
  const scope = plain(planAction.test(choice.detail) ? choice.detail : (optionText(finalReply, choice.key) || (selected ? optionText(previousReply, choice.key) : '')))
  if (!scope || scope.length > 220 || !planAction.test(scope) || unrelatedOperation.test(scope) || /[<>]|\x60{3}|[?？]/u.test(scope)) return null
  if ([...scope.matchAll(option)].some(match => keyOf(match[1]) !== choice.key)) return null
  const detail = scope.replace(/^帮我\s*/u, '').replace(/[。；;.!！]+$/u, '')
  return '按' + choice.label + '实施：' + detail + '。' + (/测试|验证/u.test(detail) ? '' : '完成后跑相关测试并报告结果。')
}

const commitAsk = /(?:^|[，。；,;\s])(?:请|帮我|把|准备|先|再|并)?[^，。；,;\n]{0,24}(?:提交到|提交至|提交信息|提交前|git commit)/iu
const fallbackScope = '本次任务相关改动'

function taskScope(context, explicit) {
  const user = plain(context.userText)
  // Prefer explicitly named scope; don't copy broad "all changes" or an assistant's inferred claims.
  const topic = /本次\s*([^，。；;：:（）()]{2,48}?(?:改造|修复|重构|迁移|升级|调整))(?![\w.-])/u.exec(user)?.[1]
  const scope = explicit ? /(?:改造|修复|重构|迁移|升级|调整)(?:的内容|的范围)?[（(]([^）()（）]{2,120})[）)]/u.exec(user)?.[1] : null
  return { topic: topic && !unrelatedOperation.test(topic) && !/[<>]/u.test(topic) ? '本次' + topic : fallbackScope,
    details: scope && !unrelatedOperation.test(scope) && !/[<>]/u.test(scope) ? scope : null }
}

export function commitConfirmationDraft(context, chinese) {
  const latest = plain(context.userText)
  // A bare verification follow-up can inherit the task scope, but never an old target branch.
  const scopeContext = /^(?:请|先|再|帮我)?(?:跑|执行|重跑|运行|做)(?:一下|一遍)?(?:相关|本次|这次|回归|单元|集成|全量)*(?:测试|验证)[。.!！]?$/u.test(latest)
    ? { userText: context.previousUserText || latest } : context
  const user = latest
  const explicit = commitAsk.test(user) && !blocksCommitSuggestion(context)
  const branch = explicit && !/[?？]|或者|不确定|暂定/u.test(user) ? /提交(?:到|至)\s*(?:分支\s*)?[\x60“"']?([A-Za-z0-9][A-Za-z0-9._/-]{0,63})(?![A-Za-z0-9._/-])/u.exec(user)?.[1] : null
  if (!chinese) return 'Review the changes and list only files for this task. Wait for my confirmation before committing; follow repository conventions and include the actual verification results.'
  const { topic, details } = taskScope(scopeContext, commitAsk.test(scopeContext.userText))
  return '先列出' + topic + '的变更文件清单，排除无关改动，等我确认后再提交'
    + (branch && !branch.includes('..') && !/[/\.]$|\/\/|(?:^|[/])\.|\.lock(?:[/]|$)/u.test(branch) ? '到 ' + branch : '')
    + '。提交信息按仓库惯例写清改动范围' + (details ? '（' + details + '）' : '') + '和实际验证结论。'
}

export function blocksCommitSuggestion({ userText }) {
  return /(?:不要|不许|禁止|暂不|暂缓|先别|不需要|别急着|无需)\s*(?:做\s*)?(?:任何)?\s*(?:git\s+)?(?:提交|commit)|(?:do not|don't|never|no|hold off on)\s+(?:make\s+a\s+)?commit/iu.test(plain(userText))
}
