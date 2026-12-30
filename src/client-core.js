/**
 * Browser-side core for Next Cue: locale copy, the ghost stylesheet, composer
 * predicates, and the per-session suggestion machine.
 */

export const PLUGIN_ID = 'dsh-next-cue'
export const LOCALE_NS = 'next-cue'
export const SUGGEST_ENDPOINT = '/api/next-cue/suggest'
export const CONFIG_ENDPOINT = '/api/next-cue/config'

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
export const LOCALES = Object.fromEntries(
  Object.entries(PREVIEW_COPY).map(([language, preview]) => [
    language,
    { ...(SETTINGS_COPY[language] ?? SETTINGS_COPY.en), ...preview },
  ]),
)

export const SUGGESTION_CSS = `/*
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
export function makeTranslator(t) {
  if (typeof t === 'function') return t
  return (key, vars) => {
    const template = LOCALES.en[key] ?? key
    return vars?.text ? template.replace('{text}', vars.text) : template
  }
}

/** Parse a positive integer from a text input, or null when invalid. */
export function parsePositiveIntInput(raw) {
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
export function isSessionDraftClean(env) {
  if (blankEnv(env)) return false
  return !DRAFT_BLOCKERS.some(blocks => blocks(env))
}

/** Whether the composer is foreground, editable and not covered by a takeover. */
export function isComposerInteractive(env) {
  return !COMPOSER_BLOCKERS.some(blocks => blocks(env))
}

/** Whether a snapshot may show a suggestion right now. */
export function isSnapshotCleanForSuggestion(env) {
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
export function createClientSuggestionMachine(deps) {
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
