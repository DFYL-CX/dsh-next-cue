// Delivery context is a local hint, never evidence of remote state or authorization.
import { extractTextBlocks } from './context.js'

const RELEASE_ASK = /(?:^|[，。；\s])(?:现在(?:请|帮我)?|请|帮我|准备|安排|接着|继续|确认后|要|可以|然后|再|一起)\s*(?:给这个版本)?\s*(?:发版|发布(?:到|至)?\s*(?:npm|GitHub|新版本)|发\s*npm|打(?:上)?(?:版本)?标签)|\b(?:please|then|ready to|go ahead and)\s+(?:publish|release|tag)\b/iu
const RELEASE_PLAN = /(?:确认后|通过后|测试通过后|验收通过后|没问题后)[^。！？\n]{0,90}(?:发版|发布流程|(?:发布|发)\s*npm)|\b(?:after approval|once confirmed|once verified)\b[^.\n]{0,100}\b(?:publish|release)\b/iu
const HOLD = /(?:不推送|不发布|不打标签|(?:不要|别|暂不|只|仅|先不要|先别)\s*(?:推送|发布|发版|打标签|本地提交)|(?:只|仅)(?:在)?本地|等我确认|先.{0,12}(?:再确认|给我确认|让我确认))|\b(?:do not|don't|no|hold off on)\s+(?:push|publish|release|tag)\b|\b(?:local only|only commit|wait for my confirmation)\b/iu
const RELEASE_DONE = /(?:已(?:经)?(?:成功)?发布(?:到|至)?\s*(?:npm|GitHub)|(?:版本|npm 包)已上线|\b(?:published to npm|release is live)\b)/iu
const RELEASE_CLOSED = /取消(?:本次)?(?:发版|发布)|不再(?:发版|发布)|\bcancel(?:led)? (?:the )?release\b/iu
const LOCAL_COMMIT = /(?:^|[\n。])\s*(?:[-*]\s*)?(?:\*\*)?已(?:成功)?(?:提交到本地|完成本地提交|在本地提交)|\b(?:committed locally|local commit (?:created|completed))\b/iu
const COMMIT_ASK = /(?:帮我|请|可以|现在|就|先|然后|直接)\s*(?:把.{1,60})?(?:做(?:个|一次))?(?:本地\s*)?(?:提交|commit)|^\s*(?:提交|commit)(?:吧|[。.!]|\s|$)/iu

export function readReleaseContext(events) {
  let turns = 0
  let proposed = false
  // Stop at a directory transition rather than lending one checkout another's plan.
  for (let i = events.length - 1; i >= Math.max(0, events.length - 2200); i--) {
    const event = events[i]
    // 0.4 records Host moves as workspace-root/change; older logs used working-directory/change.
    if (event?.type === 'working-directory/change' || event?.type === 'workspace-root/change') break
    if (event?.type === 'turn/start' && ++turns > 12) break
    const data = event?.data
    if (event?.type === 'user/message' && data?.source?.kind === 'user') {
      const text = extractTextBlocks(data.content).slice(0, 1600)
      if (HOLD.test(text) || RELEASE_CLOSED.test(text)) return 'hold'
      if (RELEASE_ASK.test(text)) return 'release'
    } else if (event?.type === 'assistant/message' && !data?.interrupted) {
      const text = extractTextBlocks(data?.message?.content).slice(0, 4800)
      if (RELEASE_DONE.test(text) || RELEASE_CLOSED.test(text)) break
      if (RELEASE_PLAN.test(text)) proposed = true
    }
  }
  return proposed ? 'release' : null
}

export function holdsDelivery(intent) {
  return HOLD.test(intent?.userText ?? '') || RELEASE_CLOSED.test(intent?.userText ?? '')
}

export function reportedLocalCommit(intent) {
  // A report alone is not sufficient: require a commit request and verify Git separately.
  return COMMIT_ASK.test(intent?.userText ?? '') && LOCAL_COMMIT.test(intent?.finalReply ?? '')
}

export function releaseContinuation(chinese, { ahead, tagged }) {
  if (chinese) {
    const first = '请核对本地提交记录和工作区状态' + (ahead ? '，然后推送；' : '；')
    return first + (tagged === false
      ? '确认版本号、变更日志和同名标签状态后，打标签并发布，再核对发布结果。'
      : '核对版本标签和发布状态，只补做尚未完成的步骤。')
  }
  const first = 'Verify the local commit and working tree' + (ahead ? ', then push. ' : '. ')
  return first + (tagged === false
    ? 'Confirm the version, changelog, and whether the tag already exists before tagging and publishing. Verify the release.'
    : 'Check the version tag and release status, and finish only what is missing.')
}
