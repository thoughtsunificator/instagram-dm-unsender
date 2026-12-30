/** @module ui-styles One injected stylesheet for every IDMU UI element (menu, panels, tour) */

export { ensureStyles, STYLE_ID }

const STYLE_ID = "idmu-styles"

const CSS = `
#idmu-root, #idmu-root *, #idmu-tour, #idmu-tour * { box-sizing: border-box; }
.idmu-ui {
	font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
	font-size: 14px;
	line-height: 1.35;
	color: var(--idmu-panel-text);
	-webkit-font-smoothing: antialiased;
	color-scheme: var(--idmu-scheme);
}
.idmu-icon { width: 16px; height: 16px; flex: 0 0 auto; display: block; }
#idmu-root button:focus-visible, #idmu-tour button:focus-visible {
	outline: 2px solid var(--idmu-focus-ring);
	outline-offset: 2px;
}

/* Menu */
#idmu-menu {
	position: fixed;
	top: 16px;
	right: 16px;
	z-index: 999;
	display: flex;
	flex-direction: column;
	gap: 10px;
	width: min(360px, calc(100vw - 32px));
	padding: 14px;
	border: 1px solid var(--idmu-panel-border);
	border-radius: 18px;
	background: var(--idmu-panel-bg);
	box-shadow: var(--idmu-shadow);
	backdrop-filter: blur(16px) saturate(1.25);
	-webkit-backdrop-filter: blur(16px) saturate(1.25);
}
.idmu-header { display: flex; align-items: center; gap: 10px; min-width: 0; }
.idmu-logo {
	display: grid;
	place-items: center;
	width: 34px;
	height: 34px;
	flex: 0 0 auto;
	border-radius: 11px;
	color: #fff;
	background: linear-gradient(135deg, var(--idmu-accent), var(--idmu-accent-strong));
	box-shadow: 0 6px 16px var(--idmu-accent-soft);
}
.idmu-logo .idmu-icon { width: 19px; height: 19px; }
.idmu-brand { min-width: 0; display: flex; flex-direction: column; gap: 1px; }
.idmu-brand-title { font-size: 14px; font-weight: 700; letter-spacing: 0.02em; }
.idmu-brand-subtitle { font-size: 12px; color: var(--idmu-muted-text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.idmu-action-row { display: flex; }
.idmu-action-row .idmu-btn { width: 100%; padding: 11px 14px; font-size: 14px; }

/* Status and progress */
.idmu-info {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 10px;
	flex-wrap: wrap;
	padding: 9px 11px;
	border: 1px solid var(--idmu-panel-border);
	border-radius: 12px;
	background: var(--idmu-chip-bg);
}
.idmu-status { display: flex; align-items: center; gap: 7px; min-width: 0; flex: 1 1 140px; font-size: 12.5px; line-height: 1.35; }
.idmu-status-text { min-width: 0; overflow-wrap: anywhere; }
.idmu-state-dot {
	width: 8px;
	height: 8px;
	flex: 0 0 auto;
	border-radius: 999px;
	background: var(--idmu-muted-text);
	box-shadow: 0 0 0 3px transparent;
	transition: background 160ms ease, box-shadow 160ms ease;
}
#idmu-root[data-idmu-state="loading"] .idmu-state-dot,
#idmu-root[data-idmu-state="unsending"] .idmu-state-dot {
	background: var(--idmu-accent);
	box-shadow: 0 0 0 3px var(--idmu-accent-soft);
	animation: idmu-pulse 1.6s ease-in-out infinite;
}
#idmu-root[data-idmu-state="backoff"] .idmu-state-dot { background: var(--idmu-warning); box-shadow: 0 0 0 3px var(--idmu-accent-soft); }
#idmu-root[data-idmu-state="done"] .idmu-state-dot { background: var(--idmu-success); }
#idmu-root[data-idmu-state="aborted"] .idmu-state-dot { background: var(--idmu-warning); }
#idmu-root[data-idmu-state="error"] .idmu-state-dot { background: var(--idmu-danger); }
#idmu-progress { flex: 0 0 auto; font-size: 12px; font-variant-numeric: tabular-nums; font-weight: 600; color: var(--idmu-muted-text); white-space: nowrap; }
@keyframes idmu-pulse { 50% { opacity: 0.45; } }

/* Buttons */
.idmu-btn {
	appearance: none;
	display: inline-flex;
	align-items: center;
	justify-content: center;
	gap: 7px;
	padding: 9px 12px;
	border: 1px solid transparent;
	border-radius: 10px;
	font: inherit;
	font-size: 13.5px;
	font-weight: 600;
	line-height: 1.2;
	cursor: pointer;
	user-select: none;
	white-space: nowrap;
	transition: background 150ms ease, filter 150ms ease, transform 120ms ease, box-shadow 150ms ease;
}
.idmu-btn:hover { filter: brightness(1.07); }
.idmu-btn:active { transform: translateY(1px) scale(0.99); }
.idmu-btn--primary {
	background: linear-gradient(135deg, var(--idmu-accent), var(--idmu-accent-strong));
	color: var(--idmu-button-text);
	box-shadow: 0 5px 14px var(--idmu-accent-soft);
}
.idmu-btn--secondary {
	background: var(--idmu-button-secondary-bg);
	color: var(--idmu-button-secondary-text);
	border-color: var(--idmu-panel-border);
}
.idmu-btn--secondary:hover { background: var(--idmu-chip-bg); filter: none; }
.idmu-btn--danger {
	background: var(--idmu-danger-bg);
	color: var(--idmu-button-text);
	box-shadow: 0 5px 14px rgba(237, 73, 86, 0.28);
}
.idmu-update-notice { display: flex; align-items: center; gap: 8px; padding: 8px 10px; border: 1px solid var(--idmu-panel-border); border-radius: 12px; background: var(--idmu-accent-soft); font-size: 12px; }
.idmu-update-notice-text { flex: 1 1 auto; min-width: 0; font-weight: 600; overflow-wrap: anywhere; }
.idmu-update-notice .idmu-btn { flex: 0 0 auto; padding: 5px 8px; font-size: 11.5px; }
.idmu-toolbar { display: flex; gap: 6px; }
.idmu-toolbar .idmu-btn { flex: 1 1 0; min-width: 0; padding: 7px 6px; font-size: 11.5px; gap: 4px; }
.idmu-toolbar .idmu-btn .idmu-icon { width: 14px; height: 14px; }
.idmu-toolbar .idmu-btn span { white-space: nowrap; }
.idmu-links { display: flex; align-items: center; justify-content: center; gap: 16px; padding-top: 8px; border-top: 1px solid var(--idmu-panel-border); }
.idmu-link { display: inline-flex; align-items: center; gap: 5px; font-size: 11.5px; font-weight: 600; color: var(--idmu-muted-text); text-decoration: none; }
.idmu-link:hover { color: var(--idmu-panel-text); text-decoration: underline; text-underline-offset: 2px; }
.idmu-link .idmu-icon { width: 14px; height: 14px; }

/* Floating panels (What's new, Debug) */
.idmu-floating-panel {
	position: fixed;
	top: 196px;
	right: 16px;
	z-index: 999;
	border: 1px solid var(--idmu-panel-border);
	border-radius: 16px;
	background: var(--idmu-panel-bg);
	box-shadow: var(--idmu-shadow);
	backdrop-filter: blur(16px) saturate(1.2);
	-webkit-backdrop-filter: blur(16px) saturate(1.2);
}
#idmu-changelog { width: min(360px, calc(100vw - 32px)); max-height: 60vh; overflow-y: auto; padding: 16px; font-size: 13.5px; line-height: 1.45; }
.idmu-panel-header { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 10px; flex-wrap: wrap; }
.idmu-panel-title { font-size: 14px; font-weight: 700; margin: 0; }
.idmu-panel-header .idmu-btn { padding: 6px 9px; font-size: 12px; border-radius: 8px; }
.idmu-changelog-section { padding-top: 10px; margin-top: 10px; border-top: 1px solid var(--idmu-panel-border); }
.idmu-changelog-section:first-of-type { border-top: 0; margin-top: 0; padding-top: 0; }
.idmu-changelog-heading { font-weight: 700; font-size: 13px; }
.idmu-changelog-list { margin: 6px 0 0; padding-left: 18px; color: var(--idmu-muted-text); }
.idmu-changelog-list li { margin-bottom: 4px; }
.idmu-empty { color: var(--idmu-muted-text); }

#idmu-debug-panel { width: min(560px, calc(100vw - 32px)); max-height: 50vh; display: flex; flex-direction: column; padding: 12px; font-size: 12px; }
#idmu-debug-log {
	overflow: auto;
	max-height: 40vh;
	padding: 8px;
	border-radius: 10px;
	background: var(--idmu-log-bg);
	font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
	font-size: 11px;
	line-height: 1.45;
	color: var(--idmu-panel-text);
}
.idmu-debug-line { padding: 2px 0; border-bottom: 1px solid var(--idmu-panel-border); white-space: pre-wrap; word-break: break-word; }
.idmu-debug-line:last-child { border-bottom: 0; }
.idmu-debug-line--error { color: var(--idmu-danger); }
.idmu-debug-line--warn { color: var(--idmu-warning); }

/* Blocking overlay while unsending */
#idmu-overlay {
	position: fixed;
	inset: 0;
	z-index: 998;
	width: 100vw;
	height: 100vh;
	pointer-events: auto;
	background: var(--idmu-overlay-bg);
	backdrop-filter: blur(1px);
	outline: none;
}

/* Interactive tour */
#idmu-tour { position: fixed; inset: 0; z-index: 10000; pointer-events: none; }
.idmu-tour-backdrop { position: fixed; inset: 0; z-index: 0; pointer-events: auto; background: transparent; transition: background 180ms ease; }
#idmu-tour.idmu-tour--centered .idmu-tour-backdrop { background: var(--idmu-tour-backdrop); backdrop-filter: blur(2px); }
.idmu-tour-spotlight {
	position: fixed;
	z-index: 1;
	display: none;
	pointer-events: none;
	border: 2px solid var(--idmu-accent);
	border-radius: 16px;
	box-shadow: 0 0 0 9999px var(--idmu-tour-backdrop), 0 0 0 4px var(--idmu-accent-soft);
	transition: left 180ms ease, top 180ms ease, width 180ms ease, height 180ms ease;
}
.idmu-tour-card {
	position: fixed;
	z-index: 2;
	width: min(400px, calc(100vw - 32px));
	max-height: calc(100vh - 32px);
	overflow: auto;
	padding: 20px;
	pointer-events: auto;
	border: 1px solid var(--idmu-panel-border);
	border-radius: 18px;
	background: var(--idmu-panel-bg);
	box-shadow: 0 24px 64px rgba(0, 0, 0, 0.45), 0 2px 10px rgba(0, 0, 0, 0.16);
	backdrop-filter: blur(18px) saturate(1.25);
	-webkit-backdrop-filter: blur(18px) saturate(1.25);
	transition: left 180ms ease, top 180ms ease, transform 180ms ease;
}
.idmu-tour-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 16px; }
.idmu-tour-step-label { font-size: 11px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: var(--idmu-muted-text); }
.idmu-tour-skip {
	appearance: none;
	padding: 2px 0;
	border: 0;
	background: transparent;
	color: var(--idmu-muted-text);
	font: inherit;
	font-size: 12px;
	cursor: pointer;
	text-decoration: underline;
	text-underline-offset: 2px;
}
.idmu-tour-skip:hover { color: var(--idmu-panel-text); }
.idmu-tour-head { display: flex; align-items: flex-start; gap: 12px; margin-bottom: 10px; }
.idmu-tour-icon {
	display: grid;
	place-items: center;
	width: 38px;
	height: 38px;
	flex: 0 0 auto;
	border-radius: 12px;
	color: var(--idmu-accent);
	background: var(--idmu-accent-soft);
}
.idmu-tour-icon .idmu-icon { width: 20px; height: 20px; }
.idmu-tour-title { margin: 0; font-size: 19px; line-height: 1.25; font-weight: 700; letter-spacing: -0.01em; }
.idmu-tour-body { margin: 0 0 16px; font-size: 14px; line-height: 1.55; color: var(--idmu-muted-text); }
.idmu-tour-dots { display: flex; align-items: center; gap: 6px; margin-bottom: 16px; }
.idmu-tour-dot {
	appearance: none;
	width: 8px;
	height: 8px;
	padding: 0;
	border: 0;
	border-radius: 999px;
	background: var(--idmu-panel-border);
	cursor: pointer;
	transition: width 160ms ease, background 160ms ease;
}
.idmu-tour-dot:hover { background: var(--idmu-muted-text); }
.idmu-tour-dot[aria-current="step"] { width: 22px; background: var(--idmu-accent); }
.idmu-tour-footer { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.idmu-tour-counter { font-size: 12px; color: var(--idmu-muted-text); font-variant-numeric: tabular-nums; }
.idmu-tour-footer .idmu-btn { padding: 9px 14px; }
.idmu-tour-footer .idmu-btn[disabled] { opacity: 0.45; cursor: default; filter: none; transform: none; }

@media (prefers-reduced-motion: reduce) {
	.idmu-ui *, #idmu-root *, #idmu-tour * { animation: none !important; transition: none !important; }
}
`

/**
 * Creates the IDMU stylesheet once per document
 *
 * @param {Document} document
 */
function ensureStyles(document) {
	if(document.getElementById(STYLE_ID)) return
	const style = document.createElement("style")
	style.id = STYLE_ID
	style.textContent = CSS
	const parent = document.head || document.documentElement
	parent.append(style)
}
