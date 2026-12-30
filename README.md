# Next Cue · dsh-next-cue

[![npm version](https://img.shields.io/npm/v/dsh-next-cue.svg)](https://www.npmjs.com/package/dsh-next-cue)
[![npm downloads](https://img.shields.io/npm/dm/dsh-next-cue.svg)](https://www.npmjs.com/package/dsh-next-cue)
[![Test](https://github.com/DFYL-CX/dsh-next-cue/actions/workflows/ci.yml/badge.svg)](https://github.com/DFYL-CX/dsh-next-cue/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

English | [简体中文](README.zh.md)

**It drafts your next instruction — it never sends it.** Next Cue is a DeepSeek Harness plugin: when a turn finishes, an empty composer previews one context-aware follow-up as gray text. Press **Tab** to accept it as an editable draft; Enter always belongs to the composer.

<p align="center">
  <img src="docs/preview.png" width="640" alt="Gray suggestion in an empty composer, accepted into an editable draft with Tab">
</p>

## Beyond plain autocomplete

Ordinary completions only read the conversation and drift into pleasant nothings. Next Cue **reads engineering state first**:

| What you just did | What it suggests |
|---|---|
| A plan still has open items | Surface the remaining count, continue the in-progress item |
| Edited code, nothing verified yet | Run the relevant regression tests |
| Tests pass, changes uncommitted | List this task's files first, wait for your confirmation |
| Committed, not pushed | Review outgoing commits and the target branch before pushing |

Suggestions come from real evidence — this turn's todo snapshot, edit and test receipts, and read-only Git status — never from the model's imagination. **It only suggests; it never commits, switches branches, or pushes for you.**

## Features

- **Evidence-driven**: todos, tool receipts, and Git status drive the suggestion; failed checks prompt a fix-and-rerun, edits after tests prompt re-verification, mismatched working directories are never misattributed.
- **Plan continuation**: an option you explicitly chose (or one the current reply explicitly recommends) is expanded into a concrete instruction with its test requirements; unchosen options are never implemented.
- **Pre-commit confirmation**: before committing it suggests listing this task's changed files, excluding unrelated ones, and only uses a target branch you named.
- **No missed hints**: drafts, quotes, attachments, IME, or completion menus only hide the preview; clearing the composer restores the same suggestion without another request. Host blockers defer and backfill once cleared.
- **Tab to accept, two-step send**: the gray preview is fully isolated from the editor value; Tab (or Right Arrow, or the badge) only fills the draft with the caret at the end — sending stays entirely yours.
- **Frugal with the model**: rule hits make zero model calls; only thin evidence triggers one bounded background request carrying a recent-conversation summary — never full history or raw tool logs, and nothing is written to the session log.
- **Session isolation**: suggestions cache per session and never leak across switches; turns that finish in the background backfill on return.
- **Configurable**: follow the active model or pin a lightweight one, with adjustable limits, in a visual card; 8 interface languages.

## Installation

### Option 1: dsh plugin CLI (recommended)

```sh
# Install and enable (desktop users: replace web with your profile name)
dsh plugin --profile web add dsh-next-cue
dsh plugin --profile web enable dsh-next-cue

# Disable / remove at any time
dsh plugin --profile web disable dsh-next-cue
dsh plugin --profile web remove dsh-next-cue
```

### Option 2: Plugins page

1. Open **Plugins** in the sidebar and click **Add plugin**.
2. Enter `dsh-next-cue` (published on npm) and install.
3. Toggle **Next Cue** anytime — disabling unmounts the UI and stops every background request without touching your typing.

### Option 3: from source

```sh
npm run build && npm test && npm pack
```

Add the generated `dsh-next-cue-0.2.2.tgz` by absolute path. Disable any other composer-suggestion plugin first to avoid overlapping previews.

## Keyboard & interaction

| State | Action | Result |
| --- | --- | --- |
| Preview visible + composer focused | `Tab` / `→` | Fills an editable draft, caret at end, **never sends** |
| Preview visible (mouse/touch) | Click the `Tab` badge | Fills the draft and focuses the composer |
| Preview visible + focus elsewhere | `Tab` | Native focus traversal, not intercepted |
| `/` or `@` menu open, or `Shift+Tab` | `Tab` | Preview hides; the key goes to the completion menu |
| Typing / quotes / attachments / IME | Any edit | Preview hides; the same suggestion returns when empty, no new request |
| Any time | `Enter` | Always the composer's — the plugin never touches Enter |

## Configuration

Configure in **Plugins → Next Cue → Settings** (follow the active model or pin a lightweight one, with advanced limits), or via `next-cue` in the profile's `cordis.patch.yml`:

```yaml
- insert:
    - id: next-cue
      name: 'dsh-next-cue'
      config:
        maxInputBytes: 12000
        maxOutputTokens: 4096
        timeoutMs: 30000
        # Optional pinned route (defaults to the active session model)
        # provider: deepseek
        # model: deepseek-chat
```

| Field | Default | Meaning |
| --- | --- | --- |
| `maxInputBytes` | `12000` | Max UTF-8 bytes of the recent-turn summary sent to the request |
| `maxOutputTokens` | `4096` | Output ceiling per suggestion (covers non-disableable reasoning tokens) |
| `timeoutMs` | `30000` | Per-request timeout in ms (cap 300000) |
| `provider` / `model` | Session model | Configure together to pin the route |

## How it works & privacy

- **Host** (`index.js`, `src/host.js`, `src/context.js`, `src/stage.js`, `src/intent.js`) — two same-origin-authenticated routes; extracts bounded context after verifying the session is idle, answers from rules first, and single-flights at most one tool-free model call per turn; in-flight requests abort on turn advance or session disposal.
- **Client** (`src/client-core.js`, `src/composer-dom.js`, `src/config-card.js`, `src/client-entry.js`) — a multi-session state machine plus the composer overlay; DOM gates are read-only probes, and key arbitration only ever claims Tab / Right Arrow.
- **Privacy** — a suggestion request carries only up to three recent user messages, the final reply summary, and tool-call counts; **never** system prompts, reasoning, raw tool logs, or full history; nothing is written to the session log; disabling stops all requests.

## Development

```sh
npm run build   # regenerate client.js
npm test        # 61 tests: unit / DOM harness / real-HTTP integration
```

Requires Node.js 22.19+ (22.x line) or 24+; supported DSH versions are in `engines.dsh` (0.2.2–0.4.x, including 0.4.0-rc.2). CI builds and tests every push; pushing a `v*` tag publishes to npm and creates a GitHub Release.

## Maintainer & license

Maintained by [DFYL-CX](https://github.com/DFYL-CX).

Next Cue is MIT-licensed and developed independently by DFYL-CX.
