/** @module status IDMU's status line */

import { t } from "../../../../i18n/i18n.js"

export { createStatusElement }

/**
 * @param {Document} document
 * @returns {HTMLDivElement}
 */
function createStatusElement(document) {
	const statusElement = document.createElement("div")
	statusElement.id = "idmu-status"
	statusElement.className = "idmu-status"
	statusElement.setAttribute("role", "status")
	statusElement.setAttribute("aria-live", "polite")
	statusElement.setAttribute("aria-atomic", "true")
	const dot = document.createElement("span")
	dot.className = "idmu-state-dot"
	dot.setAttribute("aria-hidden", "true")
	const text = document.createElement("span")
	text.className = "idmu-status-text"
	text.textContent = t("ui.ready")
	statusElement.append(dot, text)
	return statusElement
}
