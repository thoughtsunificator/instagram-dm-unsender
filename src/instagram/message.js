import { WorkflowElement } from "../workflow/workflow-element.js"
import { sleep } from "../workflow/timing.js"
import { hoverIn, hoverOut } from "./mutations.js"
import { dismissStaleOverlays, isVisible, hasVisibleOverlay } from "./overlays.js"
import { UNSEND_TEXT_VARIANTS, LABEL_PATTERNS, isCancelText } from "./messages.js"

export { Message, findActionButton, findUnsendMenuItem, findConfirmUnsendButton, collectHoverTargets, isUnsendText }

const IGNORED_ATTRIBUTE = "data-idmu-ignore"
const UNSENT_ATTRIBUTE = "data-idmu-unsent"

/**
 * A message sent by the current user, as rendered by Instagram.
 *
 * Each step of the unsend workflow is an instance method taking the output of
 * the previous step and an AbortController, so it can be composed with pipe().
 *
 * @param {Element} root
 */
function Message(root) {
	WorkflowElement.call(this, root)
}
Message.prototype = Object.create(WorkflowElement.prototype)
Message.prototype.constructor = Message

/**
 * @param {string|null} text
 * @returns {string}
 */
function normalizeText(text) {
	return (text ?? "").normalize("NFC").replace(/[‘’]/g, "'").replace(/\s+/g, " ").trim().toLocaleLowerCase()
}

/**
 * @param {string|null} text
 * @returns {boolean} true when text is one of the localized "Unsend" labels
 */
function isUnsendText(text) {
	const normalized = normalizeText(text)
	return UNSEND_TEXT_VARIANTS.some(variant => {
		if(normalized === variant) return true
		// Instagram's menu row renders the label twice in textContent (accessible copy + visible copy).
		return normalized.length > variant.length && normalized.length % variant.length === 0 && normalized === variant.repeat(normalized.length / variant.length)
	})
}

/**
 * Find the action ("...") button of a message row.
 * Instagram puts the aria-label on a nested SVG/title, so matches are walked up to the nearest button.
 * Falls back to a case-insensitive scan because CSS attribute selectors are case-sensitive.
 *
 * @param {Element} scope
 * @returns {Element|null}
 */
function findActionButton(scope) {
	for(const selector of LABEL_PATTERNS) {
		const element = scope.querySelector(selector)
		if(element) {
			const button = resolveButton(element, scope)
			if(button) {
				return button
			}
		}
	}
	// Case-insensitive aria-label scan: catches localized labels not in LABEL_PATTERNS or case variants.
	const ariaCandidates = scope.querySelectorAll("[aria-label], [aria-haspopup='menu'], [aria-haspopup='true']")
	for(const element of ariaCandidates) {
		const label = (element.getAttribute("aria-label") || "").toLowerCase()
		const hasMenu = element.getAttribute("aria-haspopup") === "menu" || element.getAttribute("aria-haspopup") === "true"
		const looksLikeMore = /more|option|plus|autres|opciones|opzioni|opções|weitere|opti|więcej|meer|daha/.test(label)
		if(!looksLikeMore && !hasMenu) {
			continue
		}
		const button = resolveButton(element, scope)
		if(button) {
			return button
		}
	}
	// Fallback: any role=button/div button with aria-haspopup=menu inside the message row
	return scope.querySelector("[role=button][aria-haspopup='menu'], button[aria-haspopup='menu'], [role=button][aria-haspopup='true']")
}

/**
 * @param {Element} element
 * @param {Element} scope
 * @returns {Element|null}
 */
function resolveButton(element, scope) {
	const button = element.closest("[role=button]") || element.closest("button")
	if(button && scope.contains(button)) {
		return button
	}
	if(element.tagName === "BUTTON" || element.getAttribute("role") === "button") {
		return element
	}
	return null
}

/**
 * Finds the "Unsend" entry of an open actions menu.
 * Prefers menu/menuitem scopes, but also accepts exact text matches elsewhere
 * because Instagram menu markup varies.
 *
 * @param {Document} document
 * @param {Node[]}   [nodes] - Nodes to search first (added by a mutation)
 * @returns {Element|undefined}
 */
const MENU_CANDIDATE_SELECTOR = "[role=menuitem], [role=menu] span, [role=menu] div, [role=menu] button, [role=menu] [role=button], [role=dialog]:not(.idmu-ui) button, [role=dialog]:not(.idmu-ui) [role=button]"
const OVERLAY_SELECTOR = "[role=menu], [role=listbox], [role=dialog]:not(.idmu-ui)"

/**
 * Records which overlays and menu candidates are already visible, so that a lookup after a click
 * cannot pick an item from a stale menu or dialog left open by another message.
 *
 * @param {Document} document
 * @returns {{ overlays: Map<Element, boolean>, items: Map<Element, boolean> }}
 */
function snapshotVisibleOverlays(document) {
	const overlays = new Map()
	for(const overlay of document.querySelectorAll(OVERLAY_SELECTOR)) {
		overlays.set(overlay, isVisible(overlay))
	}
	const items = new Map()
	for(const item of document.querySelectorAll(MENU_CANDIDATE_SELECTOR)) {
		items.set(item, isVisible(item))
	}
	return { overlays, items }
}

/**
 * @param {Element} element
 * @param {{ overlays: Map<Element, boolean>, items: Map<Element, boolean> }|null} before
 * @returns {boolean} true when the element did not come from an overlay that was already visible
 */
function isFreshItem(element, before) {
	if(!before) {
		return true
	}
	if(before.items.get(element) === true && isVisible(element)) {
		return false
	}
	const overlay = element.closest?.(OVERLAY_SELECTOR)
	if(overlay && before.overlays.get(overlay) === true) {
		return false
	}
	return true
}

function findUnsendMenuItem(document, nodes = [], before = null) {
	const seen = new Set()
	const candidates = []
	const pushAll = (root) => {
		if(!root || root.nodeType !== 1) {
			return
		}
		if(root.matches?.("[role=menuitem], [role=menu] [role=button], [role=menu] span, [role=menu] div, [role=dialog]:not(.idmu-ui) button, [role=dialog]:not(.idmu-ui) [role=button]")) {
			candidates.push(root)
		}
		for(const el of root.querySelectorAll?.("[role=menuitem], [role=menu] span, [role=menu] div, [role=menu] button, [role=menu] [role=button], [role=dialog]:not(.idmu-ui) button, [role=dialog]:not(.idmu-ui) [role=button]") || []) {
			candidates.push(el)
		}
	}
	for(const node of nodes) {
		pushAll(node)
	}
	pushAll(document.body)
	for(const element of candidates) {
		if(seen.has(element)) {
			continue
		}
		seen.add(element)
		if(!isFreshItem(element, before)) {
			continue
		}
		if(!isUnsendText(element.textContent)) {
			continue
		}
		// Prefer the most clickable element: menuitem/button itself, else a small text node.
		if(element.getAttribute?.("role") === "menuitem" || element.tagName === "BUTTON" || element.getAttribute?.("role") === "button") {
			return element
		}
		if(element.firstChild?.nodeType === 3) {
			return element
		}
		// Accept leaf-ish elements whose normalized text is just the label.
		const directText = normalizeText(element.textContent)
		if(UNSEND_TEXT_VARIANTS.includes(directText)) {
			return element
		}
	}
	return undefined
}

/**
 * Pick the confirmation button in the unsend dialog. Prefer a button whose text
 * matches an unsend label; avoid Cancel/Close; fall back to the last non-cancel button.
 *
 * @param {Document} document
 * @returns {Element|null}
 */
function pickConfirmButton(dialog) {
	const buttons = [...dialog.querySelectorAll("button, [role=button]")].filter(btn => {
		const rect = btn.getBoundingClientRect?.()
		return !rect || (rect.width > 0 && rect.height > 0)
	})
	const unsendMatch = buttons.find(btn => isUnsendText(btn.textContent))
	if(unsendMatch) {
		return unsendMatch
	}
	const nonCancel = buttons.filter(btn => !isCancelText(btn.textContent))
	if(nonCancel.length > 0) {
		return nonCancel[nonCancel.length - 1]
	}
	return buttons[0] || null
}

/**
 * @param {Document} document
 * @param {Element}  [exclude] - element whose dialog must not be picked (the actions menu itself is a role=dialog)
 * @returns {Element|null}
 */
function findConfirmUnsendButton(document, exclude = null, before = null) {
	const dialogs = [...document.querySelectorAll("[role=dialog]:not(.idmu-ui)")]
		.filter(dialog => !exclude || !dialog.contains(exclude))
		.filter(dialog => !before || before.overlays.get(dialog) !== true)
	for(const dialog of dialogs.reverse()) {
		const button = pickConfirmButton(dialog)
		if(button) {
			return button
		}
	}
	return null
}

/**
 * The message row and its descendants (up to maxDepth): Instagram's React listens for hover at several levels.
 *
 * @param {Element} root
 * @param {number}  [maxDepth=8]
 * @returns {Element[]}
 */
function collectHoverTargets(root, maxDepth = 8) {
	const targets = [root]
	const walk = (element, depth) => {
		if(depth > maxDepth) {
			return
		}
		for(const child of element.children) {
			targets.push(child)
			walk(child, depth + 1)
		}
	}
	walk(root, 0)
	return targets
}

/**
 * Makes the action button appear by hovering the message.
 * Hover is flaky, so it is attempted a few times before falling back to waiting for the button.
 *
 * @param {any}             _ - Unused, output of the previous step
 * @param {AbortController} abortController
 * @returns {Promise<Element>}
 */
function dbg(root, level, message, data) {
	root?.ownerDocument?.defaultView?.__idmuDebug?.log?.[level]?.(message, data)
}

Message.prototype.showActionsMenuButton = async function(_, abortController) {
	const doc = this.root.ownerDocument
	const hoverTargets = collectHoverTargets(this.root)
	dismissStaleOverlays(doc)
	if(hasVisibleOverlay(doc)) {
		dbg(this.root, "warn", "A stale overlay is still visible before opening the actions menu")
	}
	this.root.scrollIntoView?.({ block: "center", inline: "nearest" })
	for(let attempt = 0; attempt < 3; attempt++) {
		hoverTargets.forEach(target => hoverIn(target))
		await sleep(120, abortController.signal)
		const button = findActionButton(this.root)
		if(button) {
			dbg(this.root, "debug", "Action button found", { attempt, aria: button.getAttribute?.("aria-label") || null })
			return button
		}
		const labels = [...this.root.querySelectorAll("[aria-label]")].map(el => el.getAttribute("aria-label")).slice(0, 12)
		console.debug("[idmu] showActionsMenuButton: no button on attempt", attempt, { labels })
		dbg(this.root, "warn", "Action button not found on hover attempt", { attempt, labels, text: (this.root.textContent || "").replace(/\s+/g, " ").trim().slice(0, 80) })
		hoverOut(this.root)
		await sleep(60, abortController.signal)
	}
	hoverTargets.forEach(target => hoverIn(target))
	dbg(this.root, "warn", "Waiting for action button via MutationObserver", { timeoutMs: WorkflowElement.TIMEOUT_MS })
	return this.waitForElement(this.root, () => findActionButton(this.root), abortController)
}

/**
 * Clicks the action button and waits for the "Unsend" menu entry.
 *
 * @param {Element}         actionButton
 * @param {AbortController} abortController
 * @returns {Promise<Element>}
 */
Message.prototype.openActionsMenu = function(actionButton, abortController) {
	const doc = this.root.ownerDocument
	const before = snapshotVisibleOverlays(doc)
	dbg(this.root, "debug", "Clicking action button, waiting for Unsend menu item")
	return this.clickElementAndWaitFor(actionButton, doc.body, (mutations) => {
		const nodes = mutations ? mutations.flatMap(mutation => [...mutation.addedNodes]) : []
		const item = findUnsendMenuItem(doc, nodes, before)
		if(item) {
			dbg(this.root, "debug", "Unsend menu item found", { text: (item.textContent || "").trim().slice(0, 40) })
		}
		return item
	}, abortController)
}

/**
 * Clicks "Unsend" and waits for the confirmation dialog.
 *
 * @param {Element}         unsendButton
 * @param {AbortController} abortController
 * @returns {Promise<Element>}
 */
Message.prototype.openConfirmUnsendModal = function(unsendButton, abortController) {
	const doc = this.root.ownerDocument
	const before = snapshotVisibleOverlays(doc)
	dbg(this.root, "debug", "Clicking Unsend menu item, waiting for confirmation dialog")
	return this.clickElementAndWaitFor(unsendButton, doc.body, () => {
		const confirmationDialog = [...doc.querySelectorAll("[role=dialog]:not(.idmu-ui)")]
			.find(dialog => !dialog.contains(unsendButton) && before.overlays.get(dialog) !== true)
		const btn = findConfirmUnsendButton(doc, unsendButton, before) || confirmationDialog?.querySelector("button, [role=button]")
		if(btn) {
			dbg(this.root, "debug", "Confirm dialog button found", { text: (btn.textContent || "").trim().slice(0, 40) })
		}
		return btn
	}, abortController)
}

/**
 * Clicks the confirm button and waits for the dialog to close.
 *
 * @param {Element}         dialogButton
 * @param {AbortController} abortController
 * @returns {Promise<boolean>}
 */
Message.prototype.confirmUnsend = function(dialogButton, abortController) {
	const doc = this.root.ownerDocument
	const dialog = dialogButton.closest?.("[role=dialog]:not(.idmu-ui)")
	const confirmButton = dialog ? (pickConfirmButton(dialog) || dialogButton) : dialogButton
	dbg(this.root, "debug", "Clicking confirm unsend button", { text: (confirmButton.textContent || "").trim().slice(0, 40) })
	// Newly sent messages can take several seconds for Instagram to confirm the unsend.
	return this.clickElementAndWaitFor(confirmButton, doc.body, () => !dialog || !dialog.isConnected || !this.exists(), abortController, 15000)
}

/**
 * @returns {boolean} true while the message is still rendered
 */
Message.prototype.exists = function() {
	if(!this.root.isConnected) {
		return false
	}
	// Instagram can keep the row wrapper connected but empty after unsending, and our own badge may stay inside it.
	return Boolean(this.root.querySelector("[role=none], [role=presentation]"))
}

Message.prototype.isUnsent = function() {
	return this.root.hasAttribute(UNSENT_ATTRIBUTE)
}

Message.prototype.markUnsent = function() {
	this.root.setAttribute(UNSENT_ATTRIBUTE, "")
}

/**
 * Prevents the message from being picked again during the current scan
 */
Message.prototype.markIgnored = function() {
	this.root.setAttribute(IGNORED_ATTRIBUTE, "")
}

/**
 * Lets a failed message be picked again
 */
Message.prototype.clearIgnored = function() {
	this.root.removeAttribute(IGNORED_ATTRIBUTE)
}
