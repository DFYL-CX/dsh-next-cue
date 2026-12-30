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
export function composerCard(anchorEl) {
  return anchorEl?.closest?.(CARD) ?? null
}

/** The editable element inside a card. */
export function editorIn(card) {
  return firstMatch(card, EDITOR)
}

/** Whether an element currently accepts typing. */
export function editorAcceptsInput(editor) {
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
export function readComposerGates(anchorEl) {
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
export function gateSignature(anchorEl) {
  const gates = readComposerGates(anchorEl)
  return [gates.popupOpen, gates.composing, gates.editable, gates.decorated, gates.takenOver]
    .map(flag => (flag ? 1 : 0))
    .join(':')
}

/** Options for observing gate-relevant mutations inside a composer card. */
export function composerMutationOptions(card) {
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
export function isFocusInside(editor, active) {
  if (!editor || !active) return false
  if (active === editor) return true
  return typeof editor.contains === 'function' && editor.contains(active)
}

/** Move focus to the editor without scrolling the transcript. */
export function focusEditor(editor) {
  if (!editor || typeof editor.focus !== 'function') return
  try {
    editor.focus({ preventScroll: true })
  } catch {
    editor.focus()
  }
}
