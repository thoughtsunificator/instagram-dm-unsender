/** @module style Helpers to style IDMU buttons with the shared theme tokens */

import { applyThemeVars, getTheme } from "./theme.js"

export { BUTTON_STYLE, applyButtonStyle, setButtonVariant }

const BUTTON_STYLE = {
	PRIMARY: "primary",
	SECONDARY: "secondary",
	DANGER: "danger",
}

/**
 * @param {HTMLButtonElement} buttonElement
 * @param {string}            [styleName]
 */
function applyButtonStyle(buttonElement, styleName = BUTTON_STYLE.PRIMARY) {
	buttonElement.type = "button"
	setButtonVariant(buttonElement, styleName)
}

/**
 * @param {HTMLButtonElement} buttonElement
 * @param {string}            styleName
 */
function setButtonVariant(buttonElement, styleName = BUTTON_STYLE.PRIMARY) {
	const theme = getTheme(buttonElement.ownerDocument)
	const variant = styleName === BUTTON_STYLE.SECONDARY ? "secondary" : styleName === BUTTON_STYLE.DANGER ? "danger" : "primary"
	applyThemeVars(buttonElement, theme)
	buttonElement.classList.add("idmu-btn")
	buttonElement.classList.remove("idmu-btn--primary", "idmu-btn--secondary", "idmu-btn--danger")
	buttonElement.classList.add(`idmu-btn--${variant}`)
}
