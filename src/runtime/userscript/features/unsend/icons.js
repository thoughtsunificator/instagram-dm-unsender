/** @module icons Small inline SVG icons for the IDMU UI (no external assets) */

export { createIcon }

const SVG_NS = "http://www.w3.org/2000/svg"

const PATHS = {
	sparkles: '<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z"/><path d="M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15z"/>',
	play: '<path d="M8 5.5v13l11-6.5-11-6.5z"/>',
	stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>',
	tour: '<circle cx="12" cy="12" r="9"/><path d="M15.5 8.5l-2.1 4.9-4.9 2.1 2.1-4.9 4.9-2.1z"/>',
	news: '<path d="M5 4h11a2 2 0 0 1 2 2v12H7a2 2 0 0 1-2-2V4z"/><path d="M5 8H3v8a2 2 0 0 0 2 2"/><path d="M9 8h6M9 12h6"/>',
	bug: '<path d="M8 9a4 4 0 0 1 8 0v4a4 4 0 0 1-8 0V9z"/><path d="M12 5v2M8 7l-2-1M16 7l2-1M8 11H4M16 11h4M8 15l-2 1M16 15l2 1M9 19l-1 2M15 19l1 2"/>',
	back: '<path d="M15 6l-6 6 6 6"/>',
	next: '<path d="M9 6l6 6-6 6"/>',
	close: '<path d="M6 6l12 12M18 6L6 18"/>',
	check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
	scan: '<path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3"/><path d="M4 12h16"/>',
	copy: '<rect x="9" y="9" width="10" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h8"/>',
	trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
	github: '<path fill="currentColor" stroke="none" d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.58.11.79-.25.79-.56 0-.28-.01-1.02-.02-2-3.2.7-3.88-1.54-3.88-1.54-.52-1.33-1.28-1.68-1.28-1.68-1.05-.72.08-.71.08-.71 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.23-1.28-5.23-5.69 0-1.26.45-2.29 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.18 1.18.92-.26 1.91-.38 2.9-.39.98.01 1.97.13 2.9.39 2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.8 1.19 1.83 1.19 3.09 0 4.42-2.69 5.39-5.25 5.68.41.35.78 1.05.78 2.12 0 1.53-.01 2.76-.01 3.14 0 .31.21.68.8.56A11.5 11.5 0 0023.5 12C23.5 5.65 18.35.5 12 .5z"/>',
	heart: '<path d="M12 20.5s-7-4.3-8.7-8.6C2 8.2 4.2 4.8 7.5 4.8c2 0 3.6 1.1 4.5 2.7.9-1.6 2.5-2.7 4.5-2.7 3.3 0 5.5 3.4 4.2 7.1-1.7 4.3-8.7 8.6-8.7 8.6z"/>',
}

/**
 * @param {Document} document
 * @param {keyof typeof PATHS} name
 * @returns {SVGSVGElement}
 */
function createIcon(document, name) {
	const svg = document.createElementNS(SVG_NS, "svg")
	svg.setAttribute("viewBox", "0 0 24 24")
	svg.setAttribute("fill", "none")
	svg.setAttribute("stroke", "currentColor")
	svg.setAttribute("stroke-width", "1.8")
	svg.setAttribute("stroke-linecap", "round")
	svg.setAttribute("stroke-linejoin", "round")
	svg.setAttribute("aria-hidden", "true")
	svg.setAttribute("focusable", "false")
	svg.setAttribute("class", "idmu-icon")
	svg.innerHTML = PATHS[name] || PATHS.sparkles
	return svg
}
