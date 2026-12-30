import { test } from "../../test/setup.js"
import { createMessageElement } from "../../test/fake-ui.js"
import { Message, findActionButton, findUnsendMenuItem, findConfirmUnsendButton, collectHoverTargets } from "./message.js"

function createMessage(t, options = {}) {
	const element = createMessageElement({ document: t.context.document, text: "Test", ...options })
	t.context.mountElement.append(element)
	return { element, message: new Message(element) }
}

test("Message unsend flow removes the message from the DOM", async t => {
	const { element, message } = createMessage(t)
	const controller = new AbortController()
	const actionButton = await message.showActionsMenuButton(undefined, controller)
	const unsendButton = await message.openActionsMenu(actionButton, controller)
	const dialogButton = await message.openConfirmUnsendModal(unsendButton, controller)
	await message.confirmUnsend(dialogButton, controller)
	t.false(message.exists())
	t.false(element.isConnected)
})

test("Message openActionsMenu fails when the unsend entry is missing", async t => {
	const { message } = createMessage(t, { includesUnsend: false })
	const controller = new AbortController()
	const actionButton = await message.showActionsMenuButton(undefined, controller)
	await t.throwsAsync(() => message.openActionsMenu(actionButton, controller))
})

test("Message exists while rendered and is not unsent yet", t => {
	const { element, message } = createMessage(t)
	t.true(message.exists())
	t.false(message.isUnsent())
	message.markUnsent()
	t.true(element.hasAttribute("data-idmu-unsent"))
	t.true(message.isUnsent())
})

test("Message exists is false when Instagram keeps an empty row wrapper connected with our badge", t => {
	const { element, message } = createMessage(t)
	const badge = t.context.document.createElement("div")
	badge.id = "idmu-badge-test"
	badge.textContent = "#1 retrait en cours"
	element.replaceChildren(badge)
	t.true(element.isConnected)
	t.false(message.exists())
})

test("Message ignore flag can be set and cleared", t => {
	const { element, message } = createMessage(t)
	message.markIgnored()
	t.true(element.hasAttribute("data-idmu-ignore"))
	message.clearIgnored()
	t.false(element.hasAttribute("data-idmu-ignore"))
})

test("findActionButton resolves the labelled svg to its button", t => {
	const { element } = createMessage(t)
	const button = t.context.document.createElement("div")
	button.setAttribute("role", "button")
	button.innerHTML = "<svg aria-label='See more options for message from foo'></svg>"
	element.append(button)
	t.is(findActionButton(element), button)
})

test("findUnsendMenuItem matches the localized unsend labels", t => {
	const menu = t.context.document.createElement("div")
	menu.setAttribute("role", "menu")
	const label = t.context.document.createElement("span")
	label.textContent = "Annulla invio"
	menu.append(label)
	t.context.document.body.append(menu)
	t.is(findUnsendMenuItem(t.context.document), label)
})

test("findUnsendMenuItem matches labels in any language, ignoring accents composition, apostrophes and spacing", t => {
	const { document } = t.context
	const menu = document.createElement("div")
	menu.setAttribute("role", "menu")
	const label = document.createElement("span")
	label.textContent = "送信を取り消す"
	menu.append(label)
	document.body.append(menu)
	t.is(findUnsendMenuItem(document), label)

	menu.innerHTML = ""
	const decomposed = document.createElement("span")
	decomposed.textContent = "zurücknehmen" // "zurücknehmen" with a combining diaeresis
	menu.append(decomposed)
	t.is(findUnsendMenuItem(document), decomposed)

	menu.innerHTML = ""
	const spaced = document.createElement("span")
	spaced.textContent = "  Ongedaan   maken "
	menu.append(spaced)
	t.is(findUnsendMenuItem(document), spaced)
})

test("findUnsendMenuItem finds a dialog role=button entry whose text is duplicated", t => {
	const { document } = t.context
	const dialog = document.createElement("div")
	dialog.setAttribute("role", "dialog")
	const button = document.createElement("div")
	button.setAttribute("role", "button")
	button.innerHTML = "<span>Retirer</span><span>Retirer</span>"
	dialog.append(button)
	document.body.append(dialog)
	t.is(findUnsendMenuItem(document), button)
})

test("findConfirmUnsendButton ignores the actions menu dialog and picks the confirmation button", t => {
	const { document } = t.context
	const visible = element => { element.getBoundingClientRect = () => ({ width: 10, height: 10 }) }
	const menuDialog = document.createElement("div")
	menuDialog.setAttribute("role", "dialog")
	const menuItem = document.createElement("div")
	menuItem.setAttribute("role", "button")
	menuItem.textContent = "Retirer"
	visible(menuItem)
	menuDialog.append(menuItem)
	const confirmDialog = document.createElement("div")
	confirmDialog.setAttribute("role", "dialog")
	const confirm = document.createElement("button")
	confirm.textContent = "Retirer"
	const cancel = document.createElement("button")
	cancel.textContent = "Annuler"
	visible(confirm)
	visible(cancel)
	confirmDialog.append(confirm, cancel)
	document.body.append(menuDialog, confirmDialog)
	t.is(findConfirmUnsendButton(document, menuItem), confirm)
})

test("findUnsendMenuItem ignores a stale visible menu when a fresh menu was opened", t => {
	const { document } = t.context
	const staleMenu = document.createElement("div")
	staleMenu.setAttribute("role", "menu")
	const staleItem = document.createElement("span")
	staleItem.textContent = "Unsend"
	staleMenu.append(staleItem)
	document.body.append(staleMenu)
	const before = { overlays: new Map([[staleMenu, true]]), items: new Map([[staleItem, true]]) }
	const freshMenu = document.createElement("div")
	freshMenu.setAttribute("role", "menu")
	const freshItem = document.createElement("span")
	freshItem.textContent = "Unsend"
	freshMenu.append(freshItem)
	document.body.append(freshMenu)
	t.is(findUnsendMenuItem(document, [], before), freshItem)
})

test("findConfirmUnsendButton ignores a stale dialog and picks the fresh confirmation", t => {
	const { document } = t.context
	const visible = element => { element.getBoundingClientRect = () => ({ width: 10, height: 10 }) }
	const staleDialog = document.createElement("div")
	staleDialog.setAttribute("role", "dialog")
	const staleButton = document.createElement("button")
	staleButton.textContent = "Some action"
	visible(staleDialog)
	visible(staleButton)
	staleDialog.append(staleButton)
	document.body.append(staleDialog)
	const before = { overlays: new Map([[staleDialog, true]]), items: new Map() }
	const confirmDialog = document.createElement("div")
	confirmDialog.setAttribute("role", "dialog")
	const confirm = document.createElement("button")
	confirm.textContent = "Retirer"
	visible(confirm)
	confirmDialog.append(confirm)
	document.body.append(confirmDialog)
	t.is(findConfirmUnsendButton(document, null, before), confirm)
})

test("findUnsendMenuItem does not match an unrelated menu entry", t => {
	const { document } = t.context
	const menu = document.createElement("div")
	menu.setAttribute("role", "menu")
	const label = document.createElement("span")
	label.textContent = "Reply"
	menu.append(label)
	document.body.append(menu)
	t.is(findUnsendMenuItem(document), undefined)
})

test("findActionButton finds the more options button by a localized aria-label, quotes included", t => {
	const { document } = t.context
	const { element } = createMessage(t)
	const button = document.createElement("div")
	button.setAttribute("role", "button")
	button.innerHTML = "<svg aria-label=\"Plus d'options\"></svg>"
	element.append(button)
	t.is(findActionButton(element), button)
})

test("collectHoverTargets walks down to a limited depth", t => {
	const root = t.context.document.createElement("div")
	let parent = root
	for(let depth = 0; depth < 12; depth++) {
		const child = t.context.document.createElement("div")
		parent.append(child)
		parent = child
	}
	const targets = collectHoverTargets(root)
	t.is(targets[0], root)
	t.is(targets.length, 9 + 1)
})
