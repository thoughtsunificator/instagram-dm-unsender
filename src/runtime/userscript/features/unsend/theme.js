/** @module theme Light/dark theme tokens for the IDMU overlay UI */

export { getTheme, themeColors, applyPanelStyle, applyButtonTheme, applyThemeVars }

function getTheme(document) {
	const root = document.documentElement
	const body = document.body
	const bg = readCssColor(document, body, "--ig-primary-background")
		|| readCssColor(document, root, "--ig-primary-background")
		|| readCssColor(document, body, "background-color")
		|| ""
	const isDark = isDarkColor(bg)
		|| root.classList.contains("__fb-dark-mode")
		|| body?.classList.contains("__fb-dark-mode")
		|| document.defaultView?.matchMedia?.("(prefers-color-scheme: dark)")?.matches
	return isDark ? "dark" : "light"
}

function readCssColor(document, element, prop) {
	if(!element) return ""
	const view = document.defaultView
	if(!view?.getComputedStyle) return ""
	const value = prop.startsWith("--") ? view.getComputedStyle(element).getPropertyValue(prop) : view.getComputedStyle(element)[prop]
	return (value || "").trim()
}

function isDarkColor(value) {
	const m = String(value).match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/i)
	if(!m) {
		// Instagram sometimes sets rgb(var(--ig-primary-background)) as "0, 0, 0"
		const parts = String(value).split(",").map(x => Number.parseFloat(x.trim())).filter(x => Number.isFinite(x))
		if(parts.length >= 3) return luminance(parts[0], parts[1], parts[2]) < 0.4
		return false
	}
	return luminance(+m[1], +m[2], +m[3]) < 0.4
}

function luminance(r, g, b) {
	return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255
}

function themeColors(theme) {
	if(theme === "dark") {
		return {
			scheme: "dark",
			panelBg: "rgba(26, 27, 31, 0.96)",
			panelText: "#f4f6f9",
			panelBorder: "rgba(255, 255, 255, 0.13)",
			mutedText: "rgba(244, 246, 249, 0.68)",
			accent: "#2f9bf5",
			accentStrong: "#1877f2",
			accentSoft: "rgba(47, 155, 245, 0.24)",
			success: "#4ade80",
			warning: "#fbbf24",
			danger: "#fb7185",
			dangerBg: "#ed4956",
			buttonBg: "#1877f2",
			buttonText: "#ffffff",
			buttonSecondaryBg: "rgba(255, 255, 255, 0.08)",
			buttonSecondaryText: "#f4f6f9",
			chipBg: "rgba(255, 255, 255, 0.06)",
			overlayBg: "rgba(0, 0, 0, 0.28)",
			focusRing: "rgba(47, 155, 245, 0.75)",
			tourBackdrop: "rgba(0, 0, 0, 0.66)",
			shadow: "0 18px 42px rgba(0, 0, 0, 0.5), 0 2px 8px rgba(0, 0, 0, 0.3)",
			logBg: "rgba(0, 0, 0, 0.24)",
		}
	}
	return {
		scheme: "light",
		panelBg: "rgba(255, 255, 255, 0.96)",
		panelText: "#1f2328",
		panelBorder: "rgba(0, 0, 0, 0.1)",
		mutedText: "rgba(31, 35, 40, 0.66)",
		accent: "#0095f6",
		accentStrong: "#1877f2",
		accentSoft: "rgba(0, 149, 246, 0.14)",
		success: "#15803d",
		warning: "#b45309",
		danger: "#dc2626",
		dangerBg: "#ed4956",
		buttonBg: "#0095f6",
		buttonText: "#ffffff",
		buttonSecondaryBg: "rgba(0, 0, 0, 0.055)",
		buttonSecondaryText: "#1f2328",
		chipBg: "rgba(0, 0, 0, 0.04)",
		overlayBg: "rgba(0, 0, 0, 0.18)",
		focusRing: "rgba(0, 149, 246, 0.55)",
		tourBackdrop: "rgba(0, 0, 0, 0.56)",
		shadow: "0 16px 40px rgba(0, 0, 0, 0.18), 0 2px 8px rgba(0, 0, 0, 0.08)",
		logBg: "rgba(0, 0, 0, 0.045)",
	}
}

function cssVarName(key) {
	return `--idmu-${key.replace(/[A-Z]/g, letter => `-${letter.toLowerCase()}`)}`
}

/**
 * Sets the theme tokens as CSS variables on one element, under a class/id that matches the IDMU stylesheet
 *
 * @param {HTMLElement} element
 * @param {"dark"|"light"} theme
 */
function applyThemeVars(element, theme) {
	const colors = themeColors(theme)
	element.dataset.idmuTheme = theme
	element.classList.add("idmu-ui")
	for(const [key, value] of Object.entries(colors)) {
		element.style.setProperty(cssVarName(key), value)
	}
}

function applyPanelStyle(element, theme) {
	element.classList.add("idmu-panel")
	applyThemeVars(element, theme)
}

function applyButtonTheme(button, theme, variant = "primary") {
	applyThemeVars(button, theme)
	button.classList.add("idmu-btn")
	button.classList.remove("idmu-btn--primary", "idmu-btn--secondary", "idmu-btn--danger")
	button.classList.add(`idmu-btn--${variant}`)
}
