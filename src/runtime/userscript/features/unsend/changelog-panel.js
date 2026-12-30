/** @module changelog-panel The "What's new" panel: the changes of each version, from CHANGELOG.md */

import { t } from "../../../../i18n/i18n.js"
import { applyPanelStyle, getTheme } from "./theme.js"
import { BUTTON_STYLE, applyButtonStyle } from "./style.js"
import { ensureStyles } from "./ui-styles.js"

export { createChangelogPanel }

/**
 * @param {Document} document
 * @param {{ version: string, date: string, items: string[] }[]} entries
 * @returns {{ root: HTMLDivElement, isVisible: () => boolean, toggle: () => void, hide: () => void }}
 */
function createChangelogPanel(document, entries) {
	ensureStyles(document)
	const theme = getTheme(document)
	const root = document.createElement("div")
	root.id = "idmu-changelog"
	root.className = "idmu-panel idmu-floating-panel"
	root.setAttribute("role", "region")
	root.setAttribute("aria-label", t("ui.whatsNew"))
	root.style.display = "none"
	applyPanelStyle(root, theme)

	const header = document.createElement("div")
	header.className = "idmu-panel-header"
	const title = document.createElement("strong")
	title.className = "idmu-panel-title"
	title.textContent = t("ui.whatsNew")
	const close = document.createElement("button")
	close.textContent = t("ui.close")
	applyButtonStyle(close, BUTTON_STYLE.SECONDARY)
	close.addEventListener("click", () => hide())
	header.append(title, close)
	root.append(header)

	if(entries.length === 0) {
		const empty = document.createElement("div")
		empty.className = "idmu-empty"
		empty.textContent = t("ui.noChanges")
		root.append(empty)
	}
	for(const entry of entries) {
		const section = document.createElement("section")
		section.className = "idmu-changelog-section"
		const heading = document.createElement("div")
		heading.className = "idmu-changelog-heading"
		heading.textContent = entry.date ? `${entry.version} — ${entry.date}` : entry.version
		const list = document.createElement("ul")
		list.className = "idmu-changelog-list"
		for(const item of entry.items) {
			const li = document.createElement("li")
			li.textContent = item
			list.append(li)
		}
		section.append(heading, list)
		root.append(section)
	}

	function show() {
		root.style.display = ""
		root.setAttribute("aria-hidden", "false")
	}
	function hide() {
		root.style.display = "none"
		root.setAttribute("aria-hidden", "true")
	}
	hide()
	return {
		root,
		isVisible: () => root.style.display !== "none",
		toggle: () => (root.style.display === "none" ? show() : hide()),
		hide,
	}
}
