import { catalogs } from "../i18n/locales/index.js"

export {
	UNSEND_TEXT_VARIANTS,
	MORE_OPTIONS_LABELS,
	LABEL_PATTERNS,
	CANCEL_TEXT_VARIANTS,
	isCancelText
}

/**
 * Labels of the "Unsend" menu item, one per UI language Instagram is known to ship.
 * Matching is an exact, case-insensitive comparison of the whole menu entry, so an unknown or wrong
 * label only means the item is not found (the message is skipped), never that another item is clicked.
 * Add the label of any missing language here. Entries marked (unverified) were not checked on a live account.
 * The `instagram.unsend` key of every UI catalog is also included, so CrowdTranslate contributors
 * can add a language without editing this file.
 */
const BASE_UNSEND_TEXT_VARIANTS = [
	"unsend",            // English
	"annulla invio",     // Italian
	"retirar",           // Portuguese
	"deshacer",          // Spanish
	"retirer",           // French
	"zurücknehmen",      // German
	"ongedaan maken",    // Dutch (unverified)
	"cofnij wysłanie",   // Polish (unverified)
	"отменить отправку", // Russian (unverified)
	"скасувати надсилання", // Ukrainian (unverified)
	"gönderimi geri al", // Turkish (unverified)
	"送信を取り消す",      // Japanese (unverified)
	"전송 취소",          // Korean (unverified)
	"撤回",              // Chinese, Simplified (unverified)
	"收回",              // Chinese, Traditional (unverified)
	"batalkan pengiriman", // Indonesian (unverified)
	"thu hồi",           // Vietnamese (unverified)
	"ביטול שליחה",        // Hebrew (unverified)
	"إلغاء الإرسال",      // Arabic (unverified)
]


/**
 * Words found in the aria-label of the "..." (more options) button, one per UI language, matched as substrings.
 * The button is also found without any of them (see findActionButton), so a missing word only costs a fallback lookup.
 * Entries marked (unverified) were not checked on a live account.
 */
const BASE_MORE_OPTIONS_LABELS = [
	"more options",
	"More",
	"options",
	"Altre opzioni",     // Italian
	"opzioni",           // Italian
	"opciones",          // Spanish
	"Plus d'options",    // French (unverified)
	"Mais opções",       // Portuguese (unverified)
	"Weitere Optionen",  // German (unverified)
	"Więcej opcji",      // Polish (unverified)
	"Meer opties",       // Dutch (unverified)
	"Daha fazla seçenek", // Turkish (unverified)
	"Дополнительные",    // Russian (unverified)
	"更多选项",           // Chinese, Simplified (unverified)
	"その他のオプション",    // Japanese (unverified)
	"옵션 더보기",         // Korean (unverified)
]

/**
 * Words of a non-destructive dialog button (cancel, close...), one per UI language.
 * Used to dismiss a stale dialog and to avoid confirming a destructive action by mistake.
 */
const BASE_CANCEL_TEXT_VARIANTS = [
	"cancel", "annuler", "annulla", "abbrechen", "cancelar", "anuluj", "iptal",
	"취소", "キャンセル", "取消", "close", "fermer", "chiudi", "cerrar", "fechar",
	"schließen", "zamknij", "sluiten", "kapat", "закрыть", "отмена", "닫기", "关闭",
]

/**
 * @param {string} key
 * @returns {string[]} non-empty label values of this key in every loaded catalog
 */
function catalogLabels(key) {
	return Object.values(catalogs)
		.map(catalog => catalog?.[key])
		.filter(label => typeof label === "string" && label.trim() !== "")
}

/**
 * @param {string|null} text
 * @returns {string}
 */
function normalizeText(text) {
	return (text ?? "").normalize("NFC").replace(/[‘’]/g, "'").replace(/\s+/g, " ").trim().toLocaleLowerCase()
}

const UNSEND_TEXT_VARIANTS = [...new Set([
	...BASE_UNSEND_TEXT_VARIANTS,
	...catalogLabels("instagram.unsend").map(normalizeText),
])]

const MORE_OPTIONS_LABELS = [...new Set([
	...BASE_MORE_OPTIONS_LABELS,
	...catalogLabels("instagram.moreOptions"),
])]

/**
 * Selectors of the "..." (more options) button, built from the localized words above.
 * Single quotes are escaped so that a label can be written as is.
 */
const LABEL_PATTERNS = [
	"[aria-label^='See more options for message']",
	...MORE_OPTIONS_LABELS.map(label => `[aria-label*='${label.replace(/'/g, "\\'")}']`),
]

const CANCEL_TEXT_VARIANTS = [...new Set([
	...BASE_CANCEL_TEXT_VARIANTS,
	...catalogLabels("instagram.cancel").map(normalizeText),
])]

/**
 * @param {string|null} text
 * @returns {boolean} true when text is (or contains) a cancel/close label
 */
function isCancelText(text) {
	const normalized = normalizeText(text)
	return CANCEL_TEXT_VARIANTS.some(label => normalized === label || normalized.includes(label))
}
