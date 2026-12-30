/** @module osd IDMU's on-screen display: menu, button, status and the overlay blocking the page while unsending */

import { UnsendButton } from "./unsend-button.js"
import { createMenuElement } from "./menu.js"
import { createOverlayElement } from "./overlay.js"
import { createStatusElement } from "./status.js"
import { createChangelogPanel } from "./changelog-panel.js"
import { BUTTON_STYLE, applyButtonStyle } from "./style.js"
import { CHANGELOG } from "../../changelog.js"
import { t } from "../../../../i18n/i18n.js"
import { applyPanelStyle, applyThemeVars, getTheme } from "./theme.js"
import { ensureStyles } from "./ui-styles.js"
import { createIcon } from "./icons.js"

export { OSD, GITHUB_URL, SPONSORS_URL }

const GITHUB_URL = "https://github.com/thoughtsunificator/instagram-dm-unsender"
const SPONSORS_URL = "https://github.com/sponsors/thoughtsunificator"

/**
 * @param {Document} document
 * @param {object}   handlers
 * @param {function} handlers.onToggle - Called when the user clicks the main button
 * @param {function} [handlers.onTour] - Called when the user clicks the Tour button
 * @param {import("../../debug.js").DebugLog} [handlers.debugLog]
 * @param {function(): string} [handlers.getDebugReport]
 * @param {function(): object} [handlers.onSnapshot]
 * @param {{previous: string, current: string}|null} [handlers.updateInfo] - Set after a userscript version change
 */
function OSD(document, { onToggle, onTour = null, debugLog = null, getDebugReport = null, onSnapshot = null, updateInfo = null }) {
	ensureStyles(document)
	this.document = document
	this.debugLog = debugLog
	this.getDebugReport = getDebugReport
	this.onSnapshot = onSnapshot
	this.root = document.createElement("div")
	this.root.id = "idmu-root"
	applyThemeVars(this.root, getTheme(document))
	this.menuElement = createMenuElement(document)
	this.overlayElement = createOverlayElement(document)
	this.statusElement = createStatusElement(document)
	this.statusTextElement = this.statusElement.querySelector(".idmu-status-text")
	this.progressElement = document.createElement("div")
	this.progressElement.id = "idmu-progress"
	this.progressElement.className = "idmu-progress"

	this.button = new UnsendButton(document)
	this.button.on("toggle", onToggle)

	this.changelog = createChangelogPanel(document, CHANGELOG)
	this.whatsNewButton = createToolbarButton(document, "idmu-whats-new", "news", t("ui.whatsNew"), () => {
		this.positionPanels()
		this.changelog.toggle()
	})
	this.tourButton = createToolbarButton(document, "idmu-tour-button", "tour", t("ui.tour"), () => {
		if(onTour) onTour()
	})
	this.debugButton = createToolbarButton(document, "idmu-debug-toggle", "bug", t("ui.debug"), () => {
		this.positionPanels()
		this.toggleDebugPanel()
	})

	this.debugPanel = createDebugPanel(document, {
		onCopy: () => this.copyDebugReport(),
		onSnapshot: () => this.runSnapshot(),
		onClear: () => this.debugLog?.clear(),
	})
	this.toggleDebugPanel()

	const header = document.createElement("div")
	header.className = "idmu-header"
	const logo = document.createElement("span")
	logo.className = "idmu-logo"
	logo.setAttribute("aria-hidden", "true")
	logo.append(createIcon(document, "sparkles"))
	const brand = document.createElement("div")
	brand.className = "idmu-brand"
	const brandTitle = document.createElement("div")
	brandTitle.className = "idmu-brand-title"
	brandTitle.textContent = t("ui.brandTitle")
	const brandSubtitle = document.createElement("div")
	brandSubtitle.className = "idmu-brand-subtitle"
	brandSubtitle.textContent = t("ui.brandSubtitle")
	brand.append(brandTitle, brandSubtitle)
	header.append(logo, brand)

	const actionRow = document.createElement("div")
	actionRow.className = "idmu-action-row"
	actionRow.append(this.button.root)

	const infoElement = document.createElement("div")
	infoElement.id = "idmu-info"
	infoElement.className = "idmu-info"
	infoElement.append(this.statusElement, this.progressElement)

	const toolbar = document.createElement("div")
	toolbar.id = "idmu-toolbar"
	toolbar.className = "idmu-toolbar"
	toolbar.append(this.tourButton, this.whatsNewButton, this.debugButton)

	const links = document.createElement("div")
	links.className = "idmu-links"
	links.append(
		createLinkElement(document, "idmu-github-link", "github", t("ui.github"), GITHUB_URL),
		createLinkElement(document, "idmu-donate-link", "heart", t("ui.donate"), SPONSORS_URL),
	)

	let updateNotice = null
	if(updateInfo?.current) {
		updateNotice = document.createElement("div")
		updateNotice.id = "idmu-update-notice"
		updateNotice.className = "idmu-update-notice"
		updateNotice.setAttribute("role", "status")
		const noticeText = document.createElement("span")
		noticeText.className = "idmu-update-notice-text"
		noticeText.textContent = t("ui.updated", { version: updateInfo.current })
		const reviewButton = document.createElement("button")
		reviewButton.id = "idmu-update-whats-new"
		reviewButton.type = "button"
		reviewButton.textContent = t("ui.whatsNew")
		applyButtonStyle(reviewButton, BUTTON_STYLE.SECONDARY)
		reviewButton.addEventListener("click", () => {
			this.positionPanels()
			if(!this.changelog.isVisible()) this.changelog.toggle()
		})
		const dismissButton = document.createElement("button")
		dismissButton.id = "idmu-update-dismiss"
		dismissButton.type = "button"
		dismissButton.textContent = "×"
		dismissButton.setAttribute("aria-label", t("ui.close"))
		applyButtonStyle(dismissButton, BUTTON_STYLE.SECONDARY)
		dismissButton.addEventListener("click", () => updateNotice.remove())
		updateNotice.append(noticeText, reviewButton, dismissButton)
	}
	this.menuElement.append(...[header, updateNotice, actionRow, infoElement, toolbar, links].filter(Boolean))
	this.root.append(this.menuElement, this.changelog.root, this.debugPanel.root)
	this.setProgress({ unsent: 0, failures: 0 })

	this.onWindowResize = () => this.positionPanels()
	this.debugUnsubscribe = null
	if(this.debugLog) {
		this.debugUnsubscribe = this.debugLog.subscribe(entry => this.appendDebugEntry(entry))
		this.debugLog.entries.forEach(entry => this.appendDebugEntry(entry))
	}
}

OSD.prototype.render = function() {
	this.document.body.append(this.root, this.overlayElement)
	this.document.defaultView?.addEventListener?.("resize", this.onWindowResize)
	this.positionPanels()
}

OSD.prototype.remove = function() {
	this.debugUnsubscribe?.()
	this.document.defaultView?.removeEventListener?.("resize", this.onWindowResize)
	this.root.remove()
	this.overlayElement.remove()
}

OSD.prototype.positionPanels = function() {
	const rect = this.menuElement.getBoundingClientRect?.()
	if(!rect || rect.height === 0) return
	const viewWidth = this.document.defaultView?.innerWidth || rect.right
	const top = `${Math.round(rect.bottom + 12)}px`
	const right = `${Math.round(Math.max(16, viewWidth - rect.right))}px`
	for(const panel of [this.changelog.root, this.debugPanel.root]) {
		panel.style.top = top
		panel.style.right = right
	}
}

OSD.prototype.setStatus = function(text) {
	if(this.statusTextElement) {
		this.statusTextElement.textContent = text
	} else {
		this.statusElement.textContent = text
	}
}

/**
 * Records the current workflow state on the menu root for styling/debugging
 *
 * @param {string|null} state
 */
OSD.prototype.setState = function(state) {
	this.root.dataset.idmuState = state || ""
}

OSD.prototype.setProgress = function({ unsent, failures }) {
	this.progressElement.textContent = t("ui.progress", { unsent, failures })
}

OSD.prototype.setRunning = function(running) {
	this.overlayElement.style.display = running ? "" : "none"
	this.overlayElement.setAttribute("aria-hidden", running ? "false" : "true")
	if(running) this.overlayElement.focus()
	this.button.setRunning(running)
}

OSD.prototype.focusOverlay = function() {
	this.overlayElement.focus()
}

OSD.prototype.toggleDebugPanel = function() {
	const visible = this.debugPanel.root.style.display === "none"
	this.debugPanel.root.style.display = visible ? "" : "none"
	this.debugPanel.root.setAttribute("aria-hidden", visible ? "false" : "true")
}

OSD.prototype.appendDebugEntry = function(entry) {
	if(this.debugPanel.logElement.childElementCount === 0 || this.debugPanel.logElement.textContent === t("ui.debugEmpty")) {
		this.debugPanel.logElement.textContent = ""
	}
	if(entry.message === "Debug log cleared" && this.debugLog?.entries.length === 1) {
		this.debugPanel.logElement.textContent = ""
	}
	const line = this.document.createElement("div")
	line.className = "idmu-debug-line"
	if(entry.level === "error") line.classList.add("idmu-debug-line--error")
	if(entry.level === "warn") line.classList.add("idmu-debug-line--warn")
	const time = (entry.at || "").slice(11, 19)
	const data = entry.data === undefined ? "" : ` ${JSON.stringify(entry.data)}`
	line.textContent = `[${time}] ${entry.level.toUpperCase()} ${entry.message}${data}`
	this.debugPanel.logElement.append(line)
	while(this.debugPanel.logElement.childElementCount > 150) {
		this.debugPanel.logElement.firstChild.remove()
	}
	this.debugPanel.logElement.scrollTop = this.debugPanel.logElement.scrollHeight
}

OSD.prototype.copyDebugReport = async function() {
	const text = this.getDebugReport ? this.getDebugReport() : (this.debugLog?.formatText() || "")
	try {
		await this.document.defaultView.navigator.clipboard.writeText(text)
		this.setStatus(t("ui.debugCopied"))
	} catch(error) {
		console.error(error)
		const ta = this.document.createElement("textarea")
		ta.value = text
		ta.style.position = "fixed"
		ta.style.opacity = "0"
		this.document.body.append(ta)
		ta.select()
		const ok = this.document.execCommand?.("copy")
		ta.remove()
		this.setStatus(ok ? t("ui.debugCopied") : t("ui.debugCopyFailed"))
	}
}

OSD.prototype.runSnapshot = function() {
	if(!this.onSnapshot) return
	const snapshot = this.onSnapshot()
	this.debugLog?.info("DOM snapshot", snapshot)
	if(this.debugPanel.root.style.display === "none") this.toggleDebugPanel()
}

function createToolbarButton(document, id, iconName, label, onClick) {
	const button = document.createElement("button")
	button.id = id
	const icon = createIcon(document, iconName)
	const text = document.createElement("span")
	text.textContent = label
	button.append(icon, text)
	applyButtonStyle(button, BUTTON_STYLE.SECONDARY)
	button.addEventListener("click", onClick)
	return button
}

function createLinkElement(document, id, iconName, label, href) {
	const link = document.createElement("a")
	link.id = id
	link.className = "idmu-link"
	link.href = href
	link.target = "_blank"
	link.rel = "noopener noreferrer"
	const icon = createIcon(document, iconName)
	const text = document.createElement("span")
	text.textContent = label
	link.append(icon, text)
	return link
}

function createDebugPanel(document, { onCopy, onSnapshot, onClear }) {
	const theme = getTheme(document)
	const root = document.createElement("div")
	root.id = "idmu-debug-panel"
	root.className = "idmu-panel idmu-floating-panel"
	root.setAttribute("role", "region")
	root.setAttribute("aria-label", t("ui.debug"))
	applyPanelStyle(root, theme)

	const header = document.createElement("div")
	header.className = "idmu-panel-header"
	const title = document.createElement("strong")
	title.className = "idmu-panel-title"
	title.textContent = t("ui.debug")
	const snapBtn = createDebugButton(document, "scan", t("ui.debugSnapshot"), onSnapshot)
	const copyBtn = createDebugButton(document, "copy", t("ui.copyDebug"), onCopy)
	const clearBtn = createDebugButton(document, "trash", t("ui.debugClear"), onClear)
	header.append(title, snapBtn, copyBtn, clearBtn)

	const logElement = document.createElement("div")
	logElement.id = "idmu-debug-log"
	logElement.className = "idmu-debug-log"
	logElement.textContent = t("ui.debugEmpty")

	root.append(header, logElement)
	return { root, logElement }
}

function createDebugButton(document, iconName, label, onClick) {
	const button = document.createElement("button")
	const icon = createIcon(document, iconName)
	const text = document.createElement("span")
	text.textContent = label
	button.append(icon, text)
	applyButtonStyle(button, BUTTON_STYLE.SECONDARY)
	button.addEventListener("click", onClick)
	return button
}
