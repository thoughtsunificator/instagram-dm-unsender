/** @module unsend-button The "Unsend all DMs" button. It only emits intents, the feature decides what to do */

import { Observable } from "../../../../event/observable.js"
import { BUTTON_STYLE, applyButtonStyle, setButtonVariant } from "./style.js"
import { createIcon } from "./icons.js"
import { t } from "../../../../i18n/i18n.js"

export { UnsendButton }

/**
 * Emits "toggle" when clicked
 *
 * @param {Document} document
 */
function UnsendButton(document) {
	Observable.call(this)
	this.root = document.createElement("button")
	this.root.id = "idmu-action-button"
	this.icon = createIcon(document, "play")
	this.label = document.createElement("span")
	this.label.className = "idmu-btn-label"
	this.label.textContent = t("ui.unsendAll")
	this.root.append(this.icon, this.label)
	applyButtonStyle(this.root, BUTTON_STYLE.PRIMARY)
	this.root.setAttribute("aria-pressed", "false")
	this.root.addEventListener("click", () => this.emit("toggle"))
}
UnsendButton.prototype = Object.create(Observable.prototype)
UnsendButton.prototype.constructor = UnsendButton

/**
 * @param {boolean} running
 */
UnsendButton.prototype.setRunning = function(running) {
	const document = this.root.ownerDocument
	this.label.textContent = running ? t("ui.stopProcessing") : t("ui.unsendAll")
	const nextIcon = createIcon(document, running ? "stop" : "play")
	this.icon.replaceWith(nextIcon)
	this.icon = nextIcon
	setButtonVariant(this.root, running ? BUTTON_STYLE.DANGER : BUTTON_STYLE.PRIMARY)
	this.root.setAttribute("aria-pressed", running ? "true" : "false")
}
