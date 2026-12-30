/** @module menu IDMU's main menu container */

import { ensureStyles } from "./ui-styles.js"

export { createMenuElement }

/**
 * @param {Document} document
 * @returns {HTMLDivElement}
 */
function createMenuElement(document) {
	ensureStyles(document)
	const menuElement = document.createElement("div")
	menuElement.id = "idmu-menu"
	menuElement.className = "idmu-menu"
	menuElement.setAttribute("role", "region")
	menuElement.setAttribute("aria-label", "instagram-dm-unsender")
	return menuElement
}
