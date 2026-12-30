# Design

This document describes how idmu works end to end: how the userscript starts, how it finds a conversation, how the UI and workflows cooperate, how Instagram's DOM is matched, and how the project is tested. It is the companion to the [developer manual](./developer.md), the [workflow design](../src/workflow/README.md), the [Instagram layer notes](../src/instagram/README.md), and the [translator manual](./translator.md).

## 1. Goal and constraints

idmu is a client-side userscript for `instagram.com`. It unsends the messages the current user sent in one conversation, from newest to oldest, by operating Instagram's own message menu and confirmation dialog.

Design constraints:

- **No backend and no network calls.** The userscript reads and clicks the page it runs on. Messages and account data do not leave the browser through idmu.
- **The DOM is the only integration point.** Instagram ships frequent markup and label changes, so selectors and label lists are isolated in a small set of modules.
- **Vanilla JavaScript, one bundle.** No framework, no polyfills, no preprocessors. Rollup bundles `src/` into one IIFE userscript through `src/runtime/userscript/main.js`.
- **Safe failure.** An unknown label or missing element must stop the current action, never click a different control. Stopping a run aborts pending work.
- **Simple unit tests and real-browser checks.** AVA tests cover logic and fake DOM behavior; snapshot and live-pair runners cover the browser; a synthetic preview renders the UI without an account.

## 2. End-to-end flow

```
instagram.com/direct/t/<id> loads
  -> userscript starts (data/meta.json: run-at document-end, include instagram.com)
  -> startFeatures() starts UnsendFeature
  -> PageNavigation watches DOM mutations + popstate/hashchange
     -> discoverThread() finds MessagesWrapper inside [data-pagelet=IGDMessagesList]
     -> emit "enter" -> UnsendFeature.onEnterThread()
        -> create OSD (menu, status, overlay, debug panel, changelog)
        -> render OSD + show tour on first visit
     user clicks "Unsend all DMs"
        -> UnsendWorkflow.run()
           -> LoadMessages: scroll to top page by page until history is loaded
           -> loop: MessagesWrapper.findNextMessage() -> newest unsent message
              -> MessageUnsend: hover -> actions button -> "Unsend" menu -> confirm
              -> MessageValidateUnsend: wait until the message is gone from the DOM
              -> success: count "unsent"; failure: count "failures" and back off
           -> emit "end" with { outcome, unsent, failures }
        -> OSD shows final summary and re-enables the button
     navigate away -> PageNavigation emits "leave"
        -> stop running workflow, close tour, remove OSD
```

## 3. Runtime and navigation

`src/runtime/userscript/main.js` calls `startFeatures(window)`. `features.js` holds the feature list; today it contains only `UnsendFeature`.

`PageNavigation` (`src/runtime/userscript/page-navigation.js`):

- observes `document.body` child mutations and listens for `popstate` and `hashchange`;
- calls `discoverThread(window)`:
  - returns `null` when the path does not start with `/direct/t/`;
  - throws when the page is a conversation but `[data-pagelet=IGDMessagesList]` or its scrollable child is missing (logged through the debug log, no UI is shown);
  - returns a `Thread` wrapping a `MessagesWrapper` for the scrollable container;
- treats a conversation's identity as the messages container root **plus the current pathname**, so a reused container after an in-app thread switch emits `leave` then `enter`;
- emits `enter(thread)`, `leave(thread)` and `error(error)`.

`UnsendFeature` (`src/runtime/userscript/features/unsend/unsend-feature.js`) owns the OSD, tour, debug log and running workflow for the visible thread. On `enter` it removes any previous OSD, creates a new OSD, installs `window.__idmuTest`, and shows the tour if `localStorage` does not contain `idmu_tour_seen_v1` or its legacy key. On `leave` it stops the workflow, closes the tour without marking it seen, and removes the OSD.

While a workflow runs, a capture-phase `keydown`/`keyup` listener cancels page keyboard interaction and focuses the blocking overlay. Other page clicks are covered by the overlay.

## 4. Layers and dependency rules

A layer only imports from lower layers. Full table: [`src/README.md`](../src/README.md).

| Layer | Responsibility |
|-------|----------------|
| `event/` | Minimal `Observable` emitter shared by workflows, navigation and UI. |
| `dom/` | Element waits and click-then-wait helpers with timeout and abort support. |
| `workflow/` | `Workflow`, `WorkflowMetrics`, timing/backoff helpers, `WorkflowElement`, `pipe`. |
| `i18n/` | Locale catalogs, locale resolution, `t()` with plurals and placeholders. |
| `changelog/` | Parses `CHANGELOG.md` at build time for the "What's new" panel. |
| `instagram/` | Instagram DOM objects and selectors: `Thread`, `MessagesWrapper`, `Message`, labels, overlays, hover/mutations. |
| `unsend-workflow/` | Concrete workflows built on `workflow/` and `instagram/`: `LoadMessages`, `MessageUnsend`, `MessageValidateUnsend`, `UnsendWorkflow`. |
| `runtime/` | Userscript startup, page navigation, features, OSD, tour, debug helpers, test API. |

## 5. UI: OSD, tour and debug panel

The OSD (`src/runtime/userscript/features/unsend/osd.js`) is one fixed panel at the top right (`#idmu-root`), plus a full-page blocking overlay (`#idmu-overlay`). It contains:

- a brand header;
- the main action button (`#idmu-action-button`): "Unsend all DMs" while idle, "Stop processing" while running;
- a status line (`#idmu-status`, `aria-live="polite"`) and progress counters (`#idmu-progress`);
- toolbar buttons: **Tour**, **What's new**, **Debug**;
- footer links: GitHub repository and GitHub Sponsors.

Panels opened from the toolbar (what's new, debug) are positioned under the menu on resize. Styling is one injected stylesheet (`ui-styles.js`) plus CSS variables from `theme.js`. Theme detection checks Instagram's background variables/classes and `prefers-color-scheme`; both light and dark tokens are supported. The root carries `data-idmu-state` (`loading`, `unsending`, `backoff`, `done`, `aborted`, `error`) so the state dot and CSS reflect workflow state.

The interactive tour (`tour.js`) has five steps: welcome, the unsend button, status/progress, toolbar, finish. It uses a spotlight element around the target, keyboard navigation (`ArrowLeft`/`ArrowRight`/`Escape`), clickable step dots, focus trapping, and remembers completion in `localStorage`. It can be replayed from **Tour**.

Per-message removal badges are DOM decorations created by `UnsendWorkflow`: active (blue), done (green) and failed (red) with a removal-order number. They are removed when a run clears stale markers or is aborted mid-message.

Version tracking (`version.js`): the build injects `VERSION` from `package.json`. On startup `UnsendFeature` compares it with `localStorage["idmu_version_seen_v1"]`, stores the current version, and passes an `updateInfo` object to the OSD when the version changed. The OSD then shows a one-time notice with the new version, a **What's new** button that opens the changelog panel, and a dismiss button. First install stores the version without showing a notice.

## 6. Workflow engine

`Workflow` (`src/workflow/workflow.js`) is the base for every unit of work:

- owns an `AbortController`; `abort()` stops the workflow and all children sharing that controller;
- emits `status` strings and `metrics` `{ type: "counter" | "state", ... }` events;
- `setStatus(text)` updates the OSD; `metrics.count(name, amount)` and `metrics.setState(name)` emit metrics;
- `withBackoff(task, { retries, baseMs, maxMs, onFailure })` retries with exponential backoff, aborts immediately, and counts `retry` and `backoffMs`;
- `wait(ms)` sleeps but rejects when aborted;
- `runChild(child)` attaches and runs a child workflow; `attachChild(child)` forwards status, mirrors counters, mirrors state and re-emits metrics to the parent;
- `pipe(abortController, steps, initial)` passes the result of each step to the next and checks abort between steps.

`WorkflowElement` (`src/workflow/workflow-element.js`) gives DOM objects `waitForElement` and `clickElementAndWaitFor`, both with a default 3 s timeout and abort support.

Errors:

- `WorkflowAbortedError`: user stopped the run or a parent aborted; never retried.
- `FailedWorkflowError`: a message UI step failed; carries the cause.
- `LateFailureWorkflowError`: the confirm click completed but Instagram kept the message in the DOM (usually a rate limit).

## 7. Unsend workflow

`UnsendWorkflow` (`src/unsend-workflow/unsend-workflow.js`) options (`DEFAULT_OPTIONS`):

| Option | Default | Meaning |
|--------|---------|---------|
| `maxConsecutiveFailures` | 5 | Stop the run after this many failures in a row. |
| `minDelayMs` / `maxDelayMs` | 1000 / 2000 | Random pause between successful unsends. |
| `failureBackoffMs` | 3000 | First backoff after a failed unsend. |
| `rateLimitBackoffMs` | 5000 | First backoff when the message stayed in the DOM. |
| `backoffMaxMs` | 60000 | Maximum backoff delay. |
| `rescanAttempts` | 3 | Full reload/rescan passes when no message is found at all. |
| `rescanDelayMs` | 2000 | Pause before a rescan pass. |

Run sequence:

1. Clear stale ignore markers and badges, dismiss stale Instagram overlays.
2. `LoadMessages` calls `MessagesWrapper.loadMore()` repeatedly, with 2 retries and 2 s base backoff, until the top of the history is reached. State is `loading`, status updates as pages load, and `pageLoaded` is counted per loaded page.
3. If no message was unsent at all, rescan up to `rescanAttempts` times (the page may not be hydrated yet).
4. `unsendAll()`:
   - stop if `maxConsecutiveFailures` is reached;
   - ask `MessagesWrapper.findNextMessage()` for the next own message; none means done;
   - wait for pacing after the previous successful unsend;
   - mark the message with the active badge and state `unsending`;
   - run `MessageUnsend` (four UI steps) and `MessageValidateUnsend` (poll every 250 ms for up to 5 s until the message disappears);
   - on success: switch the badge to done, remember the time, reset consecutive failures, count `unsent`, keep the scan position;
   - on failure: switch the badge to failed, count `failures`, clear the ignore marker, choose the base delay (rate limit vs normal failure), set state `backoff`, update status, wait with exponential backoff;
   - on abort: clear the active badge and ignore marker, then stop.
5. Set state to `done`, `aborted` or `error`, emit a localized summary status, emit `end` with `{ outcome, unsent, failures }`, and return the result.

The `UnsendFeature` maps workflow events to the OSD: start shows the overlay and the red stop button; `status` updates the status line; counter metrics update the progress line; state metrics set `data-idmu-state`; end hides the overlay and logs `Workflow ended`. Stopping while a message is mid-unsend leaves that message as it is and may undercount the final total.

## 8. Instagram DOM model and matching

`src/instagram/` mirrors Instagram's direct-message DOM. It does not start workflows itself.

- **Thread**: `isThreadPath` checks `/direct/t/`. `findMessagesWrapper` finds `[data-pagelet=IGDMessagesList]` and its first vertically scrollable descendant.
- **MessagesWrapper**: supports both normal and `flex-direction: column-reverse` scrollers. `loadMore()` scrolls to the oldest edge, polls up to 1.5 s at the top for a loader or content growth, waits for a visible `[role=progressbar]` loader to disappear, and returns `true` when the oldest page is reached. `findNextMessage()` checks visible messages first, then scans the scroller in steps, retrying up to 3 passes and keeping `lastScrollTop` between unsends so a long thread is not rescanned from the newest message every time.
- **Message units**: Instagram groups consecutive messages from one sender in one wrapper. `getMessageUnits()` splits those wrappers into individual message children so unsending one does not hide the others. Direct rows stay single units.
- **Own messages**: `isSentByCurrentUser()` uses strong aria-label and text signals (`your message`, `you sent`, localized variants) before layout signals (`flex-end`, `end`, `flow-end`, `margin-left: auto`). Layout signals are checked before the "message from" label because own rows can also say "message de <me>" in French.
- **Message steps** (`message.js`): each step takes the previous result and the abort controller and can be composed with `pipe`:
  1. `showActionsMenuButton`: dismisses stale overlays, scrolls the message into view, dispatches pointer/mouse hover events up to 3 times, then waits up to 3 s for the action button;
  2. `openActionsMenu`: snapshots visible overlays before clicking, clicks the action button, and waits for a **new** menu item whose text matches an exact localized unsend label;
  3. `openConfirmUnsendModal`: snapshots overlays, clicks the unsend item, and finds a fresh dialog and its confirm button, preferring an unsend label and avoiding cancel/close labels;
  4. `confirmUnsend`: clicks the confirm button and waits up to 15 s for the dialog to disconnect or the message to disappear.
- **Message existence**: `Message.exists()` requires a connected row with a `role=none` or `role=presentation` content child; Instagram can leave an empty row wrapper connected after unsending.
- **Overlays**: `overlays.js` closes stale dialogs/menus with Escape first, then a cancel/close-looking button, never an arbitrary first button. IDMU's own UI is excluded with `:not(.idmu-ui)`.

Selector and label sources are intentionally isolated:

- `src/instagram/messages.js`: `UNSEND_TEXT_VARIANTS`, `MORE_OPTIONS_LABELS`, `LABEL_PATTERNS`, `CANCEL_TEXT_VARIANTS` and `isCancelText`;
- `src/instagram/message.js`: `findActionButton`, `findUnsendMenuItem`, `findConfirmUnsendButton`;
- `src/instagram/messages-wrapper.js`: `isSentByCurrentUser`, `getMessagesInnerContainer`, `findVisibleLoader`.

Known DOM limitation: Instagram's web client can refuse to unsend very old messages (often before 2022). When the message stays visible, idmu treats it as a failed unsend and backs off.

## 9. Internationalization and Instagram labels

- **Catalogs**: `src/i18n/locales/en.js` is the source of truth; `fr.js` is the second catalog. `src/i18n/locales/index.js` is the generated registry imported by `i18n.js` and `messages.js`. Missing keys fall back to English, so partial catalogs are safe.
- **Locale detection**: `i18n.js` tries `document.documentElement.lang`, then `navigator.languages`, then `navigator.language`; each tag tries regional forms before its base form (`fr-CA` → `fr`). `t()` fills `{placeholders}` and selects CLDR plural categories with `Intl.PluralRules`.
- **Instagram labels**: the matcher combines baked-in fallback lists with every catalog's `instagram.unsend`, `instagram.cancel` and `instagram.moreOptions` values. Unsend matching is exact (normalized, case-insensitive, tolerant of duplicated accessible text), so an unknown label fails safely. More-options matching uses aria-label patterns plus a broader fallback, and cancel matching avoids destructive confirmations. Labels marked `(unverified)` still need checking on live accounts; see [TODO.md](../TODO.md).
- **CrowdTranslate**: flat JSON files live in `translations/` (`en.json` source, `fr.json` existing catalog). `npm run i18n:export` converts JS catalogs to flat JSON (plural keys become `<key>.<category>`); `npm run i18n:import` rebuilds `locales/<code>.js` and `locales/index.js`. The public project is at <https://www.crowdtranslate.net/contribute/cmyad9mb40003hglg8a79gjwl/>. Contributions are reviewed, imported, tested and built like any other code change.

## 10. Debugging and observability

- `DebugLog` (`src/runtime/userscript/debug.js`) keeps the last 200 entries and also writes to the console with `[idmu:<level>]`.
- The OSD **Debug** panel shows live entries and offers snapshot, copy report and clear buttons.
- `window.__idmuDebug` exposes console helpers: `snapshotThread`, `snapshotVisibleRows`, `explainRow`, `explainScan`, `probeSelectors`, `probeUnsendMenu`, `highlightActionButtons`, `formatText`, `getEntries`, `clear` and `help`.
- `window.__idmuFeature` points to the active `UnsendFeature`.
- `window.__idmuTest` exposes `start`, `stop`, `toggle`, `isRunning`, `getState`, `waitForEnd`, `getDebugReport`, `snapshot`, `openTour` and `isTourOpen` for automated browser checks.
- The copied debug report includes URL, user agent, a thread snapshot (selectors, row summaries, labels, sizes) and the log. It can contain message text and DOM details: review it before posting it in a public issue.

## 11. Testing and preview generation

| Layer | Where | What it proves |
|-------|-------|----------------|
| Unit tests | `src/**/*.test.js` with AVA and jsdom/fake DOM | Workflow composition, retries, abort, metrics, i18n, label matching, messages wrapper scanning, OSD/tour/debug behavior. |
| Snapshot replay | `test/e2e/run-snapshot.mjs` + `scenario-unsend.js` | Real Chromium loads a saved Instagram DOM, injects the built userscript, checks the OSD and runs a deterministic mocked unsend. |
| Live pair | `test/e2e/live-pair.mjs` | Two logged-in browser profiles run the real workflow on Instagram and verify on the receiver that tagged messages disappeared. |
| UI preview | `test/e2e/preview-ui.mjs` | Real userscript UI on a synthetic DM page without network or account: tour, menu and a scripted unsend using the real workflow and fake Instagram menu/dialog. |

Preview commands:

```sh
npm run build
npm run preview:ui -- --out-dir test/e2e/artifacts/preview --theme dark
npm run preview:gif
```

`preview:ui` saves `idmu-tour.png`, `idmu-menu.png` (and `idmu-unsent.png` with `--gif`). Adding `--gif <path>` records a frame sequence and encodes it with `ffmpeg` (palettegen/paletteuse). `npm run preview:gif` rebuilds the userscript and writes `preview.gif` at the repository root; it needs Chromium and ffmpeg on `PATH` (`CHROME_BIN` and `FFMPEG_BIN` override them). The generated GIF is synthetic and deterministic; it does not connect to Instagram or expose an account.

CI (`.github/workflows/test.yml`) runs lint and unit tests. Build, snapshot, live-pair and preview checks are local/manual commands; snapshot and preview need Chromium, and live testing also needs test accounts and a dedicated thread (see [`test/e2e/README.md`](../test/e2e/README.md)).

## 12. Safety, privacy and limits

- The script changes real messages. The first click starts the destructive workflow; stopping aborts pending steps and removes the in-progress badge, but a message already confirmed on Instagram cannot be restored.
- There is no dry run, message cap, allowlist or cross-tab lock in this version. Use a dedicated thread when testing.
- Validation is DOM-based: a message that stays visible after confirmation is treated as a failure, which usually means a rate limit or an old message Instagram refuses to unsend.
- Layout-based own-message detection is a heuristic. The debug snapshot and `explainRow` explain which signal matched.
- An unknown unsend label only skips/fails a message; the matcher never clicks a different menu item.
- Backoff and random pacing reduce rate-limit pressure but do not guarantee acceptance.
- Messages, snapshots and logs stay in the browser; debug reports and live-test artifacts can contain personal data and must not be committed.

## 13. Where to change things

| Change | Files |
|--------|-------|
| Startup, features, navigation | `src/runtime/userscript/main.js`, `features.js`, `page-navigation.js`, `features/unsend/unsend-feature.js` |
| OSD, theme, tour, panels | `src/runtime/userscript/features/unsend/*` |
| Workflow engine | `src/workflow/*` |
| Unsend flow, pacing, retries | `src/unsend-workflow/*` |
| Instagram selectors, labels, overlays | `src/instagram/*` |
| Languages and CrowdTranslate | `src/i18n/*`, `translations/*`, `scripts/i18n-crowdtranslate.mjs` |
| Debug tools and reports | `src/runtime/userscript/debug.js` |
| Tests and preview | `src/**/*.test.js`, `test/fake-ui.js`, `test/e2e/*` |
| User and contributor docs | `README.md`, `documentation/*`, `test/e2e/README.md` |

## 14. Verification commands

```sh
npm test
npm run lint:ecmascript
npm run build
npm run preview:gif
```

Run the commands on a machine with Node, Chromium and ffmpeg for the preview; keep live Instagram testing on throwaway accounts and a dedicated thread.
