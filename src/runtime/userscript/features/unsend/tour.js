/** @module tour Interactive spotlight tour for newcomers, replayable from the menu */

import { t } from "../../../../i18n/i18n.js"
import { applyButtonStyle, BUTTON_STYLE } from "./style.js"
import { applyThemeVars, getTheme } from "./theme.js"
import { ensureStyles } from "./ui-styles.js"
import { createIcon } from "./icons.js"

export { createTour, shouldShowTour, markTourSeen, TOUR_STORAGE_KEY, TOUR_LEGACY_STORAGE_KEY, TOUR_STEPS }

const TOUR_STORAGE_KEY = "idmu_tour_seen_v1"
const TOUR_LEGACY_STORAGE_KEY = "idmu_onboarding_seen_v1"

const TOUR_STEPS = [
	{ target: null, icon: "sparkles", titleKey: "ui.tour.step1.title", bodyKey: "ui.tour.step1.body" },
	{ target: "#idmu-action-button", icon: "play", titleKey: "ui.tour.step2.title", bodyKey: "ui.tour.step2.body" },
	{ target: "#idmu-info", icon: "scan", titleKey: "ui.tour.step3.title", bodyKey: "ui.tour.step3.body" },
	{ target: "#idmu-toolbar", icon: "tour", titleKey: "ui.tour.step4.title", bodyKey: "ui.tour.step4.body" },
	{ target: null, icon: "check", titleKey: "ui.tour.step5.title", bodyKey: "ui.tour.step5.body" },
]

function shouldShowTour(window) {
	try {
		const storage = window?.localStorage
		if(!storage) return true
		return storage.getItem(TOUR_STORAGE_KEY) !== "1" && storage.getItem(TOUR_LEGACY_STORAGE_KEY) !== "1"
	} catch {
		return true
	}
}

function markTourSeen(window) {
	try {
		window?.localStorage?.setItem(TOUR_STORAGE_KEY, "1")
		window?.localStorage?.setItem(TOUR_LEGACY_STORAGE_KEY, "1")
	} catch {}
}

/**
 * @param {Document} document
 * @param {object}   [options]
 * @param {function({markSeen: boolean}): void} [options.onClose]
 */
function createTour(document, options = {}) {
	ensureStyles(document)
	const window = document.defaultView
	const state = { open: false, index: 0, previousFocus: null }

	const root = document.createElement("div")
	root.id = "idmu-tour"
	root.className = "idmu-tour"
	root.setAttribute("role", "dialog")
	root.setAttribute("aria-modal", "true")
	root.setAttribute("aria-labelledby", "idmu-tour-title")
	applyThemeVars(root, getTheme(document))

	const backdrop = document.createElement("div")
	backdrop.className = "idmu-tour-backdrop"
	const spotlight = document.createElement("div")
	spotlight.className = "idmu-tour-spotlight"
	spotlight.setAttribute("aria-hidden", "true")

	const card = document.createElement("div")
	card.className = "idmu-tour-card"

	const top = document.createElement("div")
	top.className = "idmu-tour-top"
	const stepLabel = document.createElement("span")
	stepLabel.id = "idmu-tour-step-label"
	stepLabel.className = "idmu-tour-step-label"
	const skip = document.createElement("button")
	skip.id = "idmu-tour-skip"
	skip.className = "idmu-tour-skip"
	skip.type = "button"
	skip.textContent = t("ui.tourSkip")
	skip.addEventListener("click", () => close(true))
	top.append(stepLabel, skip)

	const head = document.createElement("div")
	head.className = "idmu-tour-head"
	const iconWrap = document.createElement("span")
	iconWrap.className = "idmu-tour-icon"
	iconWrap.setAttribute("aria-hidden", "true")
	const title = document.createElement("h2")
	title.id = "idmu-tour-title"
	title.className = "idmu-tour-title"
	head.append(iconWrap, title)

	const body = document.createElement("p")
	body.id = "idmu-tour-body"
	body.className = "idmu-tour-body"

	const dots = document.createElement("div")
	dots.className = "idmu-tour-dots"
	dots.setAttribute("role", "group")
	dots.setAttribute("aria-label", t("ui.tourDots"))
	const dotButtons = TOUR_STEPS.map((step, index) => {
		const dot = document.createElement("button")
		dot.type = "button"
		dot.className = "idmu-tour-dot"
		dot.setAttribute("aria-label", t("ui.tourGoToStep", { step: index + 1 }))
		dot.addEventListener("click", () => goTo(index))
		dots.append(dot)
		return dot
	})

	const footer = document.createElement("div")
	footer.className = "idmu-tour-footer"
	const back = document.createElement("button")
	back.id = "idmu-tour-back"
	back.textContent = t("ui.tourBack")
	applyButtonStyle(back, BUTTON_STYLE.SECONDARY)
	back.addEventListener("click", () => backStep())
	const counter = document.createElement("span")
	counter.id = "idmu-tour-counter"
	counter.className = "idmu-tour-counter"
	const next = document.createElement("button")
	next.id = "idmu-tour-next"
	next.textContent = t("ui.tourNext")
	applyButtonStyle(next, BUTTON_STYLE.PRIMARY)
	next.addEventListener("click", () => nextStep())
	footer.append(back, counter, next)

	card.append(top, head, body, dots, footer)
	root.append(backdrop, spotlight, card)

	function reposition() {
		if(!state.open) return
		const step = TOUR_STEPS[state.index]
		const target = step.target ? document.querySelector(step.target) : null
		const rect = target?.getBoundingClientRect?.()
		const hasTarget = Boolean(rect && rect.width > 0 && rect.height > 0)
		root.classList.toggle("idmu-tour--centered", !hasTarget)
		if(!hasTarget) {
			spotlight.style.display = "none"
			card.style.left = "50%"
			card.style.top = "50%"
			card.style.transform = "translate(-50%, -50%)"
			return
		}
		const padding = 8
		spotlight.style.display = "block"
		spotlight.style.left = `${Math.max(4, rect.left - padding)}px`
		spotlight.style.top = `${Math.max(4, rect.top - padding)}px`
		spotlight.style.width = `${rect.width + padding * 2}px`
		spotlight.style.height = `${rect.height + padding * 2}px`
		const vw = window?.innerWidth || document.documentElement?.clientWidth || 1024
		const vh = window?.innerHeight || document.documentElement?.clientHeight || 768
		const cardWidth = card.offsetWidth || 400
		const cardHeight = card.offsetHeight || 230
		const gap = 18
		const margin = 16
		let cardLeft
		let cardTop
		if(rect.left - gap - cardWidth >= margin) {
			cardLeft = rect.left - gap - cardWidth
			cardTop = rect.top + rect.height / 2 - cardHeight / 2
		} else if(rect.right + gap + cardWidth <= vw - margin) {
			cardLeft = rect.right + gap
			cardTop = rect.top + rect.height / 2 - cardHeight / 2
		} else if(rect.bottom + gap + cardHeight <= vh - margin) {
			cardTop = rect.bottom + gap
			cardLeft = rect.right - cardWidth
		} else if(rect.top - gap - cardHeight >= margin) {
			cardTop = rect.top - gap - cardHeight
			cardLeft = rect.right - cardWidth
		} else {
			cardTop = rect.top + rect.height / 2 - cardHeight / 2
			cardLeft = (vw - cardWidth) / 2
		}
		cardLeft = Math.max(margin, Math.min(cardLeft, vw - margin - cardWidth))
		cardTop = Math.max(margin, Math.min(cardTop, vh - margin - cardHeight))
		card.style.left = `${cardLeft}px`
		card.style.top = `${cardTop}px`
		card.style.transform = "none"
	}

	function goTo(index) {
		state.index = Math.max(0, Math.min(TOUR_STEPS.length - 1, index))
		const step = TOUR_STEPS[state.index]
		stepLabel.textContent = t("ui.tourStep", { current: state.index + 1, total: TOUR_STEPS.length })
		title.textContent = t(step.titleKey)
		body.textContent = t(step.bodyKey)
		iconWrap.replaceChildren(createIcon(document, step.icon))
		dotButtons.forEach((dot, dotIndex) => {
			if(dotIndex === state.index) {
				dot.setAttribute("aria-current", "step")
			} else {
				dot.removeAttribute("aria-current")
			}
		})
		back.disabled = state.index === 0
		next.textContent = state.index === TOUR_STEPS.length - 1 ? t("ui.tourFinish") : t("ui.tourNext")
		counter.textContent = `${state.index + 1} / ${TOUR_STEPS.length}`
		reposition()
		next.focus?.()
	}

	function nextStep() {
		if(state.index >= TOUR_STEPS.length - 1) {
			close(true)
		} else {
			goTo(state.index + 1)
		}
	}

	function backStep() {
		if(state.index > 0) goTo(state.index - 1)
	}

	function onKeyDown(event) {
		if(!state.open) return
		if(event.key === "Escape") {
			event.preventDefault()
			event.stopPropagation()
			close(true)
			return
		}
		if(event.key === "ArrowRight") {
			event.preventDefault()
			event.stopPropagation()
			nextStep()
			return
		}
		if(event.key === "ArrowLeft") {
			event.preventDefault()
			event.stopPropagation()
			backStep()
			return
		}
		if(event.key === "Tab") {
			const focusables = [...card.querySelectorAll("button:not([disabled])")]
			if(focusables.length === 0) return
			const first = focusables[0]
			const last = focusables[focusables.length - 1]
			const active = document.activeElement
			if(event.shiftKey && (active === first || !card.contains(active))) {
				event.preventDefault()
				last.focus()
			} else if(!event.shiftKey && (active === last || !card.contains(active))) {
				event.preventDefault()
				first.focus()
			}
		}
	}

	function open(startIndex = 0) {
		if(state.open) return
		state.open = true
		state.previousFocus = document.activeElement || null
		if(!root.isConnected) document.body.append(root)
		window?.addEventListener?.("resize", reposition)
		window?.addEventListener?.("scroll", reposition, true)
		document.addEventListener("keydown", onKeyDown, true)
		goTo(startIndex)
	}

	function close(markSeen = true) {
		if(!state.open && !root.isConnected) return
		state.open = false
		if(markSeen) markTourSeen(window)
		root.remove()
		window?.removeEventListener?.("resize", reposition)
		window?.removeEventListener?.("scroll", reposition, true)
		document.removeEventListener("keydown", onKeyDown, true)
		const focusTarget = state.previousFocus
		state.previousFocus = null
		if(focusTarget && typeof focusTarget.focus === "function" && document.contains(focusTarget)) {
			focusTarget.focus()
		}
		if(typeof options.onClose === "function") options.onClose({ markSeen })
	}

	return {
		root,
		card,
		open,
		close,
		goTo,
		next: nextStep,
		back: backStep,
		isOpen: () => state.open,
		currentStep: () => state.index,
		steps: TOUR_STEPS,
	}
}
