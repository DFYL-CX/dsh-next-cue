/**
 * Configuration card rendered in the Plugins page.
 *
 * The card is a thin view: it loads the Host config once, keeps a local draft,
 * and posts the whole object back. Validity and dirty tracking are pure
 * functions so they can be reasoned about without React.
 */

import { makeTranslator, parsePositiveIntInput } from './client-core.js'

/** Sentinel used by the model <select> for a hand-typed model id. */
const CUSTOM_MODEL = '__custom__'
const FALLBACK_LIMITS = { maxInputBytes: 12000, maxOutputTokens: 4096, timeoutMs: 30000 }

/** Initial draft + baseline for one GET /config response. */
export function resolveInitialState(data) {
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
export function buildPayload(draft) {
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
export function createConfigCard(React, deps) {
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
