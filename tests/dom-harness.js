/**
 * Minimal React + DOM harness for the composer overlay.
 *
 * Supports exactly the hooks the plugin uses, renders synchronously, and lets a
 * test drive re-renders by mutating the props factory and calling render again.
 */

export function createHarness() {
  let instance = null

  function createElement(type, props, ...children) {
    return { type, props: props ?? {}, children: children.flat() }
  }

  const hookAt = index => {
    if (!instance) throw new Error('hooks called outside render')
    if (!instance.hooks[index]) instance.hooks[index] = { value: undefined, deps: undefined }
    return instance.hooks[index]
  }

  const React = {
    createElement,
    useRef(initial) {
      const slot = hookAt(instance.index++)
      if (slot.value === undefined) slot.value = { current: initial }
      return slot.value
    },
    useState(initial) {
      const slot = hookAt(instance.index++)
      if (slot.value === undefined) slot.value = typeof initial === 'function' ? initial() : initial
      const set = next => {
        const value = typeof next === 'function' ? next(slot.value) : next
        if (Object.is(value, slot.value)) return
        slot.value = value
        instance.rerender()
      }
      return [slot.value, set]
    },
    useReducer(reducer, initial) {
      const slot = hookAt(instance.index++)
      if (slot.value === undefined) slot.value = initial
      const dispatch = action => {
        const value = reducer(slot.value, action)
        if (Object.is(value, slot.value)) return
        slot.value = value
        instance.rerender()
      }
      return [slot.value, dispatch]
    },
    useMemo(factory, deps) {
      const slot = hookAt(instance.index++)
      if (!slot.deps || !sameDeps(slot.deps, deps)) {
        slot.value = factory()
        slot.deps = deps
      }
      return slot.value
    },
    useCallback(fn, deps) {
      return React.useMemo(() => fn, deps)
    },
    useEffect(effect, deps) {
      const slot = hookAt(instance.index++)
      if (!slot.deps || !sameDeps(slot.deps, deps)) {
        slot.deps = deps
        instance.pendingEffects.push(() => {
          slot.cleanup?.()
          slot.cleanup = effect()
        })
      }
    },
    useLayoutEffect(effect, deps) {
      const slot = hookAt(instance.index++)
      if (!slot.deps || !sameDeps(slot.deps, deps)) {
        slot.deps = deps
        instance.pendingEffects.unshift(() => {
          slot.cleanup?.()
          slot.cleanup = effect()
        })
      }
    },
    useSyncExternalStore(subscribe, getSnapshot) {
      const slot = hookAt(instance.index++)
      if (slot.value === undefined) {
        slot.value = getSnapshot()
        slot.unsubscribe = subscribe(() => {
          const next = getSnapshot()
          if (Object.is(next, slot.value)) return
          slot.value = next
          instance.rerender()
        })
      }
      return slot.value
    },
  }

  function sameDeps(a, b) {
    if (!b || a.length !== b.length) return false
    return a.every((value, index) => Object.is(value, b[index]))
  }

  function render(Component, props, anchor) {
    if (!instance) {
      instance = {
        hooks: [],
        index: 0,
        pendingEffects: [],
        rerender: () => {},
      }
    }
    let tree = null
    instance.rerender = () => { tree = paint() }
    const attachRefs = node => {
      if (!node || typeof node !== 'object') return
      if (node.props && node.props.ref && typeof node.props.ref === 'object') node.props.ref.current = anchor
      for (const child of node.children ?? []) attachRefs(child)
    }

    const paint = () => {
      instance.index = 0
      const node = Component(props)
      attachRefs(node)
      const effects = instance.pendingEffects
      instance.pendingEffects = []
      for (const run of effects) run()
      return node
    }
    tree = paint()
    return tree
  }

  function unmount() {
    if (!instance) return
    for (const slot of instance.hooks) {
      slot?.cleanup?.()
      slot?.unsubscribe?.()
    }
    instance = null
  }

  return { React, render, unmount }
}

/** Mock composer card with the attributes the overlay probes. */
export function createComposerDom() {
  const listeners = new Map()
  let quote = false
  let popup = false
  let popupKind = 'trigger'
  let takeover = false

  const doc = { activeElement: null }

  const editor = {
    getAttribute: name => (name === 'contenteditable' ? 'true' : null),
    hasAttribute: name => name === 'data-composer-composing' ? false : false,
    setAttribute() {},
    removeAttribute() {},
    isContentEditable: true,
    focus() { doc.activeElement = editor; focusCalls++ },
    contains: node => node === editor,
  }
  let focusCalls = 0

  const card = {
    ownerDocument: doc,
    closest: selector => (selector === '[data-composer-card]' ? card : null),
    querySelector(selector) {
      if (selector === '[data-composer-input]' || selector === '[data-input-scroll] [contenteditable]') return editor
      if (selector === '[data-input-scroll]') return null
      if (selector.includes('[data-composer-quote]')) return quote ? { tagName: 'SPAN' } : null
      if (selector.includes('[data-trigger-menu]') || selector.includes('[data-menu-material]')) {
        if (!popup) return null
        if (popupKind === 'command') return selector.includes('[data-menu-material]') ? { tagName: 'DIV' } : null
        return selector.includes('[data-trigger-menu]') ? { tagName: 'DIV' } : null
      }
      return null
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set())
      listeners.get(type).add(fn)
    },
    removeEventListener(type, fn) { listeners.get(type)?.delete(fn) },
  }

  const anchor = {
    ownerDocument: doc,
    parentElement: null,
    hasAttribute: name => name === 'data-cue-anchor',
    closest: selector => (selector === '[data-composer-card]' ? card : null),
  }

  return {
    anchor,
    card,
    editor,
    doc,
    focusCount: () => focusCalls,
    setQuote(value) { quote = Boolean(value) },
    setPopup(value, kind = 'trigger') { popup = Boolean(value); popupKind = kind },
    setTakeover(value) { takeover = Boolean(value) },
    hasTakeover: () => takeover,
    dispatchKey(type, event) {
      for (const fn of listeners.get(type) ?? []) fn(event)
    },
    listenerCount: type => (listeners.get(type)?.size ?? 0),
  }
}

/** MutationObserver stub: records instances so a test can fire them by hand. */
export function installMutationObserver() {
  const observers = []
  const previous = globalThis.MutationObserver
  class FakeObserver {
    constructor(callback) { this.callback = callback; this.targets = []; observers.push(this) }
    observe(target, options) { this.targets.push({ target, options }) }
    disconnect() {
      const index = observers.indexOf(this)
      if (index >= 0) observers.splice(index, 1)
    }
  }
  globalThis.MutationObserver = FakeObserver
  return {
    observers,
    fire() { for (const observer of [...observers]) observer.callback([]) },
    restore() { globalThis.MutationObserver = previous },
  }
}

/** A keydown event with the flags the plugin inspects. */
export function keyEvent(key, extra = {}) {
  let prevented = false
  let stopped = false
  return {
    key,
    shiftKey: false,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    repeat: false,
    isComposing: false,
    keyCode: 0,
    ...extra,
    get defaultPrevented() { return prevented },
    preventDefault() { prevented = true },
    stopPropagation() { stopped = true },
    get propagationStopped() { return stopped },
  }
}
