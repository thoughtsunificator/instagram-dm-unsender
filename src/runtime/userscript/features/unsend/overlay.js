/** @module overlay IDMU's overlay, blocks the page while unsending */

export { createOverlayElement }

/**
 * @param {Document} document
 * @returns {HTMLDivElement}
 */
function createOverlayElement(document) {
	const overlayElement = document.createElement("div")
	overlayElement.id = "idmu-overlay"
	overlayElement.className = "idmu-overlay"
	overlayElement.tabIndex = 0
	overlayElement.setAttribute("aria-hidden", "true")
	overlayElement.style.display = "none"
	return overlayElement
}
