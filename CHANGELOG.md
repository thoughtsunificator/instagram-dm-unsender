## 0.7.3 — 2026-11-25

- Improve the on-screen UI: compact menu layout, debug panel, and debug report copy
- Add light/dark theme-aware styling for menu, panels, and buttons
- Add first-install onboarding modal explaining how unsending works
- Show removal-order badges on messages while unsending and lighten the blocking overlay
- Add DOM debugging tools: `window.__idmuDebug` helpers (snapshot, probe selectors, highlight action buttons, probe unsend menu) and live debug log; expose `window.__idmuFeature` for debugging
- Add snapshot-based real-browser e2e workflow and unsend scenario (`test/e2e/`)
- Add e2e failure artifacts (screenshot/DOM/debug log/state), page console capture, `__idmuTest` API, `explainRow/explainScan` debug helpers, and duplicate OSD guard
- Improve e2e snapshot capture: auto-detect IG DM tab, auto-name from date, clearer errors when no IG tab is available
- Harden unsend flow: safer stale overlay dismissal, better confirm-button selection, case-insensitive action button fallback, scrollIntoView before hover, longer unsend validation delay, and stronger sent-by-current-user heuristics
- Document DOM debugging workflow in README and user manual

# Changelog

Shown in the "What's new" panel of the userscript.

## Unreleased — 2026-11-25
- Prepare CrowdTranslate translation workflow: flat JSON export/import, catalog labels for Instagram menu matching and updated translator manual
- Link the public CrowdTranslate project in README and translator manual
- Document the end-to-end design in `documentation/design.md` and automate `preview.gif` generation from the synthetic UI preview
- Record the last seen userscript version locally and show a one-time update notice with a What's new button after an update
- Add GitHub and GitHub Sponsors links to the IDMU menu, userscript metadata and README
- Scope the unsend menu and confirmation dialog lookup to overlays opened for the current message, and ignore stale menus or dialogs
- Detect a conversation switch even when Instagram reuses the messages container under a new URL
- Wait up to 1.5 s at the top of a conversation for older messages to start loading instead of ending the scan after 500 ms
- Add an interactive first-run tour with spotlight steps, Next/Back, clickable step dots, Skip, keyboard arrows/Escape and a Tour button to replay it
- Add `npm run preview:ui` to render menu and tour screenshots on a synthetic DM page (supports `--theme dark|light`)
- Refresh the in-page UI: one injected stylesheet with shared light/dark theme tokens, a new menu header, icon toolbar buttons, state dot, progress styling, accessible labels and focus rings, and live panel positioning below the menu
- Keep IDMU dialogs/panels out of Instagram's stale-dialog cleanup and confirmation selectors (`[role=dialog]` ignores IDMU UI) so the menu cannot interfere with unsending
- The interface follows the page language and falls back to English; the "Unsend" menu label is recognised in more languages
- The status line shows live progress: unsent and failed counts during a run
- "What's new" button lists the changes of each version
- Resume the message scan from the last scroll position instead of scrolling back to the newest messages after each unsend
- Removal-order badges are translated like the rest of the interface
- Stopping a run removes the in-progress badge instead of marking the message as failed
- Child workflow status and metrics now show in the UI: loading pages, page counts, retries and workflow state (`loading`, `unsending`, `backoff`, then `done`/`aborted`/`error`). Debug state includes the retry count and workflow state
- Add a live two-account e2e runner (`npm run test:e2e:live`) with two persistent browser profiles, optional automatic login, sender/receiver checks and failure artifacts for both sides
- Fix live unsend failures: detect own messages by `flow-end` layout and localized `message de` labels, handle duplicated menu labels, avoid picking the actions menu as the confirmation dialog, and accept short threads where content fits the viewport
- Handle grouped consecutive messages and reused row wrappers without hiding remaining messages, and treat an emptied connected row wrapper (including our own badge) as unsent
- Poll for Instagram to remove the message after confirmation instead of one fixed 1.5 s delay, and allow up to 15 s for newly sent messages to confirm
