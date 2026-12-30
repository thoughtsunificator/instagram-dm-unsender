import { test } from "../../../../../test/setup.js"
import { OSD } from "./osd.js"

function createOSD(t, handlers = { onToggle: () => {} }) {
	const osd = new OSD(t.context.document, handlers)
	osd.render()
	return osd
}

test("OSD renders the menu, the button and the status", t => {
	createOSD(t)
	t.not(t.context.document.getElementById("idmu-root"), null)
	t.is(t.context.document.getElementById("idmu-status").textContent, "Ready")
	t.is(t.context.document.querySelector("#idmu-menu button").textContent, "Unsend all DMs")
})

test("OSD button emits a toggle to its handler", t => {
	let toggled = 0
	const osd = createOSD(t, { onToggle: () => toggled++ })
	osd.button.root.click()
	t.is(toggled, 1)
})

test("OSD setRunning shows the overlay and changes the button", t => {
	const osd = createOSD(t)
	osd.setRunning(true)
	t.is(osd.overlayElement.style.display, "")
	t.is(osd.button.root.textContent, "Stop processing")
	osd.setRunning(false)
	t.is(osd.overlayElement.style.display, "none")
	t.is(osd.button.root.textContent, "Unsend all DMs")
})

test("OSD setStatus updates the status line and remove removes the UI", t => {
	const osd = createOSD(t)
	osd.setStatus("Done. 2 messages unsent.")
	t.is(osd.statusElement.textContent, "Done. 2 messages unsent.")
	osd.remove()
	t.is(t.context.document.getElementById("idmu-root"), null)
	t.is(t.context.document.getElementById("idmu-overlay"), null)
})

test("OSD setState records the workflow state on the menu root", t => {
	const osd = createOSD(t)
	osd.setState("unsending")
	t.is(t.context.document.getElementById("idmu-root").dataset.idmuState, "unsending")
	osd.setState(null)
	t.is(t.context.document.getElementById("idmu-root").dataset.idmuState, "")
})

test("OSD tour button asks the feature to open the tour", t => {
	let tours = 0
	const osd = createOSD(t, { onToggle: () => {}, onTour: () => tours++ })
	osd.tourButton.click()
	t.is(tours, 1)
})

test("OSD shows GitHub and donation links in the menu", t => {
	createOSD(t)
	const github = t.context.document.getElementById("idmu-github-link")
	const donate = t.context.document.getElementById("idmu-donate-link")
	t.is(github.getAttribute("href"), "https://github.com/thoughtsunificator/instagram-dm-unsender")
	t.is(donate.getAttribute("href"), "https://github.com/sponsors/thoughtsunificator")
	t.is(github.target, "_blank")
	t.is(donate.target, "_blank")
	t.is(github.textContent, "GitHub")
	t.is(donate.textContent, "Donate")
})

test("OSD shows an update notice with What's new and dismiss controls", t => {
	const osd = createOSD(t, { onToggle: () => {}, updateInfo: { previous: "0.7.2", current: "0.7.3" } })
	const notice = t.context.document.getElementById("idmu-update-notice")
	t.not(notice, null)
	t.true(notice.textContent.includes("Updated to v0.7.3"))
	t.false(osd.changelog.isVisible())
	t.context.document.getElementById("idmu-update-whats-new").click()
	t.true(osd.changelog.isVisible())
	t.context.document.getElementById("idmu-update-dismiss").click()
	t.is(t.context.document.getElementById("idmu-update-notice"), null)
})

test("OSD shows no update notice without a version change", t => {
	createOSD(t)
	t.is(t.context.document.getElementById("idmu-update-notice"), null)
})

test("OSD shows the run counts and toggles the What's new panel", t => {
	const osd = createOSD(t)
	t.is(osd.progressElement.textContent, "0 unsent · 0 failed")
	osd.setProgress({ unsent: 3, failures: 1 })
	t.is(osd.progressElement.textContent, "3 unsent · 1 failed")
	t.is(osd.changelog.isVisible(), false)
	osd.whatsNewButton.click()
	t.is(osd.changelog.isVisible(), true)
	osd.whatsNewButton.click()
	t.is(osd.changelog.isVisible(), false)
})
