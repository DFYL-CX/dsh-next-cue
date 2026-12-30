/* Built by scripts/build-client.mjs from src/client-core.js and src/composer-dom.js and src/config-card.js and src/client-entry.js. Do not edit. */
window.__ModuleLoader__.load({
  id: 'dsh-next-cue',
  factory(require) {
    const React = require('react');

/**
 * Browser-side core for Next Cue: locale copy, the ghost stylesheet, composer
 * predicates, and the per-session suggestion machine.
 */

const PLUGIN_ID = 'dsh-next-cue'
const LOCALE_NS = 'next-cue'
const SUGGEST_ENDPOINT = '/api/next-cue/suggest'
const CONFIG_ENDPOINT = '/api/next-cue/config'

/** Copy for the settings card, one table per language. */
const SETTINGS_COPY = {
  en: {
    'cfg.title': 'Settings',
    'cfg.loading': 'Reading settings…',
    'cfg.retry': 'Reload',
    'cfg.loadError': 'Could not read the settings.',
    'cfg.routeNotReady': 'The settings endpoint is not serving yet. Toggle this plugin off and on from the Plugins page (or restart dsh), then reload.',
    'cfg.readOnly': 'This profile does not allow configuration changes from the UI.',
    'cfg.routeLabel': 'Model used for suggestions',
    'cfg.routeSession': 'Reuse the active conversation model (recommended)',
    'cfg.routeSessionHint': 'Follows whatever the foreground conversation already picked.',
    'cfg.routeCustom': 'Pin a lightweight model',
    'cfg.routeCustomHint': 'Sends background suggestion calls to a cheaper, faster model.',
    'cfg.provider': 'Provider',
    'cfg.providerPlaceholder': 'Provider id, for example deepseek',
    'cfg.model': 'Model',
    'cfg.modelCustomOption': 'Type a model id…',
    'cfg.modelPlaceholder': 'Model id, for example deepseek-chat',
    'cfg.advancedToggle': 'Advanced limits',
    'cfg.timeoutMs': 'Timeout (ms)',
    'cfg.maxInputBytes': 'Input summary cap (UTF-8 bytes)',
    'cfg.maxOutputTokens': 'Output token cap',
    'cfg.reset': 'Restore defaults',
    'cfg.save': 'Save',
    'cfg.saving': 'Saving…',
    'cfg.saved': 'Saved and active.',
    'cfg.invalidRoute': 'Both a provider and a model are required.',
    'cfg.invalidLimits': 'All three limits must be positive integers, and the timeout must stay at or below 300000 ms.',
  },
  zh: {
    'cfg.title': '插件设置',
    'cfg.loading': '正在载入设置…',
    'cfg.retry': '重新加载',
    'cfg.loadError': '设置读取失败。',
    'cfg.routeNotReady': '后端设置接口暂不可用。请到插件页关闭再开启本插件（或重启 dsh），然后重新加载。',
    'cfg.readOnly': '当前 Profile 不支持从界面写入配置。',
    'cfg.routeLabel': '建议使用的模型',
    'cfg.routeSession': '沿用当前会话的模型（推荐）',
    'cfg.routeSessionHint': '跟随前台对话已选择的模型，无需额外配置。',
    'cfg.routeCustom': '固定一个轻量模型',
    'cfg.routeCustomHint': '把后台生成建议的请求交给低延迟、低成本模型。',
    'cfg.provider': '提供商',
    'cfg.providerPlaceholder': '填写提供商 ID，例如 deepseek',
    'cfg.model': '模型',
    'cfg.modelCustomOption': '手动填写模型 ID…',
    'cfg.modelPlaceholder': '填写模型 ID，例如 deepseek-chat',
    'cfg.advancedToggle': '高级参数',
    'cfg.timeoutMs': '超时时间（毫秒）',
    'cfg.maxInputBytes': '输入摘要上限（UTF-8 字节）',
    'cfg.maxOutputTokens': '输出 Token 上限',
    'cfg.reset': '恢复默认值',
    'cfg.save': '保存',
    'cfg.saving': '正在保存…',
    'cfg.saved': '已保存并生效。',
    'cfg.invalidRoute': '提供商与模型都需要填写。',
    'cfg.invalidLimits': '三项数值都需为正整数，超时不超过 300000 毫秒。',
  },
}

/** Copy shown on the ghost preview itself. */
const PREVIEW_COPY = {
  en: {
    'tab.hint': 'Tab',
    'accept.label': 'Use this suggestion',
    'preview.aria': 'Suggested next step: {text}. Press Tab or click to use it.',
  },
  zh: {
    'tab.hint': 'Tab',
    'accept.label': '采纳这条建议',
    'preview.aria': '建议的下一步：{text}。按 Tab 或点击采纳。',
  },
  ja: {
    'tab.hint': 'Tab',
    'accept.label': 'この提案を採用',
    'preview.aria': '次のステップの提案：{text}。Tab またはクリックで採用できます。',
  },
  es: {
    'tab.hint': 'Tab',
    'accept.label': 'Usar esta sugerencia',
    'preview.aria': 'Siguiente paso propuesto: {text}. Pulsa Tab o haz clic para usarlo.',
  },
  fr: {
    'tab.hint': 'Tab',
    'accept.label': 'Retenir cette suggestion',
    'preview.aria': 'Étape suivante proposée : {text}. Appuyez sur Tab ou cliquez pour la retenir.',
  },
  de: {
    'tab.hint': 'Tab',
    'accept.label': 'Diesen Vorschlag übernehmen',
    'preview.aria': 'Vorgeschlagener nächster Schritt: {text}. Mit Tab oder Klick übernehmen.',
  },
  ru: {
    'tab.hint': 'Tab',
    'accept.label': 'Принять этот вариант',
    'preview.aria': 'Предлагаемый следующий шаг: {text}. Нажмите Tab или щёлкните, чтобы принять.',
  },
  pt: {
    'tab.hint': 'Tab',
    'accept.label': 'Usar esta sugestão',
    'preview.aria': 'Próximo passo sugerido: {text}. Pressione Tab ou clique para usar.',
  },
}

/** Untranslated languages fall back to the English settings copy. */
const LOCALES = Object.fromEntries(
  Object.entries(PREVIEW_COPY).map(([language, preview]) => [
    language,
    { ...(SETTINGS_COPY[language] ?? SETTINGS_COPY.en), ...preview },
  ]),
)

const SUGGESTION_CSS = `/*
 * Ghost preview and settings card.
 *
 * Colours and radii come from DSH theme tokens only, so light and dark themes
 * inherit automatically. Host hooks ([data-composer-*]) are read-only selectors.
 */

/* While a ghost is showing, the native placeholder would double up. */
[data-composer-card]:has([data-next-cue-active]):not(:has([data-composer-input][aria-disabled="true"])):not(:has([data-composer-input][contenteditable="false"])):not(:has([data-composer-quote], [data-composer-chip], [data-composer-command], [data-lexical-decorator])) [data-composer-placeholder] {
  visibility: hidden !important;
}

/* The host owns the composer: any composing state, block, or inline chip wins. */
[data-composer-card]:has([data-composer-composing], [data-composer-input][aria-disabled="true"], [data-composer-input][contenteditable="false"], [data-composer-quote], [data-composer-chip], [data-composer-command], [data-lexical-decorator]) [data-next-cue-active] {
  visibility: hidden !important;
  pointer-events: none !important;
}

[data-composer-card]:has([data-composer-composing], [data-composer-input][aria-disabled="true"], [data-composer-input][contenteditable="false"], [data-composer-quote], [data-composer-chip], [data-composer-command], [data-lexical-decorator]) [data-next-cue-active] .dsh-cue-kbd {
  pointer-events: none !important;
}

/*
 * The anchor sits above the transparent editor, so the ghost needs a positive
 * stacking order below popup menus (z-index 100) for its badge to get clicks.
 */
.dsh-cue-ghost {
  box-sizing: border-box;
  position: absolute;
  z-index: 2;
  inset-inline: 0 4px;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 4px 8px 0 14px;
  overflow: hidden;
  color: var(--dsw-alias-label-caption);
  font-family: var(--dsw-font-family);
  font-size: inherit;
  line-height: inherit;
  pointer-events: none;
  user-select: none;
}

.dsh-cue-text {
  flex: 0 1 auto;
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  pointer-events: none;
}

.dsh-cue-kbd {
  appearance: none;
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 18px;
  margin: 0;
  padding: 0 5px;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: var(--dsw-radius-sm, 4px);
  background: var(--dsw-specific-selector);
  color: var(--dsw-alias-label-tertiary);
  font-family: inherit;
  font-size: 11px;
  font-weight: 500;
  line-height: 16px;
  cursor: pointer;
  pointer-events: auto;
  transition: color 120ms ease, background-color 120ms ease, border-color 120ms ease;
}

.dsh-cue-kbd:focus-visible {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
  outline-offset: 1px;
}

@media (hover: hover) {
  .dsh-cue-kbd:hover {
    border-color: var(--dsw-alias-border-l4);
    background: var(--dsw-alias-interactive-bg-hover);
    color: var(--dsw-alias-label-secondary);
  }
}

@media (pointer: coarse) {
  .dsh-cue-kbd {
    height: 24px;
    padding: 0 8px;
    font-size: 12px;
    line-height: 22px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .dsh-cue-kbd {
    transition: none;
  }
}

/* ---------- settings card ---------- */

.dsh-cue-cfg-root {
  display: flex;
  flex-direction: column;
  gap: 12px;
  color: var(--dsw-alias-label-primary);
  font-family: var(--dsw-font-family);
}

.dsh-cue-cfg-title {
  margin: 0;
  color: var(--dsw-alias-label-primary);
  font-size: 14px;
  font-weight: 500;
  line-height: 20px;
}

.dsh-cue-cfg-card {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 14px 16px;
  border: 0.5px solid var(--dsw-alias-border-l2);
  border-radius: var(--dsw-radius-lg, 10px);
  background: var(--dsw-alias-bg-layer-1);
}

.dsh-cue-cfg-group {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
  margin: 0;
  padding: 0;
  border: 0;
}

.dsh-cue-cfg-legend {
  margin-bottom: 6px;
  padding: 0;
  color: var(--dsw-alias-label-primary);
  font-size: 13px;
  font-weight: 500;
  line-height: 20px;
}

.dsh-cue-cfg-radio {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  font-size: 13px;
  line-height: 20px;
  cursor: pointer;
}

.dsh-cue-cfg-radio input {
  margin: 3px 0 0;
  accent-color: var(--dsw-alias-state-business-primary);
}

.dsh-cue-cfg-radio-copy {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.dsh-cue-cfg-hint {
  margin: 0;
  color: var(--dsw-alias-label-tertiary);
  font-size: 12px;
  line-height: 18px;
}

.dsh-cue-cfg-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
  gap: 10px 12px;
}

.dsh-cue-cfg-field {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
  line-height: 18px;
}

.dsh-cue-cfg-control {
  box-sizing: border-box;
  width: 100%;
  height: 32px;
  padding: 0 10px;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: var(--dsw-radius-sm, 4px);
  background: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-primary);
  font-family: inherit;
  font-size: 13px;
  line-height: 30px;
}

.dsh-cue-cfg-control:focus-visible {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
  outline-offset: 1px;
  border-color: var(--dsw-alias-border-l4);
}

.dsh-cue-cfg-control:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.dsh-cue-cfg-adv-toggle {
  align-self: flex-start;
  margin: 0;
  padding: 4px 8px;
  border: 0;
  border-radius: var(--dsw-radius-sm, 4px);
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  font-family: inherit;
  font-size: 12px;
  line-height: 18px;
  text-align: start;
  cursor: pointer;
}

@media (hover: hover) {
  .dsh-cue-cfg-adv-toggle:hover {
    background: var(--dsw-alias-interactive-bg-hover);
    color: var(--dsw-alias-label-primary);
  }
}

.dsh-cue-cfg-adv-toggle:focus-visible {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
  outline-offset: 1px;
}

.dsh-cue-cfg-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px 12px;
}

.dsh-cue-cfg-buttons {
  display: flex;
  gap: 8px;
  margin-inline-start: auto;
}

.dsh-cue-cfg-btn {
  box-sizing: border-box;
  height: 30px;
  margin: 0;
  padding: 0 12px;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: var(--dsw-radius-sm, 4px);
  background: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-primary);
  font-family: inherit;
  font-size: 13px;
  line-height: 28px;
  cursor: pointer;
  transition: background-color 120ms ease, border-color 120ms ease, color 120ms ease;
}

@media (hover: hover) {
  .dsh-cue-cfg-btn:hover:not(:disabled) {
    border-color: var(--dsw-alias-border-l4);
    background: var(--dsw-alias-interactive-bg-hover);
  }
}

.dsh-cue-cfg-btn:focus-visible {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
  outline-offset: 1px;
}

.dsh-cue-cfg-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.dsh-cue-cfg-btn-primary {
  border-color: var(--dsw-alias-brand-primary);
  background: var(--dsw-alias-brand-primary);
  color: var(--dsw-alias-label-on-color);
}

@media (hover: hover) {
  .dsh-cue-cfg-btn-primary:hover:not(:disabled) {
    border-color: var(--dsw-alias-brand-primary);
    background: var(--dsw-alias-brand-primary);
    color: var(--dsw-alias-label-on-color);
    filter: brightness(1.06);
  }
}

@media (prefers-reduced-motion: reduce) {
  .dsh-cue-cfg-btn {
    transition: none;
  }
}

.dsh-cue-cfg-status {
  margin: 0;
  color: var(--dsw-alias-state-success-primary);
  font-size: 12px;
  line-height: 18px;
}

.dsh-cue-cfg-error {
  margin: 0;
  color: var(--dsw-alias-state-error-primary);
  font-size: 12px;
  line-height: 18px;
}
`

/** Translate with the host dictionary when available, else fall back to English. */
function makeTranslator(t) {
  if (typeof t === 'function') return t
  return (key, vars) => {
    const template = LOCALES.en[key] ?? key
    return vars?.text ? template.replace('{text}', vars.text) : template
  }
}

/** Parse a positive integer from a text input, or null when invalid. */
function parsePositiveIntInput(raw) {
  const text = String(raw ?? '').trim()
  if (!/^\d+$/u.test(text)) return null
  const value = Number(text)
  return Number.isSafeInteger(value) && value > 0 ? value : null
}

/** Sessions tracked at once; the oldest slot is evicted beyond this. */
const MAX_SESSIONS = 100
/** Dedupe key used when the caller cannot name a turn yet. */
const UNKNOWN_TURN = -1

/** Predicates over a composer environment snapshot. Each returns the first blocker. */
const DRAFT_BLOCKERS = [
  env => env.running,
  env => env.hasError,
  env => env.submissionPending,
  env => env.phase !== 'plain',
  env => env.draft !== '',
  env => env.hasAttachments,
  env => env.hasInlineDecorators,
  env => env.composing,
]
const COMPOSER_BLOCKERS = [
  env => !env.foreground,
  env => env.editorEditable === false,
  env => env.promptAllowed === false,
  env => env.composerTakenOver,
  env => env.goalActive,
  env => env.backgroundWorkRunning,
]

function blankEnv(env) {
  return !env || typeof env.sessionId !== 'string' || env.sessionId === ''
}

/** Whether the composer is idle and empty, ignoring focus and popups. */
function isSessionDraftClean(env) {
  if (blankEnv(env)) return false
  return !DRAFT_BLOCKERS.some(blocks => blocks(env))
}

/** Whether the composer is foreground, editable and not covered by a takeover. */
function isComposerInteractive(env) {
  return !COMPOSER_BLOCKERS.some(blocks => blocks(env))
}

/** Whether a snapshot may show a suggestion right now. */
function isSnapshotCleanForSuggestion(env) {
  return isComposerInteractive(env) && isSessionDraftClean(env)
}

/** One session's suggestion state. All mutation goes through these methods. */
class SessionSlot {
  constructor(sessionId) {
    this.sessionId = sessionId
    this.sawRunning = false
    this.stale = true
    this.suggestion = null
    this.seq = 0
    this.abort = null
    this.pendingHint = undefined
    this.asked = new Set()
    this.env = null
  }

  /** Abort any in-flight request and make its late result stale. */
  cancel() {
    this.seq += 1
    if (this.abort) {
      this.abort.abort()
      this.abort = null
    }
    this.pendingHint = undefined
  }

  /** A turn is running: drop the suggestion and arm completion backfill. */
  beginRun() {
    if (!this.sawRunning) this.asked.delete(UNKNOWN_TURN)
    this.sawRunning = true
    this.stale = true
    this.suggestion = null
    this.cancel()
  }

  /** Ask once per turn key; repeated syncs reuse the same request. */
  shouldAsk(turnKey) {
    if (this.asked.has(turnKey)) return false
    this.asked.add(turnKey)
    return true
  }

  openRequest(turnHint, abort) {
    this.sawRunning = false
    this.stale = false
    this.seq += 1
    this.abort = abort
    this.pendingHint = turnHint
    return this.seq
  }

  settleRequest(seq) {
    if (seq !== this.seq) return false
    this.abort = null
    return !this.stale
  }

  adopt(turn, text, kind) {
    this.suggestion = { turn, text, kind }
  }
}

/**
 * Build the multi-session suggestion machine.
 *
 * @param {{
 *   fetchSuggestion: (
 *     sessionId: string,
 *     expectedTurn: number | undefined,
 *     signal: AbortSignal,
 *     options?: { requireLiveCompletion?: boolean },
 *   ) => Promise<{ status?: string, turn?: number | null, suggestion?: string | null, kind?: string } | null>,
 *   onChange?: () => void,
 * }} deps
 */
function createClientSuggestionMachine(deps) {
  const { fetchSuggestion, onChange = () => {} } = deps
  const slots = new Map()
  const listeners = new Set()
  let currentEnv = null
  let activeSessionId = null
  let disposed = false

  function notify() {
    if (disposed) return
    onChange()
    for (const listener of listeners) listener()
  }

  function slotFor(sessionId) {
    const existing = slots.get(sessionId)
    if (existing) {
      slots.delete(sessionId)
      slots.set(sessionId, existing)
      return existing
    }
    const slot = new SessionSlot(sessionId)
    slots.set(sessionId, slot)
    while (slots.size > MAX_SESSIONS) {
      const oldest = slots.keys().next().value
      if (oldest === undefined) break
      slots.get(oldest)?.cancel()
      slots.delete(oldest)
    }
    return slot
  }

  /** Fire the request and fold its result into the slot when it still applies. */
  function ask(sessionId, slot, env, requireLiveCompletion) {
    const hint = typeof env.turnHint === 'number' ? env.turnHint : undefined
    if (!slot.shouldAsk(hint ?? UNKNOWN_TURN)) return

    const controller = new AbortController()
    const seq = slot.openRequest(hint, controller)

    let pending
    try {
      pending = Promise.resolve(fetchSuggestion(sessionId, hint, controller.signal, { requireLiveCompletion }))
    } catch (error) {
      pending = Promise.reject(error)
    }

    void pending
      .then(result => {
        if (disposed || !slot.settleRequest(seq) || controller.signal.aborted) return
        if (!result || result.status !== 'ready' || typeof result.suggestion !== 'string') {
          // A definitive "nothing to suggest" is remembered for that turn.
          if (result?.status === 'none' && typeof result.turn === 'number') slot.asked.add(result.turn)
          return
        }
        const text = result.suggestion.trim()
        if (!text) return
        const turn = typeof result.turn === 'number' ? result.turn : (hint ?? null)
        if (turn !== null) slot.asked.add(turn)
        slot.adopt(turn, text, result.kind)
        notify()
      })
      .catch(() => {
        // Transport and abort failures leave the composer untouched.
        if (seq === slot.seq) slot.abort = null
      })
  }

  /** Record a session seen running elsewhere (sidebar), arming backfill on return. */
  function noteSessionRunning(sessionId) {
    if (disposed || typeof sessionId !== 'string' || sessionId === '') return
    const slot = slotFor(sessionId)
    const hadSuggestion = slot.suggestion !== null
    slot.beginRun()
    if (hadSuggestion && activeSessionId === sessionId) notify()
  }

  /** Fold the latest composer snapshot into the machine and start work if due. */
  function sync(nextEnv) {
    if (disposed || blankEnv(nextEnv)) return
    const sessionId = nextEnv.sessionId
    const switched = sessionId !== activeSessionId

    currentEnv = nextEnv
    activeSessionId = sessionId

    const slot = slotFor(sessionId)
    const previous = slot.env
    slot.env = nextEnv

    if (nextEnv.running) {
      noteSessionRunning(sessionId)
      if (switched) notify()
      return
    }

    const hint = nextEnv.turnHint
    // The outline can advance without this view ever seeing a running frame, so a
    // request pinned to an older turn must be abandoned; unknown-hint requests may
    // still resolve to whatever turn the Host reports.
    if (slot.abort !== null && typeof slot.pendingHint === 'number'
      && typeof hint === 'number' && hint !== slot.pendingHint) {
      slot.cancel()
    }
    if (slot.suggestion !== null && typeof hint === 'number'
      && slot.suggestion.turn !== null && slot.suggestion.turn !== hint) {
      slot.suggestion = null
      slot.stale = true
    }

    // Drafts, attachments, IME and completion menus only gate display. Host-facing
    // blockers (errors, queued submissions, non-plain phases) defer the request.
    if (slot.abort === null && slot.suggestion === null
      && isComposerInteractive(nextEnv) && !nextEnv.hasError && !nextEnv.submissionPending
      && nextEnv.phase === 'plain') {
      ask(sessionId, slot, nextEnv, !slot.sawRunning)
    }

    const wasVisible = previous !== null && isSnapshotCleanForSuggestion(previous) && !previous.popupOpen
    const nowVisible = isSnapshotCleanForSuggestion(nextEnv) && !nextEnv.popupOpen
    if (switched || previous?.turnHint !== hint || wasVisible !== nowVisible
      || previous?.planActive !== nextEnv.planActive) notify()
  }

  /** Whether the ghost preview should render for this snapshot. */
  function isPreviewVisible(liveEnv = currentEnv) {
    const env = liveEnv ?? currentEnv
    if (disposed || env === null || env.sessionId !== activeSessionId) return false
    const slot = slots.get(env.sessionId)
    if (!slot || slot.stale || slot.suggestion === null) return false
    if (!isSnapshotCleanForSuggestion(env) || env.popupOpen) return false
    if (env.planActive && slot.suggestion.kind !== 'plan') return false
    if (typeof env.turnHint === 'number' && typeof slot.suggestion.turn === 'number'
      && slot.suggestion.turn !== env.turnHint) return false
    return true
  }

  /** Visible suggestion text, or null. */
  function getVisibleSuggestion(liveEnv = currentEnv) {
    if (!isPreviewVisible(liveEnv)) return null
    const env = liveEnv ?? currentEnv
    return slots.get(env.sessionId)?.suggestion?.text ?? null
  }

  /** Move the visible suggestion into the draft without submitting it. */
  function acceptSuggestion(context) {
    if (disposed || typeof context?.acceptDraft !== 'function') return false
    if (!isPreviewVisible(context.liveEnv ?? currentEnv)) return false
    const env = context.liveEnv ?? currentEnv
    const slot = slots.get(env.sessionId)
    if (!slot?.suggestion) return false
    context.acceptDraft(slot.suggestion.text)
    context.focusEditor?.()
    return true
  }

  /** Consume Tab / ArrowRight when a preview is visible and the editor is focused. */
  function handleKeyDown(event, context) {
    if (disposed || !event || !context) return false
    if (event.key !== 'Tab' && event.key !== 'ArrowRight') return false
    if (event.defaultPrevented || event.repeat || event.isComposing || event.keyCode === 229) return false
    if (!context.isEditorFocused || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return false
    if (!acceptSuggestion(context)) return false
    event.preventDefault?.()
    event.stopPropagation?.()
    return true
  }

  /** Subscribe to state changes; returns an unsubscribe function. */
  function subscribe(listener) {
    if (typeof listener !== 'function') return () => {}
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  }

  function dispose() {
    disposed = true
    for (const slot of slots.values()) {
      slot.cancel()
      slot.suggestion = null
    }
    slots.clear()
    listeners.clear()
    currentEnv = null
    activeSessionId = null
  }

  return {
    subscribe,
    sync,
    noteSessionRunning,
    isPreviewVisible,
    getVisibleSuggestion,
    acceptSuggestion,
    handleKeyDown,
    dispose,
  }
}

/**
 * Composer DOM probes.
 *
 * The composer is owned by the host, so every gate here is read-only: find the
 * card, find the editor, and report whether a suggestion may be shown. Nothing
 * in this module writes to the DOM.
 */

const CARD = '[data-composer-card]'
const TAKEOVER = '[data-chain-overlay-fallback="conversation.composer"]'
const EDITOR = ['[data-composer-input]', '[data-input-scroll] [contenteditable]']
// data-menu-material is the shared MenuSurface root behind the / command popup;
// it also covers the loading state before a listbox role appears.
const OVERLAY = '[data-trigger-menu], [data-menu-material], [role="listbox"], [role="menu"], [role="dialog"], [aria-modal="true"]'
const DECORATOR = '[data-composer-quote], [data-composer-chip], [data-composer-command], [data-lexical-decorator]'
const WATCHED_ATTRIBUTES = ['contenteditable', 'aria-disabled', 'disabled', 'data-composer-composing', 'role', 'aria-modal']

function firstMatch(root, selectors) {
  if (!root || typeof root.querySelector !== 'function') return null
  for (const selector of selectors) {
    const found = root.querySelector(selector)
    if (found) return found
  }
  return null
}

/** The composer card that contains this anchor, if any. */
function composerCard(anchorEl) {
  return anchorEl?.closest?.(CARD) ?? null
}

/** The editable element inside a card. */
function editorIn(card) {
  return firstMatch(card, EDITOR)
}

/** Whether an element currently accepts typing. */
function editorAcceptsInput(editor) {
  if (!editor) return false
  if (editor.getAttribute?.('aria-disabled') === 'true') return false
  if (editor.hasAttribute?.('disabled')) return false
  const editable = editor.getAttribute?.('contenteditable')
  if (editable === 'false') return false
  if (editable === undefined && editor.isContentEditable === false) return false
  return true
}

/** A popup or dialog is open anywhere inside the composer card. */
function popupInside(card) {
  return Boolean(card?.querySelector?.(OVERLAY))
}

/** An inline quote, chip or decorator occupies the composer. */
function decorated(card) {
  return Boolean(card?.querySelector?.(DECORATOR))
}

/** A chain overlay has replaced the composer. */
function takenOver(card) {
  if (!card || typeof card.closest !== 'function') return false
  const fallback = card.closest(TAKEOVER)
  if (!fallback) return false
  if (fallback.style?.display === 'none') return true
  if (fallback.hidden === true) return true
  return fallback.getAttribute?.('aria-hidden') === 'true'
}

/**
 * Read every DOM-level gate in one pass.
 * @returns {{ card: Element | null, editor: Element | null, popupOpen: boolean, composing: boolean, editable: boolean, decorated: boolean, takenOver: boolean }}
 */
function readComposerGates(anchorEl) {
  const card = composerCard(anchorEl)
  const editor = card ? editorIn(card) : null
  return {
    card,
    editor,
    popupOpen: popupInside(card),
    composing: Boolean(editor?.hasAttribute?.('data-composer-composing')),
    editable: card ? editorAcceptsInput(editor) : false,
    decorated: decorated(card),
    takenOver: takenOver(card),
  }
}

/** Compact signature string; a change means a re-render is required. */
function gateSignature(anchorEl) {
  const gates = readComposerGates(anchorEl)
  return [gates.popupOpen, gates.composing, gates.editable, gates.decorated, gates.takenOver]
    .map(flag => (flag ? 1 : 0))
    .join(':')
}

/** Options for observing gate-relevant mutations inside a composer card. */
function composerMutationOptions(card) {
  const options = {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: WATCHED_ATTRIBUTES,
  }
  const fallback = typeof card?.closest === 'function' ? card.closest(TAKEOVER) : null
  return {
    main: options,
    takeover: fallback
      ? { target: fallback, options: { attributes: true, attributeFilter: ['style', 'hidden', 'aria-hidden'] } }
      : null,
  }
}

/** Whether a keydown target is the composer editor (or inside it). */
function isFocusInside(editor, active) {
  if (!editor || !active) return false
  if (active === editor) return true
  return typeof editor.contains === 'function' && editor.contains(active)
}

/** Move focus to the editor without scrolling the transcript. */
function focusEditor(editor) {
  if (!editor || typeof editor.focus !== 'function') return
  try {
    editor.focus({ preventScroll: true })
  } catch {
    editor.focus()
  }
}

/**
 * Configuration card rendered in the Plugins page.
 *
 * The card is a thin view: it loads the Host config once, keeps a local draft,
 * and posts the whole object back. Validity and dirty tracking are pure
 * functions so they can be reasoned about without React.
 */

/** Sentinel used by the model <select> for a hand-typed model id. */
const CUSTOM_MODEL = '__custom__'
const FALLBACK_LIMITS = { maxInputBytes: 12000, maxOutputTokens: 4096, timeoutMs: 30000 }

/** Initial draft + baseline for one GET /config response. */
function resolveInitialState(data) {
  const config = data?.config ?? {}
  const defaults = {
    maxInputBytes: data?.defaults?.maxInputBytes ?? FALLBACK_LIMITS.maxInputBytes,
    maxOutputTokens: data?.defaults?.maxOutputTokens ?? FALLBACK_LIMITS.maxOutputTokens,
    timeoutMs: data?.defaults?.timeoutMs ?? FALLBACK_LIMITS.timeoutMs,
  }
  const providers = Array.isArray(data?.providers) ? data.providers : []
  const pinned = typeof config.provider === 'string' && config.provider !== ''
    && typeof config.model === 'string' && config.model !== ''

  const provider = pinned ? config.provider : (data?.defaultRoute?.provider ?? providers[0]?.id ?? '')
  const catalog = providers.find(entry => entry.id === provider)
  const model = pinned ? config.model : (catalog?.models?.[0]?.id ?? data?.defaultRoute?.model ?? '')
  const inCatalog = Boolean(catalog?.models?.some(entry => entry.id === model))

  const limits = {
    maxInputBytes: config.maxInputBytes ?? defaults.maxInputBytes,
    maxOutputTokens: config.maxOutputTokens ?? defaults.maxOutputTokens,
    timeoutMs: config.timeoutMs ?? defaults.timeoutMs,
  }

  return {
    editable: data?.editable !== false,
    defaults,
    maxTimeoutMs: typeof data?.maxTimeoutMs === 'number' && data.maxTimeoutMs > 0 ? data.maxTimeoutMs : 300000,
    providers,
    baseline: {
      routeMode: pinned ? 'custom' : 'session',
      provider: pinned ? config.provider : '',
      model: pinned ? config.model : '',
      ...limits,
    },
    draft: {
      routeMode: pinned ? 'custom' : 'session',
      provider,
      model,
      useCustomModel: pinned ? !inCatalog : (!catalog || !Array.isArray(catalog.models) || catalog.models.length === 0),
      maxInputBytes: String(limits.maxInputBytes),
      maxOutputTokens: String(limits.maxOutputTokens),
      timeoutMs: String(limits.timeoutMs),
    },
    openAdvanced: limits.maxInputBytes !== defaults.maxInputBytes
      || limits.maxOutputTokens !== defaults.maxOutputTokens
      || limits.timeoutMs !== defaults.timeoutMs,
  }
}

/** Request body for a save, or null when the draft is not a valid config. */
function buildPayload(draft) {
  const maxInputBytes = parsePositiveIntInput(draft.maxInputBytes)
  const maxOutputTokens = parsePositiveIntInput(draft.maxOutputTokens)
  const timeoutMs = parsePositiveIntInput(draft.timeoutMs)
  if (maxInputBytes === null || maxOutputTokens === null || timeoutMs === null) return null
  const pinned = draft.routeMode === 'custom'
  return {
    maxInputBytes,
    maxOutputTokens,
    timeoutMs,
    provider: pinned ? draft.provider.trim() : null,
    model: pinned ? draft.model.trim() : null,
  }
}

/**
 * Build the card component with the Host fetch helpers bound in.
 * @param {any} React
 * @param {{ fetchConfig: (signal: AbortSignal) => Promise<any>, saveConfig: (payload: any) => Promise<any> }} deps
 */
function createConfigCard(React, deps) {
  const h = React.createElement
  const { fetchConfig, saveConfig } = deps
  const CUSTOM = CUSTOM_MODEL
  let instanceSeq = 0
  return function ConfigCard(props) {
    if (props?.view === 'summary') return null
    const translate = makeTranslator(props?.t)
    const idPrefixRef = React.useRef(null)
    if (idPrefixRef.current === null) {
      instanceSeq += 1
      idPrefixRef.current = `dsh-cue-cfg-${instanceSeq}`
    }
    const idPrefix = idPrefixRef.current
    const customModelInputRef = React.useRef(null)
    const pendingCustomFocusRef = React.useRef(false)

    const [loadState, setLoadState] = React.useState('loading')
    const [loadError, setLoadError] = React.useState('')
    const [reloadSeq, setReloadSeq] = React.useState(0)
    const [editable, setEditable] = React.useState(true)
    const [defaults, setDefaults] = React.useState({ maxInputBytes: 12000, maxOutputTokens: 4096, timeoutMs: 30000 })
    const [maxTimeoutMs, setMaxTimeoutMs] = React.useState(300000)
    const [providers, setProviders] = React.useState([])
    const [baseline, setBaseline] = React.useState(null)
    const [draft, setDraft] = React.useState({
      routeMode: 'session',
      provider: '',
      model: '',
      useCustomModel: false,
      maxInputBytes: '12000',
      maxOutputTokens: '4096',
      timeoutMs: '30000',
    })
    const [advancedOpen, setAdvancedOpen] = React.useState(false)
    const [saving, setSaving] = React.useState(false)
    const [feedback, setFeedback] = React.useState(null)

    React.useEffect(() => {
      const ac = new AbortController()
      setLoadState('loading')
      setLoadError('')

      fetchConfig(ac.signal)
        .then((data) => {
          if (ac.signal.aborted || !data || typeof data !== 'object') return
          const next = resolveInitialState(data)
          setEditable(next.editable)
          setDefaults(next.defaults)
          setMaxTimeoutMs(next.maxTimeoutMs)
          setProviders(next.providers)
          setBaseline(next.baseline)
          setDraft(next.draft)
          if (next.openAdvanced) setAdvancedOpen(true)
          setLoadState('ready')
        })
        .catch((err) => {
          if (ac.signal.aborted) return
          if (err?.code === 'ROUTE_NOT_READY') {
            setLoadError(translate('cfg.routeNotReady'))
          } else {
            setLoadError(err instanceof Error && err.message ? err.message : translate('cfg.loadError'))
          }
          setLoadState('error')
        })

      return () => { ac.abort() }
    }, [reloadSeq])

    React.useEffect(() => {
      if (pendingCustomFocusRef.current) {
        pendingCustomFocusRef.current = false
        customModelInputRef.current?.focus?.()
      }
    }, [draft.useCustomModel])

    if (loadState === 'loading') {
      return h(
        'div',
        { className: 'dsh-cue-cfg-root', 'data-cue-config-card': 'loading' },
        h('h4', { className: 'dsh-cue-cfg-title' }, translate('cfg.title')),
        h('div', { className: 'dsh-cue-cfg-card' }, h('p', { className: 'dsh-cue-cfg-hint' }, translate('cfg.loading'))),
      )
    }

    if (loadState === 'error') {
      return h(
        'div',
        { className: 'dsh-cue-cfg-root', 'data-cue-config-card': 'error' },
        h('h4', { className: 'dsh-cue-cfg-title' }, translate('cfg.title')),
        h(
          'div',
          { className: 'dsh-cue-cfg-card' },
          h('p', { className: 'dsh-cue-cfg-error', role: 'alert' }, loadError || translate('cfg.loadError')),
          h(
            'div',
            { className: 'dsh-cue-cfg-buttons' },
            h(
              'button',
              {
                type: 'button',
                className: 'dsh-cue-cfg-btn',
                'data-cue-cfg-retry': '',
                onClick: () => { setReloadSeq(n => n + 1) },
              },
              translate('cfg.retry'),
            ),
          ),
        ),
      )
    }

    const parsedInputBytes = parsePositiveIntInput(draft.maxInputBytes)
    const parsedOutputTokens = parsePositiveIntInput(draft.maxOutputTokens)
    const parsedTimeoutMs = parsePositiveIntInput(draft.timeoutMs)
    const limitsValid = parsedInputBytes !== null
      && parsedOutputTokens !== null
      && parsedTimeoutMs !== null
      && parsedTimeoutMs <= maxTimeoutMs

    const trimmedProvider = draft.provider.trim()
    const trimmedModel = draft.model.trim()
    const routeValid = draft.routeMode === 'session' || (trimmedProvider.length > 0 && trimmedModel.length > 0)
    const formValid = limitsValid && routeValid

    const isDirty = baseline !== null && (
      baseline.routeMode !== draft.routeMode
      || (draft.routeMode === 'custom' && (baseline.provider !== trimmedProvider || baseline.model !== trimmedModel))
      || baseline.maxInputBytes !== parsedInputBytes
      || baseline.maxOutputTokens !== parsedOutputTokens
      || baseline.timeoutMs !== parsedTimeoutMs
    )

    const isAtDefaults = draft.routeMode === 'session'
      && parsedInputBytes === defaults.maxInputBytes
      && parsedOutputTokens === defaults.maxOutputTokens
      && parsedTimeoutMs === defaults.timeoutMs

    const currentProv = providers.find(p => p.id === draft.provider) ?? null
    const hasCatalogModels = Boolean(currentProv && Array.isArray(currentProv.models) && currentProv.models.length > 0)
    const providerOptions = [...providers]
    if (draft.provider !== '' && !providerOptions.some(p => p.id === draft.provider)) {
      providerOptions.unshift({ id: draft.provider, name: draft.provider, models: [] })
    }

    const updateDraft = (patch) => {
      setFeedback(null)
      setDraft(prev => ({ ...prev, ...patch }))
    }

    const onSelectRouteMode = (mode) => {
      if (mode === 'custom') {
        const fallbackProvId = draft.provider || providers[0]?.id || ''
        const prov = providers.find(p => p.id === fallbackProvId)
        const fallbackModel = draft.model || prov?.models?.[0]?.id || ''
        const inCat = Boolean(prov?.models?.some(m => m.id === fallbackModel))
        updateDraft({
          routeMode: 'custom',
          provider: fallbackProvId,
          model: fallbackModel,
          useCustomModel: !prov || prov.models.length === 0 || !inCat,
        })
      } else {
        updateDraft({ routeMode: 'session' })
      }
    }

    const onProviderChange = (nextProvId) => {
      const prov = providers.find(p => p.id === nextProvId)
      const firstModel = prov?.models?.[0]?.id ?? ''
      updateDraft({
        provider: nextProvId,
        model: firstModel,
        useCustomModel: !prov || !Array.isArray(prov.models) || prov.models.length === 0,
      })
    }

    const onModelSelectChange = (val) => {
      if (val === CUSTOM) {
        const wasCatalogModel = Boolean(currentProv?.models?.some(m => m.id === draft.model))
        pendingCustomFocusRef.current = true
        updateDraft({
          useCustomModel: true,
          ...(wasCatalogModel ? { model: '' } : {}),
        })
      } else {
        updateDraft({ useCustomModel: false, model: val })
      }
    }

    const onResetDefaults = () => {
      updateDraft({
        routeMode: 'session',
        maxInputBytes: String(defaults.maxInputBytes),
        maxOutputTokens: String(defaults.maxOutputTokens),
        timeoutMs: String(defaults.timeoutMs),
      })
    }

    const onSave = () => {
      if (!editable || saving || !formValid || !isDirty) return
      setSaving(true)
      setFeedback(null)
      const payload = buildPayload(draft)
      if (payload === null) {
        setSaving(false)
        return
      }
      saveConfig(payload)
        .then((res) => {
          const saved = res?.config ?? payload
          const savedCustom = typeof saved.provider === 'string' && saved.provider !== ''
            && typeof saved.model === 'string' && saved.model !== ''
          setBaseline({
            routeMode: savedCustom ? 'custom' : 'session',
            provider: savedCustom ? saved.provider : '',
            model: savedCustom ? saved.model : '',
            maxInputBytes: saved.maxInputBytes,
            maxOutputTokens: saved.maxOutputTokens,
            timeoutMs: saved.timeoutMs,
          })
          setFeedback({ kind: 'saved', text: translate('cfg.saved') })
        })
        .catch((err) => {
          setFeedback({
            kind: 'error',
            text: err instanceof Error && err.message ? err.message : translate('cfg.loadError'),
          })
        })
        .finally(() => {
          setSaving(false)
        })
    }

    const validationMessage = !routeValid
      ? translate('cfg.invalidRoute')
      : (!limitsValid ? translate('cfg.invalidLimits') : null)

    const controlsDisabled = !editable || saving

    return h(
      'div',
      { className: 'dsh-cue-cfg-root', 'data-cue-config-card': 'ready' },
      h('h4', { className: 'dsh-cue-cfg-title' }, translate('cfg.title')),
      h(
        'div',
        { className: 'dsh-cue-cfg-card' },
        !editable
          ? h('p', { className: 'dsh-cue-cfg-hint', role: 'status' }, translate('cfg.readOnly'))
          : null,
        h(
          'fieldset',
          { className: 'dsh-cue-cfg-group', disabled: controlsDisabled },
          h('legend', { className: 'dsh-cue-cfg-legend' }, translate('cfg.routeLabel')),
          h(
            'label',
            { className: 'dsh-cue-cfg-radio' },
            h('input', {
              type: 'radio',
              name: 'dsh-cue-route-mode',
              'data-cue-cfg-mode': 'session',
              checked: draft.routeMode === 'session',
              onChange: () => onSelectRouteMode('session'),
            }),
            h(
              'span',
              { className: 'dsh-cue-cfg-radio-copy' },
              h('span', null, translate('cfg.routeSession')),
              h('span', { className: 'dsh-cue-cfg-hint' }, translate('cfg.routeSessionHint')),
            ),
          ),
          h(
            'label',
            { className: 'dsh-cue-cfg-radio' },
            h('input', {
              type: 'radio',
              name: 'dsh-cue-route-mode',
              'data-cue-cfg-mode': 'custom',
              checked: draft.routeMode === 'custom',
              onChange: () => onSelectRouteMode('custom'),
            }),
            h(
              'span',
              { className: 'dsh-cue-cfg-radio-copy' },
              h('span', null, translate('cfg.routeCustom')),
              h('span', { className: 'dsh-cue-cfg-hint' }, translate('cfg.routeCustomHint')),
            ),
          ),
        ),
        draft.routeMode === 'custom'
          ? h(
              'div',
              { className: 'dsh-cue-cfg-grid', 'data-cue-cfg-route-fields': '' },
              h(
                'div',
                { className: 'dsh-cue-cfg-field' },
                h('label', { htmlFor: `${idPrefix}-provider` }, translate('cfg.provider')),
                providerOptions.length > 0
                  ? h(
                      'select',
                      {
                        id: `${idPrefix}-provider`,
                        className: 'dsh-cue-cfg-control',
                        'data-cue-cfg-provider-select': '',
                        disabled: controlsDisabled,
                        value: draft.provider,
                        onChange: ev => onProviderChange(ev.target.value),
                      },
                      ...providerOptions.map(p =>
                        h('option', { key: p.id, value: p.id }, p.name && p.name !== p.id ? `${p.name} (${p.id})` : p.id),
                      ),
                    )
                  : h('input', {
                      id: `${idPrefix}-provider`,
                      type: 'text',
                      className: 'dsh-cue-cfg-control',
                      'data-cue-cfg-provider-input': '',
                      disabled: controlsDisabled,
                      value: draft.provider,
                      placeholder: translate('cfg.providerPlaceholder'),
                      onChange: ev => updateDraft({ provider: ev.target.value }),
                    }),
              ),
              h(
                'div',
                { className: 'dsh-cue-cfg-field' },
                h('label', { htmlFor: `${idPrefix}-model` }, translate('cfg.model')),
                hasCatalogModels
                  ? h(
                      'select',
                      {
                        id: `${idPrefix}-model`,
                        className: 'dsh-cue-cfg-control',
                        'data-cue-cfg-model-select': '',
                        disabled: controlsDisabled,
                        value: draft.useCustomModel ? CUSTOM : draft.model,
                        onChange: ev => onModelSelectChange(ev.target.value),
                      },
                      ...currentProv.models.map(m =>
                        h('option', { key: m.id, value: m.id }, m.name && m.name !== m.id ? `${m.name} (${m.id})` : m.id),
                      ),
                      h('option', { key: CUSTOM, value: CUSTOM }, translate('cfg.modelCustomOption')),
                    )
                  : null,
                !hasCatalogModels || draft.useCustomModel
                  ? h('input', {
                      id: hasCatalogModels ? `${idPrefix}-model-custom` : `${idPrefix}-model`,
                      ref: customModelInputRef,
                      type: 'text',
                      className: 'dsh-cue-cfg-control',
                      'data-cue-cfg-model-input': '',
                      'aria-label': translate('cfg.modelPlaceholder'),
                      disabled: controlsDisabled,
                      value: draft.model,
                      placeholder: translate('cfg.modelPlaceholder'),
                      onChange: ev => updateDraft({ model: ev.target.value }),
                    })
                  : null,
              ),
            )
          : null,
        h(
          'button',
          {
            type: 'button',
            className: 'dsh-cue-cfg-adv-toggle',
            'data-cue-cfg-adv-toggle': '',
            'aria-expanded': advancedOpen,
            onClick: () => { setAdvancedOpen(open => !open) },
          },
          `${advancedOpen ? '▾' : '▸'} ${translate('cfg.advancedToggle')} (${draft.timeoutMs} ms · ${draft.maxInputBytes} B · ${draft.maxOutputTokens} tok)`,
        ),
        advancedOpen
          ? h(
              'div',
              { className: 'dsh-cue-cfg-grid', 'data-cue-cfg-adv-fields': '' },
              h(
                'div',
                { className: 'dsh-cue-cfg-field' },
                h('label', { htmlFor: `${idPrefix}-timeout` }, translate('cfg.timeoutMs')),
                h('input', {
                  id: `${idPrefix}-timeout`,
                  type: 'number',
                  min: 1,
                  max: maxTimeoutMs,
                  step: 1000,
                  className: 'dsh-cue-cfg-control',
                  'data-cue-cfg-timeout': '',
                  disabled: controlsDisabled,
                  value: draft.timeoutMs,
                  onChange: ev => updateDraft({ timeoutMs: ev.target.value }),
                }),
              ),
              h(
                'div',
                { className: 'dsh-cue-cfg-field' },
                h('label', { htmlFor: `${idPrefix}-input-bytes` }, translate('cfg.maxInputBytes')),
                h('input', {
                  id: `${idPrefix}-input-bytes`,
                  type: 'number',
                  min: 1,
                  step: 500,
                  className: 'dsh-cue-cfg-control',
                  'data-cue-cfg-input-bytes': '',
                  disabled: controlsDisabled,
                  value: draft.maxInputBytes,
                  onChange: ev => updateDraft({ maxInputBytes: ev.target.value }),
                }),
              ),
              h(
                'div',
                { className: 'dsh-cue-cfg-field' },
                h('label', { htmlFor: `${idPrefix}-output-tokens` }, translate('cfg.maxOutputTokens')),
                h('input', {
                  id: `${idPrefix}-output-tokens`,
                  type: 'number',
                  min: 1,
                  step: 256,
                  className: 'dsh-cue-cfg-control',
                  'data-cue-cfg-output-tokens': '',
                  disabled: controlsDisabled,
                  value: draft.maxOutputTokens,
                  onChange: ev => updateDraft({ maxOutputTokens: ev.target.value }),
                }),
              ),
            )
          : null,
        h(
          'div',
          { className: 'dsh-cue-cfg-actions' },
          validationMessage !== null
            ? h('p', { className: 'dsh-cue-cfg-error', role: 'alert' }, validationMessage)
            : feedback !== null
              ? h(
                  'p',
                  {
                    className: feedback.kind === 'error' ? 'dsh-cue-cfg-error' : 'dsh-cue-cfg-status',
                    role: feedback.kind === 'error' ? 'alert' : 'status',
                  },
                  feedback.text,
                )
              : h('span', null),
          h(
            'div',
            { className: 'dsh-cue-cfg-buttons' },
            h(
              'button',
              {
                type: 'button',
                className: 'dsh-cue-cfg-btn',
                'data-cue-cfg-reset': '',
                disabled: controlsDisabled || isAtDefaults,
                onClick: onResetDefaults,
              },
              translate('cfg.reset'),
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'dsh-cue-cfg-btn dsh-cue-cfg-btn-primary',
                'data-cue-cfg-save': '',
                disabled: controlsDisabled || !formValid || !isDirty,
                onClick: onSave,
              },
              saving ? translate('cfg.saving') : translate('cfg.save'),
            ),
          ),
        ),
      ),
    )
  }
}

/**
 * Browser entry for Next Cue.
 *
 * Wires the suggestion machine to the composer overlay and the Plugins-page
 * configuration card. All DOM knowledge lives in ./composer-dom.js, all card
 * rendering in ./config-card.js; this file only connects services.
 */



const NOOP_SUBSCRIBE = () => () => {}
const ALWAYS_FALSE = () => false
const ALWAYS_NULL = () => null

/** Turn a popup store into a [subscribe, getSnapshot] pair for useSyncExternalStore. */
function popupStore(store) {
  if (!store || typeof store.subscribe !== 'function' || typeof store.getSnapshot !== 'function') {
    return [NOOP_SUBSCRIBE, ALWAYS_FALSE]
  }
  return [fn => store.subscribe(fn), () => Boolean(store.getSnapshot()?.open)]
}

/** POST the suggestion request; transport failures resolve to null. */
function createSuggestionClient(fetchFn) {
  return function requestSuggestion(sessionId, expectedTurn, signal, options) {
    const body = { sessionId }
    if (typeof expectedTurn === 'number') body.expectedTurn = expectedTurn
    if (options?.requireLiveCompletion === true) body.requireLiveCompletion = true

    return fetchFn(SUGGEST_ENDPOINT, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    }).then(res => (res && res.ok ? res.json() : null))
  }
}

/** GET the current config; a 404 means the route is not mounted yet. */
function createConfigLoader(fetchFn) {
  return function loadConfig(signal) {
    return fetchFn(CONFIG_ENDPOINT, { method: 'GET', credentials: 'same-origin', signal })
      .then(async res => {
        if (!res || !res.ok) {
          if (res?.status === 404) {
            const error = new Error('HTTP 404')
            error.code = 'ROUTE_NOT_READY'
            throw error
          }
          let message = ''
          try {
            const body = await res?.json?.()
            if (typeof body?.message === 'string') message = body.message
          } catch {
            // Non-JSON error bodies fall back to the status line.
          }
          throw new Error(message || 'HTTP ' + (res?.status ?? 'error'))
        }
        return res.json()
      })
  }
}

/** POST a full config object; rejections carry the Host message when present. */
function createConfigSaver(fetchFn) {
  return function saveConfig(payload) {
    return fetchFn(CONFIG_ENDPOINT, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    }).then(async res => {
      if (!res || !res.ok) {
        const detail = await res?.json?.().catch(() => null)
        const message = typeof detail?.message === 'string' && detail.message !== ''
          ? detail.message
          : 'HTTP ' + (res?.status ?? 'error')
        throw new Error(message)
      }
      return res.json()
    })
  }
}

/**
 * Build the Cordis client plugin definition.
 * @param {any} React
 * @param {{ fetchImpl?: typeof fetch }} [options]
 */
function createClientPlugin(React, options = {}) {
  const h = React.createElement
  const fetchFn = options.fetchImpl ?? ((...args) => globalThis.fetch(...args))
  const requestSuggestion = createSuggestionClient(fetchFn)
  const loadConfig = createConfigLoader(fetchFn)
  const saveConfig = createConfigSaver(fetchFn)

  return {
    name: 'next-cue',
    inject: ['slots', 'locale', 'sessions', 'jobs', 'layout', 'inputTriggers', 'commandUi'],

    apply(ctx) {
      const machine = createClientSuggestionMachine({ fetchSuggestion: requestSuggestion })
      const ConfigCard = createConfigCard(React, { fetchConfig: loadConfig, saveConfig })

      ctx.effect(() => () => machine.dispose(), 'next-cue: machine')

      // Sidebar observation arms background-completed sessions before they are opened.
      ctx.effect(() => {
        const list = (ctx.get?.('sessions') ?? ctx.sessions)?.list
        if (!list || typeof list.subscribe !== 'function' || typeof list.getSnapshot !== 'function') {
          return () => {}
        }
        const scan = () => {
          const byId = list.getSnapshot()?.byId
          if (!byId || typeof byId !== 'object') return
          for (const [id, row] of Object.entries(byId)) {
            if (row?.running === true) machine.noteSessionRunning(id)
          }
        }
        scan()
        return list.subscribe(scan)
      }, 'next-cue: background session observer')

      ctx.effect(() => ctx.locale.register(LOCALE_NS, LOCALES), 'next-cue: dictionaries')

      ctx.effect(() => {
        if (typeof document === 'undefined' || !document.head) return () => {}
        const style = document.createElement('style')
        style.setAttribute('data-dsh-plugin', PLUGIN_ID)
        style.textContent = SUGGESTION_CSS
        document.head.appendChild(style)
        return () => style.remove()
      }, 'next-cue: styles')

      /** Ghost preview anchored to the composer. */
      function ComposerOverlay(props) {
        const { sessionId, useSession, useInput, inputActions, useProjection, usePanelInfo, useAccess, t } = props

        const anchorRef = React.useRef(null)
        const actionsRef = React.useRef(inputActions)
        actionsRef.current = inputActions

        const [, forceRender] = React.useReducer(count => count + 1, 0)
        const [topOffset, setTopOffset] = React.useState(8)

        React.useEffect(() => machine.subscribe(() => forceRender()), [])

        // Optional popup stores scoped to this session.
        const popups = React.useMemo(() => {
          const sessions = ctx.get?.('sessions') ?? ctx.sessions
          const scope = sessionId && sessions?.scope ? sessions.scope(sessionId) : undefined
          if (!scope) return { trigger: undefined, command: undefined }
          let trigger
          let command
          try {
            trigger = (ctx.get?.('inputTriggers') ?? ctx.inputTriggers)?.sessionOf?.(scope)?.menu
          } catch {
            // The retained scope may be retiring; the DOM gate still covers open menus.
          }
          try {
            // 0.4 narrows CommandPopup's public face to dismiss(); state remains the
            // picker controller's live store where available, and DOM gates cover the rest.
            command = (ctx.get?.('commandUi') ?? ctx.commandUi)?.popupFor?.(scope)?.state
          } catch {
            // popupFor throws once the retained Session scope is gone.
          }
          return {
            trigger,
            command,
          }
        }, [sessionId])

        const [watchTrigger, readTrigger] = popupStore(popups.trigger)
        const triggerOpen = React.useSyncExternalStore(watchTrigger, readTrigger, ALWAYS_FALSE)
        const [watchCommand, readCommand] = popupStore(popups.command)
        const commandOpen = React.useSyncExternalStore(watchCommand, readCommand, ALWAYS_FALSE)

        const layoutPanel = (ctx.get?.('layout') ?? ctx.layout)?.panelInfo
        const panelFromHook = typeof usePanelInfo === 'function'
          ? usePanelInfo(info => info?.activePanelId ?? null)
          : undefined
        const panelFromStore = React.useSyncExternalStore(
          layoutPanel?.subscribe ? fn => layoutPanel.subscribe(fn) : NOOP_SUBSCRIBE,
          layoutPanel?.getSnapshot ? () => layoutPanel.getSnapshot()?.activePanelId ?? null : ALWAYS_NULL,
          ALWAYS_NULL,
        )
        const activePanelId = panelFromHook !== undefined ? panelFromHook : panelFromStore

        const promptAllowed = typeof useAccess === 'function' ? useAccess('session/prompt') !== false : true

        const running = (typeof useSession === 'function' ? useSession(s => s?.running) : false) ?? false
        const promptError = (typeof useSession === 'function' ? useSession(s => s?.promptError) : null) ?? null
        const pendingCount = (typeof useSession === 'function' ? useSession(s => s?.pendingSubmissions?.length ?? 0) : 0) ?? 0
        const subagent = (typeof useSession === 'function' ? useSession(s => s?.subagent) : null) ?? null
        const removed = (typeof useSession === 'function' ? useSession(s => s?.removed) : false) ?? false

        const retryable = (typeof useProjection === 'function' ? useProjection('conversationContinuation') : null) ?? null
        const outline = typeof useProjection === 'function' ? useProjection('turnOutline') : undefined
        const turnHint = Array.isArray(outline) && outline.length > 0 ? outline[outline.length - 1]?.turn : undefined

        const input = typeof useInput === 'function' ? useInput(s => s) : undefined
        const draft = input?.draft ?? ''
        const draftRev = input?.draftRev ?? 0
        const hasAttachments = (input?.attachmentIds?.length ?? 0) > 0
        const hasStructured = (input?.occurrences?.length ?? 0) > 0 || (input?.quotes?.length ?? 0) > 0
        const phase = input?.phase ?? 'plain'
        const queueLen = input?.queue?.length ?? 0

        const plan = typeof useProjection === 'function' ? useProjection('plan') : undefined
        const planActive = Boolean(
          plan && typeof plan === 'object' ? (plan.pending ? !plan.active : plan.active) : plan === true,
        )
        const goal = typeof useProjection === 'function' ? useProjection('goal') : undefined
        const goalActive = Boolean(goal?.goal?.phase === 'active')

        const catalog = typeof useProjection === 'function' ? useProjection('subagentCatalog') : undefined
        const sessionsList = (ctx.get?.('sessions') ?? ctx.sessions)?.list
        const hasCatalogEntries = Array.isArray(catalog) && catalog.length > 0
        const watchSessions = React.useMemo(
          () => (sessionsList?.subscribe && hasCatalogEntries ? fn => sessionsList.subscribe(fn) : NOOP_SUBSCRIBE),
          [sessionsList, hasCatalogEntries],
        )
        const subagentRunning = React.useSyncExternalStore(
          watchSessions,
          () => {
            if (!hasCatalogEntries) return false
            if (catalog.some(entry => entry?.activity === 'running')) return true
            const byId = sessionsList?.getSnapshot?.()?.byId
            if (!byId || typeof byId !== 'object') return false
            return catalog.some(entry => entry?.id && byId[entry.id]?.running === true)
          },
          ALWAYS_FALSE,
        )

        const jobsService = ctx.get?.('jobs') ?? ctx.jobs
        const jobsState = jobsService?.state
        // 0.4 streams a session's job roster only while a consumer watches it.
        // Keep our own reference so background-job gating works with the panel closed.
        React.useEffect(() => {
          if (!sessionId || typeof jobsService?.watchRows !== 'function') return undefined
          const release = jobsService.watchRows(sessionId)
          return typeof release === 'function' ? release : undefined
        }, [jobsService, sessionId])
        const watchJobs = React.useMemo(
          () => (jobsState?.subscribe && sessionId ? fn => jobsState.subscribe(fn) : NOOP_SUBSCRIBE),
          [jobsState, sessionId],
        )
        const jobRunning = React.useSyncExternalStore(
          watchJobs,
          () => {
            if (!sessionId) return false
            const rows = jobsState?.getSnapshot?.()?.rows?.[sessionId]
            return Array.isArray(rows) && rows.some(row => row && (row.status === 'running' || row.status === 'stopping'))
          },
          ALWAYS_FALSE,
        )

        const buildEnv = anchorNode => {
          const gates = readComposerGates(anchorNode)
          return {
            sessionId: typeof sessionId === 'string' ? sessionId : '',
            foreground: activePanelId === null && !removed && subagent === null
              && input !== undefined && inputActions !== undefined,
            promptAllowed,
            editorEditable: gates.editable,
            composerTakenOver: gates.takenOver,
            planActive,
            goalActive,
            backgroundWorkRunning: subagentRunning || jobRunning,
            running,
            hasError: promptError !== null || retryable !== null,
            submissionPending: pendingCount > 0 || queueLen > 0,
            draft,
            draftRev,
            hasAttachments,
            hasInlineDecorators: hasStructured || gates.decorated,
            phase,
            popupOpen: triggerOpen || commandOpen || gates.popupOpen,
            composing: gates.composing,
            turnHint,
          }
        }

        const env = buildEnv(anchorRef.current)
        const buildRef = React.useRef(buildEnv)
        buildRef.current = buildEnv

        const acceptDraft = text => {
          const actions = actionsRef.current
          if (typeof actions?.setDraft !== 'function') return
          actions.setDraft(text)
          actions.persistDraft?.()
        }

        const focusComposer = () => {
          const editor = editorIn(composerCard(anchorRef.current))
          if (!editor || !editorAcceptsInput(editor)) return
          const card = composerCard(anchorRef.current)
          const active = card?.ownerDocument?.activeElement
            ?? (typeof document !== 'undefined' ? document.activeElement : null)
          if (active !== editor) {
            try {
              editor.focus({ preventScroll: true })
            } catch {
              editor.focus()
            }
          }
        }

        React.useEffect(() => {
          machine.sync(buildRef.current(anchorRef.current))
        })

        React.useLayoutEffect(() => {
          const card = composerCard(anchorRef.current)
          const scrollBox = card?.querySelector?.('[data-input-scroll]')
          if (!scrollBox) return undefined
          const measure = () => {
            if (typeof scrollBox.offsetTop === 'number') setTopOffset(scrollBox.offsetTop)
          }
          measure()
          if (typeof ResizeObserver !== 'function') return undefined
          const observer = new ResizeObserver(measure)
          observer.observe(card)
          return () => observer.disconnect()
        }, [sessionId])

        // DOM-only gates (blocked editor, inline chips, takeover) bypass React state.
        React.useEffect(() => {
          if (typeof MutationObserver !== 'function') return undefined
          const anchor = anchorRef.current
          const card = composerCard(anchor)
          if (!card) return undefined

          let lastSignature = gateSignature(anchor)
          const observer = new MutationObserver(() => {
            const next = gateSignature(anchor)
            if (next === lastSignature) return
            lastSignature = next
            forceRender()
          })

          const watch = composerMutationOptions(card)
          observer.observe(card, watch.main)
          if (watch.takeover) observer.observe(watch.takeover.target, watch.takeover.options)
          return () => observer.disconnect()
        }, [sessionId])

        React.useEffect(() => {
          const card = composerCard(anchorRef.current)
          if (!card) return undefined

          const onKeyDown = event => {
            if (event.key !== 'Tab' && event.key !== 'ArrowRight') return
            const liveEnv = buildRef.current(anchorRef.current)
            if (liveEnv.popupOpen || typeof actionsRef.current?.setDraft !== 'function') return
            const editor = editorIn(card)
            const active = card.ownerDocument?.activeElement
              ?? (typeof document !== 'undefined' ? document.activeElement : null)
            machine.handleKeyDown(event, {
              isEditorFocused: isFocusInside(editor, active),
              liveEnv,
              acceptDraft,
            })
          }

          card.addEventListener('keydown', onKeyDown, false)
          return () => card.removeEventListener('keydown', onKeyDown, false)
        }, [sessionId])

        const onBadgeMouseDown = event => {
          // Keep editor focus on press without cancelling the follow-up click on touch.
          event?.preventDefault?.()
          event?.stopPropagation?.()
        }

        const onBadgeClick = event => {
          event?.preventDefault?.()
          event?.stopPropagation?.()
          const liveEnv = buildRef.current(anchorRef.current)
          if (liveEnv.popupOpen) return
          machine.acceptSuggestion({ liveEnv, acceptDraft, focusEditor: focusComposer })
        }

        const text = machine.getVisibleSuggestion(env)
        const translate = makeTranslator(t)
        const acceptLabel = translate('accept.label')

        return h(
          'div',
          { ref: anchorRef, 'data-cue-anchor': '', style: { position: 'static', width: 0, height: 0 } },
          text === null
            ? null
            : h(
                'div',
                {
                  className: 'dsh-cue-ghost',
                  'data-next-cue-active': '',
                  style: { top: String(topOffset) + 'px' },
                  'aria-label': translate('preview.aria', { text }),
                },
                h('span', { className: 'dsh-cue-text' }, text),
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'dsh-cue-kbd',
                    'data-cue-accept': '',
                    tabIndex: -1,
                    'aria-label': acceptLabel,
                    title: acceptLabel,
                    onMouseDown: onBadgeMouseDown,
                    onClick: onBadgeClick,
                  },
                  translate('tab.hint'),
                ),
              ),
        )
      }

      ctx.effect(
        () => ctx.slots.inject('plugins.bundle.config', () =>
          ctx.slots.register(
            { name: 'plugins.bundle.config', key: PLUGIN_ID, locale: LOCALE_NS },
            ConfigCard,
          )),
        'next-cue: bundle config registration',
      )

      ctx.effect(
        () => ctx.slots.inject('conversation.input.overlay', () =>
          ctx.slots.register(
            { name: 'conversation.input.overlay', id: 'next-cue', order: 20, locale: LOCALE_NS },
            ComposerOverlay,
          )),
        'next-cue: slot registration',
      )
    },
  }
}

    return createClientPlugin(React);
  },
});
