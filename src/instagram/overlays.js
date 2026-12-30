import { isCancelText } from "./messages.js"

export { dismissStaleOverlays, dismissOverlays, isVisible, hasVisibleOverlay }

/**
 * Whether an element is rendered (not hidden, zero-size or display:none).
 *
 * @param {Element} element
 * @returns {boolean}
 */
function isVisible(element) {
	if(typeof element.checkVisibility === "function") {
		return element.checkVisibility({ visibilityProperty: true, contentVisibilityAuto: true, opacityProperty: true })
	}
	const rect = element.getBoundingClientRect?.()
	return !rect || (rect.width > 0 && rect.height > 0)
}

/**
 * @param {Document} document
 * @returns {boolean} true when a dialog, menu or listbox is still open
 */
function hasVisibleOverlay(document) {
	return [...document.querySelectorAll("[role=dialog]:not(.idmu-ui), [role=menu], [role=listbox]")].some(isVisible)
}

/**
 * Closes whatever dialog or dropdown is left open by a previous (possibly failed) action.
 * Prefers Escape to avoid accidentally confirming a destructive dialog.
 *
 * @param {Document} document
 */
function dismissStaleOverlays(document) {
	const staleDialog = document.querySelector("[role=dialog]:not(.idmu-ui)")
	if(staleDialog) {
		console.debug("[idmu] Dismissing stale dialog via Escape")
		pressEscape(document)
		// If Escape did not close it, click a cancel/close-looking button rather than the first button.
		if(document.querySelector("[role=dialog]:not(.idmu-ui)")) {
			const dialog = document.querySelector("[role=dialog]:not(.idmu-ui)")
			const buttons = [...(dialog?.querySelectorAll("button, [role=button]") || [])]
			const cancel = buttons.find(btn => isCancelText(btn.textContent))
			if(cancel) {
				console.debug("[idmu] Dismissing stale dialog via cancel button")
				cancel.click()
			} else {
				console.debug("[idmu] Stale dialog remains; leaving it to avoid accidental confirm")
			}
		}
	}
	if(document.querySelector("[role=menu], [role=listbox]")) {
		console.debug("[idmu] Dismissing stale menu via Escape")
		pressEscape(document)
		if(document.querySelector("[role=menu], [role=listbox]")) {
			console.debug("[idmu] Stale menu remains after Escape; refusing to reuse it")
		}
	}
}

/**
 * Used after a failed unsend: presses Escape until no dialog is left open (max 2 presses)
 *
 * @param {Document} document
 * @param {function(number): Promise<void>} wait - Resolves after the given milliseconds
 * @returns {Promise<void>}
 */
async function dismissOverlays(document, wait) {
	for(let press = 0; press < 2; press++) {
		pressEscape(document)
		await wait(200)
		if(document.querySelector("[role=dialog]:not(.idmu-ui)") === null) {
			return
		}
	}
	// Last resort: if still open, try a cancel-looking button, never a confirm-looking first button.
	const dialog = document.querySelector("[role=dialog]:not(.idmu-ui)")
	const buttons = [...(dialog?.querySelectorAll("button, [role=button]") || [])]
	const cancel = buttons.find(btn => isCancelText(btn.textContent))
	if(cancel) {
		cancel.click()
		await wait(200)
	}
}

/**
 * @param {Document} document
 */
function pressEscape(document) {
	document.body.dispatchEvent(new document.defaultView.KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
	document.body.dispatchEvent(new document.defaultView.KeyboardEvent("keyup", { key: "Escape", bubbles: true }))
}
