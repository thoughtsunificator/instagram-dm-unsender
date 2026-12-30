import { test } from "../../../../../test/setup.js"
import { createTour, shouldShowTour, markTourSeen, TOUR_STORAGE_KEY, TOUR_LEGACY_STORAGE_KEY } from "./tour.js"

function createTargets(document) {
	const button = document.createElement("button")
	button.id = "idmu-action-button"
	button.getBoundingClientRect = () => ({ left: 800, top: 80, right: 1000, bottom: 120, width: 200, height: 40 })
	document.body.append(button)
	const info = document.createElement("div")
	info.id = "idmu-info"
	info.getBoundingClientRect = () => ({ left: 800, top: 130, right: 1000, bottom: 160, width: 200, height: 30 })
	document.body.append(info)
	const toolbar = document.createElement("div")
	toolbar.id = "idmu-toolbar"
	toolbar.getBoundingClientRect = () => ({ left: 800, top: 170, right: 1000, bottom: 200, width: 200, height: 30 })
	document.body.append(toolbar)
}

test("the tour is shown until it is marked seen or the legacy onboarding key exists", t => {
	t.true(shouldShowTour(t.context.window))
	markTourSeen(t.context.window)
	t.false(shouldShowTour(t.context.window))
	t.context.window.localStorage.clear()
	t.context.window.localStorage.setItem(TOUR_LEGACY_STORAGE_KEY, "1")
	t.false(shouldShowTour(t.context.window))
	t.context.window.localStorage.clear()
	t.context.window.localStorage.setItem(TOUR_STORAGE_KEY, "1")
	t.false(shouldShowTour(t.context.window))
})

test("the tour supports skip, dots, keyboard arrows and Escape", t => {
	const { document, window } = t.context
	createTargets(document)
	window.localStorage.clear()
	const tour = createTour(document)
	tour.open()
	const dots = document.querySelectorAll(".idmu-tour-dot")
	t.is(dots.length, 5)
	dots[2].click()
	t.is(tour.currentStep(), 2)
	document.dispatchEvent(new window.KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true, cancelable: true }))
	t.is(tour.currentStep(), 1)
	document.dispatchEvent(new window.KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }))
	t.is(tour.currentStep(), 2)
	document.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }))
	t.is(tour.isOpen(), false)
	t.false(shouldShowTour(window))

	window.localStorage.clear()
	const second = createTour(document)
	second.open()
	document.getElementById("idmu-tour-skip").click()
	t.is(second.isOpen(), false)
	t.false(shouldShowTour(window))
})

test("the tour opens on the first step, navigates next/back and closes on Finish", t => {
	const { document, window } = t.context
	createTargets(document)
	const tour = createTour(document)
	tour.open()
	const root = document.getElementById("idmu-tour")
	t.not(root, null)
	t.is(tour.isOpen(), true)
	t.is(tour.currentStep(), 0)
	t.true(document.getElementById("idmu-tour-title").textContent.includes("IDMU"))
	t.true(root.classList.contains("idmu-tour--centered"))
	t.is(document.getElementById("idmu-tour-counter").textContent, "1 / 5")

	tour.next()
	t.is(tour.currentStep(), 1)
	t.false(root.classList.contains("idmu-tour--centered"))
	t.is(document.getElementById("idmu-tour-back").disabled, false)
	t.not(document.querySelector(".idmu-tour-spotlight").style.left, "")
	t.is(document.getElementById("idmu-tour-next").textContent, "Next")

	tour.back()
	t.is(tour.currentStep(), 0)
	t.is(document.getElementById("idmu-tour-back").disabled, true)
	tour.close(true)
	t.is(document.getElementById("idmu-tour"), null)
	window.localStorage.clear()

	let closed = null
	const second = createTour(document, { onClose: info => { closed = info } })
	second.open(4)
	t.is(document.getElementById("idmu-tour-next").textContent, "Finish")
	document.getElementById("idmu-tour-next").click()
	t.is(second.isOpen(), false)
	t.is(document.getElementById("idmu-tour"), null)
	t.deepEqual(closed, { markSeen: true })
	t.false(shouldShowTour(window))
})
