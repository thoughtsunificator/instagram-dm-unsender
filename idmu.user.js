
// ==UserScript==

// @name				instagram-dm-unsender
// @license				MIT
// @copyright				Copyright (c) 2026, Romain Lebesle <oss@thoughtsunificator.me> (https://thoughtsunificator.me)
// @namespace				https://thoughtsunificator.me/
// @author				Romain Lebesle <oss@thoughtsunificator.me> (https://thoughtsunificator.me)
// @homepageURL				https://github.com/thoughtsunificator/instagram-dm-unsender
// @supportURL				https://github.com/thoughtsunificator/instagram-dm-unsender/issues
// @contributionURL				https://github.com/sponsors/thoughtsunificator
// @icon				https://www.instagram.com/favicon.ico
// @version				0.7.3
// @updateURL				https://raw.githubusercontent.com/thoughtsunificator/instagram-dm-unsender/userscript/idmu.user.js
// @downloadURL				https://raw.githubusercontent.com/thoughtsunificator/instagram-dm-unsender/userscript/idmu.user.js
// @description				Simple script to unsend all DMs in a thread on instagram.com
// @run-at				document-end
// @include				/^https://(www\.)?instagram\.com/*/

// ==/UserScript==


(function (exports) {
	'use strict';

	/**
	 * Minimal event emitter shared by workflows, page navigation and UI components.
	 */
	function Observable() {
		this._listeners = new Map();
	}

	/**
	 * @param {string}   name
	 * @param {function} listener
	 * @returns {Observable}
	 */
	Observable.prototype.on = function(name, listener) {
		if(!this._listeners.has(name)) {
			this._listeners.set(name, []);
		}
		this._listeners.get(name).push(listener);
		return this
	};

	/**
	 * @param {string}   name
	 * @param {function} listener
	 * @returns {Observable}
	 */
	Observable.prototype.off = function(name, listener) {
		const listeners = this._listeners.get(name);
		if(listeners) {
			this._listeners.set(name, listeners.filter(candidate => candidate !== listener));
		}
		return this
	};

	/**
	 * Calls every listener registered for name, in registration order.
	 * A listener throwing does not prevent the others from being called.
	 *
	 * @param {string} name
	 * @param {...any} args
	 */
	Observable.prototype.emit = function(name, ...args) {
		for(const listener of this._listeners.get(name) ?? []) {
			try {
				listener(...args);
			} catch(error) {
				console.error(error);
			}
		}
	};

	/**
	 *
	 * @callback getElementCallback
	 * @param {MutationRecord[]} [mutations] - Present when called from a MutationObserver
	 * @returns {Element|null|undefined|boolean}
	 */

	/**
	 * Run a callback on DOM mutation (addedNode) that tests whether a specific element was found (or was not found)
	 * When the callback returns a truthy value the promise is resolved with it
	 *
	 * @param {Element}            target
	 * @param {getElementCallback} getElement
	 * @param {AbortController}    abortController
	 * @returns {Promise<Element>}
	 *
	 * @example
	 * waitForElement(
	 *		body,
	 *		() => body.contains(document.querySelector("button#foo")),
	 *		abortController
	 *	)
	 */
	function waitForElement(target, getElement, abortController) {
		return new Promise((resolve, reject) => {
			const abortHandler = () => {
				observer?.disconnect();
				reject(new Error(`waitForElement aborted: ${abortController.signal.reason}`));
			};
			if(abortController.signal.aborted) {
				abortHandler();
				return
			}
			abortController.signal.addEventListener("abort", abortHandler);
			const element = getElement();
			if(element) {
				abortController.signal.removeEventListener("abort", abortHandler);
				resolve(element);
				return
			}
			const observer = new MutationObserver((mutations) => {
				const found = getElement(mutations);
				if(found) {
					observer.disconnect();
					abortController.signal.removeEventListener("abort", abortHandler);
					resolve(found);
				}
			});
			observer.observe(target, { subtree: true, childList: true });
		})
	}

	/**
	 * Click target and run waitForElement
	 *
	 * @param {Element} clickTarget
	 * @param {Element} target
	 * @param {getElementCallback} getElement
	 * @param {AbortController} abortController
	 * @returns {Promise<Element>}
	 *
	 * @example
	 * In this case clicking "#foo" button would make "#bar" appear
	 * clickElementAndWaitFor(
	 *		document.querySelector("#foo"),
	 *		body,
	 *		() => body.contains(document.querySelector("#bar")),
	 *		abortController
	 *	)
	 */
	function clickElementAndWaitFor(clickTarget, target, getElement, abortController) {
		// Start observing before clicking so that mutations caused by the click are not missed
		const promise = waitForElement(target, getElement, abortController);
		clickTarget.click();
		return promise
	}

	/**
	 * Runs task with a child AbortController that is aborted when the parent is aborted
	 * or when timeoutMs elapses (whichever comes first).
	 *
	 * @param {AbortController} abortController
	 * @param {number}          timeoutMs
	 * @param {function(AbortController): Promise} task
	 * @returns {Promise}
	 */
	function withinTimeout(abortController, timeoutMs, task) {
		const child = new AbortController();
		const abortChild = () => child.abort(abortController.signal.reason);
		if(abortController.signal.aborted) {
			abortChild();
		} else {
			abortController.signal.addEventListener("abort", abortChild);
		}
		// The task starts synchronously (e.g. the click of clickElementAndWaitFor) and the timer is armed after it
		let promise;
		try {
			promise = Promise.resolve(task(child));
		} catch(error) {
			promise = Promise.reject(error);
		}
		const timer = setTimeout(() => child.abort(`Timeout after ${timeoutMs}ms`), timeoutMs);
		return promise.finally(() => {
			clearTimeout(timer);
			abortController.signal.removeEventListener("abort", abortChild);
		})
	}

	/**
	 * waitForElement that rejects after timeoutMs
	 *
	 * @param {Element}            target
	 * @param {getElementCallback} getElement
	 * @param {number}             timeoutMs
	 * @param {AbortController}    abortController
	 * @returns {Promise<Element>}
	 */
	function waitForElementWithTimeout(target, getElement, timeoutMs, abortController) {
		return withinTimeout(abortController, timeoutMs, (child) => waitForElement(target, getElement, child))
	}

	/**
	 * clickElementAndWaitFor that rejects after timeoutMs
	 *
	 * @param {Element}            clickTarget
	 * @param {Element}            target
	 * @param {getElementCallback} getElement
	 * @param {number}             timeoutMs
	 * @param {AbortController}    abortController
	 * @returns {Promise<Element>}
	 */
	function clickElementAndWaitForWithTimeout(clickTarget, target, getElement, timeoutMs, abortController) {
		return withinTimeout(abortController, timeoutMs, (child) => clickElementAndWaitFor(clickTarget, target, getElement, child))
	}

	/**
	 * Base for any DOM element a workflow acts upon.
	 *
	 * @param {Element} root
	 */
	function WorkflowElement(root) {
		this.root = root;
	}

	/** Default timeout for an element to show up after an action */
	WorkflowElement.TIMEOUT_MS = 3000;

	/**
	 * @param {Element}            target
	 * @param {function}           getElement
	 * @param {AbortController}    abortController
	 * @param {number}             [timeoutMs]
	 * @returns {Promise<Element>}
	 */
	WorkflowElement.prototype.waitForElement = function(target, getElement, abortController, timeoutMs = WorkflowElement.TIMEOUT_MS) {
		return waitForElementWithTimeout(target, getElement, timeoutMs, abortController)
	};

	/**
	 * @param {Element}         clickTarget
	 * @param {Element}         target
	 * @param {function}        getElement
	 * @param {AbortController} abortController
	 * @param {number}          [timeoutMs]
	 * @returns {Promise<Element>}
	 */
	WorkflowElement.prototype.clickElementAndWaitFor = function(clickTarget, target, getElement, abortController, timeoutMs = WorkflowElement.TIMEOUT_MS) {
		return clickElementAndWaitForWithTimeout(clickTarget, target, getElement, timeoutMs, abortController)
	};

	/**
	 * English catalog, the source of truth: every key used by the code must be defined here.
	 * Placeholders are written {name}. Plural messages are keyed by CLDR category (one, other, ...).
	 */
	const en$1 = {
		"ui.unsendAll": "Unsend all DMs",
		"ui.stopProcessing": "Stop processing",
		"ui.ready": "Ready",
		"ui.stopping": "Stopping...",
		"ui.error": "An error occurred, {url}",
		"ui.progress": "{unsent} unsent · {failures} failed",
		"ui.brandTitle": "IDMU",
		"ui.brandSubtitle": "Instagram DM unsender",
		"ui.github": "GitHub",
		"ui.donate": "Donate",
		"ui.whatsNew": "What's new",
		"ui.updated": "Updated to v{version}",
		"ui.close": "Close",
		"ui.noChanges": "No changes recorded yet.",
		"ui.debug": "Debug",
		"ui.copyDebug": "Copy debug report",
		"ui.debugCopied": "Debug report copied",
		"ui.debugCopyFailed": "Could not copy debug report",
		"ui.debugEmpty": "No debug entries yet.",
		"ui.debugSnapshot": "Snapshot DOM",
		"ui.debugClear": "Clear",
		"ui.tour": "Tour",
		"ui.tourStep": "Step {current} of {total}",
		"ui.tourDots": "Tour steps",
		"ui.tourGoToStep": "Go to step {step}",
		"ui.tourSkip": "Skip tour",
		"ui.tourBack": "Back",
		"ui.tourNext": "Next",
		"ui.tourFinish": "Finish",
		"ui.tour.step1.title": "Welcome to IDMU",
		"ui.tour.step1.body": "IDMU unsends your own messages in the open Instagram DM thread. It clicks the same Unsend action you would use by hand. Unsent messages disappear for both people, but Instagram may still keep its own copy.",
		"ui.tour.step2.title": "Start and stop safely",
		"ui.tour.step2.body": "Click \"Unsend all DMs\" to start. IDMU scans the thread from the newest message and removes your messages one by one. While it runs, the button becomes \"Stop processing\": click it to stop safely after the current message.",
		"ui.tour.step3.title": "Follow every step",
		"ui.tour.step3.body": "The status line shows what IDMU is doing: loading pages, unsending, or waiting before a retry. The counters show how many messages were unsent and how many failed. Instagram can rate-limit unsending, so IDMU backs off and retries.",
		"ui.tour.step4.title": "Tour, updates and debug",
		"ui.tour.step4.body": "Use Tour to open this guide again, What's new to read the latest changes, and Debug to open the log and copy a report for a bug.",
		"ui.tour.step5.title": "Ready to clean a thread",
		"ui.tour.step5.body": "Open a conversation, check that it is the right one, then click \"Unsend all DMs\". Try a small thread first to see how Instagram responds.",

		"workflow.loadingNextPage": "Loading next page...",
		"workflow.allPagesLoaded": "All pages loaded ({pages} in total).",
		"workflow.noMessagesRetry": "No messages detected, retrying ({attempt}/{max})...",
		"workflow.unsending": "Unsending message... ({count} unsent so far)",
		"workflow.stoppedConsecutive": "Stopped: {count} consecutive failures.",
		"workflow.failedRetry": "Failed ({failures}/{max}), retrying in {seconds}s...",
		"workflow.retrying": "Retrying in {seconds}s ({attempt}/{retries})...",

		"badge.unsending": "#{count} unsending",
		"badge.unsent": "#{count} unsent",
		"badge.failed": "#{count} failed",

		"summary.done": { one: "Done. {count} message unsent.", other: "Done. {count} messages unsent." },
		"summary.aborted": { one: "Aborted. {count} message unsent.", other: "Aborted. {count} messages unsent." },
		"summary.errored": { one: "Errored. {count} message unsent.", other: "Errored. {count} messages unsent." },

		"instagram.unsend": "Unsend",
		"instagram.cancel": "Cancel",
		"instagram.moreOptions": "More options",
	};

	/** French catalog. Keys missing here fall back to English (see ../en.js) */
	const fr = {
		"ui.unsendAll": "Retirer tous les DM",
		"ui.stopProcessing": "Arrêter le traitement",
		"ui.ready": "Prêt",
		"ui.stopping": "Arrêt en cours...",
		"ui.error": "Une erreur est survenue, {url}",
		"ui.progress": "{unsent} retiré(s) · {failures} échec(s)",
		"ui.brandTitle": "IDMU",
		"ui.brandSubtitle": "Suppression de DM Instagram",
		"ui.github": "GitHub",
		"ui.donate": "Faire un don",
		"ui.whatsNew": "Nouveautés",
		"ui.updated": "Mis à jour en v{version}",
		"ui.close": "Fermer",
		"ui.noChanges": "Aucune modification enregistrée pour l’instant.",
		"ui.debug": "Débogage",
		"ui.copyDebug": "Copier le rapport de débogage",
		"ui.debugCopied": "Rapport de débogage copié",
		"ui.debugCopyFailed": "Impossible de copier le rapport de débogage",
		"ui.debugEmpty": "Aucune entrée de débogage pour l’instant.",
		"ui.debugSnapshot": "Instantané DOM",
		"ui.debugClear": "Effacer",
		"ui.tour": "Visite",
		"ui.tourStep": "Étape {current} sur {total}",
		"ui.tourDots": "Étapes de la visite",
		"ui.tourGoToStep": "Aller à l’étape {step}",
		"ui.tourSkip": "Passer la visite",
		"ui.tourBack": "Retour",
		"ui.tourNext": "Suivant",
		"ui.tourFinish": "Terminer",
		"ui.tour.step1.title": "Bienvenue dans IDMU",
		"ui.tour.step1.body": "IDMU retire vos propres messages dans la conversation Instagram DM ouverte. Il clique sur la même action Retirer que vous feriez à la main. Les messages retirés disparaissent pour les deux personnes, mais Instagram peut encore garder sa propre copie.",
		"ui.tour.step2.title": "Démarrer et arrêter en sécurité",
		"ui.tour.step2.body": "Cliquez sur \"Retirer tous les DM\" pour démarrer. IDMU parcourt la conversation depuis le message le plus récent et retire vos messages un par un. Pendant l’exécution, le bouton devient \"Arrêter le traitement\" : cliquez dessus pour arrêter proprement après le message en cours.",
		"ui.tour.step3.title": "Suivez chaque étape",
		"ui.tour.step3.body": "La ligne d’état indique ce que fait IDMU : chargement des pages, retrait, ou attente avant une nouvelle tentative. Les compteurs indiquent combien de messages ont été retirés et combien ont échoué. Instagram peut limiter les retraits ; IDMU attend et réessaie.",
		"ui.tour.step4.title": "Visite, nouveautés et débogage",
		"ui.tour.step4.body": "Utilisez Visite pour rouvrir ce guide, Nouveautés pour lire les derniers changements, et Débogage pour ouvrir le journal et copier un rapport en cas de bug.",
		"ui.tour.step5.title": "Prêt à nettoyer une conversation",
		"ui.tour.step5.body": "Ouvrez une conversation, vérifiez que c’est la bonne, puis cliquez sur \"Retirer tous les DM\". Essayez d’abord une petite conversation pour voir comment Instagram réagit.",

		"workflow.loadingNextPage": "Chargement de la page suivante...",
		"workflow.allPagesLoaded": "Toutes les pages sont chargées ({pages} au total).",
		"workflow.noMessagesRetry": "Aucun message détecté, nouvelle tentative ({attempt}/{max})...",
		"workflow.unsending": "Retrait du message... ({count} retiré(s) jusqu'ici)",
		"workflow.stoppedConsecutive": "Arrêté : {count} échecs consécutifs.",
		"workflow.failedRetry": "Échec ({failures}/{max}), nouvelle tentative dans {seconds} s...",
		"workflow.retrying": "Nouvelle tentative dans {seconds} s ({attempt}/{retries})...",

		"badge.unsending": "#{count} retrait en cours",
		"badge.unsent": "#{count} retiré",
		"badge.failed": "#{count} échec",

		"summary.done": { one: "Terminé. {count} message retiré.", other: "Terminé. {count} messages retirés." },
		"summary.aborted": { one: "Interrompu. {count} message retiré.", other: "Interrompu. {count} messages retirés." },
		"summary.errored": { one: "Erreur. {count} message retiré.", other: "Erreur. {count} messages retirés." },

		"instagram.unsend": "Retirer",
		"instagram.cancel": "Annuler",
		"instagram.moreOptions": "Plus d'options",
	};

	/** Generated by scripts/i18n-crowdtranslate.mjs; edit catalogs and run the script instead. */


	const catalogs = { en: en$1, fr };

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
	];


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
	];

	/**
	 * Words of a non-destructive dialog button (cancel, close...), one per UI language.
	 * Used to dismiss a stale dialog and to avoid confirming a destructive action by mistake.
	 */
	const BASE_CANCEL_TEXT_VARIANTS = [
		"cancel", "annuler", "annulla", "abbrechen", "cancelar", "anuluj", "iptal",
		"취소", "キャンセル", "取消", "close", "fermer", "chiudi", "cerrar", "fechar",
		"schließen", "zamknij", "sluiten", "kapat", "закрыть", "отмена", "닫기", "关闭",
	];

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
	function normalizeText$1(text) {
		return (text ?? "").normalize("NFC").replace(/[‘’]/g, "'").replace(/\s+/g, " ").trim().toLocaleLowerCase()
	}

	const UNSEND_TEXT_VARIANTS = [...new Set([
		...BASE_UNSEND_TEXT_VARIANTS,
		...catalogLabels("instagram.unsend").map(normalizeText$1),
	])];

	const MORE_OPTIONS_LABELS = [...new Set([
		...BASE_MORE_OPTIONS_LABELS,
		...catalogLabels("instagram.moreOptions"),
	])];

	/**
	 * Selectors of the "..." (more options) button, built from the localized words above.
	 * Single quotes are escaped so that a label can be written as is.
	 */
	const LABEL_PATTERNS = [
		"[aria-label^='See more options for message']",
		...MORE_OPTIONS_LABELS.map(label => `[aria-label*='${label.replace(/'/g, "\\'")}']`),
	];

	const CANCEL_TEXT_VARIANTS = [...new Set([
		...BASE_CANCEL_TEXT_VARIANTS,
		...catalogLabels("instagram.cancel").map(normalizeText$1),
	])];

	/**
	 * @param {string|null} text
	 * @returns {boolean} true when text is (or contains) a cancel/close label
	 */
	function isCancelText(text) {
		const normalized = normalizeText$1(text);
		return CANCEL_TEXT_VARIANTS.some(label => normalized === label || normalized.includes(label))
	}

	/**
	 * Whether an element is rendered (not hidden, zero-size or display:none).
	 *
	 * @param {Element} element
	 * @returns {boolean}
	 */
	function isVisible(element) {
		if(typeof element.checkVisibility === "function") {
			return element.checkVisibility({ visibilityProperty: true, contentVisibilityAuto: true, opacityProperty: true })
		}
		const rect = element.getBoundingClientRect?.();
		return !rect || (rect.width > 0 && rect.height > 0)
	}

	/**
	 * @param {Document} document
	 * @returns {boolean} true when a dialog, menu or listbox is still open
	 */
	function hasVisibleOverlay(document) {
		return [...document.querySelectorAll("[role=dialog]:not(.idmu-ui), [role=menu], [role=listbox]")].some(isVisible)
	}

	/**
	 * Closes whatever dialog or dropdown is left open by a previous (possibly failed) action.
	 * Prefers Escape to avoid accidentally confirming a destructive dialog.
	 *
	 * @param {Document} document
	 */
	function dismissStaleOverlays(document) {
		const staleDialog = document.querySelector("[role=dialog]:not(.idmu-ui)");
		if(staleDialog) {
			console.debug("[idmu] Dismissing stale dialog via Escape");
			pressEscape(document);
			// If Escape did not close it, click a cancel/close-looking button rather than the first button.
			if(document.querySelector("[role=dialog]:not(.idmu-ui)")) {
				const dialog = document.querySelector("[role=dialog]:not(.idmu-ui)");
				const buttons = [...(dialog?.querySelectorAll("button, [role=button]") || [])];
				const cancel = buttons.find(btn => isCancelText(btn.textContent));
				if(cancel) {
					console.debug("[idmu] Dismissing stale dialog via cancel button");
					cancel.click();
				} else {
					console.debug("[idmu] Stale dialog remains; leaving it to avoid accidental confirm");
				}
			}
		}
		if(document.querySelector("[role=menu], [role=listbox]")) {
			console.debug("[idmu] Dismissing stale menu via Escape");
			pressEscape(document);
			if(document.querySelector("[role=menu], [role=listbox]")) {
				console.debug("[idmu] Stale menu remains after Escape; refusing to reuse it");
			}
		}
	}

	/**
	 * Used after a failed unsend: presses Escape until no dialog is left open (max 2 presses)
	 *
	 * @param {Document} document
	 * @param {function(number): Promise<void>} wait - Resolves after the given milliseconds
	 * @returns {Promise<void>}
	 */
	async function dismissOverlays(document, wait) {
		for(let press = 0; press < 2; press++) {
			pressEscape(document);
			await wait(200);
			if(document.querySelector("[role=dialog]:not(.idmu-ui)") === null) {
				return
			}
		}
		// Last resort: if still open, try a cancel-looking button, never a confirm-looking first button.
		const dialog = document.querySelector("[role=dialog]:not(.idmu-ui)");
		const buttons = [...(dialog?.querySelectorAll("button, [role=button]") || [])];
		const cancel = buttons.find(btn => isCancelText(btn.textContent));
		if(cancel) {
			cancel.click();
			await wait(200);
		}
	}

	/**
	 * @param {Document} document
	 */
	function pressEscape(document) {
		document.body.dispatchEvent(new document.defaultView.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
		document.body.dispatchEvent(new document.defaultView.KeyboardEvent("keyup", { key: "Escape", bubbles: true }));
	}

	const THREAD_PATH_PREFIX = "/direct/t/";

	/**
	 * A conversation of Instagram's direct messages.
	 *
	 * @param {MessagesWrapper} messagesWrapper
	 */
	function Thread(messagesWrapper) {
		WorkflowElement.call(this, messagesWrapper.root);
		this.messagesWrapper = messagesWrapper;
	}
	Thread.prototype = Object.create(WorkflowElement.prototype);
	Thread.prototype.constructor = Thread;

	/**
	 * @param {Window} window
	 * @returns {boolean} whether the browser is on a conversation
	 */
	function isThreadPath(window) {
		return window.location.pathname.startsWith(THREAD_PATH_PREFIX)
	}

	/**
	 * Closes stale dialogs and menus left behind by a previous failed action
	 */
	Thread.prototype.dismissStaleOverlays = function() {
		dismissStaleOverlays(this.root.ownerDocument);
	};

	/**
	 * Finds the scrollable element holding the conversation messages.
	 *
	 * @param {Window} window
	 * @returns {Element|null}
	 */
	function findMessagesWrapper(window) {
		const conversation = window.document.querySelector("[data-pagelet='IGDMessagesList']");
		if(!conversation) {
			return null
		}
		return findScrollableChild(conversation, window)
	}

	/**
	 * Depth first search of the first element that scrolls vertically
	 *
	 * @param {Element} parent
	 * @param {Window}  window
	 * @returns {Element|null}
	 */
	function findScrollableChild(parent, window) {
		for(const child of parent.children) {
			const style = window.getComputedStyle(child);
			// Short conversations fit in the viewport: scrollHeight equals clientHeight, but this is still the scroller.
			if((style.overflowY === "auto" || style.overflowY === "scroll") && child.clientHeight > 0 && child.scrollHeight >= child.clientHeight) {
				return child
			}
			const found = findScrollableChild(child, window);
			if(found) {
				return found
			}
		}
		return null
	}

	/**
	 * Resolves after ms milliseconds, or rejects as soon as signal is aborted.
	 *
	 * @param {number}          ms
	 * @param {AbortSignal}     [signal]
	 * @returns {Promise<void>}
	 */
	function sleep(ms, signal) {
		return new Promise((resolve, reject) => {
			if(signal?.aborted) {
				reject(new Error(`sleep aborted: ${signal.reason}`));
				return
			}
			const onAbort = () => {
				clearTimeout(timer);
				reject(new Error(`sleep aborted: ${signal.reason}`));
			};
			const timer = setTimeout(() => {
				signal?.removeEventListener("abort", onAbort);
				resolve();
			}, ms);
			signal?.addEventListener("abort", onAbort, { once: true });
		})
	}

	/**
	 * Exponential backoff: baseMs, 2*baseMs, 4*baseMs... capped at maxMs
	 *
	 * @param {number} attempt - 1 for the first failure
	 * @param {number} baseMs
	 * @param {number} maxMs
	 * @returns {number}
	 */
	function backoffDelay(attempt, baseMs, maxMs) {
		return Math.min(maxMs, baseMs * Math.pow(2, Math.max(0, attempt - 1)))
	}

	/**
	 * Random delay in the inclusive range [minMs, maxMs]
	 *
	 * @param {number} minMs
	 * @param {number} maxMs
	 * @param {function(): number} [random=Math.random]
	 * @returns {number}
	 */
	function randomDelay(minMs, maxMs, random = Math.random) {
		return minMs + Math.floor(random() * (maxMs - minMs + 1))
	}

	/**
	 * Dispatches pointer and mouse hover events on a target element.
	 * Instagram's React uses pointer events internally; mouse events alone are insufficient.
	 *
	 * @param {Element} target
	 */
	function hoverIn(target) {
		const rect = target.getBoundingClientRect();
		const opts = {
			bubbles: true,
			cancelable: true,
			clientX: rect.x + rect.width / 2,
			clientY: rect.y + rect.height / 2,
			pointerId: 1,
			pointerType: "mouse",
		};
		target.dispatchEvent(new PointerEvent("pointerenter", { ...opts, bubbles: false }));
		target.dispatchEvent(new PointerEvent("pointerover", opts));
		target.dispatchEvent(new PointerEvent("pointermove", opts));
		target.dispatchEvent(new MouseEvent("mouseenter", { ...opts, bubbles: false }));
		target.dispatchEvent(new MouseEvent("mouseover", opts));
		target.dispatchEvent(new MouseEvent("mousemove", opts));
	}

	/**
	 * Dispatches pointer and mouse leave events on a target element.
	 *
	 * @param {Element} target
	 */
	function hoverOut(target) {
		const rect = target.getBoundingClientRect();
		const opts = {
			bubbles: true,
			cancelable: true,
			clientX: rect.x + rect.width / 2,
			clientY: rect.y + rect.height / 2,
			pointerId: 1,
			pointerType: "mouse",
		};
		target.dispatchEvent(new PointerEvent("pointerout", opts));
		target.dispatchEvent(new PointerEvent("pointerleave", { ...opts, bubbles: false }));
		target.dispatchEvent(new MouseEvent("mouseout", opts));
		target.dispatchEvent(new MouseEvent("mouseleave", { ...opts, bubbles: false }));
	}

	const IGNORED_ATTRIBUTE$1 = "data-idmu-ignore";
	const UNSENT_ATTRIBUTE$1 = "data-idmu-unsent";

	/**
	 * A message sent by the current user, as rendered by Instagram.
	 *
	 * Each step of the unsend workflow is an instance method taking the output of
	 * the previous step and an AbortController, so it can be composed with pipe().
	 *
	 * @param {Element} root
	 */
	function Message(root) {
		WorkflowElement.call(this, root);
	}
	Message.prototype = Object.create(WorkflowElement.prototype);
	Message.prototype.constructor = Message;

	/**
	 * @param {string|null} text
	 * @returns {string}
	 */
	function normalizeText(text) {
		return (text ?? "").normalize("NFC").replace(/[‘’]/g, "'").replace(/\s+/g, " ").trim().toLocaleLowerCase()
	}

	/**
	 * @param {string|null} text
	 * @returns {boolean} true when text is one of the localized "Unsend" labels
	 */
	function isUnsendText(text) {
		const normalized = normalizeText(text);
		return UNSEND_TEXT_VARIANTS.some(variant => {
			if(normalized === variant) return true
			// Instagram's menu row renders the label twice in textContent (accessible copy + visible copy).
			return normalized.length > variant.length && normalized.length % variant.length === 0 && normalized === variant.repeat(normalized.length / variant.length)
		})
	}

	/**
	 * Find the action ("...") button of a message row.
	 * Instagram puts the aria-label on a nested SVG/title, so matches are walked up to the nearest button.
	 * Falls back to a case-insensitive scan because CSS attribute selectors are case-sensitive.
	 *
	 * @param {Element} scope
	 * @returns {Element|null}
	 */
	function findActionButton(scope) {
		for(const selector of LABEL_PATTERNS) {
			const element = scope.querySelector(selector);
			if(element) {
				const button = resolveButton(element, scope);
				if(button) {
					return button
				}
			}
		}
		// Case-insensitive aria-label scan: catches localized labels not in LABEL_PATTERNS or case variants.
		const ariaCandidates = scope.querySelectorAll("[aria-label], [aria-haspopup='menu'], [aria-haspopup='true']");
		for(const element of ariaCandidates) {
			const label = (element.getAttribute("aria-label") || "").toLowerCase();
			const hasMenu = element.getAttribute("aria-haspopup") === "menu" || element.getAttribute("aria-haspopup") === "true";
			const looksLikeMore = /more|option|plus|autres|opciones|opzioni|opções|weitere|opti|więcej|meer|daha/.test(label);
			if(!looksLikeMore && !hasMenu) {
				continue
			}
			const button = resolveButton(element, scope);
			if(button) {
				return button
			}
		}
		// Fallback: any role=button/div button with aria-haspopup=menu inside the message row
		return scope.querySelector("[role=button][aria-haspopup='menu'], button[aria-haspopup='menu'], [role=button][aria-haspopup='true']")
	}

	/**
	 * @param {Element} element
	 * @param {Element} scope
	 * @returns {Element|null}
	 */
	function resolveButton(element, scope) {
		const button = element.closest("[role=button]") || element.closest("button");
		if(button && scope.contains(button)) {
			return button
		}
		if(element.tagName === "BUTTON" || element.getAttribute("role") === "button") {
			return element
		}
		return null
	}

	/**
	 * Finds the "Unsend" entry of an open actions menu.
	 * Prefers menu/menuitem scopes, but also accepts exact text matches elsewhere
	 * because Instagram menu markup varies.
	 *
	 * @param {Document} document
	 * @param {Node[]}   [nodes] - Nodes to search first (added by a mutation)
	 * @returns {Element|undefined}
	 */
	const MENU_CANDIDATE_SELECTOR = "[role=menuitem], [role=menu] span, [role=menu] div, [role=menu] button, [role=menu] [role=button], [role=dialog]:not(.idmu-ui) button, [role=dialog]:not(.idmu-ui) [role=button]";
	const OVERLAY_SELECTOR = "[role=menu], [role=listbox], [role=dialog]:not(.idmu-ui)";

	/**
	 * Records which overlays and menu candidates are already visible, so that a lookup after a click
	 * cannot pick an item from a stale menu or dialog left open by another message.
	 *
	 * @param {Document} document
	 * @returns {{ overlays: Map<Element, boolean>, items: Map<Element, boolean> }}
	 */
	function snapshotVisibleOverlays(document) {
		const overlays = new Map();
		for(const overlay of document.querySelectorAll(OVERLAY_SELECTOR)) {
			overlays.set(overlay, isVisible(overlay));
		}
		const items = new Map();
		for(const item of document.querySelectorAll(MENU_CANDIDATE_SELECTOR)) {
			items.set(item, isVisible(item));
		}
		return { overlays, items }
	}

	/**
	 * @param {Element} element
	 * @param {{ overlays: Map<Element, boolean>, items: Map<Element, boolean> }|null} before
	 * @returns {boolean} true when the element did not come from an overlay that was already visible
	 */
	function isFreshItem(element, before) {
		if(!before) {
			return true
		}
		if(before.items.get(element) === true && isVisible(element)) {
			return false
		}
		const overlay = element.closest?.(OVERLAY_SELECTOR);
		if(overlay && before.overlays.get(overlay) === true) {
			return false
		}
		return true
	}

	function findUnsendMenuItem(document, nodes = [], before = null) {
		const seen = new Set();
		const candidates = [];
		const pushAll = (root) => {
			if(!root || root.nodeType !== 1) {
				return
			}
			if(root.matches?.("[role=menuitem], [role=menu] [role=button], [role=menu] span, [role=menu] div, [role=dialog]:not(.idmu-ui) button, [role=dialog]:not(.idmu-ui) [role=button]")) {
				candidates.push(root);
			}
			for(const el of root.querySelectorAll?.("[role=menuitem], [role=menu] span, [role=menu] div, [role=menu] button, [role=menu] [role=button], [role=dialog]:not(.idmu-ui) button, [role=dialog]:not(.idmu-ui) [role=button]") || []) {
				candidates.push(el);
			}
		};
		for(const node of nodes) {
			pushAll(node);
		}
		pushAll(document.body);
		for(const element of candidates) {
			if(seen.has(element)) {
				continue
			}
			seen.add(element);
			if(!isFreshItem(element, before)) {
				continue
			}
			if(!isUnsendText(element.textContent)) {
				continue
			}
			// Prefer the most clickable element: menuitem/button itself, else a small text node.
			if(element.getAttribute?.("role") === "menuitem" || element.tagName === "BUTTON" || element.getAttribute?.("role") === "button") {
				return element
			}
			if(element.firstChild?.nodeType === 3) {
				return element
			}
			// Accept leaf-ish elements whose normalized text is just the label.
			const directText = normalizeText(element.textContent);
			if(UNSEND_TEXT_VARIANTS.includes(directText)) {
				return element
			}
		}
		return undefined
	}

	/**
	 * Pick the confirmation button in the unsend dialog. Prefer a button whose text
	 * matches an unsend label; avoid Cancel/Close; fall back to the last non-cancel button.
	 *
	 * @param {Document} document
	 * @returns {Element|null}
	 */
	function pickConfirmButton(dialog) {
		const buttons = [...dialog.querySelectorAll("button, [role=button]")].filter(btn => {
			const rect = btn.getBoundingClientRect?.();
			return !rect || (rect.width > 0 && rect.height > 0)
		});
		const unsendMatch = buttons.find(btn => isUnsendText(btn.textContent));
		if(unsendMatch) {
			return unsendMatch
		}
		const nonCancel = buttons.filter(btn => !isCancelText(btn.textContent));
		if(nonCancel.length > 0) {
			return nonCancel[nonCancel.length - 1]
		}
		return buttons[0] || null
	}

	/**
	 * @param {Document} document
	 * @param {Element}  [exclude] - element whose dialog must not be picked (the actions menu itself is a role=dialog)
	 * @returns {Element|null}
	 */
	function findConfirmUnsendButton(document, exclude = null, before = null) {
		const dialogs = [...document.querySelectorAll("[role=dialog]:not(.idmu-ui)")]
			.filter(dialog => !exclude || !dialog.contains(exclude))
			.filter(dialog => !before || before.overlays.get(dialog) !== true);
		for(const dialog of dialogs.reverse()) {
			const button = pickConfirmButton(dialog);
			if(button) {
				return button
			}
		}
		return null
	}

	/**
	 * The message row and its descendants (up to maxDepth): Instagram's React listens for hover at several levels.
	 *
	 * @param {Element} root
	 * @param {number}  [maxDepth=8]
	 * @returns {Element[]}
	 */
	function collectHoverTargets(root, maxDepth = 8) {
		const targets = [root];
		const walk = (element, depth) => {
			if(depth > maxDepth) {
				return
			}
			for(const child of element.children) {
				targets.push(child);
				walk(child, depth + 1);
			}
		};
		walk(root, 0);
		return targets
	}

	/**
	 * Makes the action button appear by hovering the message.
	 * Hover is flaky, so it is attempted a few times before falling back to waiting for the button.
	 *
	 * @param {any}             _ - Unused, output of the previous step
	 * @param {AbortController} abortController
	 * @returns {Promise<Element>}
	 */
	function dbg(root, level, message, data) {
		root?.ownerDocument?.defaultView?.__idmuDebug?.log?.[level]?.(message, data);
	}

	Message.prototype.showActionsMenuButton = async function(_, abortController) {
		const doc = this.root.ownerDocument;
		const hoverTargets = collectHoverTargets(this.root);
		dismissStaleOverlays(doc);
		if(hasVisibleOverlay(doc)) {
			dbg(this.root, "warn", "A stale overlay is still visible before opening the actions menu");
		}
		this.root.scrollIntoView?.({ block: "center", inline: "nearest" });
		for(let attempt = 0; attempt < 3; attempt++) {
			hoverTargets.forEach(target => hoverIn(target));
			await sleep(120, abortController.signal);
			const button = findActionButton(this.root);
			if(button) {
				dbg(this.root, "debug", "Action button found", { attempt, aria: button.getAttribute?.("aria-label") || null });
				return button
			}
			const labels = [...this.root.querySelectorAll("[aria-label]")].map(el => el.getAttribute("aria-label")).slice(0, 12);
			console.debug("[idmu] showActionsMenuButton: no button on attempt", attempt, { labels });
			dbg(this.root, "warn", "Action button not found on hover attempt", { attempt, labels, text: (this.root.textContent || "").replace(/\s+/g, " ").trim().slice(0, 80) });
			hoverOut(this.root);
			await sleep(60, abortController.signal);
		}
		hoverTargets.forEach(target => hoverIn(target));
		dbg(this.root, "warn", "Waiting for action button via MutationObserver", { timeoutMs: WorkflowElement.TIMEOUT_MS });
		return this.waitForElement(this.root, () => findActionButton(this.root), abortController)
	};

	/**
	 * Clicks the action button and waits for the "Unsend" menu entry.
	 *
	 * @param {Element}         actionButton
	 * @param {AbortController} abortController
	 * @returns {Promise<Element>}
	 */
	Message.prototype.openActionsMenu = function(actionButton, abortController) {
		const doc = this.root.ownerDocument;
		const before = snapshotVisibleOverlays(doc);
		dbg(this.root, "debug", "Clicking action button, waiting for Unsend menu item");
		return this.clickElementAndWaitFor(actionButton, doc.body, (mutations) => {
			const nodes = mutations ? mutations.flatMap(mutation => [...mutation.addedNodes]) : [];
			const item = findUnsendMenuItem(doc, nodes, before);
			if(item) {
				dbg(this.root, "debug", "Unsend menu item found", { text: (item.textContent || "").trim().slice(0, 40) });
			}
			return item
		}, abortController)
	};

	/**
	 * Clicks "Unsend" and waits for the confirmation dialog.
	 *
	 * @param {Element}         unsendButton
	 * @param {AbortController} abortController
	 * @returns {Promise<Element>}
	 */
	Message.prototype.openConfirmUnsendModal = function(unsendButton, abortController) {
		const doc = this.root.ownerDocument;
		const before = snapshotVisibleOverlays(doc);
		dbg(this.root, "debug", "Clicking Unsend menu item, waiting for confirmation dialog");
		return this.clickElementAndWaitFor(unsendButton, doc.body, () => {
			const confirmationDialog = [...doc.querySelectorAll("[role=dialog]:not(.idmu-ui)")]
				.find(dialog => !dialog.contains(unsendButton) && before.overlays.get(dialog) !== true);
			const btn = findConfirmUnsendButton(doc, unsendButton, before) || confirmationDialog?.querySelector("button, [role=button]");
			if(btn) {
				dbg(this.root, "debug", "Confirm dialog button found", { text: (btn.textContent || "").trim().slice(0, 40) });
			}
			return btn
		}, abortController)
	};

	/**
	 * Clicks the confirm button and waits for the dialog to close.
	 *
	 * @param {Element}         dialogButton
	 * @param {AbortController} abortController
	 * @returns {Promise<boolean>}
	 */
	Message.prototype.confirmUnsend = function(dialogButton, abortController) {
		const doc = this.root.ownerDocument;
		const dialog = dialogButton.closest?.("[role=dialog]:not(.idmu-ui)");
		const confirmButton = dialog ? (pickConfirmButton(dialog) || dialogButton) : dialogButton;
		dbg(this.root, "debug", "Clicking confirm unsend button", { text: (confirmButton.textContent || "").trim().slice(0, 40) });
		// Newly sent messages can take several seconds for Instagram to confirm the unsend.
		return this.clickElementAndWaitFor(confirmButton, doc.body, () => !dialog || !dialog.isConnected || !this.exists(), abortController, 15000)
	};

	/**
	 * @returns {boolean} true while the message is still rendered
	 */
	Message.prototype.exists = function() {
		if(!this.root.isConnected) {
			return false
		}
		// Instagram can keep the row wrapper connected but empty after unsending, and our own badge may stay inside it.
		return Boolean(this.root.querySelector("[role=none], [role=presentation]"))
	};

	Message.prototype.isUnsent = function() {
		return this.root.hasAttribute(UNSENT_ATTRIBUTE$1)
	};

	Message.prototype.markUnsent = function() {
		this.root.setAttribute(UNSENT_ATTRIBUTE$1, "");
	};

	/**
	 * Prevents the message from being picked again during the current scan
	 */
	Message.prototype.markIgnored = function() {
		this.root.setAttribute(IGNORED_ATTRIBUTE$1, "");
	};

	/**
	 * Lets a failed message be picked again
	 */
	Message.prototype.clearIgnored = function() {
		this.root.removeAttribute(IGNORED_ATTRIBUTE$1);
	};

	const IGNORED_ATTRIBUTE = "data-idmu-ignore";
	const UNSENT_ATTRIBUTE = "data-idmu-unsent";
	const MAX_SCAN_PASSES = 3;
	/** How long to wait at the top for older messages to start loading */
	const TOP_LOAD_WAIT_MS = 1500;
	const TOP_LOAD_POLL_MS = 100;

	/**
	 * The scrollable container holding the messages of a thread.
	 *
	 * Instagram uses flex-direction: column-reverse on this container: scrollTop=0 is the
	 * newest message and the oldest messages are reached with negative scrollTop values.
	 * Normal layouts are supported as well.
	 *
	 * @param {Element} root
	 */
	function MessagesWrapper(root) {
		WorkflowElement.call(this, root);
		this.lastScrollTop = null;
	}
	MessagesWrapper.prototype = Object.create(WorkflowElement.prototype);
	MessagesWrapper.prototype.constructor = MessagesWrapper;

	/**
	 * @returns {boolean}
	 */
	MessagesWrapper.prototype.isColumnReversed = function() {
		return this.root.ownerDocument.defaultView.getComputedStyle(this.root).flexDirection === "column-reverse"
	};

	/**
	 * Finds the next message sent by the current user that can be unsent, scrolling the
	 * container when needed. Messages are looked for from the newest to the oldest.
	 *
	 * The returned message is marked as ignored so that the next call returns another one.
	 *
	 * @param {AbortController} abortController
	 * @returns {Promise<Message|false>} false when no message is left
	 */
	MessagesWrapper.prototype.findNextMessage = async function(abortController) {
		const root = this.root;
		const window = root.ownerDocument.defaultView;
		const fromElement = () => {
			const element = getFirstVisibleMessage(root, abortController, window);
			return element ? new Message(element) : undefined
		};

		// Messages already in the viewport (short chats, or the DOM shrank after an unsend)
		const visible = fromElement();
		if(visible) {
			return visible
		}

		const reversed = this.isColumnReversed();
		const minScroll = -(root.scrollHeight - root.clientHeight);
		const maxScroll = root.scrollHeight - root.clientHeight;
		const range = reversed ? Math.abs(minScroll) : maxScroll;
		const step = range < 500 ? 30 : 150;

		for(let pass = 0; pass < MAX_SCAN_PASSES; pass++) {
			let start;
			let floor;
			if(reversed) {
				// Clamp to the current range: the container may have shrunk since the last scan
				start = pass === 0 && this.lastScrollTop !== null ? Math.min(0, Math.max(this.lastScrollTop, minScroll)) : 0;
				floor = minScroll;
			} else {
				start = pass === 0 && this.lastScrollTop !== null ? Math.min(this.lastScrollTop, maxScroll) : maxScroll;
				floor = 1;
			}
			console.debug(`findNextMessage pass=${pass} reversed=${reversed} start=${start} floor=${floor} step=${step}`);
			for(let position = Math.max(floor, start); position >= floor; position -= step) {
				if(abortController.signal.aborted) {
					return false
				}
				this.lastScrollTop = position;
				root.scrollTop = position;
				root.dispatchEvent(new window.Event("scroll"));
				await sleep(5, abortController.signal);
				const message = fromElement();
				if(message) {
					return message
				}
			}
			// Nothing found in this pass: the DOM may have changed, start again from the beginning
			this.lastScrollTop = null;
		}
		return false
	};

	/**
	 * Scrolls to the oldest messages so that Instagram loads the previous page.
	 *
	 * @param {AbortController} abortController
	 * @returns {Promise<boolean>} true when there is no older page left
	 */
	MessagesWrapper.prototype.loadMore = async function(abortController) {
		const root = this.root;
		const signal = abortController.signal;
		const reversed = this.isColumnReversed();
		const scrollToTop = reversed ? -(root.scrollHeight - root.clientHeight) : 0;
		const isAtTop = () => reversed ? root.scrollTop <= scrollToTop + 5 : root.scrollTop === 0;

		const beforeScroll = root.scrollTop;
		const beforeHeight = root.scrollHeight;
		root.scrollTop = scrollToTop;

		// Short chat: everything fits in the viewport
		if(beforeScroll === 0 && root.scrollHeight <= root.clientHeight + 50) {
			console.debug("loadMore: chat fits in viewport, nothing to load");
			return true
		}

		if(isAtTop()) {
			// Give Instagram time to start loading older messages: poll for a loader or new content
			// instead of trusting a single short wait.
			let loader = null;
			const startedAt = Date.now();
			do {
				await sleep(TOP_LOAD_POLL_MS, signal);
				loader = findVisibleLoader(root);
				if(loader || root.scrollHeight > beforeHeight) {
					break
				}
			} while(Date.now() - startedAt < TOP_LOAD_WAIT_MS)
			if(loader) {
				console.debug("loadMore: loader visible after scroll, waiting for its removal");
				await waitUntil(root, () => findVisibleLoader(root) === null, 5000, abortController);
				const grew = root.scrollHeight > beforeHeight;
				console.debug(`loadMore: loader phase done, content ${grew ? "grew" : "did not grow"}`);
				return !grew
			}
			if(root.scrollHeight <= beforeHeight) {
				console.debug("loadMore: at top, no loader, no new content: reached last page");
				return true
			}
		}

		// Not at top yet: wait (max 3s) for a loader, scrolling again while none shows up
		const loader = await waitUntil(root, () => {
			if(findVisibleLoader(root) === null) {
				root.scrollTop = scrollToTop;
			}
			return findVisibleLoader(root)
		}, 3000, abortController);
		if(loader) {
			console.debug("loadMore: found loader, standing by until it is removed (max 5s)");
			await waitUntil(root, () => findVisibleLoader(root) === null, 5000, abortController);
		}
		const atTop = isAtTop();
		console.debug(`loadMore: scrollTop is ${root.scrollTop}, ${atTop ? "reached last page" : "not last page"}`);
		return atTop
	};

	/**
	 * Resolves with the element or true matched by getElement, or undefined on timeout/abort
	 *
	 * @param {Element}         root
	 * @param {function}        getElement
	 * @param {number}          timeoutMs
	 * @param {AbortController} abortController
	 * @returns {Promise<any>}
	 */
	async function waitUntil(root, getElement, timeoutMs, abortController) {
		try {
			return await waitForElementWithTimeout(root, getElement, timeoutMs, abortController)
		} catch(error) {
			console.debug(error.message);
			return undefined
		}
	}

	/**
	 * A message row holds its content in a role=none or role=presentation child.
	 * Rows are never the container: their own children (bubbles) would otherwise win on child count.
	 *
	 * @param {Element} element
	 * @returns {boolean}
	 */
	function isRow(element) {
		return [...element.children].some(child => child.getAttribute("role") === "none" || child.getAttribute("role") === "presentation")
	}

	/**
	 * Finds the element holding the message rows: the element (within 3 levels, rows excluded) with the most children
	 *
	 * @param {Element} scrollable
	 * @returns {Element}
	 */
	function getMessagesInnerContainer(scrollable) {
		let best = scrollable;
		let bestCount = scrollable.children.length;
		const search = (element, depth) => {
			if(depth > 3) {
				return
			}
			for(const child of element.children) {
				if(isRow(child)) {
					continue
				}
				if(child.children.length > bestCount) {
					best = child;
					bestCount = child.children.length;
				}
				search(child, depth + 1);
			}
		};
		search(scrollable, 0);
		return best
	}

	const OWN_MESSAGE_LABEL_RE = /\b(you sent|your message|vous avez envoyé|votre message|tu as envoyé|hai inviato|tu mensaje|enviaste|deine nachricht|du hast gesendet|sua mensagem|você enviou)\b/i;
	const END_ALIGNMENTS = new Set(["flex-end", "end", "flow-end"]);

	/**
	 * Heuristically determine whether a message row was sent by the current user.
	 * Instagram has changed layout multiple times; we use several signals.
	 *
	 * @param {Element} element
	 * @param {Window}  window
	 * @returns {boolean}
	 */
	function isSentByCurrentUser(element, window) {
		// Strong signal: aria-labels on action buttons often include "your message"/localized equivalent.
		for(const el of element.querySelectorAll("[aria-label]")) {
			const label = el.getAttribute("aria-label") || "";
			if(OWN_MESSAGE_LABEL_RE.test(label)) return true
		}

		// Text signal: some layouts include "You sent"/localized marker.
		const text = (element.textContent || "").replace(/\s+/g, " ").trim();
		if(/\b(you sent|vous avez envoyé)\b/i.test(text.slice(0, 120))) return true

		// Layout signal: right-aligned content (flex-end / flow-end / self-end / auto margin).
		// Checked before the "message from" label: in French, own rows also say "message de <me>".
		const queue = [{ node: element, depth: 0 }];
		while(queue.length > 0) {
			const { node, depth } = queue.shift();
			const style = window.getComputedStyle(node);
			if(END_ALIGNMENTS.has(style.justifyContent) || END_ALIGNMENTS.has(style.alignSelf)) return true
			if(style.marginLeft === "auto" && style.marginRight !== "auto") return true
			if(depth < 10) {
				for(const child of node.children) queue.push({ node: child, depth: depth + 1 });
			}
		}

		return false
	}

	/**
	 * Returns the first (newest) message in view that was sent by us and was not processed yet.
	 * The returned element is flagged as ignored.
	 *
	 * @param {Element}         root
	 * @param {AbortController} abortController
	 * @param {Window}          window
	 * @returns {Element|undefined}
	 */
	/**
	 * @param {Element} element
	 * @returns {boolean}
	 */
	function hasMessageContent(element) {
		return Boolean(element.querySelector("[role=none], [role=presentation]"))
	}

	/**
	 * Instagram groups consecutive messages from the same sender in one row wrapper.
	 * Split such a wrapper into its individual message units so one unsent message
	 * does not hide the others. Direct children of the container stay single units.
	 *
	 * @param {Element} innerContainer
	 * @returns {Element[]}
	 */
	function getMessageUnits(innerContainer) {
		const units = [];
		for(const row of innerContainer.children) {
			if(isRow(row)) {
				units.push(row);
				continue
			}
			const children = [...row.children].filter(hasMessageContent);
			if(children.length > 0) {
				units.push(...children);
			} else {
				units.push(row);
			}
		}
		return units
	}

	function getFirstVisibleMessage(root, abortController, window) {
		const innerContainer = getMessagesInnerContainer(root);
		const candidates = getMessageUnits(innerContainer)
			.filter(element => {
				if(element.hasAttribute(IGNORED_ATTRIBUTE) || element.hasAttribute(UNSENT_ATTRIBUTE)) {
					return false
				}
				return hasMessageContent(element) && isSentByCurrentUser(element, window)
			})
			.reverse();
		for(const element of candidates) {
			if(abortController.signal.aborted) {
				break
			}
			if(element.checkVisibility && element.checkVisibility({ visibilityProperty: true, contentVisibilityAuto: true, opacityProperty: true }) === false) {
				continue
			}
			const rect = element.getBoundingClientRect();
			// Tall messages can start above the viewport while still being visible: test the bottom edge
			if(rect.y + rect.height < 0 || rect.height === 0) {
				continue
			}
			element.setAttribute(IGNORED_ATTRIBUTE, "");
			return element
		}
		return undefined
	}

	/**
	 * @param {Element} root
	 * @returns {Element|null} the visible progress bar inside root, if any
	 */
	function findVisibleLoader(root) {
		const rootRect = root.getBoundingClientRect();
		for(const bar of root.querySelectorAll("[role=progressbar]")) {
			const rect = bar.getBoundingClientRect();
			if(rect.height > 0 && rect.y >= rootRect.y - 100 && rect.y <= rootRect.y + rootRect.height + 100) {
				return bar
			}
		}
		return null
	}

	/**
	 * Detects whether the current page is a conversation.
	 *
	 * @param {Window} window
	 * @returns {Thread|null} null when the page is not a conversation
	 * @throws {Error} when on a conversation but its messages container cannot be found
	 */
	function discoverThread(window) {
		if(!isThreadPath(window)) {
			return null
		}
		const scrollable = findMessagesWrapper(window);
		if(scrollable === null) {
			throw new Error("Unable to find messages wrapper, the query selector might be out of date. Please open an issue: https://github.com/thoughtsunificator/instagram-dm-unsender/issues/new?template=bug_report.md")
		}
		return new Thread(new MessagesWrapper(scrollable))
	}

	/**
	 * Watches the page and emits "enter" (thread), "leave" (thread) and "error" (Error) events.
	 *
	 * @param {Window}   window
	 * @param {function(Window): Thread|null} [discover=discoverThread]
	 */
	function PageNavigation(window, discover = discoverThread) {
		Observable.call(this);
		this.window = window;
		this.discover = discover;
		this.current = null;
		this.errored = false;
		this.currentPath = null;
		this.observer = new MutationObserver(() => this.check());
		this.onPopState = () => this.check();
	}
	PageNavigation.prototype = Object.create(Observable.prototype);
	PageNavigation.prototype.constructor = PageNavigation;

	PageNavigation.prototype.start = function() {
		this.observer.observe(this.window.document.body, { childList: true, subtree: true });
		this.window.addEventListener("popstate", this.onPopState);
		this.window.addEventListener("hashchange", this.onPopState);
		this.currentPath = this.window.location.pathname;
		this.check();
	};

	PageNavigation.prototype.stop = function() {
		this.observer.disconnect();
		this.window.removeEventListener("popstate", this.onPopState);
		this.window.removeEventListener("hashchange", this.onPopState);
		if(this.current) {
			const previous = this.current;
			this.current = null;
			this.currentPath = null;
			this.emit("leave", previous);
		}
	};

	/**
	 * Compares the page with the last known state and emits what changed
	 */
	PageNavigation.prototype.check = function() {
		let thread;
		try {
			thread = this.discover(this.window);
			this.errored = false;
		} catch(error) {
			if(!this.errored) {
				this.errored = true;
				this.emit("error", error);
			}
			return
		}
		// A thread switch can reuse the same container for another conversation, so the path is part of the identity.
		const path = this.window.location.pathname;
		const unchanged = (this.current === null && thread === null) || (this.current && thread && this.current.root === thread.root && this.currentPath === path);
		if(unchanged) {
			return
		}
		if(this.current) {
			const previous = this.current;
			this.current = null;
			this.currentPath = null;
			this.emit("leave", previous);
		}
		if(thread) {
			this.current = thread;
			this.currentPath = path;
			this.emit("enter", thread);
		}
	};

	/**
	 * Counters and states of a workflow. Every change is emitted on the owner
	 * workflow as a "metrics" event so that the UI can reflect progress.
	 *
	 * @param {Observable} owner - Anything with an emit(name, payload) method
	 */
	function WorkflowMetrics(owner) {
		this.owner = owner;
		this.counters = {};
		this.state = null;
	}

	/**
	 * @param {string} name
	 * @param {number} [amount=1]
	 * @returns {number} the new value
	 */
	WorkflowMetrics.prototype.count = function(name, amount = 1) {
		this.counters[name] = (this.counters[name] ?? 0) + amount;
		this.owner.emit("metrics", { type: "counter", name, value: this.counters[name] });
		return this.counters[name]
	};

	/**
	 * @param {string|null} name - null clears the state
	 */
	WorkflowMetrics.prototype.setState = function(name = null) {
		this.state = name;
		this.owner.emit("metrics", { type: "state", name, value: name });
	};

	/** @module i18n Translates IDMU's own strings into the language of the page, falling back to English */


	const en = catalogs.en;

	/**
	 * Catalogs by locale. Adding a language means adding a file in ./locales/ and an entry here.
	 * Every key of `en` is the source of truth: a missing key in another catalog falls back to English.
	 */
	const LOCALES = catalogs;

	const FALLBACK_LOCALE = "en";

	/**
	 * Turns a list of language tags (as found in <html lang> or navigator.languages) into a catalog key.
	 * "fr-CA" tries "fr-ca" then "fr", "zh-Hant-TW" tries "zh-hant-tw", "zh-hant", then "zh".
	 *
	 * @param {string[]} candidates - Language tags, by order of preference
	 * @param {object}   [catalogMap=LOCALES]
	 * @returns {string} key of the matching catalog, FALLBACK_LOCALE when none matches
	 */
	function resolveLocale(candidates, catalogMap = LOCALES) {
		const available = new Map(Object.keys(catalogMap).map(key => [key.toLowerCase(), key]));
		for(const candidate of candidates) {
			if(typeof candidate !== "string" || candidate === "") {
				continue
			}
			const parts = candidate.toLowerCase().split(/[-_]/);
			for(let length = parts.length; length > 0; length--) {
				const match = available.get(parts.slice(0, length).join("-"));
				if(match) {
					return match
				}
			}
		}
		return FALLBACK_LOCALE
	}

	/**
	 * @returns {string[]} language tags of the page, then of the browser
	 */
	function detectCandidates() {
		const candidates = [];
		const doc = globalThis.document;
		if(doc?.documentElement?.lang) {
			candidates.push(doc.documentElement.lang);
		}
		const nav = globalThis.navigator;
		if(nav?.languages) {
			candidates.push(...nav.languages);
		}
		if(nav?.language) {
			candidates.push(nav.language);
		}
		return candidates
	}

	/**
	 * @returns {string} catalog key in use
	 */
	function currentLocale() {
		return resolveLocale(detectCandidates())
	}

	/**
	 * Translates a key and fills its {placeholders}.
	 *
	 * A message may be a plain string or an object keyed by CLDR plural category (zero, one, two, few, many, other),
	 * selected with `vars.count` through Intl.PluralRules, so that every language gets the right plural form.
	 *
	 * @param {string} key
	 * @param {object} [vars] - Placeholder values, `count` also selects the plural form
	 * @returns {string}
	 */
	function t(key, vars = {}) {
		const locale = currentLocale();
		let message = LOCALES[locale]?.[key] ?? en[key];
		if(message === undefined) {
			return key
		}
		if(Array.isArray(message)) {
			return message.map(item => typeof item === "string" ? item.replace(/\{(\w+)\}/g, (placeholder, name) => (name in vars ? String(vars[name]) : placeholder)) : item)
		}
		if(typeof message === "object") {
			const category = new Intl.PluralRules(locale).select(Number(vars.count ?? 0));
			message = message[category] ?? message.other;
		}
		return String(message).replace(/\{(\w+)\}/g, (placeholder, name) => (name in vars ? String(vars[name]) : placeholder))
	}

	/**
	 * Thrown when a workflow is aborted (user stop, parent failure, timeout...)
	 *
	 * @param {any} reason
	 * @returns {Error}
	 */
	function WorkflowAbortedError(reason) {
		const error = new Error(`Workflow aborted: ${reason}`);
		error.name = "WorkflowAbortedError";
		return error
	}

	/**
	 * Base class of every workflow.
	 *
	 * A workflow is a unit of work that can be aborted, retried with backoff,
	 * composed with pipe() and that reports progress through its events:
	 *  - "metrics" ({ type, name, value })
	 *  - "status"  (string, human readable)
	 *
	 * Child workflows share the AbortController of their parent so that stopping the parent stops everything.
	 *
	 * @param {AbortController} [abortController]
	 */
	function Workflow(abortController = new AbortController()) {
		Observable.call(this);
		this.abortController = abortController;
		this.metrics = new WorkflowMetrics(this);
	}
	Workflow.prototype = Object.create(Observable.prototype);
	Workflow.prototype.constructor = Workflow;

	/**
	 * @returns {Promise<any>}
	 */
	Workflow.prototype.run = function() {
		return Promise.reject(new Error("Not implemented"))
	};

	/**
	 * @param {string} [reason]
	 */
	Workflow.prototype.abort = function(reason = "aborted") {
		this.abortController.abort(reason);
	};

	/**
	 * @returns {boolean}
	 */
	Workflow.prototype.isAborted = function() {
		return this.abortController.signal.aborted
	};

	/**
	 * @throws {Error} WorkflowAbortedError when the workflow was aborted
	 */
	Workflow.prototype.throwIfAborted = function() {
		if(this.isAborted()) {
			throw WorkflowAbortedError(this.abortController.signal.reason)
		}
	};

	/**
	 * @param {string} text
	 */
	Workflow.prototype.setStatus = function(text) {
		this.emit("status", text);
	};

	/**
	 * Runs task until it succeeds, retrying with exponential backoff.
	 * The last error is rethrown when retries are exhausted. Aborting stops immediately.
	 *
	 * @param {function(): Promise<any>} task
	 * @param {object}   [options]
	 * @param {number}   [options.retries=3]       - Retries after the first attempt
	 * @param {number}   [options.baseMs=3000]
	 * @param {number}   [options.maxMs=60000]
	 * @param {function(Error, number): void} [options.onFailure] - Called with (error, attempt)
	 * @returns {Promise<any>}
	 */
	Workflow.prototype.withBackoff = async function(task, { retries = 3, baseMs = 3000, maxMs = 60000, onFailure } = {}) {
		for(let attempt = 1; ; attempt++) {
			this.throwIfAborted();
			try {
				return await task()
			} catch(error) {
				if(error?.name === "WorkflowAbortedError" || this.isAborted()) {
					throw error
				}
				if(onFailure) {
					onFailure(error, attempt);
				}
				if(attempt > retries) {
					throw error
				}
				const delay = backoffDelay(attempt, baseMs, maxMs);
				this.metrics.count("retry");
				this.metrics.count("backoffMs", delay);
				this.setStatus(t("workflow.retrying", { seconds: (delay / 1000).toFixed(0), attempt, retries }));
				await sleep(delay, this.abortController.signal);
			}
		}
	};

	/**
	 * Attaches a child workflow so that its status and metrics also appear on this workflow.
	 * Child counters are mirrored on this workflow's metrics; parent listeners see every event.
	 *
	 * @param {Workflow} child
	 * @returns {Workflow} the child
	 */
	Workflow.prototype.attachChild = function(child) {
		child.on("status", text => this.setStatus(text));
		child.on("metrics", metric => {
			if(metric.type === "counter") {
				this.metrics.counters[metric.name] = metric.value;
			} else if(metric.type === "state") {
				this.metrics.state = metric.name;
			}
			this.emit("metrics", metric);
		});
		return child
	};

	/**
	 * Attaches a child workflow and runs it. Its status and metrics are forwarded to this workflow.
	 *
	 * @param {Workflow} child
	 * @returns {Promise<any>} the child result
	 */
	Workflow.prototype.runChild = function(child) {
		return this.attachChild(child).run()
	};

	/**
	 * Sleep that is cut short (and throws) when the workflow is aborted
	 *
	 * @param {number} ms
	 * @returns {Promise<void>}
	 */
	Workflow.prototype.wait = function(ms) {
		return sleep(ms, this.abortController.signal)
	};

	/**
	 * Runs steps one after the other. Each step receives the previous result and the abort controller.
	 *
	 * @param {AbortController} abortController
	 * @param {Array<function(any, AbortController): any>} steps
	 * @param {any} [initial]
	 * @returns {Promise<any>}
	 */
	function pipe(abortController, steps, initial) {
		return steps.reduce(async (previous, step) => {
			const value = await previous;
			if(abortController.signal.aborted) {
				throw WorkflowAbortedError(abortController.signal.reason)
			}
			return step(value, abortController)
		}, Promise.resolve(initial))
	}

	/** Poll interval and maximum time given to Instagram to remove the message from the DOM after confirmation */
	const VALIDATION_POLL_MS = 250;
	const VALIDATION_TIMEOUT_MS = 5000;

	/**
	 * @param {string} message
	 * @param {Error}  [cause]
	 * @returns {Error}
	 */
	function FailedWorkflowError(message, cause) {
		const error = new Error(message, { cause });
		error.name = "FailedWorkflowError";
		return error
	}

	/**
	 * The unsend flow ran without error but the message is still rendered afterwards (likely a rate limit)
	 *
	 * @param {string} message
	 * @returns {Error}
	 */
	function LateFailureWorkflowError(message) {
		const error = new Error(message);
		error.name = "LateFailureWorkflowError";
		return error
	}

	/**
	 * Runs the four UI steps that unsend a message: actions button, actions menu, confirmation dialog, confirm.
	 *
	 * Throws FailedWorkflowError when any step fails. The overlays left open are then dismissed and
	 * the message is ignored for the rest of the scan.
	 *
	 * @param {Message}         message
	 * @param {AbortController} [abortController]
	 */
	function MessageUnsend(message, abortController) {
		Workflow.call(this, abortController);
		this.message = message;
	}
	MessageUnsend.prototype = Object.create(Workflow.prototype);
	MessageUnsend.prototype.constructor = MessageUnsend;

	/**
	 * @returns {Promise<void>}
	 */
	MessageUnsend.prototype.run = async function() {
		const { message } = this;
		const document = message.root.ownerDocument;
		try {
			await pipe(this.abortController, [
				(_, ac) => message.showActionsMenuButton(_, ac),
				(actionButton, ac) => message.openActionsMenu(actionButton, ac),
				(unsendButton, ac) => message.openConfirmUnsendModal(unsendButton, ac),
				(dialogButton, ac) => message.confirmUnsend(dialogButton, ac),
			]);
		} catch(error) {
			if(this.isAborted()) {
				message.clearIgnored();
				throw error
			}
			console.error(error);
			message.markIgnored();
			await dismissOverlays(document, (ms) => sleep(ms));
			throw FailedWorkflowError("Failed to execute the unsend flow for this message", error)
		}
	};

	/**
	 * Verifies that Instagram actually removed the message: a message that is still rendered
	 * after the confirmation means the server did not accept the unsend.
	 *
	 * @param {Message}         message
	 * @param {AbortController} [abortController]
	 * @param {object}          [options]
	 * @param {number}          [options.pollMs]
	 * @param {number}          [options.timeoutMs]
	 */
	function MessageValidateUnsend(message, abortController, options = {}) {
		Workflow.call(this, abortController);
		this.message = message;
		this.options = { pollMs: VALIDATION_POLL_MS, timeoutMs: VALIDATION_TIMEOUT_MS, ...options };
	}
	MessageValidateUnsend.prototype = Object.create(Workflow.prototype);
	MessageValidateUnsend.prototype.constructor = MessageValidateUnsend;

	/**
	 * @returns {Promise<void>}
	 * @throws {LateFailureWorkflowError} when the message remains in the DOM
	 */
	MessageValidateUnsend.prototype.run = async function() {
		const deadline = Date.now() + this.options.timeoutMs;
		do {
			await this.wait(this.options.pollMs);
			if(!this.message.exists()) {
				this.message.markUnsent();
				return
			}
		} while(Date.now() < deadline)
		throw LateFailureWorkflowError("Message remains in the DOM after unsend, possible rate limit.")
	};

	/**
	 * Loads the whole history of a conversation, page after page, as if the user scrolled up to the very first message.
	 *
	 * @param {MessagesWrapper} messagesWrapper
	 * @param {AbortController} [abortController]
	 */
	function LoadMessages(messagesWrapper, abortController) {
		Workflow.call(this, abortController);
		this.messagesWrapper = messagesWrapper;
	}
	LoadMessages.prototype = Object.create(Workflow.prototype);
	LoadMessages.prototype.constructor = LoadMessages;

	/**
	 * @returns {Promise<number>} number of pages loaded
	 */
	LoadMessages.prototype.run = async function() {
		let pages = 0;
		this.metrics.setState("loading");
		for(;;) {
			this.throwIfAborted();
			this.setStatus(t("workflow.loadingNextPage"));
			const done = await this.withBackoff(() => this.messagesWrapper.loadMore(this.abortController), { retries: 2, baseMs: 2000 });
			if(done) {
				this.setStatus(t("workflow.allPagesLoaded", { pages }));
				this.metrics.setState(null);
				return pages
			}
			pages++;
			this.metrics.count("pageLoaded");
		}
	};

	const DEFAULT_OPTIONS = {
		/** Stop after this many unsends in a row failed */
		maxConsecutiveFailures: 5,
		/** Randomized pause between two successful unsends, to look less like a bot */
		minDelayMs: 1000,
		maxDelayMs: 2000,
		/** Backoff after a failed unsend */
		failureBackoffMs: 3000,
		/** Backoff after Instagram kept the message (likely rate limit) */
		rateLimitBackoffMs: 5000,
		backoffMaxMs: 60000,
		/** When nothing at all was found, rescan this many times (the page may not be hydrated yet) */
		rescanAttempts: 3,
		rescanDelayMs: 2000,
	};

	/**
	 * Loads every page of a thread, then unsends the messages sent by the current user, from the newest to the oldest.
	 *
	 * Events:
	 *  - "start" ()
	 *  - "end"   (result)
	 *  - "status" (string) and "metrics" (see Workflow)
	 *
	 * @param {Thread}          thread
	 * @param {object}          [options] - Overrides of DEFAULT_OPTIONS
	 * @param {AbortController} [abortController]
	 */
	function UnsendWorkflow(thread, options = {}, abortController) {
		Workflow.call(this, abortController);
		this.thread = thread;
		this.options = { ...DEFAULT_OPTIONS, ...options };
		this.lastUnsendAt = null;
	}
	UnsendWorkflow.prototype = Object.create(Workflow.prototype);
	UnsendWorkflow.prototype.constructor = UnsendWorkflow;

	/**
	 * @returns {Promise<{ outcome: string, unsent: number, failures: number }>}
	 */
	UnsendWorkflow.prototype.run = async function() {
		this.emit("start");
		const result = { outcome: "done", unsent: 0, failures: 0 };
		try {
			this.clearIgnoreMarkers();
			this.thread.dismissStaleOverlays();
			await this.runChild(new LoadMessages(this.thread.messagesWrapper, this.abortController));
			for(let attempt = 0; attempt <= this.options.rescanAttempts; attempt++) {
				if(attempt > 0) {
					this.setStatus(t("workflow.noMessagesRetry", { attempt, max: this.options.rescanAttempts }));
					await this.wait(this.options.rescanDelayMs);
					this.clearIgnoreMarkers();
					await this.runChild(new LoadMessages(this.thread.messagesWrapper, this.abortController));
				}
				await this.unsendAll();
				if(this.metrics.counters.unsent > 0) {
					break
				}
			}
		} catch(error) {
			if(!this.isAborted()) {
				console.error(error);
				result.outcome = "error";
			} else {
				result.outcome = "aborted";
			}
		}
		result.unsent = this.metrics.counters.unsent ?? 0;
		result.failures = this.metrics.counters.failures ?? 0;
		this.metrics.setState(result.outcome);
		this.setStatus(summary(result));
		this.emit("end", result);
		return result
	};

	/**
	 * Stops the run. The message being unsent is left as it is.
	 */
	UnsendWorkflow.prototype.stop = function() {
		this.abort("Stopped by user");
	};

	/**
	 * Removes the ignore markers left by a previous run so that messages can be picked again
	 */
	UnsendWorkflow.prototype.clearIgnoreMarkers = function() {
		const doc = this.thread.root.ownerDocument;
		doc.querySelectorAll("[data-idmu-ignore]").forEach(element => element.removeAttribute("data-idmu-ignore"));
		clearBadges(doc);
	};

	/**
	 * Unsends messages one after the other until none is left, the run is stopped or too many failures happened in a row
	 *
	 * @returns {Promise<void>}
	 */
	UnsendWorkflow.prototype.unsendAll = async function() {
		const { messagesWrapper } = this.thread;
		let consecutiveFailures = 0;
		while(!this.isAborted()) {
			if(consecutiveFailures >= this.options.maxConsecutiveFailures) {
				this.setStatus(t("workflow.stoppedConsecutive", { count: consecutiveFailures }));
				return
			}
			const message = await messagesWrapper.findNextMessage(this.abortController);
			if(!message) {
				return
			}
			await this.pace();
			const nextIndex = (this.metrics.counters.unsent ?? 0) + 1;
			badgeMessage(message.root, nextIndex, "active");
			this.metrics.setState("unsending");
			this.setStatus(t("workflow.unsending", { count: this.metrics.counters.unsent ?? 0 }));
			try {
				await this.runChild(new MessageUnsend(message, this.abortController));
				await this.runChild(new MessageValidateUnsend(message, this.abortController));
				badgeMessage(message.root, nextIndex, "done");
				this.lastUnsendAt = Date.now();
				consecutiveFailures = 0;
				// Keep the scan position: restarting from the newest message after every unsend
				// makes long threads scroll through the whole history again each time.
				this.metrics.count("unsent");
			} catch(error) {
				if(this.isAborted()) {
					clearBadge(message.root);
					message.clearIgnored();
					return
				}
				badgeMessage(message.root, nextIndex, "failed");
				consecutiveFailures++;
				this.metrics.count("failures");
				message.clearIgnored();
				const base = error.name === "LateFailureWorkflowError" ? this.options.rateLimitBackoffMs : this.options.failureBackoffMs;
				const delay = backoffDelay(consecutiveFailures, base, this.options.backoffMaxMs);
				this.metrics.setState("backoff");
				console.debug(`UnsendWorkflow: ${error.name} (${consecutiveFailures} in a row), backing off ${delay}ms`, error);
				this.setStatus(t("workflow.failedRetry", { failures: consecutiveFailures, max: this.options.maxConsecutiveFailures, seconds: (delay / 1000).toFixed(0) }));
				await this.wait(delay);
			}
		}
	};

	/**
	 * Waits so that consecutive unsends are at least minDelayMs..maxDelayMs apart
	 *
	 * @returns {Promise<void>}
	 */
	UnsendWorkflow.prototype.pace = async function() {
		if(this.lastUnsendAt === null) {
			return
		}
		const delay = randomDelay(this.options.minDelayMs, this.options.maxDelayMs) - (Date.now() - this.lastUnsendAt);
		if(delay > 0) {
			await this.wait(delay);
		}
	};

	/**
	 * @param {{ outcome: string, unsent: number, failures: number }} result
	 * @returns {string}
	 */
	function summary({ outcome, unsent }) {
		if(outcome === "aborted") {
			return t("summary.aborted", { count: unsent })
		}
		if(outcome === "error") {
			return t("summary.errored", { count: unsent })
		}
		return t("summary.done", { count: unsent })
	}


	function badgeMessage(root, index, state) {
		const doc = root.ownerDocument;
		const id = "idmu-badge-" + (root.dataset.idmuBadgeId || (root.dataset.idmuBadgeId = Math.random().toString(36).slice(2)));
		let badge = doc.getElementById(id);
		if(!badge) {
			badge = doc.createElement("div");
			badge.id = id;
			badge.style.position = "absolute";
			badge.style.top = "4px";
			badge.style.right = "4px";
			badge.style.zIndex = "1001";
			badge.style.padding = "2px 6px";
			badge.style.borderRadius = "999px";
			badge.style.fontSize = "11px";
			badge.style.fontWeight = "700";
			badge.style.fontFamily = "system-ui, sans-serif";
			badge.style.pointerEvents = "none";
			badge.style.boxShadow = "0 1px 4px rgba(0,0,0,0.25)";
			const pos = doc.defaultView.getComputedStyle(root).position;
			if(pos === "static") root.style.position = "relative";
			root.append(badge);
		}
		const labelKeys = { active: "badge.unsending", done: "badge.unsent", failed: "badge.failed" };
		const colors = { active: "#0095f6", done: "#2e7d32", failed: "#ed4956" };
		badge.textContent = labelKeys[state] ? t(labelKeys[state], { count: index }) : `#${index}`;
		badge.style.background = colors[state] || "#0095f6";
		badge.style.color = "white";
	}

	/**
	 * Removes the badge of a single message (for example when the run is stopped mid-way)
	 *
	 * @param {Element} root
	 */
	function clearBadge(root) {
		const id = root.dataset.idmuBadgeId;
		if(!id) {
			return
		}
		root.ownerDocument.getElementById("idmu-badge-" + id)?.remove();
		delete root.dataset.idmuBadgeId;
	}

	function clearBadges(doc) {
		for(const badge of doc.querySelectorAll("[id^='idmu-badge-']")) badge.remove();
		for(const el of doc.querySelectorAll("[data-idmu-badge-id]")) {
			delete el.dataset.idmuBadgeId;
		}
	}

	/** @module theme Light/dark theme tokens for the IDMU overlay UI */


	function getTheme(document) {
		const root = document.documentElement;
		const body = document.body;
		const bg = readCssColor(document, body, "--ig-primary-background")
			|| readCssColor(document, root, "--ig-primary-background")
			|| readCssColor(document, body, "background-color")
			|| "";
		const isDark = isDarkColor(bg)
			|| root.classList.contains("__fb-dark-mode")
			|| body?.classList.contains("__fb-dark-mode")
			|| document.defaultView?.matchMedia?.("(prefers-color-scheme: dark)")?.matches;
		return isDark ? "dark" : "light"
	}

	function readCssColor(document, element, prop) {
		if(!element) return ""
		const view = document.defaultView;
		if(!view?.getComputedStyle) return ""
		const value = prop.startsWith("--") ? view.getComputedStyle(element).getPropertyValue(prop) : view.getComputedStyle(element)[prop];
		return (value || "").trim()
	}

	function isDarkColor(value) {
		const m = String(value).match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/i);
		if(!m) {
			// Instagram sometimes sets rgb(var(--ig-primary-background)) as "0, 0, 0"
			const parts = String(value).split(",").map(x => Number.parseFloat(x.trim())).filter(x => Number.isFinite(x));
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
		const colors = themeColors(theme);
		element.dataset.idmuTheme = theme;
		element.classList.add("idmu-ui");
		for(const [key, value] of Object.entries(colors)) {
			element.style.setProperty(cssVarName(key), value);
		}
	}

	function applyPanelStyle(element, theme) {
		element.classList.add("idmu-panel");
		applyThemeVars(element, theme);
	}

	/** @module style Helpers to style IDMU buttons with the shared theme tokens */


	const BUTTON_STYLE = {
		PRIMARY: "primary",
		SECONDARY: "secondary",
		DANGER: "danger",
	};

	/**
	 * @param {HTMLButtonElement} buttonElement
	 * @param {string}            [styleName]
	 */
	function applyButtonStyle(buttonElement, styleName = BUTTON_STYLE.PRIMARY) {
		buttonElement.type = "button";
		setButtonVariant(buttonElement, styleName);
	}

	/**
	 * @param {HTMLButtonElement} buttonElement
	 * @param {string}            styleName
	 */
	function setButtonVariant(buttonElement, styleName = BUTTON_STYLE.PRIMARY) {
		const theme = getTheme(buttonElement.ownerDocument);
		const variant = styleName === BUTTON_STYLE.SECONDARY ? "secondary" : styleName === BUTTON_STYLE.DANGER ? "danger" : "primary";
		applyThemeVars(buttonElement, theme);
		buttonElement.classList.add("idmu-btn");
		buttonElement.classList.remove("idmu-btn--primary", "idmu-btn--secondary", "idmu-btn--danger");
		buttonElement.classList.add(`idmu-btn--${variant}`);
	}

	/** @module icons Small inline SVG icons for the IDMU UI (no external assets) */


	const SVG_NS = "http://www.w3.org/2000/svg";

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
	};

	/**
	 * @param {Document} document
	 * @param {keyof typeof PATHS} name
	 * @returns {SVGSVGElement}
	 */
	function createIcon(document, name) {
		const svg = document.createElementNS(SVG_NS, "svg");
		svg.setAttribute("viewBox", "0 0 24 24");
		svg.setAttribute("fill", "none");
		svg.setAttribute("stroke", "currentColor");
		svg.setAttribute("stroke-width", "1.8");
		svg.setAttribute("stroke-linecap", "round");
		svg.setAttribute("stroke-linejoin", "round");
		svg.setAttribute("aria-hidden", "true");
		svg.setAttribute("focusable", "false");
		svg.setAttribute("class", "idmu-icon");
		svg.innerHTML = PATHS[name] || PATHS.sparkles;
		return svg
	}

	/** @module unsend-button The "Unsend all DMs" button. It only emits intents, the feature decides what to do */


	/**
	 * Emits "toggle" when clicked
	 *
	 * @param {Document} document
	 */
	function UnsendButton(document) {
		Observable.call(this);
		this.root = document.createElement("button");
		this.root.id = "idmu-action-button";
		this.icon = createIcon(document, "play");
		this.label = document.createElement("span");
		this.label.className = "idmu-btn-label";
		this.label.textContent = t("ui.unsendAll");
		this.root.append(this.icon, this.label);
		applyButtonStyle(this.root, BUTTON_STYLE.PRIMARY);
		this.root.setAttribute("aria-pressed", "false");
		this.root.addEventListener("click", () => this.emit("toggle"));
	}
	UnsendButton.prototype = Object.create(Observable.prototype);
	UnsendButton.prototype.constructor = UnsendButton;

	/**
	 * @param {boolean} running
	 */
	UnsendButton.prototype.setRunning = function(running) {
		const document = this.root.ownerDocument;
		this.label.textContent = running ? t("ui.stopProcessing") : t("ui.unsendAll");
		const nextIcon = createIcon(document, running ? "stop" : "play");
		this.icon.replaceWith(nextIcon);
		this.icon = nextIcon;
		setButtonVariant(this.root, running ? BUTTON_STYLE.DANGER : BUTTON_STYLE.PRIMARY);
		this.root.setAttribute("aria-pressed", running ? "true" : "false");
	};

	/** @module ui-styles One injected stylesheet for every IDMU UI element (menu, panels, tour) */


	const STYLE_ID = "idmu-styles";

	const CSS = `
#idmu-root, #idmu-root *, #idmu-tour, #idmu-tour * { box-sizing: border-box; }
.idmu-ui {
	font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
	font-size: 14px;
	line-height: 1.35;
	color: var(--idmu-panel-text);
	-webkit-font-smoothing: antialiased;
	color-scheme: var(--idmu-scheme);
}
.idmu-icon { width: 16px; height: 16px; flex: 0 0 auto; display: block; }
#idmu-root button:focus-visible, #idmu-tour button:focus-visible {
	outline: 2px solid var(--idmu-focus-ring);
	outline-offset: 2px;
}

/* Menu */
#idmu-menu {
	position: fixed;
	top: 16px;
	right: 16px;
	z-index: 999;
	display: flex;
	flex-direction: column;
	gap: 10px;
	width: min(360px, calc(100vw - 32px));
	padding: 14px;
	border: 1px solid var(--idmu-panel-border);
	border-radius: 18px;
	background: var(--idmu-panel-bg);
	box-shadow: var(--idmu-shadow);
	backdrop-filter: blur(16px) saturate(1.25);
	-webkit-backdrop-filter: blur(16px) saturate(1.25);
}
.idmu-header { display: flex; align-items: center; gap: 10px; min-width: 0; }
.idmu-logo {
	display: grid;
	place-items: center;
	width: 34px;
	height: 34px;
	flex: 0 0 auto;
	border-radius: 11px;
	color: #fff;
	background: linear-gradient(135deg, var(--idmu-accent), var(--idmu-accent-strong));
	box-shadow: 0 6px 16px var(--idmu-accent-soft);
}
.idmu-logo .idmu-icon { width: 19px; height: 19px; }
.idmu-brand { min-width: 0; display: flex; flex-direction: column; gap: 1px; }
.idmu-brand-title { font-size: 14px; font-weight: 700; letter-spacing: 0.02em; }
.idmu-brand-subtitle { font-size: 12px; color: var(--idmu-muted-text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.idmu-action-row { display: flex; }
.idmu-action-row .idmu-btn { width: 100%; padding: 11px 14px; font-size: 14px; }

/* Status and progress */
.idmu-info {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 10px;
	flex-wrap: wrap;
	padding: 9px 11px;
	border: 1px solid var(--idmu-panel-border);
	border-radius: 12px;
	background: var(--idmu-chip-bg);
}
.idmu-status { display: flex; align-items: center; gap: 7px; min-width: 0; flex: 1 1 140px; font-size: 12.5px; line-height: 1.35; }
.idmu-status-text { min-width: 0; overflow-wrap: anywhere; }
.idmu-state-dot {
	width: 8px;
	height: 8px;
	flex: 0 0 auto;
	border-radius: 999px;
	background: var(--idmu-muted-text);
	box-shadow: 0 0 0 3px transparent;
	transition: background 160ms ease, box-shadow 160ms ease;
}
#idmu-root[data-idmu-state="loading"] .idmu-state-dot,
#idmu-root[data-idmu-state="unsending"] .idmu-state-dot {
	background: var(--idmu-accent);
	box-shadow: 0 0 0 3px var(--idmu-accent-soft);
	animation: idmu-pulse 1.6s ease-in-out infinite;
}
#idmu-root[data-idmu-state="backoff"] .idmu-state-dot { background: var(--idmu-warning); box-shadow: 0 0 0 3px var(--idmu-accent-soft); }
#idmu-root[data-idmu-state="done"] .idmu-state-dot { background: var(--idmu-success); }
#idmu-root[data-idmu-state="aborted"] .idmu-state-dot { background: var(--idmu-warning); }
#idmu-root[data-idmu-state="error"] .idmu-state-dot { background: var(--idmu-danger); }
#idmu-progress { flex: 0 0 auto; font-size: 12px; font-variant-numeric: tabular-nums; font-weight: 600; color: var(--idmu-muted-text); white-space: nowrap; }
@keyframes idmu-pulse { 50% { opacity: 0.45; } }

/* Buttons */
.idmu-btn {
	appearance: none;
	display: inline-flex;
	align-items: center;
	justify-content: center;
	gap: 7px;
	padding: 9px 12px;
	border: 1px solid transparent;
	border-radius: 10px;
	font: inherit;
	font-size: 13.5px;
	font-weight: 600;
	line-height: 1.2;
	cursor: pointer;
	user-select: none;
	white-space: nowrap;
	transition: background 150ms ease, filter 150ms ease, transform 120ms ease, box-shadow 150ms ease;
}
.idmu-btn:hover { filter: brightness(1.07); }
.idmu-btn:active { transform: translateY(1px) scale(0.99); }
.idmu-btn--primary {
	background: linear-gradient(135deg, var(--idmu-accent), var(--idmu-accent-strong));
	color: var(--idmu-button-text);
	box-shadow: 0 5px 14px var(--idmu-accent-soft);
}
.idmu-btn--secondary {
	background: var(--idmu-button-secondary-bg);
	color: var(--idmu-button-secondary-text);
	border-color: var(--idmu-panel-border);
}
.idmu-btn--secondary:hover { background: var(--idmu-chip-bg); filter: none; }
.idmu-btn--danger {
	background: var(--idmu-danger-bg);
	color: var(--idmu-button-text);
	box-shadow: 0 5px 14px rgba(237, 73, 86, 0.28);
}
.idmu-update-notice { display: flex; align-items: center; gap: 8px; padding: 8px 10px; border: 1px solid var(--idmu-panel-border); border-radius: 12px; background: var(--idmu-accent-soft); font-size: 12px; }
.idmu-update-notice-text { flex: 1 1 auto; min-width: 0; font-weight: 600; overflow-wrap: anywhere; }
.idmu-update-notice .idmu-btn { flex: 0 0 auto; padding: 5px 8px; font-size: 11.5px; }
.idmu-toolbar { display: flex; gap: 6px; }
.idmu-toolbar .idmu-btn { flex: 1 1 0; min-width: 0; padding: 7px 6px; font-size: 11.5px; gap: 4px; }
.idmu-toolbar .idmu-btn .idmu-icon { width: 14px; height: 14px; }
.idmu-toolbar .idmu-btn span { white-space: nowrap; }
.idmu-links { display: flex; align-items: center; justify-content: center; gap: 16px; padding-top: 8px; border-top: 1px solid var(--idmu-panel-border); }
.idmu-link { display: inline-flex; align-items: center; gap: 5px; font-size: 11.5px; font-weight: 600; color: var(--idmu-muted-text); text-decoration: none; }
.idmu-link:hover { color: var(--idmu-panel-text); text-decoration: underline; text-underline-offset: 2px; }
.idmu-link .idmu-icon { width: 14px; height: 14px; }

/* Floating panels (What's new, Debug) */
.idmu-floating-panel {
	position: fixed;
	top: 196px;
	right: 16px;
	z-index: 999;
	border: 1px solid var(--idmu-panel-border);
	border-radius: 16px;
	background: var(--idmu-panel-bg);
	box-shadow: var(--idmu-shadow);
	backdrop-filter: blur(16px) saturate(1.2);
	-webkit-backdrop-filter: blur(16px) saturate(1.2);
}
#idmu-changelog { width: min(360px, calc(100vw - 32px)); max-height: 60vh; overflow-y: auto; padding: 16px; font-size: 13.5px; line-height: 1.45; }
.idmu-panel-header { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 10px; flex-wrap: wrap; }
.idmu-panel-title { font-size: 14px; font-weight: 700; margin: 0; }
.idmu-panel-header .idmu-btn { padding: 6px 9px; font-size: 12px; border-radius: 8px; }
.idmu-changelog-section { padding-top: 10px; margin-top: 10px; border-top: 1px solid var(--idmu-panel-border); }
.idmu-changelog-section:first-of-type { border-top: 0; margin-top: 0; padding-top: 0; }
.idmu-changelog-heading { font-weight: 700; font-size: 13px; }
.idmu-changelog-list { margin: 6px 0 0; padding-left: 18px; color: var(--idmu-muted-text); }
.idmu-changelog-list li { margin-bottom: 4px; }
.idmu-empty { color: var(--idmu-muted-text); }

#idmu-debug-panel { width: min(560px, calc(100vw - 32px)); max-height: 50vh; display: flex; flex-direction: column; padding: 12px; font-size: 12px; }
#idmu-debug-log {
	overflow: auto;
	max-height: 40vh;
	padding: 8px;
	border-radius: 10px;
	background: var(--idmu-log-bg);
	font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
	font-size: 11px;
	line-height: 1.45;
	color: var(--idmu-panel-text);
}
.idmu-debug-line { padding: 2px 0; border-bottom: 1px solid var(--idmu-panel-border); white-space: pre-wrap; word-break: break-word; }
.idmu-debug-line:last-child { border-bottom: 0; }
.idmu-debug-line--error { color: var(--idmu-danger); }
.idmu-debug-line--warn { color: var(--idmu-warning); }

/* Blocking overlay while unsending */
#idmu-overlay {
	position: fixed;
	inset: 0;
	z-index: 998;
	width: 100vw;
	height: 100vh;
	pointer-events: auto;
	background: var(--idmu-overlay-bg);
	backdrop-filter: blur(1px);
	outline: none;
}

/* Interactive tour */
#idmu-tour { position: fixed; inset: 0; z-index: 10000; pointer-events: none; }
.idmu-tour-backdrop { position: fixed; inset: 0; z-index: 0; pointer-events: auto; background: transparent; transition: background 180ms ease; }
#idmu-tour.idmu-tour--centered .idmu-tour-backdrop { background: var(--idmu-tour-backdrop); backdrop-filter: blur(2px); }
.idmu-tour-spotlight {
	position: fixed;
	z-index: 1;
	display: none;
	pointer-events: none;
	border: 2px solid var(--idmu-accent);
	border-radius: 16px;
	box-shadow: 0 0 0 9999px var(--idmu-tour-backdrop), 0 0 0 4px var(--idmu-accent-soft);
	transition: left 180ms ease, top 180ms ease, width 180ms ease, height 180ms ease;
}
.idmu-tour-card {
	position: fixed;
	z-index: 2;
	width: min(400px, calc(100vw - 32px));
	max-height: calc(100vh - 32px);
	overflow: auto;
	padding: 20px;
	pointer-events: auto;
	border: 1px solid var(--idmu-panel-border);
	border-radius: 18px;
	background: var(--idmu-panel-bg);
	box-shadow: 0 24px 64px rgba(0, 0, 0, 0.45), 0 2px 10px rgba(0, 0, 0, 0.16);
	backdrop-filter: blur(18px) saturate(1.25);
	-webkit-backdrop-filter: blur(18px) saturate(1.25);
	transition: left 180ms ease, top 180ms ease, transform 180ms ease;
}
.idmu-tour-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 16px; }
.idmu-tour-step-label { font-size: 11px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: var(--idmu-muted-text); }
.idmu-tour-skip {
	appearance: none;
	padding: 2px 0;
	border: 0;
	background: transparent;
	color: var(--idmu-muted-text);
	font: inherit;
	font-size: 12px;
	cursor: pointer;
	text-decoration: underline;
	text-underline-offset: 2px;
}
.idmu-tour-skip:hover { color: var(--idmu-panel-text); }
.idmu-tour-head { display: flex; align-items: flex-start; gap: 12px; margin-bottom: 10px; }
.idmu-tour-icon {
	display: grid;
	place-items: center;
	width: 38px;
	height: 38px;
	flex: 0 0 auto;
	border-radius: 12px;
	color: var(--idmu-accent);
	background: var(--idmu-accent-soft);
}
.idmu-tour-icon .idmu-icon { width: 20px; height: 20px; }
.idmu-tour-title { margin: 0; font-size: 19px; line-height: 1.25; font-weight: 700; letter-spacing: -0.01em; }
.idmu-tour-body { margin: 0 0 16px; font-size: 14px; line-height: 1.55; color: var(--idmu-muted-text); }
.idmu-tour-dots { display: flex; align-items: center; gap: 6px; margin-bottom: 16px; }
.idmu-tour-dot {
	appearance: none;
	width: 8px;
	height: 8px;
	padding: 0;
	border: 0;
	border-radius: 999px;
	background: var(--idmu-panel-border);
	cursor: pointer;
	transition: width 160ms ease, background 160ms ease;
}
.idmu-tour-dot:hover { background: var(--idmu-muted-text); }
.idmu-tour-dot[aria-current="step"] { width: 22px; background: var(--idmu-accent); }
.idmu-tour-footer { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.idmu-tour-counter { font-size: 12px; color: var(--idmu-muted-text); font-variant-numeric: tabular-nums; }
.idmu-tour-footer .idmu-btn { padding: 9px 14px; }
.idmu-tour-footer .idmu-btn[disabled] { opacity: 0.45; cursor: default; filter: none; transform: none; }

@media (prefers-reduced-motion: reduce) {
	.idmu-ui *, #idmu-root *, #idmu-tour * { animation: none !important; transition: none !important; }
}
`;

	/**
	 * Creates the IDMU stylesheet once per document
	 *
	 * @param {Document} document
	 */
	function ensureStyles(document) {
		if(document.getElementById(STYLE_ID)) return
		const style = document.createElement("style");
		style.id = STYLE_ID;
		style.textContent = CSS;
		const parent = document.head || document.documentElement;
		parent.append(style);
	}

	/** @module menu IDMU's main menu container */


	/**
	 * @param {Document} document
	 * @returns {HTMLDivElement}
	 */
	function createMenuElement(document) {
		ensureStyles(document);
		const menuElement = document.createElement("div");
		menuElement.id = "idmu-menu";
		menuElement.className = "idmu-menu";
		menuElement.setAttribute("role", "region");
		menuElement.setAttribute("aria-label", "instagram-dm-unsender");
		return menuElement
	}

	/** @module overlay IDMU's overlay, blocks the page while unsending */


	/**
	 * @param {Document} document
	 * @returns {HTMLDivElement}
	 */
	function createOverlayElement(document) {
		const overlayElement = document.createElement("div");
		overlayElement.id = "idmu-overlay";
		overlayElement.className = "idmu-overlay";
		overlayElement.tabIndex = 0;
		overlayElement.setAttribute("aria-hidden", "true");
		overlayElement.style.display = "none";
		return overlayElement
	}

	/** @module status IDMU's status line */


	/**
	 * @param {Document} document
	 * @returns {HTMLDivElement}
	 */
	function createStatusElement(document) {
		const statusElement = document.createElement("div");
		statusElement.id = "idmu-status";
		statusElement.className = "idmu-status";
		statusElement.setAttribute("role", "status");
		statusElement.setAttribute("aria-live", "polite");
		statusElement.setAttribute("aria-atomic", "true");
		const dot = document.createElement("span");
		dot.className = "idmu-state-dot";
		dot.setAttribute("aria-hidden", "true");
		const text = document.createElement("span");
		text.className = "idmu-status-text";
		text.textContent = t("ui.ready");
		statusElement.append(dot, text);
		return statusElement
	}

	/** @module changelog-panel The "What's new" panel: the changes of each version, from CHANGELOG.md */


	/**
	 * @param {Document} document
	 * @param {{ version: string, date: string, items: string[] }[]} entries
	 * @returns {{ root: HTMLDivElement, isVisible: () => boolean, toggle: () => void, hide: () => void }}
	 */
	function createChangelogPanel(document, entries) {
		ensureStyles(document);
		const theme = getTheme(document);
		const root = document.createElement("div");
		root.id = "idmu-changelog";
		root.className = "idmu-panel idmu-floating-panel";
		root.setAttribute("role", "region");
		root.setAttribute("aria-label", t("ui.whatsNew"));
		root.style.display = "none";
		applyPanelStyle(root, theme);

		const header = document.createElement("div");
		header.className = "idmu-panel-header";
		const title = document.createElement("strong");
		title.className = "idmu-panel-title";
		title.textContent = t("ui.whatsNew");
		const close = document.createElement("button");
		close.textContent = t("ui.close");
		applyButtonStyle(close, BUTTON_STYLE.SECONDARY);
		close.addEventListener("click", () => hide());
		header.append(title, close);
		root.append(header);

		if(entries.length === 0) {
			const empty = document.createElement("div");
			empty.className = "idmu-empty";
			empty.textContent = t("ui.noChanges");
			root.append(empty);
		}
		for(const entry of entries) {
			const section = document.createElement("section");
			section.className = "idmu-changelog-section";
			const heading = document.createElement("div");
			heading.className = "idmu-changelog-heading";
			heading.textContent = entry.date ? `${entry.version} — ${entry.date}` : entry.version;
			const list = document.createElement("ul");
			list.className = "idmu-changelog-list";
			for(const item of entry.items) {
				const li = document.createElement("li");
				li.textContent = item;
				list.append(li);
			}
			section.append(heading, list);
			root.append(section);
		}

		function show() {
			root.style.display = "";
			root.setAttribute("aria-hidden", "false");
		}
		function hide() {
			root.style.display = "none";
			root.setAttribute("aria-hidden", "true");
		}
		hide();
		return {
			root,
			isVisible: () => root.style.display !== "none",
			toggle: () => (root.style.display === "none" ? show() : hide()),
			hide,
		}
	}

	/**
	 * @module changelog The entries of CHANGELOG.md shown by the "What's new" panel.
	 *
	 * The array below is replaced at build time by the parsed CHANGELOG.md (see rollup.userscript.config.js),
	 * so the file stays the only place to write the changes. Tests see the empty array.
	 */


	const CHANGELOG = [{"version":"0.7.3","date":"2026-11-25","items":["Improve the on-screen UI: compact menu layout, debug panel, and debug report copy","Add light/dark theme-aware styling for menu, panels, and buttons","Add first-install onboarding modal explaining how unsending works","Show removal-order badges on messages while unsending and lighten the blocking overlay","Add DOM debugging tools: `window.__idmuDebug` helpers (snapshot, probe selectors, highlight action buttons, probe unsend menu) and live debug log; expose `window.__idmuFeature` for debugging","Add snapshot-based real-browser e2e workflow and unsend scenario (`test/e2e/`)","Add e2e failure artifacts (screenshot/DOM/debug log/state), page console capture, `__idmuTest` API, `explainRow/explainScan` debug helpers, and duplicate OSD guard","Improve e2e snapshot capture: auto-detect IG DM tab, auto-name from date, clearer errors when no IG tab is available","Harden unsend flow: safer stale overlay dismissal, better confirm-button selection, case-insensitive action button fallback, scrollIntoView before hover, longer unsend validation delay, and stronger sent-by-current-user heuristics","Document DOM debugging workflow in README and user manual"]},{"version":"Unreleased","date":"2026-11-25","items":["Prepare CrowdTranslate translation workflow: flat JSON export/import, catalog labels for Instagram menu matching and updated translator manual","Link the public CrowdTranslate project in README and translator manual","Document the end-to-end design in `documentation/design.md` and automate `preview.gif` generation from the synthetic UI preview","Record the last seen userscript version locally and show a one-time update notice with a What's new button after an update","Add GitHub and GitHub Sponsors links to the IDMU menu, userscript metadata and README","Scope the unsend menu and confirmation dialog lookup to overlays opened for the current message, and ignore stale menus or dialogs","Detect a conversation switch even when Instagram reuses the messages container under a new URL","Wait up to 1.5 s at the top of a conversation for older messages to start loading instead of ending the scan after 500 ms","Add an interactive first-run tour with spotlight steps, Next/Back, clickable step dots, Skip, keyboard arrows/Escape and a Tour button to replay it","Add `npm run preview:ui` to render menu and tour screenshots on a synthetic DM page (supports `--theme dark|light`)","Refresh the in-page UI: one injected stylesheet with shared light/dark theme tokens, a new menu header, icon toolbar buttons, state dot, progress styling, accessible labels and focus rings, and live panel positioning below the menu","Keep IDMU dialogs/panels out of Instagram's stale-dialog cleanup and confirmation selectors (`[role=dialog]` ignores IDMU UI) so the menu cannot interfere with unsending","The interface follows the page language and falls back to English; the \"Unsend\" menu label is recognised in more languages","The status line shows live progress: unsent and failed counts during a run","\"What's new\" button lists the changes of each version","Resume the message scan from the last scroll position instead of scrolling back to the newest messages after each unsend","Removal-order badges are translated like the rest of the interface","Stopping a run removes the in-progress badge instead of marking the message as failed","Child workflow status and metrics now show in the UI: loading pages, page counts, retries and workflow state (`loading`, `unsending`, `backoff`, then `done`/`aborted`/`error`). Debug state includes the retry count and workflow state","Add a live two-account e2e runner (`npm run test:e2e:live`) with two persistent browser profiles, optional automatic login, sender/receiver checks and failure artifacts for both sides","Fix live unsend failures: detect own messages by `flow-end` layout and localized `message de` labels, handle duplicated menu labels, avoid picking the actions menu as the confirmation dialog, and accept short threads where content fits the viewport","Handle grouped consecutive messages and reused row wrappers without hiding remaining messages, and treat an emptied connected row wrapper (including our own badge) as unsent","Poll for Instagram to remove the message after confirmation instead of one fixed 1.5 s delay, and allow up to 15 s for newly sent messages to confirm"]}];

	/** @module osd IDMU's on-screen display: menu, button, status and the overlay blocking the page while unsending */


	const GITHUB_URL = "https://github.com/thoughtsunificator/instagram-dm-unsender";
	const SPONSORS_URL = "https://github.com/sponsors/thoughtsunificator";

	/**
	 * @param {Document} document
	 * @param {object}   handlers
	 * @param {function} handlers.onToggle - Called when the user clicks the main button
	 * @param {function} [handlers.onTour] - Called when the user clicks the Tour button
	 * @param {import("../../debug.js").DebugLog} [handlers.debugLog]
	 * @param {function(): string} [handlers.getDebugReport]
	 * @param {function(): object} [handlers.onSnapshot]
	 * @param {{previous: string, current: string}|null} [handlers.updateInfo] - Set after a userscript version change
	 */
	function OSD(document, { onToggle, onTour = null, debugLog = null, getDebugReport = null, onSnapshot = null, updateInfo = null }) {
		ensureStyles(document);
		this.document = document;
		this.debugLog = debugLog;
		this.getDebugReport = getDebugReport;
		this.onSnapshot = onSnapshot;
		this.root = document.createElement("div");
		this.root.id = "idmu-root";
		applyThemeVars(this.root, getTheme(document));
		this.menuElement = createMenuElement(document);
		this.overlayElement = createOverlayElement(document);
		this.statusElement = createStatusElement(document);
		this.statusTextElement = this.statusElement.querySelector(".idmu-status-text");
		this.progressElement = document.createElement("div");
		this.progressElement.id = "idmu-progress";
		this.progressElement.className = "idmu-progress";

		this.button = new UnsendButton(document);
		this.button.on("toggle", onToggle);

		this.changelog = createChangelogPanel(document, CHANGELOG);
		this.whatsNewButton = createToolbarButton(document, "idmu-whats-new", "news", t("ui.whatsNew"), () => {
			this.positionPanels();
			this.changelog.toggle();
		});
		this.tourButton = createToolbarButton(document, "idmu-tour-button", "tour", t("ui.tour"), () => {
			if(onTour) onTour();
		});
		this.debugButton = createToolbarButton(document, "idmu-debug-toggle", "bug", t("ui.debug"), () => {
			this.positionPanels();
			this.toggleDebugPanel();
		});

		this.debugPanel = createDebugPanel(document, {
			onCopy: () => this.copyDebugReport(),
			onSnapshot: () => this.runSnapshot(),
			onClear: () => this.debugLog?.clear(),
		});
		this.toggleDebugPanel();

		const header = document.createElement("div");
		header.className = "idmu-header";
		const logo = document.createElement("span");
		logo.className = "idmu-logo";
		logo.setAttribute("aria-hidden", "true");
		logo.append(createIcon(document, "sparkles"));
		const brand = document.createElement("div");
		brand.className = "idmu-brand";
		const brandTitle = document.createElement("div");
		brandTitle.className = "idmu-brand-title";
		brandTitle.textContent = t("ui.brandTitle");
		const brandSubtitle = document.createElement("div");
		brandSubtitle.className = "idmu-brand-subtitle";
		brandSubtitle.textContent = t("ui.brandSubtitle");
		brand.append(brandTitle, brandSubtitle);
		header.append(logo, brand);

		const actionRow = document.createElement("div");
		actionRow.className = "idmu-action-row";
		actionRow.append(this.button.root);

		const infoElement = document.createElement("div");
		infoElement.id = "idmu-info";
		infoElement.className = "idmu-info";
		infoElement.append(this.statusElement, this.progressElement);

		const toolbar = document.createElement("div");
		toolbar.id = "idmu-toolbar";
		toolbar.className = "idmu-toolbar";
		toolbar.append(this.tourButton, this.whatsNewButton, this.debugButton);

		const links = document.createElement("div");
		links.className = "idmu-links";
		links.append(
			createLinkElement(document, "idmu-github-link", "github", t("ui.github"), GITHUB_URL),
			createLinkElement(document, "idmu-donate-link", "heart", t("ui.donate"), SPONSORS_URL),
		);

		let updateNotice = null;
		if(updateInfo?.current) {
			updateNotice = document.createElement("div");
			updateNotice.id = "idmu-update-notice";
			updateNotice.className = "idmu-update-notice";
			updateNotice.setAttribute("role", "status");
			const noticeText = document.createElement("span");
			noticeText.className = "idmu-update-notice-text";
			noticeText.textContent = t("ui.updated", { version: updateInfo.current });
			const reviewButton = document.createElement("button");
			reviewButton.id = "idmu-update-whats-new";
			reviewButton.type = "button";
			reviewButton.textContent = t("ui.whatsNew");
			applyButtonStyle(reviewButton, BUTTON_STYLE.SECONDARY);
			reviewButton.addEventListener("click", () => {
				this.positionPanels();
				if(!this.changelog.isVisible()) this.changelog.toggle();
			});
			const dismissButton = document.createElement("button");
			dismissButton.id = "idmu-update-dismiss";
			dismissButton.type = "button";
			dismissButton.textContent = "×";
			dismissButton.setAttribute("aria-label", t("ui.close"));
			applyButtonStyle(dismissButton, BUTTON_STYLE.SECONDARY);
			dismissButton.addEventListener("click", () => updateNotice.remove());
			updateNotice.append(noticeText, reviewButton, dismissButton);
		}
		this.menuElement.append(...[header, updateNotice, actionRow, infoElement, toolbar, links].filter(Boolean));
		this.root.append(this.menuElement, this.changelog.root, this.debugPanel.root);
		this.setProgress({ unsent: 0, failures: 0 });

		this.onWindowResize = () => this.positionPanels();
		this.debugUnsubscribe = null;
		if(this.debugLog) {
			this.debugUnsubscribe = this.debugLog.subscribe(entry => this.appendDebugEntry(entry));
			this.debugLog.entries.forEach(entry => this.appendDebugEntry(entry));
		}
	}

	OSD.prototype.render = function() {
		this.document.body.append(this.root, this.overlayElement);
		this.document.defaultView?.addEventListener?.("resize", this.onWindowResize);
		this.positionPanels();
	};

	OSD.prototype.remove = function() {
		this.debugUnsubscribe?.();
		this.document.defaultView?.removeEventListener?.("resize", this.onWindowResize);
		this.root.remove();
		this.overlayElement.remove();
	};

	OSD.prototype.positionPanels = function() {
		const rect = this.menuElement.getBoundingClientRect?.();
		if(!rect || rect.height === 0) return
		const viewWidth = this.document.defaultView?.innerWidth || rect.right;
		const top = `${Math.round(rect.bottom + 12)}px`;
		const right = `${Math.round(Math.max(16, viewWidth - rect.right))}px`;
		for(const panel of [this.changelog.root, this.debugPanel.root]) {
			panel.style.top = top;
			panel.style.right = right;
		}
	};

	OSD.prototype.setStatus = function(text) {
		if(this.statusTextElement) {
			this.statusTextElement.textContent = text;
		} else {
			this.statusElement.textContent = text;
		}
	};

	/**
	 * Records the current workflow state on the menu root for styling/debugging
	 *
	 * @param {string|null} state
	 */
	OSD.prototype.setState = function(state) {
		this.root.dataset.idmuState = state || "";
	};

	OSD.prototype.setProgress = function({ unsent, failures }) {
		this.progressElement.textContent = t("ui.progress", { unsent, failures });
	};

	OSD.prototype.setRunning = function(running) {
		this.overlayElement.style.display = running ? "" : "none";
		this.overlayElement.setAttribute("aria-hidden", running ? "false" : "true");
		if(running) this.overlayElement.focus();
		this.button.setRunning(running);
	};

	OSD.prototype.focusOverlay = function() {
		this.overlayElement.focus();
	};

	OSD.prototype.toggleDebugPanel = function() {
		const visible = this.debugPanel.root.style.display === "none";
		this.debugPanel.root.style.display = visible ? "" : "none";
		this.debugPanel.root.setAttribute("aria-hidden", visible ? "false" : "true");
	};

	OSD.prototype.appendDebugEntry = function(entry) {
		if(this.debugPanel.logElement.childElementCount === 0 || this.debugPanel.logElement.textContent === t("ui.debugEmpty")) {
			this.debugPanel.logElement.textContent = "";
		}
		if(entry.message === "Debug log cleared" && this.debugLog?.entries.length === 1) {
			this.debugPanel.logElement.textContent = "";
		}
		const line = this.document.createElement("div");
		line.className = "idmu-debug-line";
		if(entry.level === "error") line.classList.add("idmu-debug-line--error");
		if(entry.level === "warn") line.classList.add("idmu-debug-line--warn");
		const time = (entry.at || "").slice(11, 19);
		const data = entry.data === undefined ? "" : ` ${JSON.stringify(entry.data)}`;
		line.textContent = `[${time}] ${entry.level.toUpperCase()} ${entry.message}${data}`;
		this.debugPanel.logElement.append(line);
		while(this.debugPanel.logElement.childElementCount > 150) {
			this.debugPanel.logElement.firstChild.remove();
		}
		this.debugPanel.logElement.scrollTop = this.debugPanel.logElement.scrollHeight;
	};

	OSD.prototype.copyDebugReport = async function() {
		const text = this.getDebugReport ? this.getDebugReport() : (this.debugLog?.formatText() || "");
		try {
			await this.document.defaultView.navigator.clipboard.writeText(text);
			this.setStatus(t("ui.debugCopied"));
		} catch(error) {
			console.error(error);
			const ta = this.document.createElement("textarea");
			ta.value = text;
			ta.style.position = "fixed";
			ta.style.opacity = "0";
			this.document.body.append(ta);
			ta.select();
			const ok = this.document.execCommand?.("copy");
			ta.remove();
			this.setStatus(ok ? t("ui.debugCopied") : t("ui.debugCopyFailed"));
		}
	};

	OSD.prototype.runSnapshot = function() {
		if(!this.onSnapshot) return
		const snapshot = this.onSnapshot();
		this.debugLog?.info("DOM snapshot", snapshot);
		if(this.debugPanel.root.style.display === "none") this.toggleDebugPanel();
	};

	function createToolbarButton(document, id, iconName, label, onClick) {
		const button = document.createElement("button");
		button.id = id;
		const icon = createIcon(document, iconName);
		const text = document.createElement("span");
		text.textContent = label;
		button.append(icon, text);
		applyButtonStyle(button, BUTTON_STYLE.SECONDARY);
		button.addEventListener("click", onClick);
		return button
	}

	function createLinkElement(document, id, iconName, label, href) {
		const link = document.createElement("a");
		link.id = id;
		link.className = "idmu-link";
		link.href = href;
		link.target = "_blank";
		link.rel = "noopener noreferrer";
		const icon = createIcon(document, iconName);
		const text = document.createElement("span");
		text.textContent = label;
		link.append(icon, text);
		return link
	}

	function createDebugPanel(document, { onCopy, onSnapshot, onClear }) {
		const theme = getTheme(document);
		const root = document.createElement("div");
		root.id = "idmu-debug-panel";
		root.className = "idmu-panel idmu-floating-panel";
		root.setAttribute("role", "region");
		root.setAttribute("aria-label", t("ui.debug"));
		applyPanelStyle(root, theme);

		const header = document.createElement("div");
		header.className = "idmu-panel-header";
		const title = document.createElement("strong");
		title.className = "idmu-panel-title";
		title.textContent = t("ui.debug");
		const snapBtn = createDebugButton(document, "scan", t("ui.debugSnapshot"), onSnapshot);
		const copyBtn = createDebugButton(document, "copy", t("ui.copyDebug"), onCopy);
		const clearBtn = createDebugButton(document, "trash", t("ui.debugClear"), onClear);
		header.append(title, snapBtn, copyBtn, clearBtn);

		const logElement = document.createElement("div");
		logElement.id = "idmu-debug-log";
		logElement.className = "idmu-debug-log";
		logElement.textContent = t("ui.debugEmpty");

		root.append(header, logElement);
		return { root, logElement }
	}

	function createDebugButton(document, iconName, label, onClick) {
		const button = document.createElement("button");
		const icon = createIcon(document, iconName);
		const text = document.createElement("span");
		text.textContent = label;
		button.append(icon, text);
		applyButtonStyle(button, BUTTON_STYLE.SECONDARY);
		button.addEventListener("click", onClick);
		return button
	}

	/**
	 * @module debug DOM/query debugging helpers for instagram-dm-unsender.
	 *
	 * Exposed on window.__idmuDebug when the userscript runs. The debug panel
	 * in the OSD subscribes to log entries emitted here, so failures can be
	 * diagnosed from the UI without opening DevTools.
	 */


	const MAX_ENTRIES = 200;

	/**
	 * Ring buffer of debug entries. Emits "entry" for every new log line.
	 *
	 * @param {number} [limit]
	 */
	function DebugLog(limit = MAX_ENTRIES) {
		this.limit = limit;
		this.entries = [];
		this.listeners = new Set();
	}

	/**
	 * @param {"debug"|"info"|"warn"|"error"} level
	 * @param {string} message
	 * @param {any}    [data]
	 */
	DebugLog.prototype.log = function(level, message, data) {
		const entry = {
			at: new Date().toISOString(),
			level,
			message,
			data: data === undefined ? undefined : safeClone(data),
		};
		this.entries.push(entry);
		if(this.entries.length > this.limit) {
			this.entries.shift();
		}
		for(const listener of this.listeners) {
			try {
				listener(entry);
			} catch(error) {
				console.error("DebugLog listener failed", error);
			}
		}
		const prefix = `[idmu:${level}]`;
		const fn = console[level] || console.debug;
		if(data === undefined) {
			fn(prefix, message);
		} else {
			fn(prefix, message, data);
		}
	};

	DebugLog.prototype.debug = function(message, data) { this.log("debug", message, data); };
	DebugLog.prototype.info = function(message, data) { this.log("info", message, data); };
	DebugLog.prototype.warn = function(message, data) { this.log("warn", message, data); };
	DebugLog.prototype.error = function(message, data) { this.log("error", message, data); };

	DebugLog.prototype.subscribe = function(listener) {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener)
	};

	DebugLog.prototype.clear = function() {
		this.entries.length = 0;
		this.log("info", "Debug log cleared");
	};

	/**
	 * @returns {string}
	 */
	DebugLog.prototype.formatText = function() {
		return this.entries.map(entry => {
			const data = entry.data === undefined ? "" : ` ${JSON.stringify(entry.data)}`;
			return `${entry.at} ${entry.level.toUpperCase()} ${entry.message}${data}`
		}).join("\n")
	};

	/**
	 * @param {any} value
	 * @returns {any}
	 */
	function safeClone(value) {
		try {
			return JSON.parse(JSON.stringify(value))
		} catch {
			return String(value)
		}
	}

	/**
	 * Summarize what the DOM query logic sees for a single message row.
	 *
	 * @param {Element} root
	 * @returns {object}
	 */
	function snapshotMessageRow(root) {
		const win = root.ownerDocument.defaultView;
		const actionButton = findActionButton(root);
		const menuItem = findUnsendMenuItem(root.ownerDocument);
		const rect = root.getBoundingClientRect();
		const styleHints = [];
		const queue = [{ element: root, depth: 0 }];
		while(queue.length > 0) {
			const { element, depth } = queue.shift();
			const justify = win.getComputedStyle(element).justifyContent;
			if(["flex-end", "end", "flow-end"].includes(justify)) {
				styleHints.push({ depth, tag: element.tagName.toLowerCase(), justify });
			}
			if(depth < 4) {
				for(const child of element.children) {
					queue.push({ element: child, depth: depth + 1 });
				}
			}
		}
		return {
			tag: root.tagName.toLowerCase(),
			id: root.id || null,
			className: typeof root.className === "string" ? root.className.slice(0, 120) : null,
			childCount: root.children.length,
			textPreview: (root.textContent || "").replace(/\s+/g, " ").trim().slice(0, 120),
			rect: { x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height) },
			isConnected: root.isConnected,
			sentByCurrentUser: isSentByCurrentUser(root, win),
			flexEndHints: styleHints.slice(0, 8),
			actionButton: describeElement(actionButton),
			unsendMenuItemVisible: describeElement(menuItem),
			ariaLabels: collectAriaLabels(root).slice(0, 20),
		}
	}

	/**
	 * Summarize the current thread/message container state for bug reports.
	 *
	 * @param {object} thread - Thread instance with messagesWrapper.root
	 * @returns {object}
	 */
	function snapshotThread(thread) {
		if(!thread?.messagesWrapper?.root) {
			return { error: "No thread/messagesWrapper available" }
		}
		const root = thread.messagesWrapper.root;
		const win = root.ownerDocument.defaultView;
		const inner = getMessagesInnerContainer(root);
		const rows = [...inner.children].slice(0, 30).map(child => snapshotMessageRow(child));
		return {
			url: win.location.href,
			userAgent: win.navigator.userAgent,
			scrollTop: root.scrollTop,
			scrollHeight: root.scrollHeight,
			clientHeight: root.clientHeight,
			flexDirection: win.getComputedStyle(root).flexDirection,
			innerChildCount: inner.children.length,
			labelPatterns: LABEL_PATTERNS,
			unsendVariantsCount: UNSEND_TEXT_VARIANTS.length,
			rows,
		}
	}

	/**
	 * @param {Element|null|undefined} element
	 * @returns {object|null}
	 */
	function describeElement(element) {
		if(!element) {
			return null
		}
		const rect = element.getBoundingClientRect?.();
		return {
			tag: element.tagName?.toLowerCase(),
			role: element.getAttribute?.("role") || null,
			ariaLabel: element.getAttribute?.("aria-label") || element.querySelector?.("[aria-label]")?.getAttribute("aria-label") || null,
			text: (element.textContent || "").replace(/\s+/g, " ").trim().slice(0, 80),
			visible: rect ? rect.width > 0 && rect.height > 0 : null,
		}
	}

	/**
	 * @param {Element} root
	 * @returns {string[]}
	 */
	function collectAriaLabels(root) {
		const labels = [];
		for(const el of root.querySelectorAll("[aria-label]")) {
			const label = el.getAttribute("aria-label");
			if(label && !labels.includes(label)) {
				labels.push(label);
			}
		}
		return labels
	}

	/**
	 * Explain why a row would or would not be selected/unsent.
	 * @param {Element} root
	 * @returns {object}
	 */
	function explainRow(root) {
		const win = root.ownerDocument.defaultView;
		const aria = [...root.querySelectorAll("[aria-label]")].map(el => el.getAttribute("aria-label") || "");
		const ownLabel = aria.find(l => /\b(you sent|your message|vous avez envoyé|votre message|tu as envoyé|hai inviato|tu mensaje|enviaste|deine nachricht|du hast gesendet|sua mensagem|você enviou)\b/i.test(l));
		const otherLabel = aria.find(l => /\b(message de |message from |mensaje de |mensagem de |nachricht von )/i.test(l));
		const text = (root.textContent || "").replace(/\s+/g, " ").trim();
		const layoutHits = [];
		const q = [{ node: root, depth: 0 }];
		while(q.length) {
			const { node, depth } = q.shift();
			const style = win.getComputedStyle(node);
			if(["flex-end","end","flow-end"].includes(style.justifyContent)) layoutHits.push({ depth, prop: "justifyContent", value: style.justifyContent });
			if(["flex-end","end","flow-end"].includes(style.alignSelf)) layoutHits.push({ depth, prop: "alignSelf", value: style.alignSelf });
			if(style.marginLeft === "auto" && style.marginRight !== "auto") layoutHits.push({ depth, prop: "marginLeft", value: "auto" });
			if(depth < 10) for(const child of node.children) q.push({ node: child, depth: depth + 1 });
		}
		const actionButton = findActionButton(root);
		const menuItem = findUnsendMenuItem(root.ownerDocument);
		const sentByCurrentUser = isSentByCurrentUser(root, win);
		const reasons = [];
		if(ownLabel) reasons.push({ signal: "own-aria-label", value: ownLabel });
		if(otherLabel) reasons.push({ signal: "other-aria-label", value: otherLabel, blocks: !ownLabel });
		if(/\b(you sent|vous avez envoyé)\b/i.test(text.slice(0,120))) reasons.push({ signal: "own-text" });
		for(const h of layoutHits) reasons.push({ signal: "layout", ...h, blocks: Boolean(otherLabel) && !ownLabel });
		if(reasons.length === 0) reasons.push({ signal: "no-match" });
		return {
			sentByCurrentUser,
			selectedForUnsend: sentByCurrentUser && !root.hasAttribute("data-idmu-ignore") && !root.hasAttribute("data-idmu-unsent"),
			ignored: root.hasAttribute("data-idmu-ignore"),
			unsent: root.hasAttribute("data-idmu-unsent"),
			actionButton: describeElement(actionButton),
			unsendMenuItemVisible: describeElement(menuItem),
			reasons,
			ariaLabels: aria.slice(0, 20),
			textPreview: text.slice(0, 120),
		}
	}

	function explainScan(thread) {
		if(!thread?.messagesWrapper?.root) return { error: "No thread available" }
		const root = thread.messagesWrapper.root;
		const inner = getMessagesInnerContainer(root);
		return [...inner.children].slice(0, 50).map((row, i) => ({ index: i, ...explainRow(row) }))
	}

	/**
	 * Install window.__idmuDebug for manual console debugging.
	 *
	 * @param {Window} window
	 * @param {object} ctx
	 * @param {DebugLog} ctx.log
	 * @param {() => object|null} ctx.getThread
	 * @returns {object}
	 */
	function installDebugGlobal(window, { log, getThread }) {
		const api = {
			version: 1,
			log,
			getEntries: () => log.entries.slice(),
			formatText: () => log.formatText(),
			clear: () => log.clear(),
			snapshotThread: () => snapshotThread(getThread()),
			snapshotVisibleRows: () => {
				const thread = getThread();
				if(!thread?.messagesWrapper?.root) {
					return { error: "No thread available" }
				}
				const root = thread.messagesWrapper.root;
				const inner = getMessagesInnerContainer(root);
				return [...inner.children]
					.filter(el => el.getBoundingClientRect().height > 0)
					.slice(0, 20)
					.map(snapshotMessageRow)
			},
			highlightActionButtons: () => {
				const thread = getThread();
				if(!thread?.messagesWrapper?.root) {
					return 0
				}
				const root = thread.messagesWrapper.root;
				const inner = getMessagesInnerContainer(root);
				let count = 0;
				for(const row of inner.children) {
					const btn = findActionButton(row);
					if(btn) {
						btn.style.outline = "3px solid #ff00ff";
						btn.style.outlineOffset = "2px";
						count++;
					}
				}
				log.info("Highlighted action buttons", { count });
				return count
			},
			probeSelectors: () => {
				const thread = getThread();
				const root = thread?.messagesWrapper?.root;
				if(!root) {
					return { error: "No thread available" }
				}
				const inner = getMessagesInnerContainer(root);
				const rows = [...inner.children].slice(0, 10);
				return rows.map((row, index) => {
					const aria = [...row.querySelectorAll("[aria-label]")].map(el => el.getAttribute("aria-label"));
					const hasMenu = Boolean(row.querySelector("[role=button][aria-haspopup='menu'], button[aria-haspopup='menu']"));
					return {
						index,
						sentByCurrentUser: isSentByCurrentUser(row, row.ownerDocument.defaultView),
						actionButton: describeElement(findActionButton(row)),
						hasMenuAriaHaspopup: hasMenu,
						ariaLabels: aria.slice(0, 15),
						text: (row.textContent || "").replace(/\s+/g, " ").trim().slice(0, 80),
					}
				})
			},
			probeUnsendMenu: () => {
				const item = findUnsendMenuItem(window.document);
				const menus = [...window.document.querySelectorAll("[role=menu], [role=menuitem], [role=dialog]:not(.idmu-ui)")]
					.map(el => ({ role: el.getAttribute("role"), text: (el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 120) }));
				return { found: describeElement(item), menus }
			},
			explainRow: (el) => explainRow(el),
			explainScan: () => explainScan(getThread()),
			help: () => [
				"__idmuDebug.getEntries() - debug log entries",
				"__idmuDebug.formatText() - log as plain text",
				"__idmuDebug.snapshotThread() - thread/container/row snapshot",
				"__idmuDebug.snapshotVisibleRows() - visible rows only",
				"__idmuDebug.highlightActionButtons() - outline detected action buttons",
				"__idmuDebug.probeSelectors() - per-row selector probe for top 10 rows",
				"__idmuDebug.probeUnsendMenu() - inspect currently open menus/dialogs for unsend item",
				"__idmuDebug.explainRow(el) - why a row is/isn't selected for unsend",
				"__idmuDebug.explainScan() - explain selection for top rows",
				"__idmuDebug.clear() - clear debug log",
			].join("\n"),
		};
		window.__idmuDebug = api;
		log.info("Debug API installed on window.__idmuDebug", { help: api.help() });
		return api
	}

	/**
	 * @module version Current userscript version and local update notice tracking.
	 *
	 * The VERSION string is replaced at build time from package.json (see rollup.userscript.config.js).
	 * Tests see the empty string and pass an explicit version to checkVersionUpdate.
	 */


	const VERSION = "0.7.3";
	const VERSION_STORAGE_KEY = "idmu_version_seen_v1";

	/**
	 * Stores the current version locally and reports when it changed since the last run.
	 *
	 * @param {Window} window
	 * @param {string} [currentVersion=VERSION]
	 * @returns {{ previous: string, current: string }|null} null on first run, same version or unavailable storage
	 */
	function checkVersionUpdate(window, currentVersion = VERSION) {
		if(!currentVersion) {
			return null
		}
		try {
			const storage = window?.localStorage;
			if(!storage) {
				return null
			}
			const previous = storage.getItem(VERSION_STORAGE_KEY);
			if(previous === currentVersion) {
				return null
			}
			storage.setItem(VERSION_STORAGE_KEY, currentVersion);
			return previous ? { previous, current: currentVersion } : null
		} catch {
			return null
		}
	}

	/** @module tour Interactive spotlight tour for newcomers, replayable from the menu */


	const TOUR_STORAGE_KEY = "idmu_tour_seen_v1";
	const TOUR_LEGACY_STORAGE_KEY = "idmu_onboarding_seen_v1";

	const TOUR_STEPS = [
		{ target: null, icon: "sparkles", titleKey: "ui.tour.step1.title", bodyKey: "ui.tour.step1.body" },
		{ target: "#idmu-action-button", icon: "play", titleKey: "ui.tour.step2.title", bodyKey: "ui.tour.step2.body" },
		{ target: "#idmu-info", icon: "scan", titleKey: "ui.tour.step3.title", bodyKey: "ui.tour.step3.body" },
		{ target: "#idmu-toolbar", icon: "tour", titleKey: "ui.tour.step4.title", bodyKey: "ui.tour.step4.body" },
		{ target: null, icon: "check", titleKey: "ui.tour.step5.title", bodyKey: "ui.tour.step5.body" },
	];

	function shouldShowTour(window) {
		try {
			const storage = window?.localStorage;
			if(!storage) return true
			return storage.getItem(TOUR_STORAGE_KEY) !== "1" && storage.getItem(TOUR_LEGACY_STORAGE_KEY) !== "1"
		} catch {
			return true
		}
	}

	function markTourSeen(window) {
		try {
			window?.localStorage?.setItem(TOUR_STORAGE_KEY, "1");
			window?.localStorage?.setItem(TOUR_LEGACY_STORAGE_KEY, "1");
		} catch {}
	}

	/**
	 * @param {Document} document
	 * @param {object}   [options]
	 * @param {function({markSeen: boolean}): void} [options.onClose]
	 */
	function createTour(document, options = {}) {
		ensureStyles(document);
		const window = document.defaultView;
		const state = { open: false, index: 0, previousFocus: null };

		const root = document.createElement("div");
		root.id = "idmu-tour";
		root.className = "idmu-tour";
		root.setAttribute("role", "dialog");
		root.setAttribute("aria-modal", "true");
		root.setAttribute("aria-labelledby", "idmu-tour-title");
		applyThemeVars(root, getTheme(document));

		const backdrop = document.createElement("div");
		backdrop.className = "idmu-tour-backdrop";
		const spotlight = document.createElement("div");
		spotlight.className = "idmu-tour-spotlight";
		spotlight.setAttribute("aria-hidden", "true");

		const card = document.createElement("div");
		card.className = "idmu-tour-card";

		const top = document.createElement("div");
		top.className = "idmu-tour-top";
		const stepLabel = document.createElement("span");
		stepLabel.id = "idmu-tour-step-label";
		stepLabel.className = "idmu-tour-step-label";
		const skip = document.createElement("button");
		skip.id = "idmu-tour-skip";
		skip.className = "idmu-tour-skip";
		skip.type = "button";
		skip.textContent = t("ui.tourSkip");
		skip.addEventListener("click", () => close(true));
		top.append(stepLabel, skip);

		const head = document.createElement("div");
		head.className = "idmu-tour-head";
		const iconWrap = document.createElement("span");
		iconWrap.className = "idmu-tour-icon";
		iconWrap.setAttribute("aria-hidden", "true");
		const title = document.createElement("h2");
		title.id = "idmu-tour-title";
		title.className = "idmu-tour-title";
		head.append(iconWrap, title);

		const body = document.createElement("p");
		body.id = "idmu-tour-body";
		body.className = "idmu-tour-body";

		const dots = document.createElement("div");
		dots.className = "idmu-tour-dots";
		dots.setAttribute("role", "group");
		dots.setAttribute("aria-label", t("ui.tourDots"));
		const dotButtons = TOUR_STEPS.map((step, index) => {
			const dot = document.createElement("button");
			dot.type = "button";
			dot.className = "idmu-tour-dot";
			dot.setAttribute("aria-label", t("ui.tourGoToStep", { step: index + 1 }));
			dot.addEventListener("click", () => goTo(index));
			dots.append(dot);
			return dot
		});

		const footer = document.createElement("div");
		footer.className = "idmu-tour-footer";
		const back = document.createElement("button");
		back.id = "idmu-tour-back";
		back.textContent = t("ui.tourBack");
		applyButtonStyle(back, BUTTON_STYLE.SECONDARY);
		back.addEventListener("click", () => backStep());
		const counter = document.createElement("span");
		counter.id = "idmu-tour-counter";
		counter.className = "idmu-tour-counter";
		const next = document.createElement("button");
		next.id = "idmu-tour-next";
		next.textContent = t("ui.tourNext");
		applyButtonStyle(next, BUTTON_STYLE.PRIMARY);
		next.addEventListener("click", () => nextStep());
		footer.append(back, counter, next);

		card.append(top, head, body, dots, footer);
		root.append(backdrop, spotlight, card);

		function reposition() {
			if(!state.open) return
			const step = TOUR_STEPS[state.index];
			const target = step.target ? document.querySelector(step.target) : null;
			const rect = target?.getBoundingClientRect?.();
			const hasTarget = Boolean(rect && rect.width > 0 && rect.height > 0);
			root.classList.toggle("idmu-tour--centered", !hasTarget);
			if(!hasTarget) {
				spotlight.style.display = "none";
				card.style.left = "50%";
				card.style.top = "50%";
				card.style.transform = "translate(-50%, -50%)";
				return
			}
			const padding = 8;
			spotlight.style.display = "block";
			spotlight.style.left = `${Math.max(4, rect.left - padding)}px`;
			spotlight.style.top = `${Math.max(4, rect.top - padding)}px`;
			spotlight.style.width = `${rect.width + padding * 2}px`;
			spotlight.style.height = `${rect.height + padding * 2}px`;
			const vw = window?.innerWidth || document.documentElement?.clientWidth || 1024;
			const vh = window?.innerHeight || document.documentElement?.clientHeight || 768;
			const cardWidth = card.offsetWidth || 400;
			const cardHeight = card.offsetHeight || 230;
			const gap = 18;
			const margin = 16;
			let cardLeft;
			let cardTop;
			if(rect.left - gap - cardWidth >= margin) {
				cardLeft = rect.left - gap - cardWidth;
				cardTop = rect.top + rect.height / 2 - cardHeight / 2;
			} else if(rect.right + gap + cardWidth <= vw - margin) {
				cardLeft = rect.right + gap;
				cardTop = rect.top + rect.height / 2 - cardHeight / 2;
			} else if(rect.bottom + gap + cardHeight <= vh - margin) {
				cardTop = rect.bottom + gap;
				cardLeft = rect.right - cardWidth;
			} else if(rect.top - gap - cardHeight >= margin) {
				cardTop = rect.top - gap - cardHeight;
				cardLeft = rect.right - cardWidth;
			} else {
				cardTop = rect.top + rect.height / 2 - cardHeight / 2;
				cardLeft = (vw - cardWidth) / 2;
			}
			cardLeft = Math.max(margin, Math.min(cardLeft, vw - margin - cardWidth));
			cardTop = Math.max(margin, Math.min(cardTop, vh - margin - cardHeight));
			card.style.left = `${cardLeft}px`;
			card.style.top = `${cardTop}px`;
			card.style.transform = "none";
		}

		function goTo(index) {
			state.index = Math.max(0, Math.min(TOUR_STEPS.length - 1, index));
			const step = TOUR_STEPS[state.index];
			stepLabel.textContent = t("ui.tourStep", { current: state.index + 1, total: TOUR_STEPS.length });
			title.textContent = t(step.titleKey);
			body.textContent = t(step.bodyKey);
			iconWrap.replaceChildren(createIcon(document, step.icon));
			dotButtons.forEach((dot, dotIndex) => {
				if(dotIndex === state.index) {
					dot.setAttribute("aria-current", "step");
				} else {
					dot.removeAttribute("aria-current");
				}
			});
			back.disabled = state.index === 0;
			next.textContent = state.index === TOUR_STEPS.length - 1 ? t("ui.tourFinish") : t("ui.tourNext");
			counter.textContent = `${state.index + 1} / ${TOUR_STEPS.length}`;
			reposition();
			next.focus?.();
		}

		function nextStep() {
			if(state.index >= TOUR_STEPS.length - 1) {
				close(true);
			} else {
				goTo(state.index + 1);
			}
		}

		function backStep() {
			if(state.index > 0) goTo(state.index - 1);
		}

		function onKeyDown(event) {
			if(!state.open) return
			if(event.key === "Escape") {
				event.preventDefault();
				event.stopPropagation();
				close(true);
				return
			}
			if(event.key === "ArrowRight") {
				event.preventDefault();
				event.stopPropagation();
				nextStep();
				return
			}
			if(event.key === "ArrowLeft") {
				event.preventDefault();
				event.stopPropagation();
				backStep();
				return
			}
			if(event.key === "Tab") {
				const focusables = [...card.querySelectorAll("button:not([disabled])")];
				if(focusables.length === 0) return
				const first = focusables[0];
				const last = focusables[focusables.length - 1];
				const active = document.activeElement;
				if(event.shiftKey && (active === first || !card.contains(active))) {
					event.preventDefault();
					last.focus();
				} else if(!event.shiftKey && (active === last || !card.contains(active))) {
					event.preventDefault();
					first.focus();
				}
			}
		}

		function open(startIndex = 0) {
			if(state.open) return
			state.open = true;
			state.previousFocus = document.activeElement || null;
			if(!root.isConnected) document.body.append(root);
			window?.addEventListener?.("resize", reposition);
			window?.addEventListener?.("scroll", reposition, true);
			document.addEventListener("keydown", onKeyDown, true);
			goTo(startIndex);
		}

		function close(markSeen = true) {
			if(!state.open && !root.isConnected) return
			state.open = false;
			if(markSeen) markTourSeen(window);
			root.remove();
			window?.removeEventListener?.("resize", reposition);
			window?.removeEventListener?.("scroll", reposition, true);
			document.removeEventListener("keydown", onKeyDown, true);
			const focusTarget = state.previousFocus;
			state.previousFocus = null;
			if(focusTarget && typeof focusTarget.focus === "function" && document.contains(focusTarget)) {
				focusTarget.focus();
			}
			if(typeof options.onClose === "function") options.onClose({ markSeen });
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

	/** @module unsend-feature Unsend all the messages of a conversation */


	const BUG_REPORT_URL = "https://github.com/thoughtsunificator/instagram-dm-unsender/issues/new?template=bug_report.md";

	/**
	 * Shows the OSD on every conversation and runs an UnsendWorkflow on demand.
	 *
	 * While the workflow runs, keyboard interaction with the page is cancelled so that it cannot corrupt the run.
	 *
	 * @param {Window} window
	 */
	function UnsendFeature(window) {
		this.window = window;
		this.navigation = new PageNavigation(window);
		this.thread = null;
		this.osd = null;
		this.tour = null;
		this.workflow = null;
		this.lastWorkflowState = null;
		this.updateInfo = checkVersionUpdate(window);
		this.debugLog = new DebugLog();
		this.navigation.on("enter", thread => this.onEnterThread(thread));
		this.navigation.on("leave", () => this.onLeaveThread());
		this.navigation.on("error", error => {
			this.debugLog.error("Navigation error", { message: error?.message, stack: error?.stack });
			console.error(error);
		});
		this.onKeyEvent = event => this.filterKeyEvent(event);
		// Capture phase: runs before the page's own handlers
		window.document.addEventListener("keydown", this.onKeyEvent, true);
		window.document.addEventListener("keyup", this.onKeyEvent, true);
		installDebugGlobal(window, {
			log: this.debugLog,
			getThread: () => this.thread,
		});
		window.__idmuFeature = this;
	}

	UnsendFeature.prototype.start = function() {
		this.navigation.start();
	};

	/**
	 * @returns {boolean} true while a workflow is running
	 */
	UnsendFeature.prototype.isRunning = function() {
		return this.workflow !== null
	};

	UnsendFeature.prototype.onEnterThread = function(thread) {
		if(this.osd) {
			this.debugLog.warn("Duplicate OSD detected; removing previous instance");
			this.osd.remove();
			this.osd = null;
		}
		this.thread = thread;
		this.debugLog.info("Entered thread", { url: this.window.location.href });
		this.osd = new OSD(this.window.document, {
			onToggle: () => this.toggle(),
			onTour: () => this.showTour(),
			debugLog: this.debugLog,
			getDebugReport: () => this.buildDebugReport(),
			onSnapshot: () => snapshotThread(this.thread),
			updateInfo: this.updateInfo,
		});
		this.osd.render();
		this.installTestApi();
		if(shouldShowTour(this.window)) {
			this.showTour();
		}
	};

	/**
	 * Opens the interactive tour (first run or from the Tour button)
	 *
	 * @returns {object} the tour controller
	 */
	UnsendFeature.prototype.showTour = function() {
		if(this.tour?.isOpen?.()) return this.tour
		const tour = createTour(this.window.document, {
			onClose: () => {
				if(this.tour === tour) this.tour = null;
			},
		});
		this.tour = tour;
		tour.open();
		return tour
	};

	UnsendFeature.prototype.onLeaveThread = function() {
		this.debugLog.info("Leaving thread");
		this.stop();
		this.tour?.close(false);
		this.tour = null;
		if(this.osd) {
			this.osd.remove();
		}
		this.osd = null;
		this.thread = null;
	};

	UnsendFeature.prototype.toggle = function() {
		if(this.isRunning()) {
			console.debug("User asked for messages unsending to stop");
			this.debugLog.info("User requested stop");
			this.stop();
		} else {
			console.debug("User asked for messages unsending to start");
			this.debugLog.info("User requested start");
			this.run();
		}
	};

	UnsendFeature.prototype.run = function() {
		const { osd } = this;
		const workflow = new UnsendWorkflow(this.thread);
		this.workflow = workflow;
		workflow.on("status", text => {
			osd.setStatus(text);
			this.debugLog.debug("Workflow status", { text });
		});
		workflow.on("metrics", metric => {
			if(metric.type === "counter" && (metric.name === "unsent" || metric.name === "failures")) {
				osd.setProgress({ unsent: workflow.metrics.counters.unsent ?? 0, failures: workflow.metrics.counters.failures ?? 0 });
			}
			if(metric.type === "state") {
				osd.setState(metric.name);
			}
			this.debugLog.debug("Workflow metric", metric);
		});
		osd.setProgress({ unsent: 0, failures: 0 });
		workflow.on("start", () => {
			osd.setRunning(true);
			this.debugLog.info("Workflow started");
		});
		workflow.on("end", result => {
			osd.setRunning(false);
			this.lastWorkflowState = workflow.metrics.state;
			this.debugLog.info("Workflow ended", result);
			if(this.workflow === workflow) {
				this.workflow = null;
			}
		});
		workflow.run().catch(error => {
			console.error(error);
			this.debugLog.error("Workflow crashed", { message: error?.message, stack: error?.stack, name: error?.name });
			osd.setStatus(t("ui.error", { url: BUG_REPORT_URL }));
		});
	};

	UnsendFeature.prototype.stop = function() {
		if(this.workflow) {
			this.osd?.setStatus(t("ui.stopping"));
			this.workflow.stop();
		}
	};

	UnsendFeature.prototype.installTestApi = function() {
		const self = this;
		this.window.__idmuTest = {
			start: () => { if(!self.isRunning()) self.run(); },
			stop: () => self.stop(),
			toggle: () => self.toggle(),
			isRunning: () => self.isRunning(),
			getState: () => ({
				running: self.isRunning(),
				state: self.lastWorkflowState,
				status: self.osd?.statusElement?.textContent || null,
				progress: self.osd?.progressElement?.textContent || null,
				unsent: self.workflow?.metrics?.counters?.unsent ?? 0,
				failures: self.workflow?.metrics?.counters?.failures ?? 0,
				retries: self.workflow?.metrics?.counters?.retry ?? 0,
			}),
			waitForEnd: (timeoutMs = 30000) => new Promise((resolve, reject) => {
				const start = Date.now();
				const tick = () => {
					const ended = (self.debugLog?.getEntries?.() || []).filter(e => e.message === "Workflow ended").at(-1);
					if(ended) return resolve(ended.data || ended)
					if(Date.now() - start > timeoutMs) return reject(new Error("waitForEnd timeout"))
					setTimeout(tick, 100);
				};
				tick();
			}),
			getDebugReport: () => self.buildDebugReport(),
			snapshot: () => snapshotThread(self.thread),
			openTour: () => self.showTour(),
			isTourOpen: () => Boolean(self.tour?.isOpen?.()),
		};
	};

	UnsendFeature.prototype.buildDebugReport = function() {
		const snapshot = snapshotThread(this.thread);
		const lines = [
			"# instagram-dm-unsender debug report",
			`url: ${this.window.location.href}`,
			`userAgent: ${this.window.navigator.userAgent}`,
			`running: ${this.isRunning()}`,
			"",
			"## Snapshot",
			JSON.stringify(snapshot, null, 2),
			"",
			"## Log",
			this.debugLog.formatText(),
		];
		return lines.join("\n")
	};

	/**
	 * @param {KeyboardEvent} event
	 */
	UnsendFeature.prototype.filterKeyEvent = function(event) {
		if(this.isRunning() && this.osd) {
			console.log("User interaction is disabled while unsending is running; stop the execution first.");
			event.stopImmediatePropagation();
			event.preventDefault();
			event.stopPropagation();
			this.osd.focusOverlay();
		}
	};

	/**
	 * Every feature of the userscript. Each one is started on the page
	 */
	const FEATURES = [UnsendFeature];

	/**
	 * @param {Window} window
	 * @returns {object[]} the started features
	 */
	function startFeatures(window) {
		return FEATURES.map(Feature => {
			const feature = new Feature(window);
			feature.start();
			return feature
		})
	}

	/**
	 * Entrypoint for the userscript runtime
	 */

	/**
	 * @param {Window} window
	 * @returns {object[]} the started features
	 */
	function main(window) {
		return startFeatures(window)
	}

	/**
	 * Run in realms where Window global object is defined
	 */
	if(typeof window !== "undefined") {
		main(window);
	}

	exports.main = main;

	return exports;

})({});
//# sourceMappingURL=data:application/json;charset=utf-8;base64,eyJ2ZXJzaW9uIjozLCJmaWxlIjoiaWRtdS51c2VyLmpzIiwic291cmNlcyI6WyIuLi9zcmMvZXZlbnQvb2JzZXJ2YWJsZS5qcyIsIi4uL3NyYy9kb20vYXN5bmMtZXZlbnRzLmpzIiwiLi4vc3JjL3dvcmtmbG93L3dvcmtmbG93LWVsZW1lbnQuanMiLCIuLi9zcmMvaTE4bi9sb2NhbGVzL2VuLmpzIiwiLi4vc3JjL2kxOG4vbG9jYWxlcy9mci5qcyIsIi4uL3NyYy9pMThuL2xvY2FsZXMvaW5kZXguanMiLCIuLi9zcmMvaW5zdGFncmFtL21lc3NhZ2VzLmpzIiwiLi4vc3JjL2luc3RhZ3JhbS9vdmVybGF5cy5qcyIsIi4uL3NyYy9pbnN0YWdyYW0vdGhyZWFkLmpzIiwiLi4vc3JjL3dvcmtmbG93L3RpbWluZy5qcyIsIi4uL3NyYy9pbnN0YWdyYW0vbXV0YXRpb25zLmpzIiwiLi4vc3JjL2luc3RhZ3JhbS9tZXNzYWdlLmpzIiwiLi4vc3JjL2luc3RhZ3JhbS9tZXNzYWdlcy13cmFwcGVyLmpzIiwiLi4vc3JjL3J1bnRpbWUvdXNlcnNjcmlwdC9jb250ZW50L3RocmVhZC5qcyIsIi4uL3NyYy9ydW50aW1lL3VzZXJzY3JpcHQvcGFnZS1uYXZpZ2F0aW9uLmpzIiwiLi4vc3JjL3dvcmtmbG93L3dvcmtmbG93LW1ldHJpY3MuanMiLCIuLi9zcmMvaTE4bi9pMThuLmpzIiwiLi4vc3JjL3dvcmtmbG93L3dvcmtmbG93LmpzIiwiLi4vc3JjL3Vuc2VuZC13b3JrZmxvdy9tZXNzYWdlLXVuc2VuZC13b3JrZmxvdy5qcyIsIi4uL3NyYy91bnNlbmQtd29ya2Zsb3cvbG9hZC1tZXNzYWdlcy5qcyIsIi4uL3NyYy91bnNlbmQtd29ya2Zsb3cvdW5zZW5kLXdvcmtmbG93LmpzIiwiLi4vc3JjL3J1bnRpbWUvdXNlcnNjcmlwdC9mZWF0dXJlcy91bnNlbmQvdGhlbWUuanMiLCIuLi9zcmMvcnVudGltZS91c2Vyc2NyaXB0L2ZlYXR1cmVzL3Vuc2VuZC9zdHlsZS5qcyIsIi4uL3NyYy9ydW50aW1lL3VzZXJzY3JpcHQvZmVhdHVyZXMvdW5zZW5kL2ljb25zLmpzIiwiLi4vc3JjL3J1bnRpbWUvdXNlcnNjcmlwdC9mZWF0dXJlcy91bnNlbmQvdW5zZW5kLWJ1dHRvbi5qcyIsIi4uL3NyYy9ydW50aW1lL3VzZXJzY3JpcHQvZmVhdHVyZXMvdW5zZW5kL3VpLXN0eWxlcy5qcyIsIi4uL3NyYy9ydW50aW1lL3VzZXJzY3JpcHQvZmVhdHVyZXMvdW5zZW5kL21lbnUuanMiLCIuLi9zcmMvcnVudGltZS91c2Vyc2NyaXB0L2ZlYXR1cmVzL3Vuc2VuZC9vdmVybGF5LmpzIiwiLi4vc3JjL3J1bnRpbWUvdXNlcnNjcmlwdC9mZWF0dXJlcy91bnNlbmQvc3RhdHVzLmpzIiwiLi4vc3JjL3J1bnRpbWUvdXNlcnNjcmlwdC9mZWF0dXJlcy91bnNlbmQvY2hhbmdlbG9nLXBhbmVsLmpzIiwiLi4vc3JjL3J1bnRpbWUvdXNlcnNjcmlwdC9mZWF0dXJlcy91bnNlbmQvb3NkLmpzIiwiLi4vc3JjL3J1bnRpbWUvdXNlcnNjcmlwdC9kZWJ1Zy5qcyIsIi4uL3NyYy9ydW50aW1lL3VzZXJzY3JpcHQvZmVhdHVyZXMvdW5zZW5kL3RvdXIuanMiLCIuLi9zcmMvcnVudGltZS91c2Vyc2NyaXB0L2ZlYXR1cmVzL3Vuc2VuZC91bnNlbmQtZmVhdHVyZS5qcyIsIi4uL3NyYy9ydW50aW1lL3VzZXJzY3JpcHQvZmVhdHVyZXMuanMiLCIuLi9zcmMvcnVudGltZS91c2Vyc2NyaXB0L21haW4uanMiXSwic291cmNlc0NvbnRlbnQiOlsiZXhwb3J0IHsgT2JzZXJ2YWJsZSB9XG5cbi8qKlxuICogTWluaW1hbCBldmVudCBlbWl0dGVyIHNoYXJlZCBieSB3b3JrZmxvd3MsIHBhZ2UgbmF2aWdhdGlvbiBhbmQgVUkgY29tcG9uZW50cy5cbiAqL1xuZnVuY3Rpb24gT2JzZXJ2YWJsZSgpIHtcblx0dGhpcy5fbGlzdGVuZXJzID0gbmV3IE1hcCgpXG59XG5cbi8qKlxuICogQHBhcmFtIHtzdHJpbmd9ICAgbmFtZVxuICogQHBhcmFtIHtmdW5jdGlvbn0gbGlzdGVuZXJcbiAqIEByZXR1cm5zIHtPYnNlcnZhYmxlfVxuICovXG5PYnNlcnZhYmxlLnByb3RvdHlwZS5vbiA9IGZ1bmN0aW9uKG5hbWUsIGxpc3RlbmVyKSB7XG5cdGlmKCF0aGlzLl9saXN0ZW5lcnMuaGFzKG5hbWUpKSB7XG5cdFx0dGhpcy5fbGlzdGVuZXJzLnNldChuYW1lLCBbXSlcblx0fVxuXHR0aGlzLl9saXN0ZW5lcnMuZ2V0KG5hbWUpLnB1c2gobGlzdGVuZXIpXG5cdHJldHVybiB0aGlzXG59XG5cbi8qKlxuICogQHBhcmFtIHtzdHJpbmd9ICAgbmFtZVxuICogQHBhcmFtIHtmdW5jdGlvbn0gbGlzdGVuZXJcbiAqIEByZXR1cm5zIHtPYnNlcnZhYmxlfVxuICovXG5PYnNlcnZhYmxlLnByb3RvdHlwZS5vZmYgPSBmdW5jdGlvbihuYW1lLCBsaXN0ZW5lcikge1xuXHRjb25zdCBsaXN0ZW5lcnMgPSB0aGlzLl9saXN0ZW5lcnMuZ2V0KG5hbWUpXG5cdGlmKGxpc3RlbmVycykge1xuXHRcdHRoaXMuX2xpc3RlbmVycy5zZXQobmFtZSwgbGlzdGVuZXJzLmZpbHRlcihjYW5kaWRhdGUgPT4gY2FuZGlkYXRlICE9PSBsaXN0ZW5lcikpXG5cdH1cblx0cmV0dXJuIHRoaXNcbn1cblxuLyoqXG4gKiBDYWxscyBldmVyeSBsaXN0ZW5lciByZWdpc3RlcmVkIGZvciBuYW1lLCBpbiByZWdpc3RyYXRpb24gb3JkZXIuXG4gKiBBIGxpc3RlbmVyIHRocm93aW5nIGRvZXMgbm90IHByZXZlbnQgdGhlIG90aGVycyBmcm9tIGJlaW5nIGNhbGxlZC5cbiAqXG4gKiBAcGFyYW0ge3N0cmluZ30gbmFtZVxuICogQHBhcmFtIHsuLi5hbnl9IGFyZ3NcbiAqL1xuT2JzZXJ2YWJsZS5wcm90b3R5cGUuZW1pdCA9IGZ1bmN0aW9uKG5hbWUsIC4uLmFyZ3MpIHtcblx0Zm9yKGNvbnN0IGxpc3RlbmVyIG9mIHRoaXMuX2xpc3RlbmVycy5nZXQobmFtZSkgPz8gW10pIHtcblx0XHR0cnkge1xuXHRcdFx0bGlzdGVuZXIoLi4uYXJncylcblx0XHR9IGNhdGNoKGVycm9yKSB7XG5cdFx0XHRjb25zb2xlLmVycm9yKGVycm9yKVxuXHRcdH1cblx0fVxufVxuIiwiZXhwb3J0IHsgd2FpdEZvckVsZW1lbnQsIGNsaWNrRWxlbWVudEFuZFdhaXRGb3IsIHdhaXRGb3JFbGVtZW50V2l0aFRpbWVvdXQsIGNsaWNrRWxlbWVudEFuZFdhaXRGb3JXaXRoVGltZW91dCB9XG5cbi8qKlxuICpcbiAqIEBjYWxsYmFjayBnZXRFbGVtZW50Q2FsbGJhY2tcbiAqIEBwYXJhbSB7TXV0YXRpb25SZWNvcmRbXX0gW211dGF0aW9uc10gLSBQcmVzZW50IHdoZW4gY2FsbGVkIGZyb20gYSBNdXRhdGlvbk9ic2VydmVyXG4gKiBAcmV0dXJucyB7RWxlbWVudHxudWxsfHVuZGVmaW5lZHxib29sZWFufVxuICovXG5cbi8qKlxuICogUnVuIGEgY2FsbGJhY2sgb24gRE9NIG11dGF0aW9uIChhZGRlZE5vZGUpIHRoYXQgdGVzdHMgd2hldGhlciBhIHNwZWNpZmljIGVsZW1lbnQgd2FzIGZvdW5kIChvciB3YXMgbm90IGZvdW5kKVxuICogV2hlbiB0aGUgY2FsbGJhY2sgcmV0dXJucyBhIHRydXRoeSB2YWx1ZSB0aGUgcHJvbWlzZSBpcyByZXNvbHZlZCB3aXRoIGl0XG4gKlxuICogQHBhcmFtIHtFbGVtZW50fSAgICAgICAgICAgIHRhcmdldFxuICogQHBhcmFtIHtnZXRFbGVtZW50Q2FsbGJhY2t9IGdldEVsZW1lbnRcbiAqIEBwYXJhbSB7QWJvcnRDb250cm9sbGVyfSAgICBhYm9ydENvbnRyb2xsZXJcbiAqIEByZXR1cm5zIHtQcm9taXNlPEVsZW1lbnQ+fVxuICpcbiAqIEBleGFtcGxlXG4gKiB3YWl0Rm9yRWxlbWVudChcbiAqXHRcdGJvZHksXG4gKlx0XHQoKSA9PiBib2R5LmNvbnRhaW5zKGRvY3VtZW50LnF1ZXJ5U2VsZWN0b3IoXCJidXR0b24jZm9vXCIpKSxcbiAqXHRcdGFib3J0Q29udHJvbGxlclxuICpcdClcbiAqL1xuZnVuY3Rpb24gd2FpdEZvckVsZW1lbnQodGFyZ2V0LCBnZXRFbGVtZW50LCBhYm9ydENvbnRyb2xsZXIpIHtcblx0cmV0dXJuIG5ldyBQcm9taXNlKChyZXNvbHZlLCByZWplY3QpID0+IHtcblx0XHRjb25zdCBhYm9ydEhhbmRsZXIgPSAoKSA9PiB7XG5cdFx0XHRvYnNlcnZlcj8uZGlzY29ubmVjdCgpXG5cdFx0XHRyZWplY3QobmV3IEVycm9yKGB3YWl0Rm9yRWxlbWVudCBhYm9ydGVkOiAke2Fib3J0Q29udHJvbGxlci5zaWduYWwucmVhc29ufWApKVxuXHRcdH1cblx0XHRpZihhYm9ydENvbnRyb2xsZXIuc2lnbmFsLmFib3J0ZWQpIHtcblx0XHRcdGFib3J0SGFuZGxlcigpXG5cdFx0XHRyZXR1cm5cblx0XHR9XG5cdFx0YWJvcnRDb250cm9sbGVyLnNpZ25hbC5hZGRFdmVudExpc3RlbmVyKFwiYWJvcnRcIiwgYWJvcnRIYW5kbGVyKVxuXHRcdGNvbnN0IGVsZW1lbnQgPSBnZXRFbGVtZW50KClcblx0XHRpZihlbGVtZW50KSB7XG5cdFx0XHRhYm9ydENvbnRyb2xsZXIuc2lnbmFsLnJlbW92ZUV2ZW50TGlzdGVuZXIoXCJhYm9ydFwiLCBhYm9ydEhhbmRsZXIpXG5cdFx0XHRyZXNvbHZlKGVsZW1lbnQpXG5cdFx0XHRyZXR1cm5cblx0XHR9XG5cdFx0Y29uc3Qgb2JzZXJ2ZXIgPSBuZXcgTXV0YXRpb25PYnNlcnZlcigobXV0YXRpb25zKSA9PiB7XG5cdFx0XHRjb25zdCBmb3VuZCA9IGdldEVsZW1lbnQobXV0YXRpb25zKVxuXHRcdFx0aWYoZm91bmQpIHtcblx0XHRcdFx0b2JzZXJ2ZXIuZGlzY29ubmVjdCgpXG5cdFx0XHRcdGFib3J0Q29udHJvbGxlci5zaWduYWwucmVtb3ZlRXZlbnRMaXN0ZW5lcihcImFib3J0XCIsIGFib3J0SGFuZGxlcilcblx0XHRcdFx0cmVzb2x2ZShmb3VuZClcblx0XHRcdH1cblx0XHR9KVxuXHRcdG9ic2VydmVyLm9ic2VydmUodGFyZ2V0LCB7IHN1YnRyZWU6IHRydWUsIGNoaWxkTGlzdDogdHJ1ZSB9KVxuXHR9KVxufVxuXG4vKipcbiAqIENsaWNrIHRhcmdldCBhbmQgcnVuIHdhaXRGb3JFbGVtZW50XG4gKlxuICogQHBhcmFtIHtFbGVtZW50fSBjbGlja1RhcmdldFxuICogQHBhcmFtIHtFbGVtZW50fSB0YXJnZXRcbiAqIEBwYXJhbSB7Z2V0RWxlbWVudENhbGxiYWNrfSBnZXRFbGVtZW50XG4gKiBAcGFyYW0ge0Fib3J0Q29udHJvbGxlcn0gYWJvcnRDb250cm9sbGVyXG4gKiBAcmV0dXJucyB7UHJvbWlzZTxFbGVtZW50Pn1cbiAqXG4gKiBAZXhhbXBsZVxuICogSW4gdGhpcyBjYXNlIGNsaWNraW5nIFwiI2Zvb1wiIGJ1dHRvbiB3b3VsZCBtYWtlIFwiI2JhclwiIGFwcGVhclxuICogY2xpY2tFbGVtZW50QW5kV2FpdEZvcihcbiAqXHRcdGRvY3VtZW50LnF1ZXJ5U2VsZWN0b3IoXCIjZm9vXCIpLFxuICpcdFx0Ym9keSxcbiAqXHRcdCgpID0+IGJvZHkuY29udGFpbnMoZG9jdW1lbnQucXVlcnlTZWxlY3RvcihcIiNiYXJcIikpLFxuICpcdFx0YWJvcnRDb250cm9sbGVyXG4gKlx0KVxuICovXG5mdW5jdGlvbiBjbGlja0VsZW1lbnRBbmRXYWl0Rm9yKGNsaWNrVGFyZ2V0LCB0YXJnZXQsIGdldEVsZW1lbnQsIGFib3J0Q29udHJvbGxlcikge1xuXHQvLyBTdGFydCBvYnNlcnZpbmcgYmVmb3JlIGNsaWNraW5nIHNvIHRoYXQgbXV0YXRpb25zIGNhdXNlZCBieSB0aGUgY2xpY2sgYXJlIG5vdCBtaXNzZWRcblx0Y29uc3QgcHJvbWlzZSA9IHdhaXRGb3JFbGVtZW50KHRhcmdldCwgZ2V0RWxlbWVudCwgYWJvcnRDb250cm9sbGVyKVxuXHRjbGlja1RhcmdldC5jbGljaygpXG5cdHJldHVybiBwcm9taXNlXG59XG5cbi8qKlxuICogUnVucyB0YXNrIHdpdGggYSBjaGlsZCBBYm9ydENvbnRyb2xsZXIgdGhhdCBpcyBhYm9ydGVkIHdoZW4gdGhlIHBhcmVudCBpcyBhYm9ydGVkXG4gKiBvciB3aGVuIHRpbWVvdXRNcyBlbGFwc2VzICh3aGljaGV2ZXIgY29tZXMgZmlyc3QpLlxuICpcbiAqIEBwYXJhbSB7QWJvcnRDb250cm9sbGVyfSBhYm9ydENvbnRyb2xsZXJcbiAqIEBwYXJhbSB7bnVtYmVyfSAgICAgICAgICB0aW1lb3V0TXNcbiAqIEBwYXJhbSB7ZnVuY3Rpb24oQWJvcnRDb250cm9sbGVyKTogUHJvbWlzZX0gdGFza1xuICogQHJldHVybnMge1Byb21pc2V9XG4gKi9cbmZ1bmN0aW9uIHdpdGhpblRpbWVvdXQoYWJvcnRDb250cm9sbGVyLCB0aW1lb3V0TXMsIHRhc2spIHtcblx0Y29uc3QgY2hpbGQgPSBuZXcgQWJvcnRDb250cm9sbGVyKClcblx0Y29uc3QgYWJvcnRDaGlsZCA9ICgpID0+IGNoaWxkLmFib3J0KGFib3J0Q29udHJvbGxlci5zaWduYWwucmVhc29uKVxuXHRpZihhYm9ydENvbnRyb2xsZXIuc2lnbmFsLmFib3J0ZWQpIHtcblx0XHRhYm9ydENoaWxkKClcblx0fSBlbHNlIHtcblx0XHRhYm9ydENvbnRyb2xsZXIuc2lnbmFsLmFkZEV2ZW50TGlzdGVuZXIoXCJhYm9ydFwiLCBhYm9ydENoaWxkKVxuXHR9XG5cdC8vIFRoZSB0YXNrIHN0YXJ0cyBzeW5jaHJvbm91c2x5IChlLmcuIHRoZSBjbGljayBvZiBjbGlja0VsZW1lbnRBbmRXYWl0Rm9yKSBhbmQgdGhlIHRpbWVyIGlzIGFybWVkIGFmdGVyIGl0XG5cdGxldCBwcm9taXNlXG5cdHRyeSB7XG5cdFx0cHJvbWlzZSA9IFByb21pc2UucmVzb2x2ZSh0YXNrKGNoaWxkKSlcblx0fSBjYXRjaChlcnJvcikge1xuXHRcdHByb21pc2UgPSBQcm9taXNlLnJlamVjdChlcnJvcilcblx0fVxuXHRjb25zdCB0aW1lciA9IHNldFRpbWVvdXQoKCkgPT4gY2hpbGQuYWJvcnQoYFRpbWVvdXQgYWZ0ZXIgJHt0aW1lb3V0TXN9bXNgKSwgdGltZW91dE1zKVxuXHRyZXR1cm4gcHJvbWlzZS5maW5hbGx5KCgpID0+IHtcblx0XHRjbGVhclRpbWVvdXQodGltZXIpXG5cdFx0YWJvcnRDb250cm9sbGVyLnNpZ25hbC5yZW1vdmVFdmVudExpc3RlbmVyKFwiYWJvcnRcIiwgYWJvcnRDaGlsZClcblx0fSlcbn1cblxuLyoqXG4gKiB3YWl0Rm9yRWxlbWVudCB0aGF0IHJlamVjdHMgYWZ0ZXIgdGltZW91dE1zXG4gKlxuICogQHBhcmFtIHtFbGVtZW50fSAgICAgICAgICAgIHRhcmdldFxuICogQHBhcmFtIHtnZXRFbGVtZW50Q2FsbGJhY2t9IGdldEVsZW1lbnRcbiAqIEBwYXJhbSB7bnVtYmVyfSAgICAgICAgICAgICB0aW1lb3V0TXNcbiAqIEBwYXJhbSB7QWJvcnRDb250cm9sbGVyfSAgICBhYm9ydENvbnRyb2xsZXJcbiAqIEByZXR1cm5zIHtQcm9taXNlPEVsZW1lbnQ+fVxuICovXG5mdW5jdGlvbiB3YWl0Rm9yRWxlbWVudFdpdGhUaW1lb3V0KHRhcmdldCwgZ2V0RWxlbWVudCwgdGltZW91dE1zLCBhYm9ydENvbnRyb2xsZXIpIHtcblx0cmV0dXJuIHdpdGhpblRpbWVvdXQoYWJvcnRDb250cm9sbGVyLCB0aW1lb3V0TXMsIChjaGlsZCkgPT4gd2FpdEZvckVsZW1lbnQodGFyZ2V0LCBnZXRFbGVtZW50LCBjaGlsZCkpXG59XG5cbi8qKlxuICogY2xpY2tFbGVtZW50QW5kV2FpdEZvciB0aGF0IHJlamVjdHMgYWZ0ZXIgdGltZW91dE1zXG4gKlxuICogQHBhcmFtIHtFbGVtZW50fSAgICAgICAgICAgIGNsaWNrVGFyZ2V0XG4gKiBAcGFyYW0ge0VsZW1lbnR9ICAgICAgICAgICAgdGFyZ2V0XG4gKiBAcGFyYW0ge2dldEVsZW1lbnRDYWxsYmFja30gZ2V0RWxlbWVudFxuICogQHBhcmFtIHtudW1iZXJ9ICAgICAgICAgICAgIHRpbWVvdXRNc1xuICogQHBhcmFtIHtBYm9ydENvbnRyb2xsZXJ9ICAgIGFib3J0Q29udHJvbGxlclxuICogQHJldHVybnMge1Byb21pc2U8RWxlbWVudD59XG4gKi9cbmZ1bmN0aW9uIGNsaWNrRWxlbWVudEFuZFdhaXRGb3JXaXRoVGltZW91dChjbGlja1RhcmdldCwgdGFyZ2V0LCBnZXRFbGVtZW50LCB0aW1lb3V0TXMsIGFib3J0Q29udHJvbGxlcikge1xuXHRyZXR1cm4gd2l0aGluVGltZW91dChhYm9ydENvbnRyb2xsZXIsIHRpbWVvdXRNcywgKGNoaWxkKSA9PiBjbGlja0VsZW1lbnRBbmRXYWl0Rm9yKGNsaWNrVGFyZ2V0LCB0YXJnZXQsIGdldEVsZW1lbnQsIGNoaWxkKSlcbn1cbiIsImltcG9ydCB7IHdhaXRGb3JFbGVtZW50V2l0aFRpbWVvdXQsIGNsaWNrRWxlbWVudEFuZFdhaXRGb3JXaXRoVGltZW91dCB9IGZyb20gXCIuLi9kb20vYXN5bmMtZXZlbnRzLmpzXCJcblxuZXhwb3J0IHsgV29ya2Zsb3dFbGVtZW50IH1cblxuLyoqXG4gKiBCYXNlIGZvciBhbnkgRE9NIGVsZW1lbnQgYSB3b3JrZmxvdyBhY3RzIHVwb24uXG4gKlxuICogQHBhcmFtIHtFbGVtZW50fSByb290XG4gKi9cbmZ1bmN0aW9uIFdvcmtmbG93RWxlbWVudChyb290KSB7XG5cdHRoaXMucm9vdCA9IHJvb3Rcbn1cblxuLyoqIERlZmF1bHQgdGltZW91dCBmb3IgYW4gZWxlbWVudCB0byBzaG93IHVwIGFmdGVyIGFuIGFjdGlvbiAqL1xuV29ya2Zsb3dFbGVtZW50LlRJTUVPVVRfTVMgPSAzMDAwXG5cbi8qKlxuICogQHBhcmFtIHtFbGVtZW50fSAgICAgICAgICAgIHRhcmdldFxuICogQHBhcmFtIHtmdW5jdGlvbn0gICAgICAgICAgIGdldEVsZW1lbnRcbiAqIEBwYXJhbSB7QWJvcnRDb250cm9sbGVyfSAgICBhYm9ydENvbnRyb2xsZXJcbiAqIEBwYXJhbSB7bnVtYmVyfSAgICAgICAgICAgICBbdGltZW91dE1zXVxuICogQHJldHVybnMge1Byb21pc2U8RWxlbWVudD59XG4gKi9cbldvcmtmbG93RWxlbWVudC5wcm90b3R5cGUud2FpdEZvckVsZW1lbnQgPSBmdW5jdGlvbih0YXJnZXQsIGdldEVsZW1lbnQsIGFib3J0Q29udHJvbGxlciwgdGltZW91dE1zID0gV29ya2Zsb3dFbGVtZW50LlRJTUVPVVRfTVMpIHtcblx0cmV0dXJuIHdhaXRGb3JFbGVtZW50V2l0aFRpbWVvdXQodGFyZ2V0LCBnZXRFbGVtZW50LCB0aW1lb3V0TXMsIGFib3J0Q29udHJvbGxlcilcbn1cblxuLyoqXG4gKiBAcGFyYW0ge0VsZW1lbnR9ICAgICAgICAgY2xpY2tUYXJnZXRcbiAqIEBwYXJhbSB7RWxlbWVudH0gICAgICAgICB0YXJnZXRcbiAqIEBwYXJhbSB7ZnVuY3Rpb259ICAgICAgICBnZXRFbGVtZW50XG4gKiBAcGFyYW0ge0Fib3J0Q29udHJvbGxlcn0gYWJvcnRDb250cm9sbGVyXG4gKiBAcGFyYW0ge251bWJlcn0gICAgICAgICAgW3RpbWVvdXRNc11cbiAqIEByZXR1cm5zIHtQcm9taXNlPEVsZW1lbnQ+fVxuICovXG5Xb3JrZmxvd0VsZW1lbnQucHJvdG90eXBlLmNsaWNrRWxlbWVudEFuZFdhaXRGb3IgPSBmdW5jdGlvbihjbGlja1RhcmdldCwgdGFyZ2V0LCBnZXRFbGVtZW50LCBhYm9ydENvbnRyb2xsZXIsIHRpbWVvdXRNcyA9IFdvcmtmbG93RWxlbWVudC5USU1FT1VUX01TKSB7XG5cdHJldHVybiBjbGlja0VsZW1lbnRBbmRXYWl0Rm9yV2l0aFRpbWVvdXQoY2xpY2tUYXJnZXQsIHRhcmdldCwgZ2V0RWxlbWVudCwgdGltZW91dE1zLCBhYm9ydENvbnRyb2xsZXIpXG59XG4iLCIvKipcbiAqIEVuZ2xpc2ggY2F0YWxvZywgdGhlIHNvdXJjZSBvZiB0cnV0aDogZXZlcnkga2V5IHVzZWQgYnkgdGhlIGNvZGUgbXVzdCBiZSBkZWZpbmVkIGhlcmUuXG4gKiBQbGFjZWhvbGRlcnMgYXJlIHdyaXR0ZW4ge25hbWV9LiBQbHVyYWwgbWVzc2FnZXMgYXJlIGtleWVkIGJ5IENMRFIgY2F0ZWdvcnkgKG9uZSwgb3RoZXIsIC4uLikuXG4gKi9cbmV4cG9ydCBjb25zdCBlbiA9IHtcblx0XCJ1aS51bnNlbmRBbGxcIjogXCJVbnNlbmQgYWxsIERNc1wiLFxuXHRcInVpLnN0b3BQcm9jZXNzaW5nXCI6IFwiU3RvcCBwcm9jZXNzaW5nXCIsXG5cdFwidWkucmVhZHlcIjogXCJSZWFkeVwiLFxuXHRcInVpLnN0b3BwaW5nXCI6IFwiU3RvcHBpbmcuLi5cIixcblx0XCJ1aS5lcnJvclwiOiBcIkFuIGVycm9yIG9jY3VycmVkLCB7dXJsfVwiLFxuXHRcInVpLnByb2dyZXNzXCI6IFwie3Vuc2VudH0gdW5zZW50IMK3IHtmYWlsdXJlc30gZmFpbGVkXCIsXG5cdFwidWkuYnJhbmRUaXRsZVwiOiBcIklETVVcIixcblx0XCJ1aS5icmFuZFN1YnRpdGxlXCI6IFwiSW5zdGFncmFtIERNIHVuc2VuZGVyXCIsXG5cdFwidWkuZ2l0aHViXCI6IFwiR2l0SHViXCIsXG5cdFwidWkuZG9uYXRlXCI6IFwiRG9uYXRlXCIsXG5cdFwidWkud2hhdHNOZXdcIjogXCJXaGF0J3MgbmV3XCIsXG5cdFwidWkudXBkYXRlZFwiOiBcIlVwZGF0ZWQgdG8gdnt2ZXJzaW9ufVwiLFxuXHRcInVpLmNsb3NlXCI6IFwiQ2xvc2VcIixcblx0XCJ1aS5ub0NoYW5nZXNcIjogXCJObyBjaGFuZ2VzIHJlY29yZGVkIHlldC5cIixcblx0XCJ1aS5kZWJ1Z1wiOiBcIkRlYnVnXCIsXG5cdFwidWkuY29weURlYnVnXCI6IFwiQ29weSBkZWJ1ZyByZXBvcnRcIixcblx0XCJ1aS5kZWJ1Z0NvcGllZFwiOiBcIkRlYnVnIHJlcG9ydCBjb3BpZWRcIixcblx0XCJ1aS5kZWJ1Z0NvcHlGYWlsZWRcIjogXCJDb3VsZCBub3QgY29weSBkZWJ1ZyByZXBvcnRcIixcblx0XCJ1aS5kZWJ1Z0VtcHR5XCI6IFwiTm8gZGVidWcgZW50cmllcyB5ZXQuXCIsXG5cdFwidWkuZGVidWdTbmFwc2hvdFwiOiBcIlNuYXBzaG90IERPTVwiLFxuXHRcInVpLmRlYnVnQ2xlYXJcIjogXCJDbGVhclwiLFxuXHRcInVpLnRvdXJcIjogXCJUb3VyXCIsXG5cdFwidWkudG91clN0ZXBcIjogXCJTdGVwIHtjdXJyZW50fSBvZiB7dG90YWx9XCIsXG5cdFwidWkudG91ckRvdHNcIjogXCJUb3VyIHN0ZXBzXCIsXG5cdFwidWkudG91ckdvVG9TdGVwXCI6IFwiR28gdG8gc3RlcCB7c3RlcH1cIixcblx0XCJ1aS50b3VyU2tpcFwiOiBcIlNraXAgdG91clwiLFxuXHRcInVpLnRvdXJCYWNrXCI6IFwiQmFja1wiLFxuXHRcInVpLnRvdXJOZXh0XCI6IFwiTmV4dFwiLFxuXHRcInVpLnRvdXJGaW5pc2hcIjogXCJGaW5pc2hcIixcblx0XCJ1aS50b3VyLnN0ZXAxLnRpdGxlXCI6IFwiV2VsY29tZSB0byBJRE1VXCIsXG5cdFwidWkudG91ci5zdGVwMS5ib2R5XCI6IFwiSURNVSB1bnNlbmRzIHlvdXIgb3duIG1lc3NhZ2VzIGluIHRoZSBvcGVuIEluc3RhZ3JhbSBETSB0aHJlYWQuIEl0IGNsaWNrcyB0aGUgc2FtZSBVbnNlbmQgYWN0aW9uIHlvdSB3b3VsZCB1c2UgYnkgaGFuZC4gVW5zZW50IG1lc3NhZ2VzIGRpc2FwcGVhciBmb3IgYm90aCBwZW9wbGUsIGJ1dCBJbnN0YWdyYW0gbWF5IHN0aWxsIGtlZXAgaXRzIG93biBjb3B5LlwiLFxuXHRcInVpLnRvdXIuc3RlcDIudGl0bGVcIjogXCJTdGFydCBhbmQgc3RvcCBzYWZlbHlcIixcblx0XCJ1aS50b3VyLnN0ZXAyLmJvZHlcIjogXCJDbGljayBcXFwiVW5zZW5kIGFsbCBETXNcXFwiIHRvIHN0YXJ0LiBJRE1VIHNjYW5zIHRoZSB0aHJlYWQgZnJvbSB0aGUgbmV3ZXN0IG1lc3NhZ2UgYW5kIHJlbW92ZXMgeW91ciBtZXNzYWdlcyBvbmUgYnkgb25lLiBXaGlsZSBpdCBydW5zLCB0aGUgYnV0dG9uIGJlY29tZXMgXFxcIlN0b3AgcHJvY2Vzc2luZ1xcXCI6IGNsaWNrIGl0IHRvIHN0b3Agc2FmZWx5IGFmdGVyIHRoZSBjdXJyZW50IG1lc3NhZ2UuXCIsXG5cdFwidWkudG91ci5zdGVwMy50aXRsZVwiOiBcIkZvbGxvdyBldmVyeSBzdGVwXCIsXG5cdFwidWkudG91ci5zdGVwMy5ib2R5XCI6IFwiVGhlIHN0YXR1cyBsaW5lIHNob3dzIHdoYXQgSURNVSBpcyBkb2luZzogbG9hZGluZyBwYWdlcywgdW5zZW5kaW5nLCBvciB3YWl0aW5nIGJlZm9yZSBhIHJldHJ5LiBUaGUgY291bnRlcnMgc2hvdyBob3cgbWFueSBtZXNzYWdlcyB3ZXJlIHVuc2VudCBhbmQgaG93IG1hbnkgZmFpbGVkLiBJbnN0YWdyYW0gY2FuIHJhdGUtbGltaXQgdW5zZW5kaW5nLCBzbyBJRE1VIGJhY2tzIG9mZiBhbmQgcmV0cmllcy5cIixcblx0XCJ1aS50b3VyLnN0ZXA0LnRpdGxlXCI6IFwiVG91ciwgdXBkYXRlcyBhbmQgZGVidWdcIixcblx0XCJ1aS50b3VyLnN0ZXA0LmJvZHlcIjogXCJVc2UgVG91ciB0byBvcGVuIHRoaXMgZ3VpZGUgYWdhaW4sIFdoYXQncyBuZXcgdG8gcmVhZCB0aGUgbGF0ZXN0IGNoYW5nZXMsIGFuZCBEZWJ1ZyB0byBvcGVuIHRoZSBsb2cgYW5kIGNvcHkgYSByZXBvcnQgZm9yIGEgYnVnLlwiLFxuXHRcInVpLnRvdXIuc3RlcDUudGl0bGVcIjogXCJSZWFkeSB0byBjbGVhbiBhIHRocmVhZFwiLFxuXHRcInVpLnRvdXIuc3RlcDUuYm9keVwiOiBcIk9wZW4gYSBjb252ZXJzYXRpb24sIGNoZWNrIHRoYXQgaXQgaXMgdGhlIHJpZ2h0IG9uZSwgdGhlbiBjbGljayBcXFwiVW5zZW5kIGFsbCBETXNcXFwiLiBUcnkgYSBzbWFsbCB0aHJlYWQgZmlyc3QgdG8gc2VlIGhvdyBJbnN0YWdyYW0gcmVzcG9uZHMuXCIsXG5cblx0XCJ3b3JrZmxvdy5sb2FkaW5nTmV4dFBhZ2VcIjogXCJMb2FkaW5nIG5leHQgcGFnZS4uLlwiLFxuXHRcIndvcmtmbG93LmFsbFBhZ2VzTG9hZGVkXCI6IFwiQWxsIHBhZ2VzIGxvYWRlZCAoe3BhZ2VzfSBpbiB0b3RhbCkuXCIsXG5cdFwid29ya2Zsb3cubm9NZXNzYWdlc1JldHJ5XCI6IFwiTm8gbWVzc2FnZXMgZGV0ZWN0ZWQsIHJldHJ5aW5nICh7YXR0ZW1wdH0ve21heH0pLi4uXCIsXG5cdFwid29ya2Zsb3cudW5zZW5kaW5nXCI6IFwiVW5zZW5kaW5nIG1lc3NhZ2UuLi4gKHtjb3VudH0gdW5zZW50IHNvIGZhcilcIixcblx0XCJ3b3JrZmxvdy5zdG9wcGVkQ29uc2VjdXRpdmVcIjogXCJTdG9wcGVkOiB7Y291bnR9IGNvbnNlY3V0aXZlIGZhaWx1cmVzLlwiLFxuXHRcIndvcmtmbG93LmZhaWxlZFJldHJ5XCI6IFwiRmFpbGVkICh7ZmFpbHVyZXN9L3ttYXh9KSwgcmV0cnlpbmcgaW4ge3NlY29uZHN9cy4uLlwiLFxuXHRcIndvcmtmbG93LnJldHJ5aW5nXCI6IFwiUmV0cnlpbmcgaW4ge3NlY29uZHN9cyAoe2F0dGVtcHR9L3tyZXRyaWVzfSkuLi5cIixcblxuXHRcImJhZGdlLnVuc2VuZGluZ1wiOiBcIiN7Y291bnR9IHVuc2VuZGluZ1wiLFxuXHRcImJhZGdlLnVuc2VudFwiOiBcIiN7Y291bnR9IHVuc2VudFwiLFxuXHRcImJhZGdlLmZhaWxlZFwiOiBcIiN7Y291bnR9IGZhaWxlZFwiLFxuXG5cdFwic3VtbWFyeS5kb25lXCI6IHsgb25lOiBcIkRvbmUuIHtjb3VudH0gbWVzc2FnZSB1bnNlbnQuXCIsIG90aGVyOiBcIkRvbmUuIHtjb3VudH0gbWVzc2FnZXMgdW5zZW50LlwiIH0sXG5cdFwic3VtbWFyeS5hYm9ydGVkXCI6IHsgb25lOiBcIkFib3J0ZWQuIHtjb3VudH0gbWVzc2FnZSB1bnNlbnQuXCIsIG90aGVyOiBcIkFib3J0ZWQuIHtjb3VudH0gbWVzc2FnZXMgdW5zZW50LlwiIH0sXG5cdFwic3VtbWFyeS5lcnJvcmVkXCI6IHsgb25lOiBcIkVycm9yZWQuIHtjb3VudH0gbWVzc2FnZSB1bnNlbnQuXCIsIG90aGVyOiBcIkVycm9yZWQuIHtjb3VudH0gbWVzc2FnZXMgdW5zZW50LlwiIH0sXG5cblx0XCJpbnN0YWdyYW0udW5zZW5kXCI6IFwiVW5zZW5kXCIsXG5cdFwiaW5zdGFncmFtLmNhbmNlbFwiOiBcIkNhbmNlbFwiLFxuXHRcImluc3RhZ3JhbS5tb3JlT3B0aW9uc1wiOiBcIk1vcmUgb3B0aW9uc1wiLFxufVxuIiwiLyoqIEZyZW5jaCBjYXRhbG9nLiBLZXlzIG1pc3NpbmcgaGVyZSBmYWxsIGJhY2sgdG8gRW5nbGlzaCAoc2VlIC4uL2VuLmpzKSAqL1xuZXhwb3J0IGNvbnN0IGZyID0ge1xuXHRcInVpLnVuc2VuZEFsbFwiOiBcIlJldGlyZXIgdG91cyBsZXMgRE1cIixcblx0XCJ1aS5zdG9wUHJvY2Vzc2luZ1wiOiBcIkFycsOqdGVyIGxlIHRyYWl0ZW1lbnRcIixcblx0XCJ1aS5yZWFkeVwiOiBcIlByw6p0XCIsXG5cdFwidWkuc3RvcHBpbmdcIjogXCJBcnLDqnQgZW4gY291cnMuLi5cIixcblx0XCJ1aS5lcnJvclwiOiBcIlVuZSBlcnJldXIgZXN0IHN1cnZlbnVlLCB7dXJsfVwiLFxuXHRcInVpLnByb2dyZXNzXCI6IFwie3Vuc2VudH0gcmV0aXLDqShzKSDCtyB7ZmFpbHVyZXN9IMOpY2hlYyhzKVwiLFxuXHRcInVpLmJyYW5kVGl0bGVcIjogXCJJRE1VXCIsXG5cdFwidWkuYnJhbmRTdWJ0aXRsZVwiOiBcIlN1cHByZXNzaW9uIGRlIERNIEluc3RhZ3JhbVwiLFxuXHRcInVpLmdpdGh1YlwiOiBcIkdpdEh1YlwiLFxuXHRcInVpLmRvbmF0ZVwiOiBcIkZhaXJlIHVuIGRvblwiLFxuXHRcInVpLndoYXRzTmV3XCI6IFwiTm91dmVhdXTDqXNcIixcblx0XCJ1aS51cGRhdGVkXCI6IFwiTWlzIMOgIGpvdXIgZW4gdnt2ZXJzaW9ufVwiLFxuXHRcInVpLmNsb3NlXCI6IFwiRmVybWVyXCIsXG5cdFwidWkubm9DaGFuZ2VzXCI6IFwiQXVjdW5lIG1vZGlmaWNhdGlvbiBlbnJlZ2lzdHLDqWUgcG91ciBs4oCZaW5zdGFudC5cIixcblx0XCJ1aS5kZWJ1Z1wiOiBcIkTDqWJvZ2FnZVwiLFxuXHRcInVpLmNvcHlEZWJ1Z1wiOiBcIkNvcGllciBsZSByYXBwb3J0IGRlIGTDqWJvZ2FnZVwiLFxuXHRcInVpLmRlYnVnQ29waWVkXCI6IFwiUmFwcG9ydCBkZSBkw6lib2dhZ2UgY29wacOpXCIsXG5cdFwidWkuZGVidWdDb3B5RmFpbGVkXCI6IFwiSW1wb3NzaWJsZSBkZSBjb3BpZXIgbGUgcmFwcG9ydCBkZSBkw6lib2dhZ2VcIixcblx0XCJ1aS5kZWJ1Z0VtcHR5XCI6IFwiQXVjdW5lIGVudHLDqWUgZGUgZMOpYm9nYWdlIHBvdXIgbOKAmWluc3RhbnQuXCIsXG5cdFwidWkuZGVidWdTbmFwc2hvdFwiOiBcIkluc3RhbnRhbsOpIERPTVwiLFxuXHRcInVpLmRlYnVnQ2xlYXJcIjogXCJFZmZhY2VyXCIsXG5cdFwidWkudG91clwiOiBcIlZpc2l0ZVwiLFxuXHRcInVpLnRvdXJTdGVwXCI6IFwiw4l0YXBlIHtjdXJyZW50fSBzdXIge3RvdGFsfVwiLFxuXHRcInVpLnRvdXJEb3RzXCI6IFwiw4l0YXBlcyBkZSBsYSB2aXNpdGVcIixcblx0XCJ1aS50b3VyR29Ub1N0ZXBcIjogXCJBbGxlciDDoCBs4oCZw6l0YXBlIHtzdGVwfVwiLFxuXHRcInVpLnRvdXJTa2lwXCI6IFwiUGFzc2VyIGxhIHZpc2l0ZVwiLFxuXHRcInVpLnRvdXJCYWNrXCI6IFwiUmV0b3VyXCIsXG5cdFwidWkudG91ck5leHRcIjogXCJTdWl2YW50XCIsXG5cdFwidWkudG91ckZpbmlzaFwiOiBcIlRlcm1pbmVyXCIsXG5cdFwidWkudG91ci5zdGVwMS50aXRsZVwiOiBcIkJpZW52ZW51ZSBkYW5zIElETVVcIixcblx0XCJ1aS50b3VyLnN0ZXAxLmJvZHlcIjogXCJJRE1VIHJldGlyZSB2b3MgcHJvcHJlcyBtZXNzYWdlcyBkYW5zIGxhIGNvbnZlcnNhdGlvbiBJbnN0YWdyYW0gRE0gb3V2ZXJ0ZS4gSWwgY2xpcXVlIHN1ciBsYSBtw6ptZSBhY3Rpb24gUmV0aXJlciBxdWUgdm91cyBmZXJpZXogw6AgbGEgbWFpbi4gTGVzIG1lc3NhZ2VzIHJldGlyw6lzIGRpc3BhcmFpc3NlbnQgcG91ciBsZXMgZGV1eCBwZXJzb25uZXMsIG1haXMgSW5zdGFncmFtIHBldXQgZW5jb3JlIGdhcmRlciBzYSBwcm9wcmUgY29waWUuXCIsXG5cdFwidWkudG91ci5zdGVwMi50aXRsZVwiOiBcIkTDqW1hcnJlciBldCBhcnLDqnRlciBlbiBzw6ljdXJpdMOpXCIsXG5cdFwidWkudG91ci5zdGVwMi5ib2R5XCI6IFwiQ2xpcXVleiBzdXIgXFxcIlJldGlyZXIgdG91cyBsZXMgRE1cXFwiIHBvdXIgZMOpbWFycmVyLiBJRE1VIHBhcmNvdXJ0IGxhIGNvbnZlcnNhdGlvbiBkZXB1aXMgbGUgbWVzc2FnZSBsZSBwbHVzIHLDqWNlbnQgZXQgcmV0aXJlIHZvcyBtZXNzYWdlcyB1biBwYXIgdW4uIFBlbmRhbnQgbOKAmWV4w6ljdXRpb24sIGxlIGJvdXRvbiBkZXZpZW50IFxcXCJBcnLDqnRlciBsZSB0cmFpdGVtZW50XFxcIiA6IGNsaXF1ZXogZGVzc3VzIHBvdXIgYXJyw6p0ZXIgcHJvcHJlbWVudCBhcHLDqHMgbGUgbWVzc2FnZSBlbiBjb3Vycy5cIixcblx0XCJ1aS50b3VyLnN0ZXAzLnRpdGxlXCI6IFwiU3VpdmV6IGNoYXF1ZSDDqXRhcGVcIixcblx0XCJ1aS50b3VyLnN0ZXAzLmJvZHlcIjogXCJMYSBsaWduZSBk4oCZw6l0YXQgaW5kaXF1ZSBjZSBxdWUgZmFpdCBJRE1VIDogY2hhcmdlbWVudCBkZXMgcGFnZXMsIHJldHJhaXQsIG91IGF0dGVudGUgYXZhbnQgdW5lIG5vdXZlbGxlIHRlbnRhdGl2ZS4gTGVzIGNvbXB0ZXVycyBpbmRpcXVlbnQgY29tYmllbiBkZSBtZXNzYWdlcyBvbnQgw6l0w6kgcmV0aXLDqXMgZXQgY29tYmllbiBvbnQgw6ljaG91w6kuIEluc3RhZ3JhbSBwZXV0IGxpbWl0ZXIgbGVzIHJldHJhaXRzIDsgSURNVSBhdHRlbmQgZXQgcsOpZXNzYWllLlwiLFxuXHRcInVpLnRvdXIuc3RlcDQudGl0bGVcIjogXCJWaXNpdGUsIG5vdXZlYXV0w6lzIGV0IGTDqWJvZ2FnZVwiLFxuXHRcInVpLnRvdXIuc3RlcDQuYm9keVwiOiBcIlV0aWxpc2V6IFZpc2l0ZSBwb3VyIHJvdXZyaXIgY2UgZ3VpZGUsIE5vdXZlYXV0w6lzIHBvdXIgbGlyZSBsZXMgZGVybmllcnMgY2hhbmdlbWVudHMsIGV0IETDqWJvZ2FnZSBwb3VyIG91dnJpciBsZSBqb3VybmFsIGV0IGNvcGllciB1biByYXBwb3J0IGVuIGNhcyBkZSBidWcuXCIsXG5cdFwidWkudG91ci5zdGVwNS50aXRsZVwiOiBcIlByw6p0IMOgIG5ldHRveWVyIHVuZSBjb252ZXJzYXRpb25cIixcblx0XCJ1aS50b3VyLnN0ZXA1LmJvZHlcIjogXCJPdXZyZXogdW5lIGNvbnZlcnNhdGlvbiwgdsOpcmlmaWV6IHF1ZSBj4oCZZXN0IGxhIGJvbm5lLCBwdWlzIGNsaXF1ZXogc3VyIFxcXCJSZXRpcmVyIHRvdXMgbGVzIERNXFxcIi4gRXNzYXlleiBk4oCZYWJvcmQgdW5lIHBldGl0ZSBjb252ZXJzYXRpb24gcG91ciB2b2lyIGNvbW1lbnQgSW5zdGFncmFtIHLDqWFnaXQuXCIsXG5cblx0XCJ3b3JrZmxvdy5sb2FkaW5nTmV4dFBhZ2VcIjogXCJDaGFyZ2VtZW50IGRlIGxhIHBhZ2Ugc3VpdmFudGUuLi5cIixcblx0XCJ3b3JrZmxvdy5hbGxQYWdlc0xvYWRlZFwiOiBcIlRvdXRlcyBsZXMgcGFnZXMgc29udCBjaGFyZ8OpZXMgKHtwYWdlc30gYXUgdG90YWwpLlwiLFxuXHRcIndvcmtmbG93Lm5vTWVzc2FnZXNSZXRyeVwiOiBcIkF1Y3VuIG1lc3NhZ2UgZMOpdGVjdMOpLCBub3V2ZWxsZSB0ZW50YXRpdmUgKHthdHRlbXB0fS97bWF4fSkuLi5cIixcblx0XCJ3b3JrZmxvdy51bnNlbmRpbmdcIjogXCJSZXRyYWl0IGR1IG1lc3NhZ2UuLi4gKHtjb3VudH0gcmV0aXLDqShzKSBqdXNxdSdpY2kpXCIsXG5cdFwid29ya2Zsb3cuc3RvcHBlZENvbnNlY3V0aXZlXCI6IFwiQXJyw6p0w6kgOiB7Y291bnR9IMOpY2hlY3MgY29uc8OpY3V0aWZzLlwiLFxuXHRcIndvcmtmbG93LmZhaWxlZFJldHJ5XCI6IFwiw4ljaGVjICh7ZmFpbHVyZXN9L3ttYXh9KSwgbm91dmVsbGUgdGVudGF0aXZlIGRhbnMge3NlY29uZHN9IHMuLi5cIixcblx0XCJ3b3JrZmxvdy5yZXRyeWluZ1wiOiBcIk5vdXZlbGxlIHRlbnRhdGl2ZSBkYW5zIHtzZWNvbmRzfSBzICh7YXR0ZW1wdH0ve3JldHJpZXN9KS4uLlwiLFxuXG5cdFwiYmFkZ2UudW5zZW5kaW5nXCI6IFwiI3tjb3VudH0gcmV0cmFpdCBlbiBjb3Vyc1wiLFxuXHRcImJhZGdlLnVuc2VudFwiOiBcIiN7Y291bnR9IHJldGlyw6lcIixcblx0XCJiYWRnZS5mYWlsZWRcIjogXCIje2NvdW50fSDDqWNoZWNcIixcblxuXHRcInN1bW1hcnkuZG9uZVwiOiB7IG9uZTogXCJUZXJtaW7DqS4ge2NvdW50fSBtZXNzYWdlIHJldGlyw6kuXCIsIG90aGVyOiBcIlRlcm1pbsOpLiB7Y291bnR9IG1lc3NhZ2VzIHJldGlyw6lzLlwiIH0sXG5cdFwic3VtbWFyeS5hYm9ydGVkXCI6IHsgb25lOiBcIkludGVycm9tcHUuIHtjb3VudH0gbWVzc2FnZSByZXRpcsOpLlwiLCBvdGhlcjogXCJJbnRlcnJvbXB1LiB7Y291bnR9IG1lc3NhZ2VzIHJldGlyw6lzLlwiIH0sXG5cdFwic3VtbWFyeS5lcnJvcmVkXCI6IHsgb25lOiBcIkVycmV1ci4ge2NvdW50fSBtZXNzYWdlIHJldGlyw6kuXCIsIG90aGVyOiBcIkVycmV1ci4ge2NvdW50fSBtZXNzYWdlcyByZXRpcsOpcy5cIiB9LFxuXG5cdFwiaW5zdGFncmFtLnVuc2VuZFwiOiBcIlJldGlyZXJcIixcblx0XCJpbnN0YWdyYW0uY2FuY2VsXCI6IFwiQW5udWxlclwiLFxuXHRcImluc3RhZ3JhbS5tb3JlT3B0aW9uc1wiOiBcIlBsdXMgZCdvcHRpb25zXCIsXG59XG4iLCIvKiogR2VuZXJhdGVkIGJ5IHNjcmlwdHMvaTE4bi1jcm93ZHRyYW5zbGF0ZS5tanM7IGVkaXQgY2F0YWxvZ3MgYW5kIHJ1biB0aGUgc2NyaXB0IGluc3RlYWQuICovXG5cbmltcG9ydCB7IGVuIH0gZnJvbSBcIi4vZW4uanNcIlxuaW1wb3J0IHsgZnIgfSBmcm9tIFwiLi9mci5qc1wiXG5cbmV4cG9ydCBjb25zdCBjYXRhbG9ncyA9IHsgZW4sIGZyIH1cbiIsImltcG9ydCB7IGNhdGFsb2dzIH0gZnJvbSBcIi4uL2kxOG4vbG9jYWxlcy9pbmRleC5qc1wiXG5cbmV4cG9ydCB7XG5cdFVOU0VORF9URVhUX1ZBUklBTlRTLFxuXHRNT1JFX09QVElPTlNfTEFCRUxTLFxuXHRMQUJFTF9QQVRURVJOUyxcblx0Q0FOQ0VMX1RFWFRfVkFSSUFOVFMsXG5cdGlzQ2FuY2VsVGV4dFxufVxuXG4vKipcbiAqIExhYmVscyBvZiB0aGUgXCJVbnNlbmRcIiBtZW51IGl0ZW0sIG9uZSBwZXIgVUkgbGFuZ3VhZ2UgSW5zdGFncmFtIGlzIGtub3duIHRvIHNoaXAuXG4gKiBNYXRjaGluZyBpcyBhbiBleGFjdCwgY2FzZS1pbnNlbnNpdGl2ZSBjb21wYXJpc29uIG9mIHRoZSB3aG9sZSBtZW51IGVudHJ5LCBzbyBhbiB1bmtub3duIG9yIHdyb25nXG4gKiBsYWJlbCBvbmx5IG1lYW5zIHRoZSBpdGVtIGlzIG5vdCBmb3VuZCAodGhlIG1lc3NhZ2UgaXMgc2tpcHBlZCksIG5ldmVyIHRoYXQgYW5vdGhlciBpdGVtIGlzIGNsaWNrZWQuXG4gKiBBZGQgdGhlIGxhYmVsIG9mIGFueSBtaXNzaW5nIGxhbmd1YWdlIGhlcmUuIEVudHJpZXMgbWFya2VkICh1bnZlcmlmaWVkKSB3ZXJlIG5vdCBjaGVja2VkIG9uIGEgbGl2ZSBhY2NvdW50LlxuICogVGhlIGBpbnN0YWdyYW0udW5zZW5kYCBrZXkgb2YgZXZlcnkgVUkgY2F0YWxvZyBpcyBhbHNvIGluY2x1ZGVkLCBzbyBDcm93ZFRyYW5zbGF0ZSBjb250cmlidXRvcnNcbiAqIGNhbiBhZGQgYSBsYW5ndWFnZSB3aXRob3V0IGVkaXRpbmcgdGhpcyBmaWxlLlxuICovXG5jb25zdCBCQVNFX1VOU0VORF9URVhUX1ZBUklBTlRTID0gW1xuXHRcInVuc2VuZFwiLCAgICAgICAgICAgIC8vIEVuZ2xpc2hcblx0XCJhbm51bGxhIGludmlvXCIsICAgICAvLyBJdGFsaWFuXG5cdFwicmV0aXJhclwiLCAgICAgICAgICAgLy8gUG9ydHVndWVzZVxuXHRcImRlc2hhY2VyXCIsICAgICAgICAgIC8vIFNwYW5pc2hcblx0XCJyZXRpcmVyXCIsICAgICAgICAgICAvLyBGcmVuY2hcblx0XCJ6dXLDvGNrbmVobWVuXCIsICAgICAgLy8gR2VybWFuXG5cdFwib25nZWRhYW4gbWFrZW5cIiwgICAgLy8gRHV0Y2ggKHVudmVyaWZpZWQpXG5cdFwiY29mbmlqIHd5c8WCYW5pZVwiLCAgIC8vIFBvbGlzaCAodW52ZXJpZmllZClcblx0XCLQvtGC0LzQtdC90LjRgtGMINC+0YLQv9GA0LDQstC60YNcIiwgLy8gUnVzc2lhbiAodW52ZXJpZmllZClcblx0XCLRgdC60LDRgdGD0LLQsNGC0Lgg0L3QsNC00YHQuNC70LDQvdC90Y9cIiwgLy8gVWtyYWluaWFuICh1bnZlcmlmaWVkKVxuXHRcImfDtm5kZXJpbWkgZ2VyaSBhbFwiLCAvLyBUdXJraXNoICh1bnZlcmlmaWVkKVxuXHRcIumAgeS/oeOCkuWPluOCiua2iOOBmVwiLCAgICAgIC8vIEphcGFuZXNlICh1bnZlcmlmaWVkKVxuXHRcIuyghOyGoSDst6jshoxcIiwgICAgICAgICAgLy8gS29yZWFuICh1bnZlcmlmaWVkKVxuXHRcIuaSpOWbnlwiLCAgICAgICAgICAgICAgLy8gQ2hpbmVzZSwgU2ltcGxpZmllZCAodW52ZXJpZmllZClcblx0XCLmlLblm55cIiwgICAgICAgICAgICAgIC8vIENoaW5lc2UsIFRyYWRpdGlvbmFsICh1bnZlcmlmaWVkKVxuXHRcImJhdGFsa2FuIHBlbmdpcmltYW5cIiwgLy8gSW5kb25lc2lhbiAodW52ZXJpZmllZClcblx0XCJ0aHUgaOG7k2lcIiwgICAgICAgICAgIC8vIFZpZXRuYW1lc2UgKHVudmVyaWZpZWQpXG5cdFwi15HXmdeY15XXnCDXqdec15nXl9eUXCIsICAgICAgICAvLyBIZWJyZXcgKHVudmVyaWZpZWQpXG5cdFwi2KXZhNi62KfYoSDYp9mE2KXYsdiz2KfZhFwiLCAgICAgIC8vIEFyYWJpYyAodW52ZXJpZmllZClcbl1cblxuXG4vKipcbiAqIFdvcmRzIGZvdW5kIGluIHRoZSBhcmlhLWxhYmVsIG9mIHRoZSBcIi4uLlwiIChtb3JlIG9wdGlvbnMpIGJ1dHRvbiwgb25lIHBlciBVSSBsYW5ndWFnZSwgbWF0Y2hlZCBhcyBzdWJzdHJpbmdzLlxuICogVGhlIGJ1dHRvbiBpcyBhbHNvIGZvdW5kIHdpdGhvdXQgYW55IG9mIHRoZW0gKHNlZSBmaW5kQWN0aW9uQnV0dG9uKSwgc28gYSBtaXNzaW5nIHdvcmQgb25seSBjb3N0cyBhIGZhbGxiYWNrIGxvb2t1cC5cbiAqIEVudHJpZXMgbWFya2VkICh1bnZlcmlmaWVkKSB3ZXJlIG5vdCBjaGVja2VkIG9uIGEgbGl2ZSBhY2NvdW50LlxuICovXG5jb25zdCBCQVNFX01PUkVfT1BUSU9OU19MQUJFTFMgPSBbXG5cdFwibW9yZSBvcHRpb25zXCIsXG5cdFwiTW9yZVwiLFxuXHRcIm9wdGlvbnNcIixcblx0XCJBbHRyZSBvcHppb25pXCIsICAgICAvLyBJdGFsaWFuXG5cdFwib3B6aW9uaVwiLCAgICAgICAgICAgLy8gSXRhbGlhblxuXHRcIm9wY2lvbmVzXCIsICAgICAgICAgIC8vIFNwYW5pc2hcblx0XCJQbHVzIGQnb3B0aW9uc1wiLCAgICAvLyBGcmVuY2ggKHVudmVyaWZpZWQpXG5cdFwiTWFpcyBvcMOnw7Vlc1wiLCAgICAgICAvLyBQb3J0dWd1ZXNlICh1bnZlcmlmaWVkKVxuXHRcIldlaXRlcmUgT3B0aW9uZW5cIiwgIC8vIEdlcm1hbiAodW52ZXJpZmllZClcblx0XCJXacSZY2VqIG9wY2ppXCIsICAgICAgLy8gUG9saXNoICh1bnZlcmlmaWVkKVxuXHRcIk1lZXIgb3B0aWVzXCIsICAgICAgIC8vIER1dGNoICh1bnZlcmlmaWVkKVxuXHRcIkRhaGEgZmF6bGEgc2XDp2VuZWtcIiwgLy8gVHVya2lzaCAodW52ZXJpZmllZClcblx0XCLQlNC+0L/QvtC70L3QuNGC0LXQu9GM0L3Ri9C1XCIsICAgIC8vIFJ1c3NpYW4gKHVudmVyaWZpZWQpXG5cdFwi5pu05aSa6YCJ6aG5XCIsICAgICAgICAgICAvLyBDaGluZXNlLCBTaW1wbGlmaWVkICh1bnZlcmlmaWVkKVxuXHRcIuOBneOBruS7luOBruOCquODl+OCt+ODp+ODs1wiLCAgICAvLyBKYXBhbmVzZSAodW52ZXJpZmllZClcblx0XCLsmLXshZgg642U67O06riwXCIsICAgICAgICAgLy8gS29yZWFuICh1bnZlcmlmaWVkKVxuXVxuXG4vKipcbiAqIFdvcmRzIG9mIGEgbm9uLWRlc3RydWN0aXZlIGRpYWxvZyBidXR0b24gKGNhbmNlbCwgY2xvc2UuLi4pLCBvbmUgcGVyIFVJIGxhbmd1YWdlLlxuICogVXNlZCB0byBkaXNtaXNzIGEgc3RhbGUgZGlhbG9nIGFuZCB0byBhdm9pZCBjb25maXJtaW5nIGEgZGVzdHJ1Y3RpdmUgYWN0aW9uIGJ5IG1pc3Rha2UuXG4gKi9cbmNvbnN0IEJBU0VfQ0FOQ0VMX1RFWFRfVkFSSUFOVFMgPSBbXG5cdFwiY2FuY2VsXCIsIFwiYW5udWxlclwiLCBcImFubnVsbGFcIiwgXCJhYmJyZWNoZW5cIiwgXCJjYW5jZWxhclwiLCBcImFudWx1alwiLCBcImlwdGFsXCIsXG5cdFwi7Leo7IaMXCIsIFwi44Kt44Oj44Oz44K744OrXCIsIFwi5Y+W5raIXCIsIFwiY2xvc2VcIiwgXCJmZXJtZXJcIiwgXCJjaGl1ZGlcIiwgXCJjZXJyYXJcIiwgXCJmZWNoYXJcIixcblx0XCJzY2hsaWXDn2VuXCIsIFwiemFta25palwiLCBcInNsdWl0ZW5cIiwgXCJrYXBhdFwiLCBcItC30LDQutGA0YvRgtGMXCIsIFwi0L7RgtC80LXQvdCwXCIsIFwi64ur6riwXCIsIFwi5YWz6ZetXCIsXG5dXG5cbi8qKlxuICogQHBhcmFtIHtzdHJpbmd9IGtleVxuICogQHJldHVybnMge3N0cmluZ1tdfSBub24tZW1wdHkgbGFiZWwgdmFsdWVzIG9mIHRoaXMga2V5IGluIGV2ZXJ5IGxvYWRlZCBjYXRhbG9nXG4gKi9cbmZ1bmN0aW9uIGNhdGFsb2dMYWJlbHMoa2V5KSB7XG5cdHJldHVybiBPYmplY3QudmFsdWVzKGNhdGFsb2dzKVxuXHRcdC5tYXAoY2F0YWxvZyA9PiBjYXRhbG9nPy5ba2V5XSlcblx0XHQuZmlsdGVyKGxhYmVsID0+IHR5cGVvZiBsYWJlbCA9PT0gXCJzdHJpbmdcIiAmJiBsYWJlbC50cmltKCkgIT09IFwiXCIpXG59XG5cbi8qKlxuICogQHBhcmFtIHtzdHJpbmd8bnVsbH0gdGV4dFxuICogQHJldHVybnMge3N0cmluZ31cbiAqL1xuZnVuY3Rpb24gbm9ybWFsaXplVGV4dCh0ZXh0KSB7XG5cdHJldHVybiAodGV4dCA/PyBcIlwiKS5ub3JtYWxpemUoXCJORkNcIikucmVwbGFjZSgvW+KAmOKAmV0vZywgXCInXCIpLnJlcGxhY2UoL1xccysvZywgXCIgXCIpLnRyaW0oKS50b0xvY2FsZUxvd2VyQ2FzZSgpXG59XG5cbmNvbnN0IFVOU0VORF9URVhUX1ZBUklBTlRTID0gWy4uLm5ldyBTZXQoW1xuXHQuLi5CQVNFX1VOU0VORF9URVhUX1ZBUklBTlRTLFxuXHQuLi5jYXRhbG9nTGFiZWxzKFwiaW5zdGFncmFtLnVuc2VuZFwiKS5tYXAobm9ybWFsaXplVGV4dCksXG5dKV1cblxuY29uc3QgTU9SRV9PUFRJT05TX0xBQkVMUyA9IFsuLi5uZXcgU2V0KFtcblx0Li4uQkFTRV9NT1JFX09QVElPTlNfTEFCRUxTLFxuXHQuLi5jYXRhbG9nTGFiZWxzKFwiaW5zdGFncmFtLm1vcmVPcHRpb25zXCIpLFxuXSldXG5cbi8qKlxuICogU2VsZWN0b3JzIG9mIHRoZSBcIi4uLlwiIChtb3JlIG9wdGlvbnMpIGJ1dHRvbiwgYnVpbHQgZnJvbSB0aGUgbG9jYWxpemVkIHdvcmRzIGFib3ZlLlxuICogU2luZ2xlIHF1b3RlcyBhcmUgZXNjYXBlZCBzbyB0aGF0IGEgbGFiZWwgY2FuIGJlIHdyaXR0ZW4gYXMgaXMuXG4gKi9cbmNvbnN0IExBQkVMX1BBVFRFUk5TID0gW1xuXHRcIlthcmlhLWxhYmVsXj0nU2VlIG1vcmUgb3B0aW9ucyBmb3IgbWVzc2FnZSddXCIsXG5cdC4uLk1PUkVfT1BUSU9OU19MQUJFTFMubWFwKGxhYmVsID0+IGBbYXJpYS1sYWJlbCo9JyR7bGFiZWwucmVwbGFjZSgvJy9nLCBcIlxcXFwnXCIpfSddYCksXG5dXG5cbmNvbnN0IENBTkNFTF9URVhUX1ZBUklBTlRTID0gWy4uLm5ldyBTZXQoW1xuXHQuLi5CQVNFX0NBTkNFTF9URVhUX1ZBUklBTlRTLFxuXHQuLi5jYXRhbG9nTGFiZWxzKFwiaW5zdGFncmFtLmNhbmNlbFwiKS5tYXAobm9ybWFsaXplVGV4dCksXG5dKV1cblxuLyoqXG4gKiBAcGFyYW0ge3N0cmluZ3xudWxsfSB0ZXh0XG4gKiBAcmV0dXJucyB7Ym9vbGVhbn0gdHJ1ZSB3aGVuIHRleHQgaXMgKG9yIGNvbnRhaW5zKSBhIGNhbmNlbC9jbG9zZSBsYWJlbFxuICovXG5mdW5jdGlvbiBpc0NhbmNlbFRleHQodGV4dCkge1xuXHRjb25zdCBub3JtYWxpemVkID0gbm9ybWFsaXplVGV4dCh0ZXh0KVxuXHRyZXR1cm4gQ0FOQ0VMX1RFWFRfVkFSSUFOVFMuc29tZShsYWJlbCA9PiBub3JtYWxpemVkID09PSBsYWJlbCB8fCBub3JtYWxpemVkLmluY2x1ZGVzKGxhYmVsKSlcbn1cbiIsImltcG9ydCB7IGlzQ2FuY2VsVGV4dCB9IGZyb20gXCIuL21lc3NhZ2VzLmpzXCJcblxuZXhwb3J0IHsgZGlzbWlzc1N0YWxlT3ZlcmxheXMsIGRpc21pc3NPdmVybGF5cywgaXNWaXNpYmxlLCBoYXNWaXNpYmxlT3ZlcmxheSB9XG5cbi8qKlxuICogV2hldGhlciBhbiBlbGVtZW50IGlzIHJlbmRlcmVkIChub3QgaGlkZGVuLCB6ZXJvLXNpemUgb3IgZGlzcGxheTpub25lKS5cbiAqXG4gKiBAcGFyYW0ge0VsZW1lbnR9IGVsZW1lbnRcbiAqIEByZXR1cm5zIHtib29sZWFufVxuICovXG5mdW5jdGlvbiBpc1Zpc2libGUoZWxlbWVudCkge1xuXHRpZih0eXBlb2YgZWxlbWVudC5jaGVja1Zpc2liaWxpdHkgPT09IFwiZnVuY3Rpb25cIikge1xuXHRcdHJldHVybiBlbGVtZW50LmNoZWNrVmlzaWJpbGl0eSh7IHZpc2liaWxpdHlQcm9wZXJ0eTogdHJ1ZSwgY29udGVudFZpc2liaWxpdHlBdXRvOiB0cnVlLCBvcGFjaXR5UHJvcGVydHk6IHRydWUgfSlcblx0fVxuXHRjb25zdCByZWN0ID0gZWxlbWVudC5nZXRCb3VuZGluZ0NsaWVudFJlY3Q/LigpXG5cdHJldHVybiAhcmVjdCB8fCAocmVjdC53aWR0aCA+IDAgJiYgcmVjdC5oZWlnaHQgPiAwKVxufVxuXG4vKipcbiAqIEBwYXJhbSB7RG9jdW1lbnR9IGRvY3VtZW50XG4gKiBAcmV0dXJucyB7Ym9vbGVhbn0gdHJ1ZSB3aGVuIGEgZGlhbG9nLCBtZW51IG9yIGxpc3Rib3ggaXMgc3RpbGwgb3BlblxuICovXG5mdW5jdGlvbiBoYXNWaXNpYmxlT3ZlcmxheShkb2N1bWVudCkge1xuXHRyZXR1cm4gWy4uLmRvY3VtZW50LnF1ZXJ5U2VsZWN0b3JBbGwoXCJbcm9sZT1kaWFsb2ddOm5vdCguaWRtdS11aSksIFtyb2xlPW1lbnVdLCBbcm9sZT1saXN0Ym94XVwiKV0uc29tZShpc1Zpc2libGUpXG59XG5cbi8qKlxuICogQ2xvc2VzIHdoYXRldmVyIGRpYWxvZyBvciBkcm9wZG93biBpcyBsZWZ0IG9wZW4gYnkgYSBwcmV2aW91cyAocG9zc2libHkgZmFpbGVkKSBhY3Rpb24uXG4gKiBQcmVmZXJzIEVzY2FwZSB0byBhdm9pZCBhY2NpZGVudGFsbHkgY29uZmlybWluZyBhIGRlc3RydWN0aXZlIGRpYWxvZy5cbiAqXG4gKiBAcGFyYW0ge0RvY3VtZW50fSBkb2N1bWVudFxuICovXG5mdW5jdGlvbiBkaXNtaXNzU3RhbGVPdmVybGF5cyhkb2N1bWVudCkge1xuXHRjb25zdCBzdGFsZURpYWxvZyA9IGRvY3VtZW50LnF1ZXJ5U2VsZWN0b3IoXCJbcm9sZT1kaWFsb2ddOm5vdCguaWRtdS11aSlcIilcblx0aWYoc3RhbGVEaWFsb2cpIHtcblx0XHRjb25zb2xlLmRlYnVnKFwiW2lkbXVdIERpc21pc3Npbmcgc3RhbGUgZGlhbG9nIHZpYSBFc2NhcGVcIilcblx0XHRwcmVzc0VzY2FwZShkb2N1bWVudClcblx0XHQvLyBJZiBFc2NhcGUgZGlkIG5vdCBjbG9zZSBpdCwgY2xpY2sgYSBjYW5jZWwvY2xvc2UtbG9va2luZyBidXR0b24gcmF0aGVyIHRoYW4gdGhlIGZpcnN0IGJ1dHRvbi5cblx0XHRpZihkb2N1bWVudC5xdWVyeVNlbGVjdG9yKFwiW3JvbGU9ZGlhbG9nXTpub3QoLmlkbXUtdWkpXCIpKSB7XG5cdFx0XHRjb25zdCBkaWFsb2cgPSBkb2N1bWVudC5xdWVyeVNlbGVjdG9yKFwiW3JvbGU9ZGlhbG9nXTpub3QoLmlkbXUtdWkpXCIpXG5cdFx0XHRjb25zdCBidXR0b25zID0gWy4uLihkaWFsb2c/LnF1ZXJ5U2VsZWN0b3JBbGwoXCJidXR0b24sIFtyb2xlPWJ1dHRvbl1cIikgfHwgW10pXVxuXHRcdFx0Y29uc3QgY2FuY2VsID0gYnV0dG9ucy5maW5kKGJ0biA9PiBpc0NhbmNlbFRleHQoYnRuLnRleHRDb250ZW50KSlcblx0XHRcdGlmKGNhbmNlbCkge1xuXHRcdFx0XHRjb25zb2xlLmRlYnVnKFwiW2lkbXVdIERpc21pc3Npbmcgc3RhbGUgZGlhbG9nIHZpYSBjYW5jZWwgYnV0dG9uXCIpXG5cdFx0XHRcdGNhbmNlbC5jbGljaygpXG5cdFx0XHR9IGVsc2Uge1xuXHRcdFx0XHRjb25zb2xlLmRlYnVnKFwiW2lkbXVdIFN0YWxlIGRpYWxvZyByZW1haW5zOyBsZWF2aW5nIGl0IHRvIGF2b2lkIGFjY2lkZW50YWwgY29uZmlybVwiKVxuXHRcdFx0fVxuXHRcdH1cblx0fVxuXHRpZihkb2N1bWVudC5xdWVyeVNlbGVjdG9yKFwiW3JvbGU9bWVudV0sIFtyb2xlPWxpc3Rib3hdXCIpKSB7XG5cdFx0Y29uc29sZS5kZWJ1ZyhcIltpZG11XSBEaXNtaXNzaW5nIHN0YWxlIG1lbnUgdmlhIEVzY2FwZVwiKVxuXHRcdHByZXNzRXNjYXBlKGRvY3VtZW50KVxuXHRcdGlmKGRvY3VtZW50LnF1ZXJ5U2VsZWN0b3IoXCJbcm9sZT1tZW51XSwgW3JvbGU9bGlzdGJveF1cIikpIHtcblx0XHRcdGNvbnNvbGUuZGVidWcoXCJbaWRtdV0gU3RhbGUgbWVudSByZW1haW5zIGFmdGVyIEVzY2FwZTsgcmVmdXNpbmcgdG8gcmV1c2UgaXRcIilcblx0XHR9XG5cdH1cbn1cblxuLyoqXG4gKiBVc2VkIGFmdGVyIGEgZmFpbGVkIHVuc2VuZDogcHJlc3NlcyBFc2NhcGUgdW50aWwgbm8gZGlhbG9nIGlzIGxlZnQgb3BlbiAobWF4IDIgcHJlc3NlcylcbiAqXG4gKiBAcGFyYW0ge0RvY3VtZW50fSBkb2N1bWVudFxuICogQHBhcmFtIHtmdW5jdGlvbihudW1iZXIpOiBQcm9taXNlPHZvaWQ+fSB3YWl0IC0gUmVzb2x2ZXMgYWZ0ZXIgdGhlIGdpdmVuIG1pbGxpc2Vjb25kc1xuICogQHJldHVybnMge1Byb21pc2U8dm9pZD59XG4gKi9cbmFzeW5jIGZ1bmN0aW9uIGRpc21pc3NPdmVybGF5cyhkb2N1bWVudCwgd2FpdCkge1xuXHRmb3IobGV0IHByZXNzID0gMDsgcHJlc3MgPCAyOyBwcmVzcysrKSB7XG5cdFx0cHJlc3NFc2NhcGUoZG9jdW1lbnQpXG5cdFx0YXdhaXQgd2FpdCgyMDApXG5cdFx0aWYoZG9jdW1lbnQucXVlcnlTZWxlY3RvcihcIltyb2xlPWRpYWxvZ106bm90KC5pZG11LXVpKVwiKSA9PT0gbnVsbCkge1xuXHRcdFx0cmV0dXJuXG5cdFx0fVxuXHR9XG5cdC8vIExhc3QgcmVzb3J0OiBpZiBzdGlsbCBvcGVuLCB0cnkgYSBjYW5jZWwtbG9va2luZyBidXR0b24sIG5ldmVyIGEgY29uZmlybS1sb29raW5nIGZpcnN0IGJ1dHRvbi5cblx0Y29uc3QgZGlhbG9nID0gZG9jdW1lbnQucXVlcnlTZWxlY3RvcihcIltyb2xlPWRpYWxvZ106bm90KC5pZG11LXVpKVwiKVxuXHRjb25zdCBidXR0b25zID0gWy4uLihkaWFsb2c/LnF1ZXJ5U2VsZWN0b3JBbGwoXCJidXR0b24sIFtyb2xlPWJ1dHRvbl1cIikgfHwgW10pXVxuXHRjb25zdCBjYW5jZWwgPSBidXR0b25zLmZpbmQoYnRuID0+IGlzQ2FuY2VsVGV4dChidG4udGV4dENvbnRlbnQpKVxuXHRpZihjYW5jZWwpIHtcblx0XHRjYW5jZWwuY2xpY2soKVxuXHRcdGF3YWl0IHdhaXQoMjAwKVxuXHR9XG59XG5cbi8qKlxuICogQHBhcmFtIHtEb2N1bWVudH0gZG9jdW1lbnRcbiAqL1xuZnVuY3Rpb24gcHJlc3NFc2NhcGUoZG9jdW1lbnQpIHtcblx0ZG9jdW1lbnQuYm9keS5kaXNwYXRjaEV2ZW50KG5ldyBkb2N1bWVudC5kZWZhdWx0Vmlldy5LZXlib2FyZEV2ZW50KFwia2V5ZG93blwiLCB7IGtleTogXCJFc2NhcGVcIiwgYnViYmxlczogdHJ1ZSB9KSlcblx0ZG9jdW1lbnQuYm9keS5kaXNwYXRjaEV2ZW50KG5ldyBkb2N1bWVudC5kZWZhdWx0Vmlldy5LZXlib2FyZEV2ZW50KFwia2V5dXBcIiwgeyBrZXk6IFwiRXNjYXBlXCIsIGJ1YmJsZXM6IHRydWUgfSkpXG59XG4iLCJpbXBvcnQgeyBXb3JrZmxvd0VsZW1lbnQgfSBmcm9tIFwiLi4vd29ya2Zsb3cvd29ya2Zsb3ctZWxlbWVudC5qc1wiXG5pbXBvcnQgeyBkaXNtaXNzU3RhbGVPdmVybGF5cyB9IGZyb20gXCIuL292ZXJsYXlzLmpzXCJcblxuZXhwb3J0IHsgVGhyZWFkLCBmaW5kTWVzc2FnZXNXcmFwcGVyLCBmaW5kU2Nyb2xsYWJsZUNoaWxkLCBpc1RocmVhZFBhdGggfVxuXG5jb25zdCBUSFJFQURfUEFUSF9QUkVGSVggPSBcIi9kaXJlY3QvdC9cIlxuXG4vKipcbiAqIEEgY29udmVyc2F0aW9uIG9mIEluc3RhZ3JhbSdzIGRpcmVjdCBtZXNzYWdlcy5cbiAqXG4gKiBAcGFyYW0ge01lc3NhZ2VzV3JhcHBlcn0gbWVzc2FnZXNXcmFwcGVyXG4gKi9cbmZ1bmN0aW9uIFRocmVhZChtZXNzYWdlc1dyYXBwZXIpIHtcblx0V29ya2Zsb3dFbGVtZW50LmNhbGwodGhpcywgbWVzc2FnZXNXcmFwcGVyLnJvb3QpXG5cdHRoaXMubWVzc2FnZXNXcmFwcGVyID0gbWVzc2FnZXNXcmFwcGVyXG59XG5UaHJlYWQucHJvdG90eXBlID0gT2JqZWN0LmNyZWF0ZShXb3JrZmxvd0VsZW1lbnQucHJvdG90eXBlKVxuVGhyZWFkLnByb3RvdHlwZS5jb25zdHJ1Y3RvciA9IFRocmVhZFxuXG4vKipcbiAqIEBwYXJhbSB7V2luZG93fSB3aW5kb3dcbiAqIEByZXR1cm5zIHtib29sZWFufSB3aGV0aGVyIHRoZSBicm93c2VyIGlzIG9uIGEgY29udmVyc2F0aW9uXG4gKi9cbmZ1bmN0aW9uIGlzVGhyZWFkUGF0aCh3aW5kb3cpIHtcblx0cmV0dXJuIHdpbmRvdy5sb2NhdGlvbi5wYXRobmFtZS5zdGFydHNXaXRoKFRIUkVBRF9QQVRIX1BSRUZJWClcbn1cblxuLyoqXG4gKiBDbG9zZXMgc3RhbGUgZGlhbG9ncyBhbmQgbWVudXMgbGVmdCBiZWhpbmQgYnkgYSBwcmV2aW91cyBmYWlsZWQgYWN0aW9uXG4gKi9cblRocmVhZC5wcm90b3R5cGUuZGlzbWlzc1N0YWxlT3ZlcmxheXMgPSBmdW5jdGlvbigpIHtcblx0ZGlzbWlzc1N0YWxlT3ZlcmxheXModGhpcy5yb290Lm93bmVyRG9jdW1lbnQpXG59XG5cbi8qKlxuICogRmluZHMgdGhlIHNjcm9sbGFibGUgZWxlbWVudCBob2xkaW5nIHRoZSBjb252ZXJzYXRpb24gbWVzc2FnZXMuXG4gKlxuICogQHBhcmFtIHtXaW5kb3d9IHdpbmRvd1xuICogQHJldHVybnMge0VsZW1lbnR8bnVsbH1cbiAqL1xuZnVuY3Rpb24gZmluZE1lc3NhZ2VzV3JhcHBlcih3aW5kb3cpIHtcblx0Y29uc3QgY29udmVyc2F0aW9uID0gd2luZG93LmRvY3VtZW50LnF1ZXJ5U2VsZWN0b3IoXCJbZGF0YS1wYWdlbGV0PSdJR0RNZXNzYWdlc0xpc3QnXVwiKVxuXHRpZighY29udmVyc2F0aW9uKSB7XG5cdFx0cmV0dXJuIG51bGxcblx0fVxuXHRyZXR1cm4gZmluZFNjcm9sbGFibGVDaGlsZChjb252ZXJzYXRpb24sIHdpbmRvdylcbn1cblxuLyoqXG4gKiBEZXB0aCBmaXJzdCBzZWFyY2ggb2YgdGhlIGZpcnN0IGVsZW1lbnQgdGhhdCBzY3JvbGxzIHZlcnRpY2FsbHlcbiAqXG4gKiBAcGFyYW0ge0VsZW1lbnR9IHBhcmVudFxuICogQHBhcmFtIHtXaW5kb3d9ICB3aW5kb3dcbiAqIEByZXR1cm5zIHtFbGVtZW50fG51bGx9XG4gKi9cbmZ1bmN0aW9uIGZpbmRTY3JvbGxhYmxlQ2hpbGQocGFyZW50LCB3aW5kb3cpIHtcblx0Zm9yKGNvbnN0IGNoaWxkIG9mIHBhcmVudC5jaGlsZHJlbikge1xuXHRcdGNvbnN0IHN0eWxlID0gd2luZG93LmdldENvbXB1dGVkU3R5bGUoY2hpbGQpXG5cdFx0Ly8gU2hvcnQgY29udmVyc2F0aW9ucyBmaXQgaW4gdGhlIHZpZXdwb3J0OiBzY3JvbGxIZWlnaHQgZXF1YWxzIGNsaWVudEhlaWdodCwgYnV0IHRoaXMgaXMgc3RpbGwgdGhlIHNjcm9sbGVyLlxuXHRcdGlmKChzdHlsZS5vdmVyZmxvd1kgPT09IFwiYXV0b1wiIHx8IHN0eWxlLm92ZXJmbG93WSA9PT0gXCJzY3JvbGxcIikgJiYgY2hpbGQuY2xpZW50SGVpZ2h0ID4gMCAmJiBjaGlsZC5zY3JvbGxIZWlnaHQgPj0gY2hpbGQuY2xpZW50SGVpZ2h0KSB7XG5cdFx0XHRyZXR1cm4gY2hpbGRcblx0XHR9XG5cdFx0Y29uc3QgZm91bmQgPSBmaW5kU2Nyb2xsYWJsZUNoaWxkKGNoaWxkLCB3aW5kb3cpXG5cdFx0aWYoZm91bmQpIHtcblx0XHRcdHJldHVybiBmb3VuZFxuXHRcdH1cblx0fVxuXHRyZXR1cm4gbnVsbFxufVxuIiwiZXhwb3J0IHsgc2xlZXAsIGJhY2tvZmZEZWxheSwgcmFuZG9tRGVsYXkgfVxuXG4vKipcbiAqIFJlc29sdmVzIGFmdGVyIG1zIG1pbGxpc2Vjb25kcywgb3IgcmVqZWN0cyBhcyBzb29uIGFzIHNpZ25hbCBpcyBhYm9ydGVkLlxuICpcbiAqIEBwYXJhbSB7bnVtYmVyfSAgICAgICAgICBtc1xuICogQHBhcmFtIHtBYm9ydFNpZ25hbH0gICAgIFtzaWduYWxdXG4gKiBAcmV0dXJucyB7UHJvbWlzZTx2b2lkPn1cbiAqL1xuZnVuY3Rpb24gc2xlZXAobXMsIHNpZ25hbCkge1xuXHRyZXR1cm4gbmV3IFByb21pc2UoKHJlc29sdmUsIHJlamVjdCkgPT4ge1xuXHRcdGlmKHNpZ25hbD8uYWJvcnRlZCkge1xuXHRcdFx0cmVqZWN0KG5ldyBFcnJvcihgc2xlZXAgYWJvcnRlZDogJHtzaWduYWwucmVhc29ufWApKVxuXHRcdFx0cmV0dXJuXG5cdFx0fVxuXHRcdGNvbnN0IG9uQWJvcnQgPSAoKSA9PiB7XG5cdFx0XHRjbGVhclRpbWVvdXQodGltZXIpXG5cdFx0XHRyZWplY3QobmV3IEVycm9yKGBzbGVlcCBhYm9ydGVkOiAke3NpZ25hbC5yZWFzb259YCkpXG5cdFx0fVxuXHRcdGNvbnN0IHRpbWVyID0gc2V0VGltZW91dCgoKSA9PiB7XG5cdFx0XHRzaWduYWw/LnJlbW92ZUV2ZW50TGlzdGVuZXIoXCJhYm9ydFwiLCBvbkFib3J0KVxuXHRcdFx0cmVzb2x2ZSgpXG5cdFx0fSwgbXMpXG5cdFx0c2lnbmFsPy5hZGRFdmVudExpc3RlbmVyKFwiYWJvcnRcIiwgb25BYm9ydCwgeyBvbmNlOiB0cnVlIH0pXG5cdH0pXG59XG5cbi8qKlxuICogRXhwb25lbnRpYWwgYmFja29mZjogYmFzZU1zLCAyKmJhc2VNcywgNCpiYXNlTXMuLi4gY2FwcGVkIGF0IG1heE1zXG4gKlxuICogQHBhcmFtIHtudW1iZXJ9IGF0dGVtcHQgLSAxIGZvciB0aGUgZmlyc3QgZmFpbHVyZVxuICogQHBhcmFtIHtudW1iZXJ9IGJhc2VNc1xuICogQHBhcmFtIHtudW1iZXJ9IG1heE1zXG4gKiBAcmV0dXJucyB7bnVtYmVyfVxuICovXG5mdW5jdGlvbiBiYWNrb2ZmRGVsYXkoYXR0ZW1wdCwgYmFzZU1zLCBtYXhNcykge1xuXHRyZXR1cm4gTWF0aC5taW4obWF4TXMsIGJhc2VNcyAqIE1hdGgucG93KDIsIE1hdGgubWF4KDAsIGF0dGVtcHQgLSAxKSkpXG59XG5cbi8qKlxuICogUmFuZG9tIGRlbGF5IGluIHRoZSBpbmNsdXNpdmUgcmFuZ2UgW21pbk1zLCBtYXhNc11cbiAqXG4gKiBAcGFyYW0ge251bWJlcn0gbWluTXNcbiAqIEBwYXJhbSB7bnVtYmVyfSBtYXhNc1xuICogQHBhcmFtIHtmdW5jdGlvbigpOiBudW1iZXJ9IFtyYW5kb209TWF0aC5yYW5kb21dXG4gKiBAcmV0dXJucyB7bnVtYmVyfVxuICovXG5mdW5jdGlvbiByYW5kb21EZWxheShtaW5NcywgbWF4TXMsIHJhbmRvbSA9IE1hdGgucmFuZG9tKSB7XG5cdHJldHVybiBtaW5NcyArIE1hdGguZmxvb3IocmFuZG9tKCkgKiAobWF4TXMgLSBtaW5NcyArIDEpKVxufVxuIiwiZXhwb3J0IHsgaG92ZXJPdXQsIGhvdmVySW4gfVxuXG4vKipcbiAqIERpc3BhdGNoZXMgcG9pbnRlciBhbmQgbW91c2UgaG92ZXIgZXZlbnRzIG9uIGEgdGFyZ2V0IGVsZW1lbnQuXG4gKiBJbnN0YWdyYW0ncyBSZWFjdCB1c2VzIHBvaW50ZXIgZXZlbnRzIGludGVybmFsbHk7IG1vdXNlIGV2ZW50cyBhbG9uZSBhcmUgaW5zdWZmaWNpZW50LlxuICpcbiAqIEBwYXJhbSB7RWxlbWVudH0gdGFyZ2V0XG4gKi9cbmZ1bmN0aW9uIGhvdmVySW4odGFyZ2V0KSB7XG5cdGNvbnN0IHJlY3QgPSB0YXJnZXQuZ2V0Qm91bmRpbmdDbGllbnRSZWN0KClcblx0Y29uc3Qgb3B0cyA9IHtcblx0XHRidWJibGVzOiB0cnVlLFxuXHRcdGNhbmNlbGFibGU6IHRydWUsXG5cdFx0Y2xpZW50WDogcmVjdC54ICsgcmVjdC53aWR0aCAvIDIsXG5cdFx0Y2xpZW50WTogcmVjdC55ICsgcmVjdC5oZWlnaHQgLyAyLFxuXHRcdHBvaW50ZXJJZDogMSxcblx0XHRwb2ludGVyVHlwZTogXCJtb3VzZVwiLFxuXHR9XG5cdHRhcmdldC5kaXNwYXRjaEV2ZW50KG5ldyBQb2ludGVyRXZlbnQoXCJwb2ludGVyZW50ZXJcIiwgeyAuLi5vcHRzLCBidWJibGVzOiBmYWxzZSB9KSlcblx0dGFyZ2V0LmRpc3BhdGNoRXZlbnQobmV3IFBvaW50ZXJFdmVudChcInBvaW50ZXJvdmVyXCIsIG9wdHMpKVxuXHR0YXJnZXQuZGlzcGF0Y2hFdmVudChuZXcgUG9pbnRlckV2ZW50KFwicG9pbnRlcm1vdmVcIiwgb3B0cykpXG5cdHRhcmdldC5kaXNwYXRjaEV2ZW50KG5ldyBNb3VzZUV2ZW50KFwibW91c2VlbnRlclwiLCB7IC4uLm9wdHMsIGJ1YmJsZXM6IGZhbHNlIH0pKVxuXHR0YXJnZXQuZGlzcGF0Y2hFdmVudChuZXcgTW91c2VFdmVudChcIm1vdXNlb3ZlclwiLCBvcHRzKSlcblx0dGFyZ2V0LmRpc3BhdGNoRXZlbnQobmV3IE1vdXNlRXZlbnQoXCJtb3VzZW1vdmVcIiwgb3B0cykpXG59XG5cbi8qKlxuICogRGlzcGF0Y2hlcyBwb2ludGVyIGFuZCBtb3VzZSBsZWF2ZSBldmVudHMgb24gYSB0YXJnZXQgZWxlbWVudC5cbiAqXG4gKiBAcGFyYW0ge0VsZW1lbnR9IHRhcmdldFxuICovXG5mdW5jdGlvbiBob3Zlck91dCh0YXJnZXQpIHtcblx0Y29uc3QgcmVjdCA9IHRhcmdldC5nZXRCb3VuZGluZ0NsaWVudFJlY3QoKVxuXHRjb25zdCBvcHRzID0ge1xuXHRcdGJ1YmJsZXM6IHRydWUsXG5cdFx0Y2FuY2VsYWJsZTogdHJ1ZSxcblx0XHRjbGllbnRYOiByZWN0LnggKyByZWN0LndpZHRoIC8gMixcblx0XHRjbGllbnRZOiByZWN0LnkgKyByZWN0LmhlaWdodCAvIDIsXG5cdFx0cG9pbnRlcklkOiAxLFxuXHRcdHBvaW50ZXJUeXBlOiBcIm1vdXNlXCIsXG5cdH1cblx0dGFyZ2V0LmRpc3BhdGNoRXZlbnQobmV3IFBvaW50ZXJFdmVudChcInBvaW50ZXJvdXRcIiwgb3B0cykpXG5cdHRhcmdldC5kaXNwYXRjaEV2ZW50KG5ldyBQb2ludGVyRXZlbnQoXCJwb2ludGVybGVhdmVcIiwgeyAuLi5vcHRzLCBidWJibGVzOiBmYWxzZSB9KSlcblx0dGFyZ2V0LmRpc3BhdGNoRXZlbnQobmV3IE1vdXNlRXZlbnQoXCJtb3VzZW91dFwiLCBvcHRzKSlcblx0dGFyZ2V0LmRpc3BhdGNoRXZlbnQobmV3IE1vdXNlRXZlbnQoXCJtb3VzZWxlYXZlXCIsIHsgLi4ub3B0cywgYnViYmxlczogZmFsc2UgfSkpXG59XG5cbiIsImltcG9ydCB7IFdvcmtmbG93RWxlbWVudCB9IGZyb20gXCIuLi93b3JrZmxvdy93b3JrZmxvdy1lbGVtZW50LmpzXCJcbmltcG9ydCB7IHNsZWVwIH0gZnJvbSBcIi4uL3dvcmtmbG93L3RpbWluZy5qc1wiXG5pbXBvcnQgeyBob3ZlckluLCBob3Zlck91dCB9IGZyb20gXCIuL211dGF0aW9ucy5qc1wiXG5pbXBvcnQgeyBkaXNtaXNzU3RhbGVPdmVybGF5cywgaXNWaXNpYmxlLCBoYXNWaXNpYmxlT3ZlcmxheSB9IGZyb20gXCIuL292ZXJsYXlzLmpzXCJcbmltcG9ydCB7IFVOU0VORF9URVhUX1ZBUklBTlRTLCBMQUJFTF9QQVRURVJOUywgaXNDYW5jZWxUZXh0IH0gZnJvbSBcIi4vbWVzc2FnZXMuanNcIlxuXG5leHBvcnQgeyBNZXNzYWdlLCBmaW5kQWN0aW9uQnV0dG9uLCBmaW5kVW5zZW5kTWVudUl0ZW0sIGZpbmRDb25maXJtVW5zZW5kQnV0dG9uLCBjb2xsZWN0SG92ZXJUYXJnZXRzLCBpc1Vuc2VuZFRleHQgfVxuXG5jb25zdCBJR05PUkVEX0FUVFJJQlVURSA9IFwiZGF0YS1pZG11LWlnbm9yZVwiXG5jb25zdCBVTlNFTlRfQVRUUklCVVRFID0gXCJkYXRhLWlkbXUtdW5zZW50XCJcblxuLyoqXG4gKiBBIG1lc3NhZ2Ugc2VudCBieSB0aGUgY3VycmVudCB1c2VyLCBhcyByZW5kZXJlZCBieSBJbnN0YWdyYW0uXG4gKlxuICogRWFjaCBzdGVwIG9mIHRoZSB1bnNlbmQgd29ya2Zsb3cgaXMgYW4gaW5zdGFuY2UgbWV0aG9kIHRha2luZyB0aGUgb3V0cHV0IG9mXG4gKiB0aGUgcHJldmlvdXMgc3RlcCBhbmQgYW4gQWJvcnRDb250cm9sbGVyLCBzbyBpdCBjYW4gYmUgY29tcG9zZWQgd2l0aCBwaXBlKCkuXG4gKlxuICogQHBhcmFtIHtFbGVtZW50fSByb290XG4gKi9cbmZ1bmN0aW9uIE1lc3NhZ2Uocm9vdCkge1xuXHRXb3JrZmxvd0VsZW1lbnQuY2FsbCh0aGlzLCByb290KVxufVxuTWVzc2FnZS5wcm90b3R5cGUgPSBPYmplY3QuY3JlYXRlKFdvcmtmbG93RWxlbWVudC5wcm90b3R5cGUpXG5NZXNzYWdlLnByb3RvdHlwZS5jb25zdHJ1Y3RvciA9IE1lc3NhZ2VcblxuLyoqXG4gKiBAcGFyYW0ge3N0cmluZ3xudWxsfSB0ZXh0XG4gKiBAcmV0dXJucyB7c3RyaW5nfVxuICovXG5mdW5jdGlvbiBub3JtYWxpemVUZXh0KHRleHQpIHtcblx0cmV0dXJuICh0ZXh0ID8/IFwiXCIpLm5vcm1hbGl6ZShcIk5GQ1wiKS5yZXBsYWNlKC9b4oCY4oCZXS9nLCBcIidcIikucmVwbGFjZSgvXFxzKy9nLCBcIiBcIikudHJpbSgpLnRvTG9jYWxlTG93ZXJDYXNlKClcbn1cblxuLyoqXG4gKiBAcGFyYW0ge3N0cmluZ3xudWxsfSB0ZXh0XG4gKiBAcmV0dXJucyB7Ym9vbGVhbn0gdHJ1ZSB3aGVuIHRleHQgaXMgb25lIG9mIHRoZSBsb2NhbGl6ZWQgXCJVbnNlbmRcIiBsYWJlbHNcbiAqL1xuZnVuY3Rpb24gaXNVbnNlbmRUZXh0KHRleHQpIHtcblx0Y29uc3Qgbm9ybWFsaXplZCA9IG5vcm1hbGl6ZVRleHQodGV4dClcblx0cmV0dXJuIFVOU0VORF9URVhUX1ZBUklBTlRTLnNvbWUodmFyaWFudCA9PiB7XG5cdFx0aWYobm9ybWFsaXplZCA9PT0gdmFyaWFudCkgcmV0dXJuIHRydWVcblx0XHQvLyBJbnN0YWdyYW0ncyBtZW51IHJvdyByZW5kZXJzIHRoZSBsYWJlbCB0d2ljZSBpbiB0ZXh0Q29udGVudCAoYWNjZXNzaWJsZSBjb3B5ICsgdmlzaWJsZSBjb3B5KS5cblx0XHRyZXR1cm4gbm9ybWFsaXplZC5sZW5ndGggPiB2YXJpYW50Lmxlbmd0aCAmJiBub3JtYWxpemVkLmxlbmd0aCAlIHZhcmlhbnQubGVuZ3RoID09PSAwICYmIG5vcm1hbGl6ZWQgPT09IHZhcmlhbnQucmVwZWF0KG5vcm1hbGl6ZWQubGVuZ3RoIC8gdmFyaWFudC5sZW5ndGgpXG5cdH0pXG59XG5cbi8qKlxuICogRmluZCB0aGUgYWN0aW9uIChcIi4uLlwiKSBidXR0b24gb2YgYSBtZXNzYWdlIHJvdy5cbiAqIEluc3RhZ3JhbSBwdXRzIHRoZSBhcmlhLWxhYmVsIG9uIGEgbmVzdGVkIFNWRy90aXRsZSwgc28gbWF0Y2hlcyBhcmUgd2Fsa2VkIHVwIHRvIHRoZSBuZWFyZXN0IGJ1dHRvbi5cbiAqIEZhbGxzIGJhY2sgdG8gYSBjYXNlLWluc2Vuc2l0aXZlIHNjYW4gYmVjYXVzZSBDU1MgYXR0cmlidXRlIHNlbGVjdG9ycyBhcmUgY2FzZS1zZW5zaXRpdmUuXG4gKlxuICogQHBhcmFtIHtFbGVtZW50fSBzY29wZVxuICogQHJldHVybnMge0VsZW1lbnR8bnVsbH1cbiAqL1xuZnVuY3Rpb24gZmluZEFjdGlvbkJ1dHRvbihzY29wZSkge1xuXHRmb3IoY29uc3Qgc2VsZWN0b3Igb2YgTEFCRUxfUEFUVEVSTlMpIHtcblx0XHRjb25zdCBlbGVtZW50ID0gc2NvcGUucXVlcnlTZWxlY3RvcihzZWxlY3Rvcilcblx0XHRpZihlbGVtZW50KSB7XG5cdFx0XHRjb25zdCBidXR0b24gPSByZXNvbHZlQnV0dG9uKGVsZW1lbnQsIHNjb3BlKVxuXHRcdFx0aWYoYnV0dG9uKSB7XG5cdFx0XHRcdHJldHVybiBidXR0b25cblx0XHRcdH1cblx0XHR9XG5cdH1cblx0Ly8gQ2FzZS1pbnNlbnNpdGl2ZSBhcmlhLWxhYmVsIHNjYW46IGNhdGNoZXMgbG9jYWxpemVkIGxhYmVscyBub3QgaW4gTEFCRUxfUEFUVEVSTlMgb3IgY2FzZSB2YXJpYW50cy5cblx0Y29uc3QgYXJpYUNhbmRpZGF0ZXMgPSBzY29wZS5xdWVyeVNlbGVjdG9yQWxsKFwiW2FyaWEtbGFiZWxdLCBbYXJpYS1oYXNwb3B1cD0nbWVudSddLCBbYXJpYS1oYXNwb3B1cD0ndHJ1ZSddXCIpXG5cdGZvcihjb25zdCBlbGVtZW50IG9mIGFyaWFDYW5kaWRhdGVzKSB7XG5cdFx0Y29uc3QgbGFiZWwgPSAoZWxlbWVudC5nZXRBdHRyaWJ1dGUoXCJhcmlhLWxhYmVsXCIpIHx8IFwiXCIpLnRvTG93ZXJDYXNlKClcblx0XHRjb25zdCBoYXNNZW51ID0gZWxlbWVudC5nZXRBdHRyaWJ1dGUoXCJhcmlhLWhhc3BvcHVwXCIpID09PSBcIm1lbnVcIiB8fCBlbGVtZW50LmdldEF0dHJpYnV0ZShcImFyaWEtaGFzcG9wdXBcIikgPT09IFwidHJ1ZVwiXG5cdFx0Y29uc3QgbG9va3NMaWtlTW9yZSA9IC9tb3JlfG9wdGlvbnxwbHVzfGF1dHJlc3xvcGNpb25lc3xvcHppb25pfG9ww6fDtWVzfHdlaXRlcmV8b3B0aXx3acSZY2VqfG1lZXJ8ZGFoYS8udGVzdChsYWJlbClcblx0XHRpZighbG9va3NMaWtlTW9yZSAmJiAhaGFzTWVudSkge1xuXHRcdFx0Y29udGludWVcblx0XHR9XG5cdFx0Y29uc3QgYnV0dG9uID0gcmVzb2x2ZUJ1dHRvbihlbGVtZW50LCBzY29wZSlcblx0XHRpZihidXR0b24pIHtcblx0XHRcdHJldHVybiBidXR0b25cblx0XHR9XG5cdH1cblx0Ly8gRmFsbGJhY2s6IGFueSByb2xlPWJ1dHRvbi9kaXYgYnV0dG9uIHdpdGggYXJpYS1oYXNwb3B1cD1tZW51IGluc2lkZSB0aGUgbWVzc2FnZSByb3dcblx0cmV0dXJuIHNjb3BlLnF1ZXJ5U2VsZWN0b3IoXCJbcm9sZT1idXR0b25dW2FyaWEtaGFzcG9wdXA9J21lbnUnXSwgYnV0dG9uW2FyaWEtaGFzcG9wdXA9J21lbnUnXSwgW3JvbGU9YnV0dG9uXVthcmlhLWhhc3BvcHVwPSd0cnVlJ11cIilcbn1cblxuLyoqXG4gKiBAcGFyYW0ge0VsZW1lbnR9IGVsZW1lbnRcbiAqIEBwYXJhbSB7RWxlbWVudH0gc2NvcGVcbiAqIEByZXR1cm5zIHtFbGVtZW50fG51bGx9XG4gKi9cbmZ1bmN0aW9uIHJlc29sdmVCdXR0b24oZWxlbWVudCwgc2NvcGUpIHtcblx0Y29uc3QgYnV0dG9uID0gZWxlbWVudC5jbG9zZXN0KFwiW3JvbGU9YnV0dG9uXVwiKSB8fCBlbGVtZW50LmNsb3Nlc3QoXCJidXR0b25cIilcblx0aWYoYnV0dG9uICYmIHNjb3BlLmNvbnRhaW5zKGJ1dHRvbikpIHtcblx0XHRyZXR1cm4gYnV0dG9uXG5cdH1cblx0aWYoZWxlbWVudC50YWdOYW1lID09PSBcIkJVVFRPTlwiIHx8IGVsZW1lbnQuZ2V0QXR0cmlidXRlKFwicm9sZVwiKSA9PT0gXCJidXR0b25cIikge1xuXHRcdHJldHVybiBlbGVtZW50XG5cdH1cblx0cmV0dXJuIG51bGxcbn1cblxuLyoqXG4gKiBGaW5kcyB0aGUgXCJVbnNlbmRcIiBlbnRyeSBvZiBhbiBvcGVuIGFjdGlvbnMgbWVudS5cbiAqIFByZWZlcnMgbWVudS9tZW51aXRlbSBzY29wZXMsIGJ1dCBhbHNvIGFjY2VwdHMgZXhhY3QgdGV4dCBtYXRjaGVzIGVsc2V3aGVyZVxuICogYmVjYXVzZSBJbnN0YWdyYW0gbWVudSBtYXJrdXAgdmFyaWVzLlxuICpcbiAqIEBwYXJhbSB7RG9jdW1lbnR9IGRvY3VtZW50XG4gKiBAcGFyYW0ge05vZGVbXX0gICBbbm9kZXNdIC0gTm9kZXMgdG8gc2VhcmNoIGZpcnN0IChhZGRlZCBieSBhIG11dGF0aW9uKVxuICogQHJldHVybnMge0VsZW1lbnR8dW5kZWZpbmVkfVxuICovXG5jb25zdCBNRU5VX0NBTkRJREFURV9TRUxFQ1RPUiA9IFwiW3JvbGU9bWVudWl0ZW1dLCBbcm9sZT1tZW51XSBzcGFuLCBbcm9sZT1tZW51XSBkaXYsIFtyb2xlPW1lbnVdIGJ1dHRvbiwgW3JvbGU9bWVudV0gW3JvbGU9YnV0dG9uXSwgW3JvbGU9ZGlhbG9nXTpub3QoLmlkbXUtdWkpIGJ1dHRvbiwgW3JvbGU9ZGlhbG9nXTpub3QoLmlkbXUtdWkpIFtyb2xlPWJ1dHRvbl1cIlxuY29uc3QgT1ZFUkxBWV9TRUxFQ1RPUiA9IFwiW3JvbGU9bWVudV0sIFtyb2xlPWxpc3Rib3hdLCBbcm9sZT1kaWFsb2ddOm5vdCguaWRtdS11aSlcIlxuXG4vKipcbiAqIFJlY29yZHMgd2hpY2ggb3ZlcmxheXMgYW5kIG1lbnUgY2FuZGlkYXRlcyBhcmUgYWxyZWFkeSB2aXNpYmxlLCBzbyB0aGF0IGEgbG9va3VwIGFmdGVyIGEgY2xpY2tcbiAqIGNhbm5vdCBwaWNrIGFuIGl0ZW0gZnJvbSBhIHN0YWxlIG1lbnUgb3IgZGlhbG9nIGxlZnQgb3BlbiBieSBhbm90aGVyIG1lc3NhZ2UuXG4gKlxuICogQHBhcmFtIHtEb2N1bWVudH0gZG9jdW1lbnRcbiAqIEByZXR1cm5zIHt7IG92ZXJsYXlzOiBNYXA8RWxlbWVudCwgYm9vbGVhbj4sIGl0ZW1zOiBNYXA8RWxlbWVudCwgYm9vbGVhbj4gfX1cbiAqL1xuZnVuY3Rpb24gc25hcHNob3RWaXNpYmxlT3ZlcmxheXMoZG9jdW1lbnQpIHtcblx0Y29uc3Qgb3ZlcmxheXMgPSBuZXcgTWFwKClcblx0Zm9yKGNvbnN0IG92ZXJsYXkgb2YgZG9jdW1lbnQucXVlcnlTZWxlY3RvckFsbChPVkVSTEFZX1NFTEVDVE9SKSkge1xuXHRcdG92ZXJsYXlzLnNldChvdmVybGF5LCBpc1Zpc2libGUob3ZlcmxheSkpXG5cdH1cblx0Y29uc3QgaXRlbXMgPSBuZXcgTWFwKClcblx0Zm9yKGNvbnN0IGl0ZW0gb2YgZG9jdW1lbnQucXVlcnlTZWxlY3RvckFsbChNRU5VX0NBTkRJREFURV9TRUxFQ1RPUikpIHtcblx0XHRpdGVtcy5zZXQoaXRlbSwgaXNWaXNpYmxlKGl0ZW0pKVxuXHR9XG5cdHJldHVybiB7IG92ZXJsYXlzLCBpdGVtcyB9XG59XG5cbi8qKlxuICogQHBhcmFtIHtFbGVtZW50fSBlbGVtZW50XG4gKiBAcGFyYW0ge3sgb3ZlcmxheXM6IE1hcDxFbGVtZW50LCBib29sZWFuPiwgaXRlbXM6IE1hcDxFbGVtZW50LCBib29sZWFuPiB9fG51bGx9IGJlZm9yZVxuICogQHJldHVybnMge2Jvb2xlYW59IHRydWUgd2hlbiB0aGUgZWxlbWVudCBkaWQgbm90IGNvbWUgZnJvbSBhbiBvdmVybGF5IHRoYXQgd2FzIGFscmVhZHkgdmlzaWJsZVxuICovXG5mdW5jdGlvbiBpc0ZyZXNoSXRlbShlbGVtZW50LCBiZWZvcmUpIHtcblx0aWYoIWJlZm9yZSkge1xuXHRcdHJldHVybiB0cnVlXG5cdH1cblx0aWYoYmVmb3JlLml0ZW1zLmdldChlbGVtZW50KSA9PT0gdHJ1ZSAmJiBpc1Zpc2libGUoZWxlbWVudCkpIHtcblx0XHRyZXR1cm4gZmFsc2Vcblx0fVxuXHRjb25zdCBvdmVybGF5ID0gZWxlbWVudC5jbG9zZXN0Py4oT1ZFUkxBWV9TRUxFQ1RPUilcblx0aWYob3ZlcmxheSAmJiBiZWZvcmUub3ZlcmxheXMuZ2V0KG92ZXJsYXkpID09PSB0cnVlKSB7XG5cdFx0cmV0dXJuIGZhbHNlXG5cdH1cblx0cmV0dXJuIHRydWVcbn1cblxuZnVuY3Rpb24gZmluZFVuc2VuZE1lbnVJdGVtKGRvY3VtZW50LCBub2RlcyA9IFtdLCBiZWZvcmUgPSBudWxsKSB7XG5cdGNvbnN0IHNlZW4gPSBuZXcgU2V0KClcblx0Y29uc3QgY2FuZGlkYXRlcyA9IFtdXG5cdGNvbnN0IHB1c2hBbGwgPSAocm9vdCkgPT4ge1xuXHRcdGlmKCFyb290IHx8IHJvb3Qubm9kZVR5cGUgIT09IDEpIHtcblx0XHRcdHJldHVyblxuXHRcdH1cblx0XHRpZihyb290Lm1hdGNoZXM/LihcIltyb2xlPW1lbnVpdGVtXSwgW3JvbGU9bWVudV0gW3JvbGU9YnV0dG9uXSwgW3JvbGU9bWVudV0gc3BhbiwgW3JvbGU9bWVudV0gZGl2LCBbcm9sZT1kaWFsb2ddOm5vdCguaWRtdS11aSkgYnV0dG9uLCBbcm9sZT1kaWFsb2ddOm5vdCguaWRtdS11aSkgW3JvbGU9YnV0dG9uXVwiKSkge1xuXHRcdFx0Y2FuZGlkYXRlcy5wdXNoKHJvb3QpXG5cdFx0fVxuXHRcdGZvcihjb25zdCBlbCBvZiByb290LnF1ZXJ5U2VsZWN0b3JBbGw/LihcIltyb2xlPW1lbnVpdGVtXSwgW3JvbGU9bWVudV0gc3BhbiwgW3JvbGU9bWVudV0gZGl2LCBbcm9sZT1tZW51XSBidXR0b24sIFtyb2xlPW1lbnVdIFtyb2xlPWJ1dHRvbl0sIFtyb2xlPWRpYWxvZ106bm90KC5pZG11LXVpKSBidXR0b24sIFtyb2xlPWRpYWxvZ106bm90KC5pZG11LXVpKSBbcm9sZT1idXR0b25dXCIpIHx8IFtdKSB7XG5cdFx0XHRjYW5kaWRhdGVzLnB1c2goZWwpXG5cdFx0fVxuXHR9XG5cdGZvcihjb25zdCBub2RlIG9mIG5vZGVzKSB7XG5cdFx0cHVzaEFsbChub2RlKVxuXHR9XG5cdHB1c2hBbGwoZG9jdW1lbnQuYm9keSlcblx0Zm9yKGNvbnN0IGVsZW1lbnQgb2YgY2FuZGlkYXRlcykge1xuXHRcdGlmKHNlZW4uaGFzKGVsZW1lbnQpKSB7XG5cdFx0XHRjb250aW51ZVxuXHRcdH1cblx0XHRzZWVuLmFkZChlbGVtZW50KVxuXHRcdGlmKCFpc0ZyZXNoSXRlbShlbGVtZW50LCBiZWZvcmUpKSB7XG5cdFx0XHRjb250aW51ZVxuXHRcdH1cblx0XHRpZighaXNVbnNlbmRUZXh0KGVsZW1lbnQudGV4dENvbnRlbnQpKSB7XG5cdFx0XHRjb250aW51ZVxuXHRcdH1cblx0XHQvLyBQcmVmZXIgdGhlIG1vc3QgY2xpY2thYmxlIGVsZW1lbnQ6IG1lbnVpdGVtL2J1dHRvbiBpdHNlbGYsIGVsc2UgYSBzbWFsbCB0ZXh0IG5vZGUuXG5cdFx0aWYoZWxlbWVudC5nZXRBdHRyaWJ1dGU/LihcInJvbGVcIikgPT09IFwibWVudWl0ZW1cIiB8fCBlbGVtZW50LnRhZ05hbWUgPT09IFwiQlVUVE9OXCIgfHwgZWxlbWVudC5nZXRBdHRyaWJ1dGU/LihcInJvbGVcIikgPT09IFwiYnV0dG9uXCIpIHtcblx0XHRcdHJldHVybiBlbGVtZW50XG5cdFx0fVxuXHRcdGlmKGVsZW1lbnQuZmlyc3RDaGlsZD8ubm9kZVR5cGUgPT09IDMpIHtcblx0XHRcdHJldHVybiBlbGVtZW50XG5cdFx0fVxuXHRcdC8vIEFjY2VwdCBsZWFmLWlzaCBlbGVtZW50cyB3aG9zZSBub3JtYWxpemVkIHRleHQgaXMganVzdCB0aGUgbGFiZWwuXG5cdFx0Y29uc3QgZGlyZWN0VGV4dCA9IG5vcm1hbGl6ZVRleHQoZWxlbWVudC50ZXh0Q29udGVudClcblx0XHRpZihVTlNFTkRfVEVYVF9WQVJJQU5UUy5pbmNsdWRlcyhkaXJlY3RUZXh0KSkge1xuXHRcdFx0cmV0dXJuIGVsZW1lbnRcblx0XHR9XG5cdH1cblx0cmV0dXJuIHVuZGVmaW5lZFxufVxuXG4vKipcbiAqIFBpY2sgdGhlIGNvbmZpcm1hdGlvbiBidXR0b24gaW4gdGhlIHVuc2VuZCBkaWFsb2cuIFByZWZlciBhIGJ1dHRvbiB3aG9zZSB0ZXh0XG4gKiBtYXRjaGVzIGFuIHVuc2VuZCBsYWJlbDsgYXZvaWQgQ2FuY2VsL0Nsb3NlOyBmYWxsIGJhY2sgdG8gdGhlIGxhc3Qgbm9uLWNhbmNlbCBidXR0b24uXG4gKlxuICogQHBhcmFtIHtEb2N1bWVudH0gZG9jdW1lbnRcbiAqIEByZXR1cm5zIHtFbGVtZW50fG51bGx9XG4gKi9cbmZ1bmN0aW9uIHBpY2tDb25maXJtQnV0dG9uKGRpYWxvZykge1xuXHRjb25zdCBidXR0b25zID0gWy4uLmRpYWxvZy5xdWVyeVNlbGVjdG9yQWxsKFwiYnV0dG9uLCBbcm9sZT1idXR0b25dXCIpXS5maWx0ZXIoYnRuID0+IHtcblx0XHRjb25zdCByZWN0ID0gYnRuLmdldEJvdW5kaW5nQ2xpZW50UmVjdD8uKClcblx0XHRyZXR1cm4gIXJlY3QgfHwgKHJlY3Qud2lkdGggPiAwICYmIHJlY3QuaGVpZ2h0ID4gMClcblx0fSlcblx0Y29uc3QgdW5zZW5kTWF0Y2ggPSBidXR0b25zLmZpbmQoYnRuID0+IGlzVW5zZW5kVGV4dChidG4udGV4dENvbnRlbnQpKVxuXHRpZih1bnNlbmRNYXRjaCkge1xuXHRcdHJldHVybiB1bnNlbmRNYXRjaFxuXHR9XG5cdGNvbnN0IG5vbkNhbmNlbCA9IGJ1dHRvbnMuZmlsdGVyKGJ0biA9PiAhaXNDYW5jZWxUZXh0KGJ0bi50ZXh0Q29udGVudCkpXG5cdGlmKG5vbkNhbmNlbC5sZW5ndGggPiAwKSB7XG5cdFx0cmV0dXJuIG5vbkNhbmNlbFtub25DYW5jZWwubGVuZ3RoIC0gMV1cblx0fVxuXHRyZXR1cm4gYnV0dG9uc1swXSB8fCBudWxsXG59XG5cbi8qKlxuICogQHBhcmFtIHtEb2N1bWVudH0gZG9jdW1lbnRcbiAqIEBwYXJhbSB7RWxlbWVudH0gIFtleGNsdWRlXSAtIGVsZW1lbnQgd2hvc2UgZGlhbG9nIG11c3Qgbm90IGJlIHBpY2tlZCAodGhlIGFjdGlvbnMgbWVudSBpdHNlbGYgaXMgYSByb2xlPWRpYWxvZylcbiAqIEByZXR1cm5zIHtFbGVtZW50fG51bGx9XG4gKi9cbmZ1bmN0aW9uIGZpbmRDb25maXJtVW5zZW5kQnV0dG9uKGRvY3VtZW50LCBleGNsdWRlID0gbnVsbCwgYmVmb3JlID0gbnVsbCkge1xuXHRjb25zdCBkaWFsb2dzID0gWy4uLmRvY3VtZW50LnF1ZXJ5U2VsZWN0b3JBbGwoXCJbcm9sZT1kaWFsb2ddOm5vdCguaWRtdS11aSlcIildXG5cdFx0LmZpbHRlcihkaWFsb2cgPT4gIWV4Y2x1ZGUgfHwgIWRpYWxvZy5jb250YWlucyhleGNsdWRlKSlcblx0XHQuZmlsdGVyKGRpYWxvZyA9PiAhYmVmb3JlIHx8IGJlZm9yZS5vdmVybGF5cy5nZXQoZGlhbG9nKSAhPT0gdHJ1ZSlcblx0Zm9yKGNvbnN0IGRpYWxvZyBvZiBkaWFsb2dzLnJldmVyc2UoKSkge1xuXHRcdGNvbnN0IGJ1dHRvbiA9IHBpY2tDb25maXJtQnV0dG9uKGRpYWxvZylcblx0XHRpZihidXR0b24pIHtcblx0XHRcdHJldHVybiBidXR0b25cblx0XHR9XG5cdH1cblx0cmV0dXJuIG51bGxcbn1cblxuLyoqXG4gKiBUaGUgbWVzc2FnZSByb3cgYW5kIGl0cyBkZXNjZW5kYW50cyAodXAgdG8gbWF4RGVwdGgpOiBJbnN0YWdyYW0ncyBSZWFjdCBsaXN0ZW5zIGZvciBob3ZlciBhdCBzZXZlcmFsIGxldmVscy5cbiAqXG4gKiBAcGFyYW0ge0VsZW1lbnR9IHJvb3RcbiAqIEBwYXJhbSB7bnVtYmVyfSAgW21heERlcHRoPThdXG4gKiBAcmV0dXJucyB7RWxlbWVudFtdfVxuICovXG5mdW5jdGlvbiBjb2xsZWN0SG92ZXJUYXJnZXRzKHJvb3QsIG1heERlcHRoID0gOCkge1xuXHRjb25zdCB0YXJnZXRzID0gW3Jvb3RdXG5cdGNvbnN0IHdhbGsgPSAoZWxlbWVudCwgZGVwdGgpID0+IHtcblx0XHRpZihkZXB0aCA+IG1heERlcHRoKSB7XG5cdFx0XHRyZXR1cm5cblx0XHR9XG5cdFx0Zm9yKGNvbnN0IGNoaWxkIG9mIGVsZW1lbnQuY2hpbGRyZW4pIHtcblx0XHRcdHRhcmdldHMucHVzaChjaGlsZClcblx0XHRcdHdhbGsoY2hpbGQsIGRlcHRoICsgMSlcblx0XHR9XG5cdH1cblx0d2Fsayhyb290LCAwKVxuXHRyZXR1cm4gdGFyZ2V0c1xufVxuXG4vKipcbiAqIE1ha2VzIHRoZSBhY3Rpb24gYnV0dG9uIGFwcGVhciBieSBob3ZlcmluZyB0aGUgbWVzc2FnZS5cbiAqIEhvdmVyIGlzIGZsYWt5LCBzbyBpdCBpcyBhdHRlbXB0ZWQgYSBmZXcgdGltZXMgYmVmb3JlIGZhbGxpbmcgYmFjayB0byB3YWl0aW5nIGZvciB0aGUgYnV0dG9uLlxuICpcbiAqIEBwYXJhbSB7YW55fSAgICAgICAgICAgICBfIC0gVW51c2VkLCBvdXRwdXQgb2YgdGhlIHByZXZpb3VzIHN0ZXBcbiAqIEBwYXJhbSB7QWJvcnRDb250cm9sbGVyfSBhYm9ydENvbnRyb2xsZXJcbiAqIEByZXR1cm5zIHtQcm9taXNlPEVsZW1lbnQ+fVxuICovXG5mdW5jdGlvbiBkYmcocm9vdCwgbGV2ZWwsIG1lc3NhZ2UsIGRhdGEpIHtcblx0cm9vdD8ub3duZXJEb2N1bWVudD8uZGVmYXVsdFZpZXc/Ll9faWRtdURlYnVnPy5sb2c/LltsZXZlbF0/LihtZXNzYWdlLCBkYXRhKVxufVxuXG5NZXNzYWdlLnByb3RvdHlwZS5zaG93QWN0aW9uc01lbnVCdXR0b24gPSBhc3luYyBmdW5jdGlvbihfLCBhYm9ydENvbnRyb2xsZXIpIHtcblx0Y29uc3QgZG9jID0gdGhpcy5yb290Lm93bmVyRG9jdW1lbnRcblx0Y29uc3QgaG92ZXJUYXJnZXRzID0gY29sbGVjdEhvdmVyVGFyZ2V0cyh0aGlzLnJvb3QpXG5cdGRpc21pc3NTdGFsZU92ZXJsYXlzKGRvYylcblx0aWYoaGFzVmlzaWJsZU92ZXJsYXkoZG9jKSkge1xuXHRcdGRiZyh0aGlzLnJvb3QsIFwid2FyblwiLCBcIkEgc3RhbGUgb3ZlcmxheSBpcyBzdGlsbCB2aXNpYmxlIGJlZm9yZSBvcGVuaW5nIHRoZSBhY3Rpb25zIG1lbnVcIilcblx0fVxuXHR0aGlzLnJvb3Quc2Nyb2xsSW50b1ZpZXc/Lih7IGJsb2NrOiBcImNlbnRlclwiLCBpbmxpbmU6IFwibmVhcmVzdFwiIH0pXG5cdGZvcihsZXQgYXR0ZW1wdCA9IDA7IGF0dGVtcHQgPCAzOyBhdHRlbXB0KyspIHtcblx0XHRob3ZlclRhcmdldHMuZm9yRWFjaCh0YXJnZXQgPT4gaG92ZXJJbih0YXJnZXQpKVxuXHRcdGF3YWl0IHNsZWVwKDEyMCwgYWJvcnRDb250cm9sbGVyLnNpZ25hbClcblx0XHRjb25zdCBidXR0b24gPSBmaW5kQWN0aW9uQnV0dG9uKHRoaXMucm9vdClcblx0XHRpZihidXR0b24pIHtcblx0XHRcdGRiZyh0aGlzLnJvb3QsIFwiZGVidWdcIiwgXCJBY3Rpb24gYnV0dG9uIGZvdW5kXCIsIHsgYXR0ZW1wdCwgYXJpYTogYnV0dG9uLmdldEF0dHJpYnV0ZT8uKFwiYXJpYS1sYWJlbFwiKSB8fCBudWxsIH0pXG5cdFx0XHRyZXR1cm4gYnV0dG9uXG5cdFx0fVxuXHRcdGNvbnN0IGxhYmVscyA9IFsuLi50aGlzLnJvb3QucXVlcnlTZWxlY3RvckFsbChcIlthcmlhLWxhYmVsXVwiKV0ubWFwKGVsID0+IGVsLmdldEF0dHJpYnV0ZShcImFyaWEtbGFiZWxcIikpLnNsaWNlKDAsIDEyKVxuXHRcdGNvbnNvbGUuZGVidWcoXCJbaWRtdV0gc2hvd0FjdGlvbnNNZW51QnV0dG9uOiBubyBidXR0b24gb24gYXR0ZW1wdFwiLCBhdHRlbXB0LCB7IGxhYmVscyB9KVxuXHRcdGRiZyh0aGlzLnJvb3QsIFwid2FyblwiLCBcIkFjdGlvbiBidXR0b24gbm90IGZvdW5kIG9uIGhvdmVyIGF0dGVtcHRcIiwgeyBhdHRlbXB0LCBsYWJlbHMsIHRleHQ6ICh0aGlzLnJvb3QudGV4dENvbnRlbnQgfHwgXCJcIikucmVwbGFjZSgvXFxzKy9nLCBcIiBcIikudHJpbSgpLnNsaWNlKDAsIDgwKSB9KVxuXHRcdGhvdmVyT3V0KHRoaXMucm9vdClcblx0XHRhd2FpdCBzbGVlcCg2MCwgYWJvcnRDb250cm9sbGVyLnNpZ25hbClcblx0fVxuXHRob3ZlclRhcmdldHMuZm9yRWFjaCh0YXJnZXQgPT4gaG92ZXJJbih0YXJnZXQpKVxuXHRkYmcodGhpcy5yb290LCBcIndhcm5cIiwgXCJXYWl0aW5nIGZvciBhY3Rpb24gYnV0dG9uIHZpYSBNdXRhdGlvbk9ic2VydmVyXCIsIHsgdGltZW91dE1zOiBXb3JrZmxvd0VsZW1lbnQuVElNRU9VVF9NUyB9KVxuXHRyZXR1cm4gdGhpcy53YWl0Rm9yRWxlbWVudCh0aGlzLnJvb3QsICgpID0+IGZpbmRBY3Rpb25CdXR0b24odGhpcy5yb290KSwgYWJvcnRDb250cm9sbGVyKVxufVxuXG4vKipcbiAqIENsaWNrcyB0aGUgYWN0aW9uIGJ1dHRvbiBhbmQgd2FpdHMgZm9yIHRoZSBcIlVuc2VuZFwiIG1lbnUgZW50cnkuXG4gKlxuICogQHBhcmFtIHtFbGVtZW50fSAgICAgICAgIGFjdGlvbkJ1dHRvblxuICogQHBhcmFtIHtBYm9ydENvbnRyb2xsZXJ9IGFib3J0Q29udHJvbGxlclxuICogQHJldHVybnMge1Byb21pc2U8RWxlbWVudD59XG4gKi9cbk1lc3NhZ2UucHJvdG90eXBlLm9wZW5BY3Rpb25zTWVudSA9IGZ1bmN0aW9uKGFjdGlvbkJ1dHRvbiwgYWJvcnRDb250cm9sbGVyKSB7XG5cdGNvbnN0IGRvYyA9IHRoaXMucm9vdC5vd25lckRvY3VtZW50XG5cdGNvbnN0IGJlZm9yZSA9IHNuYXBzaG90VmlzaWJsZU92ZXJsYXlzKGRvYylcblx0ZGJnKHRoaXMucm9vdCwgXCJkZWJ1Z1wiLCBcIkNsaWNraW5nIGFjdGlvbiBidXR0b24sIHdhaXRpbmcgZm9yIFVuc2VuZCBtZW51IGl0ZW1cIilcblx0cmV0dXJuIHRoaXMuY2xpY2tFbGVtZW50QW5kV2FpdEZvcihhY3Rpb25CdXR0b24sIGRvYy5ib2R5LCAobXV0YXRpb25zKSA9PiB7XG5cdFx0Y29uc3Qgbm9kZXMgPSBtdXRhdGlvbnMgPyBtdXRhdGlvbnMuZmxhdE1hcChtdXRhdGlvbiA9PiBbLi4ubXV0YXRpb24uYWRkZWROb2Rlc10pIDogW11cblx0XHRjb25zdCBpdGVtID0gZmluZFVuc2VuZE1lbnVJdGVtKGRvYywgbm9kZXMsIGJlZm9yZSlcblx0XHRpZihpdGVtKSB7XG5cdFx0XHRkYmcodGhpcy5yb290LCBcImRlYnVnXCIsIFwiVW5zZW5kIG1lbnUgaXRlbSBmb3VuZFwiLCB7IHRleHQ6IChpdGVtLnRleHRDb250ZW50IHx8IFwiXCIpLnRyaW0oKS5zbGljZSgwLCA0MCkgfSlcblx0XHR9XG5cdFx0cmV0dXJuIGl0ZW1cblx0fSwgYWJvcnRDb250cm9sbGVyKVxufVxuXG4vKipcbiAqIENsaWNrcyBcIlVuc2VuZFwiIGFuZCB3YWl0cyBmb3IgdGhlIGNvbmZpcm1hdGlvbiBkaWFsb2cuXG4gKlxuICogQHBhcmFtIHtFbGVtZW50fSAgICAgICAgIHVuc2VuZEJ1dHRvblxuICogQHBhcmFtIHtBYm9ydENvbnRyb2xsZXJ9IGFib3J0Q29udHJvbGxlclxuICogQHJldHVybnMge1Byb21pc2U8RWxlbWVudD59XG4gKi9cbk1lc3NhZ2UucHJvdG90eXBlLm9wZW5Db25maXJtVW5zZW5kTW9kYWwgPSBmdW5jdGlvbih1bnNlbmRCdXR0b24sIGFib3J0Q29udHJvbGxlcikge1xuXHRjb25zdCBkb2MgPSB0aGlzLnJvb3Qub3duZXJEb2N1bWVudFxuXHRjb25zdCBiZWZvcmUgPSBzbmFwc2hvdFZpc2libGVPdmVybGF5cyhkb2MpXG5cdGRiZyh0aGlzLnJvb3QsIFwiZGVidWdcIiwgXCJDbGlja2luZyBVbnNlbmQgbWVudSBpdGVtLCB3YWl0aW5nIGZvciBjb25maXJtYXRpb24gZGlhbG9nXCIpXG5cdHJldHVybiB0aGlzLmNsaWNrRWxlbWVudEFuZFdhaXRGb3IodW5zZW5kQnV0dG9uLCBkb2MuYm9keSwgKCkgPT4ge1xuXHRcdGNvbnN0IGNvbmZpcm1hdGlvbkRpYWxvZyA9IFsuLi5kb2MucXVlcnlTZWxlY3RvckFsbChcIltyb2xlPWRpYWxvZ106bm90KC5pZG11LXVpKVwiKV1cblx0XHRcdC5maW5kKGRpYWxvZyA9PiAhZGlhbG9nLmNvbnRhaW5zKHVuc2VuZEJ1dHRvbikgJiYgYmVmb3JlLm92ZXJsYXlzLmdldChkaWFsb2cpICE9PSB0cnVlKVxuXHRcdGNvbnN0IGJ0biA9IGZpbmRDb25maXJtVW5zZW5kQnV0dG9uKGRvYywgdW5zZW5kQnV0dG9uLCBiZWZvcmUpIHx8IGNvbmZpcm1hdGlvbkRpYWxvZz8ucXVlcnlTZWxlY3RvcihcImJ1dHRvbiwgW3JvbGU9YnV0dG9uXVwiKVxuXHRcdGlmKGJ0bikge1xuXHRcdFx0ZGJnKHRoaXMucm9vdCwgXCJkZWJ1Z1wiLCBcIkNvbmZpcm0gZGlhbG9nIGJ1dHRvbiBmb3VuZFwiLCB7IHRleHQ6IChidG4udGV4dENvbnRlbnQgfHwgXCJcIikudHJpbSgpLnNsaWNlKDAsIDQwKSB9KVxuXHRcdH1cblx0XHRyZXR1cm4gYnRuXG5cdH0sIGFib3J0Q29udHJvbGxlcilcbn1cblxuLyoqXG4gKiBDbGlja3MgdGhlIGNvbmZpcm0gYnV0dG9uIGFuZCB3YWl0cyBmb3IgdGhlIGRpYWxvZyB0byBjbG9zZS5cbiAqXG4gKiBAcGFyYW0ge0VsZW1lbnR9ICAgICAgICAgZGlhbG9nQnV0dG9uXG4gKiBAcGFyYW0ge0Fib3J0Q29udHJvbGxlcn0gYWJvcnRDb250cm9sbGVyXG4gKiBAcmV0dXJucyB7UHJvbWlzZTxib29sZWFuPn1cbiAqL1xuTWVzc2FnZS5wcm90b3R5cGUuY29uZmlybVVuc2VuZCA9IGZ1bmN0aW9uKGRpYWxvZ0J1dHRvbiwgYWJvcnRDb250cm9sbGVyKSB7XG5cdGNvbnN0IGRvYyA9IHRoaXMucm9vdC5vd25lckRvY3VtZW50XG5cdGNvbnN0IGRpYWxvZyA9IGRpYWxvZ0J1dHRvbi5jbG9zZXN0Py4oXCJbcm9sZT1kaWFsb2ddOm5vdCguaWRtdS11aSlcIilcblx0Y29uc3QgY29uZmlybUJ1dHRvbiA9IGRpYWxvZyA/IChwaWNrQ29uZmlybUJ1dHRvbihkaWFsb2cpIHx8IGRpYWxvZ0J1dHRvbikgOiBkaWFsb2dCdXR0b25cblx0ZGJnKHRoaXMucm9vdCwgXCJkZWJ1Z1wiLCBcIkNsaWNraW5nIGNvbmZpcm0gdW5zZW5kIGJ1dHRvblwiLCB7IHRleHQ6IChjb25maXJtQnV0dG9uLnRleHRDb250ZW50IHx8IFwiXCIpLnRyaW0oKS5zbGljZSgwLCA0MCkgfSlcblx0Ly8gTmV3bHkgc2VudCBtZXNzYWdlcyBjYW4gdGFrZSBzZXZlcmFsIHNlY29uZHMgZm9yIEluc3RhZ3JhbSB0byBjb25maXJtIHRoZSB1bnNlbmQuXG5cdHJldHVybiB0aGlzLmNsaWNrRWxlbWVudEFuZFdhaXRGb3IoY29uZmlybUJ1dHRvbiwgZG9jLmJvZHksICgpID0+ICFkaWFsb2cgfHwgIWRpYWxvZy5pc0Nvbm5lY3RlZCB8fCAhdGhpcy5leGlzdHMoKSwgYWJvcnRDb250cm9sbGVyLCAxNTAwMClcbn1cblxuLyoqXG4gKiBAcmV0dXJucyB7Ym9vbGVhbn0gdHJ1ZSB3aGlsZSB0aGUgbWVzc2FnZSBpcyBzdGlsbCByZW5kZXJlZFxuICovXG5NZXNzYWdlLnByb3RvdHlwZS5leGlzdHMgPSBmdW5jdGlvbigpIHtcblx0aWYoIXRoaXMucm9vdC5pc0Nvbm5lY3RlZCkge1xuXHRcdHJldHVybiBmYWxzZVxuXHR9XG5cdC8vIEluc3RhZ3JhbSBjYW4ga2VlcCB0aGUgcm93IHdyYXBwZXIgY29ubmVjdGVkIGJ1dCBlbXB0eSBhZnRlciB1bnNlbmRpbmcsIGFuZCBvdXIgb3duIGJhZGdlIG1heSBzdGF5IGluc2lkZSBpdC5cblx0cmV0dXJuIEJvb2xlYW4odGhpcy5yb290LnF1ZXJ5U2VsZWN0b3IoXCJbcm9sZT1ub25lXSwgW3JvbGU9cHJlc2VudGF0aW9uXVwiKSlcbn1cblxuTWVzc2FnZS5wcm90b3R5cGUuaXNVbnNlbnQgPSBmdW5jdGlvbigpIHtcblx0cmV0dXJuIHRoaXMucm9vdC5oYXNBdHRyaWJ1dGUoVU5TRU5UX0FUVFJJQlVURSlcbn1cblxuTWVzc2FnZS5wcm90b3R5cGUubWFya1Vuc2VudCA9IGZ1bmN0aW9uKCkge1xuXHR0aGlzLnJvb3Quc2V0QXR0cmlidXRlKFVOU0VOVF9BVFRSSUJVVEUsIFwiXCIpXG59XG5cbi8qKlxuICogUHJldmVudHMgdGhlIG1lc3NhZ2UgZnJvbSBiZWluZyBwaWNrZWQgYWdhaW4gZHVyaW5nIHRoZSBjdXJyZW50IHNjYW5cbiAqL1xuTWVzc2FnZS5wcm90b3R5cGUubWFya0lnbm9yZWQgPSBmdW5jdGlvbigpIHtcblx0dGhpcy5yb290LnNldEF0dHJpYnV0ZShJR05PUkVEX0FUVFJJQlVURSwgXCJcIilcbn1cblxuLyoqXG4gKiBMZXRzIGEgZmFpbGVkIG1lc3NhZ2UgYmUgcGlja2VkIGFnYWluXG4gKi9cbk1lc3NhZ2UucHJvdG90eXBlLmNsZWFySWdub3JlZCA9IGZ1bmN0aW9uKCkge1xuXHR0aGlzLnJvb3QucmVtb3ZlQXR0cmlidXRlKElHTk9SRURfQVRUUklCVVRFKVxufVxuIiwiaW1wb3J0IHsgV29ya2Zsb3dFbGVtZW50IH0gZnJvbSBcIi4uL3dvcmtmbG93L3dvcmtmbG93LWVsZW1lbnQuanNcIlxuaW1wb3J0IHsgc2xlZXAgfSBmcm9tIFwiLi4vd29ya2Zsb3cvdGltaW5nLmpzXCJcbmltcG9ydCB7IHdhaXRGb3JFbGVtZW50V2l0aFRpbWVvdXQgfSBmcm9tIFwiLi4vZG9tL2FzeW5jLWV2ZW50cy5qc1wiXG5pbXBvcnQgeyBNZXNzYWdlIH0gZnJvbSBcIi4vbWVzc2FnZS5qc1wiXG5cbmV4cG9ydCB7IE1lc3NhZ2VzV3JhcHBlciwgZ2V0TWVzc2FnZXNJbm5lckNvbnRhaW5lciwgaXNTZW50QnlDdXJyZW50VXNlciwgZ2V0Rmlyc3RWaXNpYmxlTWVzc2FnZSwgZmluZFZpc2libGVMb2FkZXIgfVxuXG5jb25zdCBJR05PUkVEX0FUVFJJQlVURSA9IFwiZGF0YS1pZG11LWlnbm9yZVwiXG5jb25zdCBVTlNFTlRfQVRUUklCVVRFID0gXCJkYXRhLWlkbXUtdW5zZW50XCJcbmNvbnN0IE1BWF9TQ0FOX1BBU1NFUyA9IDNcbi8qKiBIb3cgbG9uZyB0byB3YWl0IGF0IHRoZSB0b3AgZm9yIG9sZGVyIG1lc3NhZ2VzIHRvIHN0YXJ0IGxvYWRpbmcgKi9cbmNvbnN0IFRPUF9MT0FEX1dBSVRfTVMgPSAxNTAwXG5jb25zdCBUT1BfTE9BRF9QT0xMX01TID0gMTAwXG5cbi8qKlxuICogVGhlIHNjcm9sbGFibGUgY29udGFpbmVyIGhvbGRpbmcgdGhlIG1lc3NhZ2VzIG9mIGEgdGhyZWFkLlxuICpcbiAqIEluc3RhZ3JhbSB1c2VzIGZsZXgtZGlyZWN0aW9uOiBjb2x1bW4tcmV2ZXJzZSBvbiB0aGlzIGNvbnRhaW5lcjogc2Nyb2xsVG9wPTAgaXMgdGhlXG4gKiBuZXdlc3QgbWVzc2FnZSBhbmQgdGhlIG9sZGVzdCBtZXNzYWdlcyBhcmUgcmVhY2hlZCB3aXRoIG5lZ2F0aXZlIHNjcm9sbFRvcCB2YWx1ZXMuXG4gKiBOb3JtYWwgbGF5b3V0cyBhcmUgc3VwcG9ydGVkIGFzIHdlbGwuXG4gKlxuICogQHBhcmFtIHtFbGVtZW50fSByb290XG4gKi9cbmZ1bmN0aW9uIE1lc3NhZ2VzV3JhcHBlcihyb290KSB7XG5cdFdvcmtmbG93RWxlbWVudC5jYWxsKHRoaXMsIHJvb3QpXG5cdHRoaXMubGFzdFNjcm9sbFRvcCA9IG51bGxcbn1cbk1lc3NhZ2VzV3JhcHBlci5wcm90b3R5cGUgPSBPYmplY3QuY3JlYXRlKFdvcmtmbG93RWxlbWVudC5wcm90b3R5cGUpXG5NZXNzYWdlc1dyYXBwZXIucHJvdG90eXBlLmNvbnN0cnVjdG9yID0gTWVzc2FnZXNXcmFwcGVyXG5cbi8qKlxuICogQHJldHVybnMge2Jvb2xlYW59XG4gKi9cbk1lc3NhZ2VzV3JhcHBlci5wcm90b3R5cGUuaXNDb2x1bW5SZXZlcnNlZCA9IGZ1bmN0aW9uKCkge1xuXHRyZXR1cm4gdGhpcy5yb290Lm93bmVyRG9jdW1lbnQuZGVmYXVsdFZpZXcuZ2V0Q29tcHV0ZWRTdHlsZSh0aGlzLnJvb3QpLmZsZXhEaXJlY3Rpb24gPT09IFwiY29sdW1uLXJldmVyc2VcIlxufVxuXG4vKipcbiAqIEZpbmRzIHRoZSBuZXh0IG1lc3NhZ2Ugc2VudCBieSB0aGUgY3VycmVudCB1c2VyIHRoYXQgY2FuIGJlIHVuc2VudCwgc2Nyb2xsaW5nIHRoZVxuICogY29udGFpbmVyIHdoZW4gbmVlZGVkLiBNZXNzYWdlcyBhcmUgbG9va2VkIGZvciBmcm9tIHRoZSBuZXdlc3QgdG8gdGhlIG9sZGVzdC5cbiAqXG4gKiBUaGUgcmV0dXJuZWQgbWVzc2FnZSBpcyBtYXJrZWQgYXMgaWdub3JlZCBzbyB0aGF0IHRoZSBuZXh0IGNhbGwgcmV0dXJucyBhbm90aGVyIG9uZS5cbiAqXG4gKiBAcGFyYW0ge0Fib3J0Q29udHJvbGxlcn0gYWJvcnRDb250cm9sbGVyXG4gKiBAcmV0dXJucyB7UHJvbWlzZTxNZXNzYWdlfGZhbHNlPn0gZmFsc2Ugd2hlbiBubyBtZXNzYWdlIGlzIGxlZnRcbiAqL1xuTWVzc2FnZXNXcmFwcGVyLnByb3RvdHlwZS5maW5kTmV4dE1lc3NhZ2UgPSBhc3luYyBmdW5jdGlvbihhYm9ydENvbnRyb2xsZXIpIHtcblx0Y29uc3Qgcm9vdCA9IHRoaXMucm9vdFxuXHRjb25zdCB3aW5kb3cgPSByb290Lm93bmVyRG9jdW1lbnQuZGVmYXVsdFZpZXdcblx0Y29uc3QgZnJvbUVsZW1lbnQgPSAoKSA9PiB7XG5cdFx0Y29uc3QgZWxlbWVudCA9IGdldEZpcnN0VmlzaWJsZU1lc3NhZ2Uocm9vdCwgYWJvcnRDb250cm9sbGVyLCB3aW5kb3cpXG5cdFx0cmV0dXJuIGVsZW1lbnQgPyBuZXcgTWVzc2FnZShlbGVtZW50KSA6IHVuZGVmaW5lZFxuXHR9XG5cblx0Ly8gTWVzc2FnZXMgYWxyZWFkeSBpbiB0aGUgdmlld3BvcnQgKHNob3J0IGNoYXRzLCBvciB0aGUgRE9NIHNocmFuayBhZnRlciBhbiB1bnNlbmQpXG5cdGNvbnN0IHZpc2libGUgPSBmcm9tRWxlbWVudCgpXG5cdGlmKHZpc2libGUpIHtcblx0XHRyZXR1cm4gdmlzaWJsZVxuXHR9XG5cblx0Y29uc3QgcmV2ZXJzZWQgPSB0aGlzLmlzQ29sdW1uUmV2ZXJzZWQoKVxuXHRjb25zdCBtaW5TY3JvbGwgPSAtKHJvb3Quc2Nyb2xsSGVpZ2h0IC0gcm9vdC5jbGllbnRIZWlnaHQpXG5cdGNvbnN0IG1heFNjcm9sbCA9IHJvb3Quc2Nyb2xsSGVpZ2h0IC0gcm9vdC5jbGllbnRIZWlnaHRcblx0Y29uc3QgcmFuZ2UgPSByZXZlcnNlZCA/IE1hdGguYWJzKG1pblNjcm9sbCkgOiBtYXhTY3JvbGxcblx0Y29uc3Qgc3RlcCA9IHJhbmdlIDwgNTAwID8gMzAgOiAxNTBcblxuXHRmb3IobGV0IHBhc3MgPSAwOyBwYXNzIDwgTUFYX1NDQU5fUEFTU0VTOyBwYXNzKyspIHtcblx0XHRsZXQgc3RhcnRcblx0XHRsZXQgZmxvb3Jcblx0XHRpZihyZXZlcnNlZCkge1xuXHRcdFx0Ly8gQ2xhbXAgdG8gdGhlIGN1cnJlbnQgcmFuZ2U6IHRoZSBjb250YWluZXIgbWF5IGhhdmUgc2hydW5rIHNpbmNlIHRoZSBsYXN0IHNjYW5cblx0XHRcdHN0YXJ0ID0gcGFzcyA9PT0gMCAmJiB0aGlzLmxhc3RTY3JvbGxUb3AgIT09IG51bGwgPyBNYXRoLm1pbigwLCBNYXRoLm1heCh0aGlzLmxhc3RTY3JvbGxUb3AsIG1pblNjcm9sbCkpIDogMFxuXHRcdFx0Zmxvb3IgPSBtaW5TY3JvbGxcblx0XHR9IGVsc2Uge1xuXHRcdFx0c3RhcnQgPSBwYXNzID09PSAwICYmIHRoaXMubGFzdFNjcm9sbFRvcCAhPT0gbnVsbCA/IE1hdGgubWluKHRoaXMubGFzdFNjcm9sbFRvcCwgbWF4U2Nyb2xsKSA6IG1heFNjcm9sbFxuXHRcdFx0Zmxvb3IgPSAxXG5cdFx0fVxuXHRcdGNvbnNvbGUuZGVidWcoYGZpbmROZXh0TWVzc2FnZSBwYXNzPSR7cGFzc30gcmV2ZXJzZWQ9JHtyZXZlcnNlZH0gc3RhcnQ9JHtzdGFydH0gZmxvb3I9JHtmbG9vcn0gc3RlcD0ke3N0ZXB9YClcblx0XHRmb3IobGV0IHBvc2l0aW9uID0gTWF0aC5tYXgoZmxvb3IsIHN0YXJ0KTsgcG9zaXRpb24gPj0gZmxvb3I7IHBvc2l0aW9uIC09IHN0ZXApIHtcblx0XHRcdGlmKGFib3J0Q29udHJvbGxlci5zaWduYWwuYWJvcnRlZCkge1xuXHRcdFx0XHRyZXR1cm4gZmFsc2Vcblx0XHRcdH1cblx0XHRcdHRoaXMubGFzdFNjcm9sbFRvcCA9IHBvc2l0aW9uXG5cdFx0XHRyb290LnNjcm9sbFRvcCA9IHBvc2l0aW9uXG5cdFx0XHRyb290LmRpc3BhdGNoRXZlbnQobmV3IHdpbmRvdy5FdmVudChcInNjcm9sbFwiKSlcblx0XHRcdGF3YWl0IHNsZWVwKDUsIGFib3J0Q29udHJvbGxlci5zaWduYWwpXG5cdFx0XHRjb25zdCBtZXNzYWdlID0gZnJvbUVsZW1lbnQoKVxuXHRcdFx0aWYobWVzc2FnZSkge1xuXHRcdFx0XHRyZXR1cm4gbWVzc2FnZVxuXHRcdFx0fVxuXHRcdH1cblx0XHQvLyBOb3RoaW5nIGZvdW5kIGluIHRoaXMgcGFzczogdGhlIERPTSBtYXkgaGF2ZSBjaGFuZ2VkLCBzdGFydCBhZ2FpbiBmcm9tIHRoZSBiZWdpbm5pbmdcblx0XHR0aGlzLmxhc3RTY3JvbGxUb3AgPSBudWxsXG5cdH1cblx0cmV0dXJuIGZhbHNlXG59XG5cbi8qKlxuICogU2Nyb2xscyB0byB0aGUgb2xkZXN0IG1lc3NhZ2VzIHNvIHRoYXQgSW5zdGFncmFtIGxvYWRzIHRoZSBwcmV2aW91cyBwYWdlLlxuICpcbiAqIEBwYXJhbSB7QWJvcnRDb250cm9sbGVyfSBhYm9ydENvbnRyb2xsZXJcbiAqIEByZXR1cm5zIHtQcm9taXNlPGJvb2xlYW4+fSB0cnVlIHdoZW4gdGhlcmUgaXMgbm8gb2xkZXIgcGFnZSBsZWZ0XG4gKi9cbk1lc3NhZ2VzV3JhcHBlci5wcm90b3R5cGUubG9hZE1vcmUgPSBhc3luYyBmdW5jdGlvbihhYm9ydENvbnRyb2xsZXIpIHtcblx0Y29uc3Qgcm9vdCA9IHRoaXMucm9vdFxuXHRjb25zdCBzaWduYWwgPSBhYm9ydENvbnRyb2xsZXIuc2lnbmFsXG5cdGNvbnN0IHJldmVyc2VkID0gdGhpcy5pc0NvbHVtblJldmVyc2VkKClcblx0Y29uc3Qgc2Nyb2xsVG9Ub3AgPSByZXZlcnNlZCA/IC0ocm9vdC5zY3JvbGxIZWlnaHQgLSByb290LmNsaWVudEhlaWdodCkgOiAwXG5cdGNvbnN0IGlzQXRUb3AgPSAoKSA9PiByZXZlcnNlZCA/IHJvb3Quc2Nyb2xsVG9wIDw9IHNjcm9sbFRvVG9wICsgNSA6IHJvb3Quc2Nyb2xsVG9wID09PSAwXG5cblx0Y29uc3QgYmVmb3JlU2Nyb2xsID0gcm9vdC5zY3JvbGxUb3Bcblx0Y29uc3QgYmVmb3JlSGVpZ2h0ID0gcm9vdC5zY3JvbGxIZWlnaHRcblx0cm9vdC5zY3JvbGxUb3AgPSBzY3JvbGxUb1RvcFxuXG5cdC8vIFNob3J0IGNoYXQ6IGV2ZXJ5dGhpbmcgZml0cyBpbiB0aGUgdmlld3BvcnRcblx0aWYoYmVmb3JlU2Nyb2xsID09PSAwICYmIHJvb3Quc2Nyb2xsSGVpZ2h0IDw9IHJvb3QuY2xpZW50SGVpZ2h0ICsgNTApIHtcblx0XHRjb25zb2xlLmRlYnVnKFwibG9hZE1vcmU6IGNoYXQgZml0cyBpbiB2aWV3cG9ydCwgbm90aGluZyB0byBsb2FkXCIpXG5cdFx0cmV0dXJuIHRydWVcblx0fVxuXG5cdGlmKGlzQXRUb3AoKSkge1xuXHRcdC8vIEdpdmUgSW5zdGFncmFtIHRpbWUgdG8gc3RhcnQgbG9hZGluZyBvbGRlciBtZXNzYWdlczogcG9sbCBmb3IgYSBsb2FkZXIgb3IgbmV3IGNvbnRlbnRcblx0XHQvLyBpbnN0ZWFkIG9mIHRydXN0aW5nIGEgc2luZ2xlIHNob3J0IHdhaXQuXG5cdFx0bGV0IGxvYWRlciA9IG51bGxcblx0XHRjb25zdCBzdGFydGVkQXQgPSBEYXRlLm5vdygpXG5cdFx0ZG8ge1xuXHRcdFx0YXdhaXQgc2xlZXAoVE9QX0xPQURfUE9MTF9NUywgc2lnbmFsKVxuXHRcdFx0bG9hZGVyID0gZmluZFZpc2libGVMb2FkZXIocm9vdClcblx0XHRcdGlmKGxvYWRlciB8fCByb290LnNjcm9sbEhlaWdodCA+IGJlZm9yZUhlaWdodCkge1xuXHRcdFx0XHRicmVha1xuXHRcdFx0fVxuXHRcdH0gd2hpbGUoRGF0ZS5ub3coKSAtIHN0YXJ0ZWRBdCA8IFRPUF9MT0FEX1dBSVRfTVMpXG5cdFx0aWYobG9hZGVyKSB7XG5cdFx0XHRjb25zb2xlLmRlYnVnKFwibG9hZE1vcmU6IGxvYWRlciB2aXNpYmxlIGFmdGVyIHNjcm9sbCwgd2FpdGluZyBmb3IgaXRzIHJlbW92YWxcIilcblx0XHRcdGF3YWl0IHdhaXRVbnRpbChyb290LCAoKSA9PiBmaW5kVmlzaWJsZUxvYWRlcihyb290KSA9PT0gbnVsbCwgNTAwMCwgYWJvcnRDb250cm9sbGVyKVxuXHRcdFx0Y29uc3QgZ3JldyA9IHJvb3Quc2Nyb2xsSGVpZ2h0ID4gYmVmb3JlSGVpZ2h0XG5cdFx0XHRjb25zb2xlLmRlYnVnKGBsb2FkTW9yZTogbG9hZGVyIHBoYXNlIGRvbmUsIGNvbnRlbnQgJHtncmV3ID8gXCJncmV3XCIgOiBcImRpZCBub3QgZ3Jvd1wifWApXG5cdFx0XHRyZXR1cm4gIWdyZXdcblx0XHR9XG5cdFx0aWYocm9vdC5zY3JvbGxIZWlnaHQgPD0gYmVmb3JlSGVpZ2h0KSB7XG5cdFx0XHRjb25zb2xlLmRlYnVnKFwibG9hZE1vcmU6IGF0IHRvcCwgbm8gbG9hZGVyLCBubyBuZXcgY29udGVudDogcmVhY2hlZCBsYXN0IHBhZ2VcIilcblx0XHRcdHJldHVybiB0cnVlXG5cdFx0fVxuXHR9XG5cblx0Ly8gTm90IGF0IHRvcCB5ZXQ6IHdhaXQgKG1heCAzcykgZm9yIGEgbG9hZGVyLCBzY3JvbGxpbmcgYWdhaW4gd2hpbGUgbm9uZSBzaG93cyB1cFxuXHRjb25zdCBsb2FkZXIgPSBhd2FpdCB3YWl0VW50aWwocm9vdCwgKCkgPT4ge1xuXHRcdGlmKGZpbmRWaXNpYmxlTG9hZGVyKHJvb3QpID09PSBudWxsKSB7XG5cdFx0XHRyb290LnNjcm9sbFRvcCA9IHNjcm9sbFRvVG9wXG5cdFx0fVxuXHRcdHJldHVybiBmaW5kVmlzaWJsZUxvYWRlcihyb290KVxuXHR9LCAzMDAwLCBhYm9ydENvbnRyb2xsZXIpXG5cdGlmKGxvYWRlcikge1xuXHRcdGNvbnNvbGUuZGVidWcoXCJsb2FkTW9yZTogZm91bmQgbG9hZGVyLCBzdGFuZGluZyBieSB1bnRpbCBpdCBpcyByZW1vdmVkIChtYXggNXMpXCIpXG5cdFx0YXdhaXQgd2FpdFVudGlsKHJvb3QsICgpID0+IGZpbmRWaXNpYmxlTG9hZGVyKHJvb3QpID09PSBudWxsLCA1MDAwLCBhYm9ydENvbnRyb2xsZXIpXG5cdH1cblx0Y29uc3QgYXRUb3AgPSBpc0F0VG9wKClcblx0Y29uc29sZS5kZWJ1ZyhgbG9hZE1vcmU6IHNjcm9sbFRvcCBpcyAke3Jvb3Quc2Nyb2xsVG9wfSwgJHthdFRvcCA/IFwicmVhY2hlZCBsYXN0IHBhZ2VcIiA6IFwibm90IGxhc3QgcGFnZVwifWApXG5cdHJldHVybiBhdFRvcFxufVxuXG4vKipcbiAqIFJlc29sdmVzIHdpdGggdGhlIGVsZW1lbnQgb3IgdHJ1ZSBtYXRjaGVkIGJ5IGdldEVsZW1lbnQsIG9yIHVuZGVmaW5lZCBvbiB0aW1lb3V0L2Fib3J0XG4gKlxuICogQHBhcmFtIHtFbGVtZW50fSAgICAgICAgIHJvb3RcbiAqIEBwYXJhbSB7ZnVuY3Rpb259ICAgICAgICBnZXRFbGVtZW50XG4gKiBAcGFyYW0ge251bWJlcn0gICAgICAgICAgdGltZW91dE1zXG4gKiBAcGFyYW0ge0Fib3J0Q29udHJvbGxlcn0gYWJvcnRDb250cm9sbGVyXG4gKiBAcmV0dXJucyB7UHJvbWlzZTxhbnk+fVxuICovXG5hc3luYyBmdW5jdGlvbiB3YWl0VW50aWwocm9vdCwgZ2V0RWxlbWVudCwgdGltZW91dE1zLCBhYm9ydENvbnRyb2xsZXIpIHtcblx0dHJ5IHtcblx0XHRyZXR1cm4gYXdhaXQgd2FpdEZvckVsZW1lbnRXaXRoVGltZW91dChyb290LCBnZXRFbGVtZW50LCB0aW1lb3V0TXMsIGFib3J0Q29udHJvbGxlcilcblx0fSBjYXRjaChlcnJvcikge1xuXHRcdGNvbnNvbGUuZGVidWcoZXJyb3IubWVzc2FnZSlcblx0XHRyZXR1cm4gdW5kZWZpbmVkXG5cdH1cbn1cblxuLyoqXG4gKiBBIG1lc3NhZ2Ugcm93IGhvbGRzIGl0cyBjb250ZW50IGluIGEgcm9sZT1ub25lIG9yIHJvbGU9cHJlc2VudGF0aW9uIGNoaWxkLlxuICogUm93cyBhcmUgbmV2ZXIgdGhlIGNvbnRhaW5lcjogdGhlaXIgb3duIGNoaWxkcmVuIChidWJibGVzKSB3b3VsZCBvdGhlcndpc2Ugd2luIG9uIGNoaWxkIGNvdW50LlxuICpcbiAqIEBwYXJhbSB7RWxlbWVudH0gZWxlbWVudFxuICogQHJldHVybnMge2Jvb2xlYW59XG4gKi9cbmZ1bmN0aW9uIGlzUm93KGVsZW1lbnQpIHtcblx0cmV0dXJuIFsuLi5lbGVtZW50LmNoaWxkcmVuXS5zb21lKGNoaWxkID0+IGNoaWxkLmdldEF0dHJpYnV0ZShcInJvbGVcIikgPT09IFwibm9uZVwiIHx8IGNoaWxkLmdldEF0dHJpYnV0ZShcInJvbGVcIikgPT09IFwicHJlc2VudGF0aW9uXCIpXG59XG5cbi8qKlxuICogRmluZHMgdGhlIGVsZW1lbnQgaG9sZGluZyB0aGUgbWVzc2FnZSByb3dzOiB0aGUgZWxlbWVudCAod2l0aGluIDMgbGV2ZWxzLCByb3dzIGV4Y2x1ZGVkKSB3aXRoIHRoZSBtb3N0IGNoaWxkcmVuXG4gKlxuICogQHBhcmFtIHtFbGVtZW50fSBzY3JvbGxhYmxlXG4gKiBAcmV0dXJucyB7RWxlbWVudH1cbiAqL1xuZnVuY3Rpb24gZ2V0TWVzc2FnZXNJbm5lckNvbnRhaW5lcihzY3JvbGxhYmxlKSB7XG5cdGxldCBiZXN0ID0gc2Nyb2xsYWJsZVxuXHRsZXQgYmVzdENvdW50ID0gc2Nyb2xsYWJsZS5jaGlsZHJlbi5sZW5ndGhcblx0Y29uc3Qgc2VhcmNoID0gKGVsZW1lbnQsIGRlcHRoKSA9PiB7XG5cdFx0aWYoZGVwdGggPiAzKSB7XG5cdFx0XHRyZXR1cm5cblx0XHR9XG5cdFx0Zm9yKGNvbnN0IGNoaWxkIG9mIGVsZW1lbnQuY2hpbGRyZW4pIHtcblx0XHRcdGlmKGlzUm93KGNoaWxkKSkge1xuXHRcdFx0XHRjb250aW51ZVxuXHRcdFx0fVxuXHRcdFx0aWYoY2hpbGQuY2hpbGRyZW4ubGVuZ3RoID4gYmVzdENvdW50KSB7XG5cdFx0XHRcdGJlc3QgPSBjaGlsZFxuXHRcdFx0XHRiZXN0Q291bnQgPSBjaGlsZC5jaGlsZHJlbi5sZW5ndGhcblx0XHRcdH1cblx0XHRcdHNlYXJjaChjaGlsZCwgZGVwdGggKyAxKVxuXHRcdH1cblx0fVxuXHRzZWFyY2goc2Nyb2xsYWJsZSwgMClcblx0cmV0dXJuIGJlc3Rcbn1cblxuY29uc3QgT1dOX01FU1NBR0VfTEFCRUxfUkUgPSAvXFxiKHlvdSBzZW50fHlvdXIgbWVzc2FnZXx2b3VzIGF2ZXogZW52b3nDqXx2b3RyZSBtZXNzYWdlfHR1IGFzIGVudm95w6l8aGFpIGludmlhdG98dHUgbWVuc2FqZXxlbnZpYXN0ZXxkZWluZSBuYWNocmljaHR8ZHUgaGFzdCBnZXNlbmRldHxzdWEgbWVuc2FnZW18dm9jw6ogZW52aW91KVxcYi9pXG5jb25zdCBFTkRfQUxJR05NRU5UUyA9IG5ldyBTZXQoW1wiZmxleC1lbmRcIiwgXCJlbmRcIiwgXCJmbG93LWVuZFwiXSlcblxuLyoqXG4gKiBIZXVyaXN0aWNhbGx5IGRldGVybWluZSB3aGV0aGVyIGEgbWVzc2FnZSByb3cgd2FzIHNlbnQgYnkgdGhlIGN1cnJlbnQgdXNlci5cbiAqIEluc3RhZ3JhbSBoYXMgY2hhbmdlZCBsYXlvdXQgbXVsdGlwbGUgdGltZXM7IHdlIHVzZSBzZXZlcmFsIHNpZ25hbHMuXG4gKlxuICogQHBhcmFtIHtFbGVtZW50fSBlbGVtZW50XG4gKiBAcGFyYW0ge1dpbmRvd30gIHdpbmRvd1xuICogQHJldHVybnMge2Jvb2xlYW59XG4gKi9cbmZ1bmN0aW9uIGlzU2VudEJ5Q3VycmVudFVzZXIoZWxlbWVudCwgd2luZG93KSB7XG5cdC8vIFN0cm9uZyBzaWduYWw6IGFyaWEtbGFiZWxzIG9uIGFjdGlvbiBidXR0b25zIG9mdGVuIGluY2x1ZGUgXCJ5b3VyIG1lc3NhZ2VcIi9sb2NhbGl6ZWQgZXF1aXZhbGVudC5cblx0Zm9yKGNvbnN0IGVsIG9mIGVsZW1lbnQucXVlcnlTZWxlY3RvckFsbChcIlthcmlhLWxhYmVsXVwiKSkge1xuXHRcdGNvbnN0IGxhYmVsID0gZWwuZ2V0QXR0cmlidXRlKFwiYXJpYS1sYWJlbFwiKSB8fCBcIlwiXG5cdFx0aWYoT1dOX01FU1NBR0VfTEFCRUxfUkUudGVzdChsYWJlbCkpIHJldHVybiB0cnVlXG5cdH1cblxuXHQvLyBUZXh0IHNpZ25hbDogc29tZSBsYXlvdXRzIGluY2x1ZGUgXCJZb3Ugc2VudFwiL2xvY2FsaXplZCBtYXJrZXIuXG5cdGNvbnN0IHRleHQgPSAoZWxlbWVudC50ZXh0Q29udGVudCB8fCBcIlwiKS5yZXBsYWNlKC9cXHMrL2csIFwiIFwiKS50cmltKClcblx0aWYoL1xcYih5b3Ugc2VudHx2b3VzIGF2ZXogZW52b3nDqSlcXGIvaS50ZXN0KHRleHQuc2xpY2UoMCwgMTIwKSkpIHJldHVybiB0cnVlXG5cblx0Ly8gTGF5b3V0IHNpZ25hbDogcmlnaHQtYWxpZ25lZCBjb250ZW50IChmbGV4LWVuZCAvIGZsb3ctZW5kIC8gc2VsZi1lbmQgLyBhdXRvIG1hcmdpbikuXG5cdC8vIENoZWNrZWQgYmVmb3JlIHRoZSBcIm1lc3NhZ2UgZnJvbVwiIGxhYmVsOiBpbiBGcmVuY2gsIG93biByb3dzIGFsc28gc2F5IFwibWVzc2FnZSBkZSA8bWU+XCIuXG5cdGNvbnN0IHF1ZXVlID0gW3sgbm9kZTogZWxlbWVudCwgZGVwdGg6IDAgfV1cblx0d2hpbGUocXVldWUubGVuZ3RoID4gMCkge1xuXHRcdGNvbnN0IHsgbm9kZSwgZGVwdGggfSA9IHF1ZXVlLnNoaWZ0KClcblx0XHRjb25zdCBzdHlsZSA9IHdpbmRvdy5nZXRDb21wdXRlZFN0eWxlKG5vZGUpXG5cdFx0aWYoRU5EX0FMSUdOTUVOVFMuaGFzKHN0eWxlLmp1c3RpZnlDb250ZW50KSB8fCBFTkRfQUxJR05NRU5UUy5oYXMoc3R5bGUuYWxpZ25TZWxmKSkgcmV0dXJuIHRydWVcblx0XHRpZihzdHlsZS5tYXJnaW5MZWZ0ID09PSBcImF1dG9cIiAmJiBzdHlsZS5tYXJnaW5SaWdodCAhPT0gXCJhdXRvXCIpIHJldHVybiB0cnVlXG5cdFx0aWYoZGVwdGggPCAxMCkge1xuXHRcdFx0Zm9yKGNvbnN0IGNoaWxkIG9mIG5vZGUuY2hpbGRyZW4pIHF1ZXVlLnB1c2goeyBub2RlOiBjaGlsZCwgZGVwdGg6IGRlcHRoICsgMSB9KVxuXHRcdH1cblx0fVxuXG5cdHJldHVybiBmYWxzZVxufVxuXG4vKipcbiAqIFJldHVybnMgdGhlIGZpcnN0IChuZXdlc3QpIG1lc3NhZ2UgaW4gdmlldyB0aGF0IHdhcyBzZW50IGJ5IHVzIGFuZCB3YXMgbm90IHByb2Nlc3NlZCB5ZXQuXG4gKiBUaGUgcmV0dXJuZWQgZWxlbWVudCBpcyBmbGFnZ2VkIGFzIGlnbm9yZWQuXG4gKlxuICogQHBhcmFtIHtFbGVtZW50fSAgICAgICAgIHJvb3RcbiAqIEBwYXJhbSB7QWJvcnRDb250cm9sbGVyfSBhYm9ydENvbnRyb2xsZXJcbiAqIEBwYXJhbSB7V2luZG93fSAgICAgICAgICB3aW5kb3dcbiAqIEByZXR1cm5zIHtFbGVtZW50fHVuZGVmaW5lZH1cbiAqL1xuLyoqXG4gKiBAcGFyYW0ge0VsZW1lbnR9IGVsZW1lbnRcbiAqIEByZXR1cm5zIHtib29sZWFufVxuICovXG5mdW5jdGlvbiBoYXNNZXNzYWdlQ29udGVudChlbGVtZW50KSB7XG5cdHJldHVybiBCb29sZWFuKGVsZW1lbnQucXVlcnlTZWxlY3RvcihcIltyb2xlPW5vbmVdLCBbcm9sZT1wcmVzZW50YXRpb25dXCIpKVxufVxuXG4vKipcbiAqIEluc3RhZ3JhbSBncm91cHMgY29uc2VjdXRpdmUgbWVzc2FnZXMgZnJvbSB0aGUgc2FtZSBzZW5kZXIgaW4gb25lIHJvdyB3cmFwcGVyLlxuICogU3BsaXQgc3VjaCBhIHdyYXBwZXIgaW50byBpdHMgaW5kaXZpZHVhbCBtZXNzYWdlIHVuaXRzIHNvIG9uZSB1bnNlbnQgbWVzc2FnZVxuICogZG9lcyBub3QgaGlkZSB0aGUgb3RoZXJzLiBEaXJlY3QgY2hpbGRyZW4gb2YgdGhlIGNvbnRhaW5lciBzdGF5IHNpbmdsZSB1bml0cy5cbiAqXG4gKiBAcGFyYW0ge0VsZW1lbnR9IGlubmVyQ29udGFpbmVyXG4gKiBAcmV0dXJucyB7RWxlbWVudFtdfVxuICovXG5mdW5jdGlvbiBnZXRNZXNzYWdlVW5pdHMoaW5uZXJDb250YWluZXIpIHtcblx0Y29uc3QgdW5pdHMgPSBbXVxuXHRmb3IoY29uc3Qgcm93IG9mIGlubmVyQ29udGFpbmVyLmNoaWxkcmVuKSB7XG5cdFx0aWYoaXNSb3cocm93KSkge1xuXHRcdFx0dW5pdHMucHVzaChyb3cpXG5cdFx0XHRjb250aW51ZVxuXHRcdH1cblx0XHRjb25zdCBjaGlsZHJlbiA9IFsuLi5yb3cuY2hpbGRyZW5dLmZpbHRlcihoYXNNZXNzYWdlQ29udGVudClcblx0XHRpZihjaGlsZHJlbi5sZW5ndGggPiAwKSB7XG5cdFx0XHR1bml0cy5wdXNoKC4uLmNoaWxkcmVuKVxuXHRcdH0gZWxzZSB7XG5cdFx0XHR1bml0cy5wdXNoKHJvdylcblx0XHR9XG5cdH1cblx0cmV0dXJuIHVuaXRzXG59XG5cbmZ1bmN0aW9uIGdldEZpcnN0VmlzaWJsZU1lc3NhZ2Uocm9vdCwgYWJvcnRDb250cm9sbGVyLCB3aW5kb3cpIHtcblx0Y29uc3QgaW5uZXJDb250YWluZXIgPSBnZXRNZXNzYWdlc0lubmVyQ29udGFpbmVyKHJvb3QpXG5cdGNvbnN0IGNhbmRpZGF0ZXMgPSBnZXRNZXNzYWdlVW5pdHMoaW5uZXJDb250YWluZXIpXG5cdFx0LmZpbHRlcihlbGVtZW50ID0+IHtcblx0XHRcdGlmKGVsZW1lbnQuaGFzQXR0cmlidXRlKElHTk9SRURfQVRUUklCVVRFKSB8fCBlbGVtZW50Lmhhc0F0dHJpYnV0ZShVTlNFTlRfQVRUUklCVVRFKSkge1xuXHRcdFx0XHRyZXR1cm4gZmFsc2Vcblx0XHRcdH1cblx0XHRcdHJldHVybiBoYXNNZXNzYWdlQ29udGVudChlbGVtZW50KSAmJiBpc1NlbnRCeUN1cnJlbnRVc2VyKGVsZW1lbnQsIHdpbmRvdylcblx0XHR9KVxuXHRcdC5yZXZlcnNlKClcblx0Zm9yKGNvbnN0IGVsZW1lbnQgb2YgY2FuZGlkYXRlcykge1xuXHRcdGlmKGFib3J0Q29udHJvbGxlci5zaWduYWwuYWJvcnRlZCkge1xuXHRcdFx0YnJlYWtcblx0XHR9XG5cdFx0aWYoZWxlbWVudC5jaGVja1Zpc2liaWxpdHkgJiYgZWxlbWVudC5jaGVja1Zpc2liaWxpdHkoeyB2aXNpYmlsaXR5UHJvcGVydHk6IHRydWUsIGNvbnRlbnRWaXNpYmlsaXR5QXV0bzogdHJ1ZSwgb3BhY2l0eVByb3BlcnR5OiB0cnVlIH0pID09PSBmYWxzZSkge1xuXHRcdFx0Y29udGludWVcblx0XHR9XG5cdFx0Y29uc3QgcmVjdCA9IGVsZW1lbnQuZ2V0Qm91bmRpbmdDbGllbnRSZWN0KClcblx0XHQvLyBUYWxsIG1lc3NhZ2VzIGNhbiBzdGFydCBhYm92ZSB0aGUgdmlld3BvcnQgd2hpbGUgc3RpbGwgYmVpbmcgdmlzaWJsZTogdGVzdCB0aGUgYm90dG9tIGVkZ2Vcblx0XHRpZihyZWN0LnkgKyByZWN0LmhlaWdodCA8IDAgfHwgcmVjdC5oZWlnaHQgPT09IDApIHtcblx0XHRcdGNvbnRpbnVlXG5cdFx0fVxuXHRcdGVsZW1lbnQuc2V0QXR0cmlidXRlKElHTk9SRURfQVRUUklCVVRFLCBcIlwiKVxuXHRcdHJldHVybiBlbGVtZW50XG5cdH1cblx0cmV0dXJuIHVuZGVmaW5lZFxufVxuXG4vKipcbiAqIEBwYXJhbSB7RWxlbWVudH0gcm9vdFxuICogQHJldHVybnMge0VsZW1lbnR8bnVsbH0gdGhlIHZpc2libGUgcHJvZ3Jlc3MgYmFyIGluc2lkZSByb290LCBpZiBhbnlcbiAqL1xuZnVuY3Rpb24gZmluZFZpc2libGVMb2FkZXIocm9vdCkge1xuXHRjb25zdCByb290UmVjdCA9IHJvb3QuZ2V0Qm91bmRpbmdDbGllbnRSZWN0KClcblx0Zm9yKGNvbnN0IGJhciBvZiByb290LnF1ZXJ5U2VsZWN0b3JBbGwoXCJbcm9sZT1wcm9ncmVzc2Jhcl1cIikpIHtcblx0XHRjb25zdCByZWN0ID0gYmFyLmdldEJvdW5kaW5nQ2xpZW50UmVjdCgpXG5cdFx0aWYocmVjdC5oZWlnaHQgPiAwICYmIHJlY3QueSA+PSByb290UmVjdC55IC0gMTAwICYmIHJlY3QueSA8PSByb290UmVjdC55ICsgcm9vdFJlY3QuaGVpZ2h0ICsgMTAwKSB7XG5cdFx0XHRyZXR1cm4gYmFyXG5cdFx0fVxuXHR9XG5cdHJldHVybiBudWxsXG59XG4iLCJpbXBvcnQgeyBUaHJlYWQsIGZpbmRNZXNzYWdlc1dyYXBwZXIsIGlzVGhyZWFkUGF0aCB9IGZyb20gXCIuLi8uLi8uLi9pbnN0YWdyYW0vdGhyZWFkLmpzXCJcbmltcG9ydCB7IE1lc3NhZ2VzV3JhcHBlciB9IGZyb20gXCIuLi8uLi8uLi9pbnN0YWdyYW0vbWVzc2FnZXMtd3JhcHBlci5qc1wiXG5cbmV4cG9ydCB7IGRpc2NvdmVyVGhyZWFkIH1cblxuLyoqXG4gKiBEZXRlY3RzIHdoZXRoZXIgdGhlIGN1cnJlbnQgcGFnZSBpcyBhIGNvbnZlcnNhdGlvbi5cbiAqXG4gKiBAcGFyYW0ge1dpbmRvd30gd2luZG93XG4gKiBAcmV0dXJucyB7VGhyZWFkfG51bGx9IG51bGwgd2hlbiB0aGUgcGFnZSBpcyBub3QgYSBjb252ZXJzYXRpb25cbiAqIEB0aHJvd3Mge0Vycm9yfSB3aGVuIG9uIGEgY29udmVyc2F0aW9uIGJ1dCBpdHMgbWVzc2FnZXMgY29udGFpbmVyIGNhbm5vdCBiZSBmb3VuZFxuICovXG5mdW5jdGlvbiBkaXNjb3ZlclRocmVhZCh3aW5kb3cpIHtcblx0aWYoIWlzVGhyZWFkUGF0aCh3aW5kb3cpKSB7XG5cdFx0cmV0dXJuIG51bGxcblx0fVxuXHRjb25zdCBzY3JvbGxhYmxlID0gZmluZE1lc3NhZ2VzV3JhcHBlcih3aW5kb3cpXG5cdGlmKHNjcm9sbGFibGUgPT09IG51bGwpIHtcblx0XHR0aHJvdyBuZXcgRXJyb3IoXCJVbmFibGUgdG8gZmluZCBtZXNzYWdlcyB3cmFwcGVyLCB0aGUgcXVlcnkgc2VsZWN0b3IgbWlnaHQgYmUgb3V0IG9mIGRhdGUuIFBsZWFzZSBvcGVuIGFuIGlzc3VlOiBodHRwczovL2dpdGh1Yi5jb20vdGhvdWdodHN1bmlmaWNhdG9yL2luc3RhZ3JhbS1kbS11bnNlbmRlci9pc3N1ZXMvbmV3P3RlbXBsYXRlPWJ1Z19yZXBvcnQubWRcIilcblx0fVxuXHRyZXR1cm4gbmV3IFRocmVhZChuZXcgTWVzc2FnZXNXcmFwcGVyKHNjcm9sbGFibGUpKVxufVxuIiwiaW1wb3J0IHsgT2JzZXJ2YWJsZSB9IGZyb20gXCIuLi8uLi9ldmVudC9vYnNlcnZhYmxlLmpzXCJcbmltcG9ydCB7IGRpc2NvdmVyVGhyZWFkIH0gZnJvbSBcIi4vY29udGVudC90aHJlYWQuanNcIlxuXG5leHBvcnQgeyBQYWdlTmF2aWdhdGlvbiB9XG5cbi8qKlxuICogV2F0Y2hlcyB0aGUgcGFnZSBhbmQgZW1pdHMgXCJlbnRlclwiICh0aHJlYWQpLCBcImxlYXZlXCIgKHRocmVhZCkgYW5kIFwiZXJyb3JcIiAoRXJyb3IpIGV2ZW50cy5cbiAqXG4gKiBAcGFyYW0ge1dpbmRvd30gICB3aW5kb3dcbiAqIEBwYXJhbSB7ZnVuY3Rpb24oV2luZG93KTogVGhyZWFkfG51bGx9IFtkaXNjb3Zlcj1kaXNjb3ZlclRocmVhZF1cbiAqL1xuZnVuY3Rpb24gUGFnZU5hdmlnYXRpb24od2luZG93LCBkaXNjb3ZlciA9IGRpc2NvdmVyVGhyZWFkKSB7XG5cdE9ic2VydmFibGUuY2FsbCh0aGlzKVxuXHR0aGlzLndpbmRvdyA9IHdpbmRvd1xuXHR0aGlzLmRpc2NvdmVyID0gZGlzY292ZXJcblx0dGhpcy5jdXJyZW50ID0gbnVsbFxuXHR0aGlzLmVycm9yZWQgPSBmYWxzZVxuXHR0aGlzLmN1cnJlbnRQYXRoID0gbnVsbFxuXHR0aGlzLm9ic2VydmVyID0gbmV3IE11dGF0aW9uT2JzZXJ2ZXIoKCkgPT4gdGhpcy5jaGVjaygpKVxuXHR0aGlzLm9uUG9wU3RhdGUgPSAoKSA9PiB0aGlzLmNoZWNrKClcbn1cblBhZ2VOYXZpZ2F0aW9uLnByb3RvdHlwZSA9IE9iamVjdC5jcmVhdGUoT2JzZXJ2YWJsZS5wcm90b3R5cGUpXG5QYWdlTmF2aWdhdGlvbi5wcm90b3R5cGUuY29uc3RydWN0b3IgPSBQYWdlTmF2aWdhdGlvblxuXG5QYWdlTmF2aWdhdGlvbi5wcm90b3R5cGUuc3RhcnQgPSBmdW5jdGlvbigpIHtcblx0dGhpcy5vYnNlcnZlci5vYnNlcnZlKHRoaXMud2luZG93LmRvY3VtZW50LmJvZHksIHsgY2hpbGRMaXN0OiB0cnVlLCBzdWJ0cmVlOiB0cnVlIH0pXG5cdHRoaXMud2luZG93LmFkZEV2ZW50TGlzdGVuZXIoXCJwb3BzdGF0ZVwiLCB0aGlzLm9uUG9wU3RhdGUpXG5cdHRoaXMud2luZG93LmFkZEV2ZW50TGlzdGVuZXIoXCJoYXNoY2hhbmdlXCIsIHRoaXMub25Qb3BTdGF0ZSlcblx0dGhpcy5jdXJyZW50UGF0aCA9IHRoaXMud2luZG93LmxvY2F0aW9uLnBhdGhuYW1lXG5cdHRoaXMuY2hlY2soKVxufVxuXG5QYWdlTmF2aWdhdGlvbi5wcm90b3R5cGUuc3RvcCA9IGZ1bmN0aW9uKCkge1xuXHR0aGlzLm9ic2VydmVyLmRpc2Nvbm5lY3QoKVxuXHR0aGlzLndpbmRvdy5yZW1vdmVFdmVudExpc3RlbmVyKFwicG9wc3RhdGVcIiwgdGhpcy5vblBvcFN0YXRlKVxuXHR0aGlzLndpbmRvdy5yZW1vdmVFdmVudExpc3RlbmVyKFwiaGFzaGNoYW5nZVwiLCB0aGlzLm9uUG9wU3RhdGUpXG5cdGlmKHRoaXMuY3VycmVudCkge1xuXHRcdGNvbnN0IHByZXZpb3VzID0gdGhpcy5jdXJyZW50XG5cdFx0dGhpcy5jdXJyZW50ID0gbnVsbFxuXHRcdHRoaXMuY3VycmVudFBhdGggPSBudWxsXG5cdFx0dGhpcy5lbWl0KFwibGVhdmVcIiwgcHJldmlvdXMpXG5cdH1cbn1cblxuLyoqXG4gKiBDb21wYXJlcyB0aGUgcGFnZSB3aXRoIHRoZSBsYXN0IGtub3duIHN0YXRlIGFuZCBlbWl0cyB3aGF0IGNoYW5nZWRcbiAqL1xuUGFnZU5hdmlnYXRpb24ucHJvdG90eXBlLmNoZWNrID0gZnVuY3Rpb24oKSB7XG5cdGxldCB0aHJlYWRcblx0dHJ5IHtcblx0XHR0aHJlYWQgPSB0aGlzLmRpc2NvdmVyKHRoaXMud2luZG93KVxuXHRcdHRoaXMuZXJyb3JlZCA9IGZhbHNlXG5cdH0gY2F0Y2goZXJyb3IpIHtcblx0XHRpZighdGhpcy5lcnJvcmVkKSB7XG5cdFx0XHR0aGlzLmVycm9yZWQgPSB0cnVlXG5cdFx0XHR0aGlzLmVtaXQoXCJlcnJvclwiLCBlcnJvcilcblx0XHR9XG5cdFx0cmV0dXJuXG5cdH1cblx0Ly8gQSB0aHJlYWQgc3dpdGNoIGNhbiByZXVzZSB0aGUgc2FtZSBjb250YWluZXIgZm9yIGFub3RoZXIgY29udmVyc2F0aW9uLCBzbyB0aGUgcGF0aCBpcyBwYXJ0IG9mIHRoZSBpZGVudGl0eS5cblx0Y29uc3QgcGF0aCA9IHRoaXMud2luZG93LmxvY2F0aW9uLnBhdGhuYW1lXG5cdGNvbnN0IHVuY2hhbmdlZCA9ICh0aGlzLmN1cnJlbnQgPT09IG51bGwgJiYgdGhyZWFkID09PSBudWxsKSB8fCAodGhpcy5jdXJyZW50ICYmIHRocmVhZCAmJiB0aGlzLmN1cnJlbnQucm9vdCA9PT0gdGhyZWFkLnJvb3QgJiYgdGhpcy5jdXJyZW50UGF0aCA9PT0gcGF0aClcblx0aWYodW5jaGFuZ2VkKSB7XG5cdFx0cmV0dXJuXG5cdH1cblx0aWYodGhpcy5jdXJyZW50KSB7XG5cdFx0Y29uc3QgcHJldmlvdXMgPSB0aGlzLmN1cnJlbnRcblx0XHR0aGlzLmN1cnJlbnQgPSBudWxsXG5cdFx0dGhpcy5jdXJyZW50UGF0aCA9IG51bGxcblx0XHR0aGlzLmVtaXQoXCJsZWF2ZVwiLCBwcmV2aW91cylcblx0fVxuXHRpZih0aHJlYWQpIHtcblx0XHR0aGlzLmN1cnJlbnQgPSB0aHJlYWRcblx0XHR0aGlzLmN1cnJlbnRQYXRoID0gcGF0aFxuXHRcdHRoaXMuZW1pdChcImVudGVyXCIsIHRocmVhZClcblx0fVxufVxuIiwiZXhwb3J0IHsgV29ya2Zsb3dNZXRyaWNzIH1cblxuLyoqXG4gKiBDb3VudGVycyBhbmQgc3RhdGVzIG9mIGEgd29ya2Zsb3cuIEV2ZXJ5IGNoYW5nZSBpcyBlbWl0dGVkIG9uIHRoZSBvd25lclxuICogd29ya2Zsb3cgYXMgYSBcIm1ldHJpY3NcIiBldmVudCBzbyB0aGF0IHRoZSBVSSBjYW4gcmVmbGVjdCBwcm9ncmVzcy5cbiAqXG4gKiBAcGFyYW0ge09ic2VydmFibGV9IG93bmVyIC0gQW55dGhpbmcgd2l0aCBhbiBlbWl0KG5hbWUsIHBheWxvYWQpIG1ldGhvZFxuICovXG5mdW5jdGlvbiBXb3JrZmxvd01ldHJpY3Mob3duZXIpIHtcblx0dGhpcy5vd25lciA9IG93bmVyXG5cdHRoaXMuY291bnRlcnMgPSB7fVxuXHR0aGlzLnN0YXRlID0gbnVsbFxufVxuXG4vKipcbiAqIEBwYXJhbSB7c3RyaW5nfSBuYW1lXG4gKiBAcGFyYW0ge251bWJlcn0gW2Ftb3VudD0xXVxuICogQHJldHVybnMge251bWJlcn0gdGhlIG5ldyB2YWx1ZVxuICovXG5Xb3JrZmxvd01ldHJpY3MucHJvdG90eXBlLmNvdW50ID0gZnVuY3Rpb24obmFtZSwgYW1vdW50ID0gMSkge1xuXHR0aGlzLmNvdW50ZXJzW25hbWVdID0gKHRoaXMuY291bnRlcnNbbmFtZV0gPz8gMCkgKyBhbW91bnRcblx0dGhpcy5vd25lci5lbWl0KFwibWV0cmljc1wiLCB7IHR5cGU6IFwiY291bnRlclwiLCBuYW1lLCB2YWx1ZTogdGhpcy5jb3VudGVyc1tuYW1lXSB9KVxuXHRyZXR1cm4gdGhpcy5jb3VudGVyc1tuYW1lXVxufVxuXG4vKipcbiAqIEBwYXJhbSB7c3RyaW5nfG51bGx9IG5hbWUgLSBudWxsIGNsZWFycyB0aGUgc3RhdGVcbiAqL1xuV29ya2Zsb3dNZXRyaWNzLnByb3RvdHlwZS5zZXRTdGF0ZSA9IGZ1bmN0aW9uKG5hbWUgPSBudWxsKSB7XG5cdHRoaXMuc3RhdGUgPSBuYW1lXG5cdHRoaXMub3duZXIuZW1pdChcIm1ldHJpY3NcIiwgeyB0eXBlOiBcInN0YXRlXCIsIG5hbWUsIHZhbHVlOiBuYW1lIH0pXG59XG4iLCIvKiogQG1vZHVsZSBpMThuIFRyYW5zbGF0ZXMgSURNVSdzIG93biBzdHJpbmdzIGludG8gdGhlIGxhbmd1YWdlIG9mIHRoZSBwYWdlLCBmYWxsaW5nIGJhY2sgdG8gRW5nbGlzaCAqL1xuXG5pbXBvcnQgeyBjYXRhbG9ncyB9IGZyb20gXCIuL2xvY2FsZXMvaW5kZXguanNcIlxuXG5leHBvcnQgeyB0LCBzZXRMb2NhbGUsIHJlc29sdmVMb2NhbGUsIGN1cnJlbnRMb2NhbGUsIExPQ0FMRVMsIEZBTExCQUNLX0xPQ0FMRSB9XG5cbmNvbnN0IGVuID0gY2F0YWxvZ3MuZW5cblxuLyoqXG4gKiBDYXRhbG9ncyBieSBsb2NhbGUuIEFkZGluZyBhIGxhbmd1YWdlIG1lYW5zIGFkZGluZyBhIGZpbGUgaW4gLi9sb2NhbGVzLyBhbmQgYW4gZW50cnkgaGVyZS5cbiAqIEV2ZXJ5IGtleSBvZiBgZW5gIGlzIHRoZSBzb3VyY2Ugb2YgdHJ1dGg6IGEgbWlzc2luZyBrZXkgaW4gYW5vdGhlciBjYXRhbG9nIGZhbGxzIGJhY2sgdG8gRW5nbGlzaC5cbiAqL1xuY29uc3QgTE9DQUxFUyA9IGNhdGFsb2dzXG5cbmNvbnN0IEZBTExCQUNLX0xPQ0FMRSA9IFwiZW5cIlxuXG4vKiogU2V0IGJ5IHRlc3RzIG9yIGJ5IGEgdXNlciBvdmVycmlkZSwgYnlwYXNzZXMgZGV0ZWN0aW9uICovXG5sZXQgZm9yY2VkTG9jYWxlID0gbnVsbFxuXG4vKipcbiAqIFR1cm5zIGEgbGlzdCBvZiBsYW5ndWFnZSB0YWdzIChhcyBmb3VuZCBpbiA8aHRtbCBsYW5nPiBvciBuYXZpZ2F0b3IubGFuZ3VhZ2VzKSBpbnRvIGEgY2F0YWxvZyBrZXkuXG4gKiBcImZyLUNBXCIgdHJpZXMgXCJmci1jYVwiIHRoZW4gXCJmclwiLCBcInpoLUhhbnQtVFdcIiB0cmllcyBcInpoLWhhbnQtdHdcIiwgXCJ6aC1oYW50XCIsIHRoZW4gXCJ6aFwiLlxuICpcbiAqIEBwYXJhbSB7c3RyaW5nW119IGNhbmRpZGF0ZXMgLSBMYW5ndWFnZSB0YWdzLCBieSBvcmRlciBvZiBwcmVmZXJlbmNlXG4gKiBAcGFyYW0ge29iamVjdH0gICBbY2F0YWxvZ01hcD1MT0NBTEVTXVxuICogQHJldHVybnMge3N0cmluZ30ga2V5IG9mIHRoZSBtYXRjaGluZyBjYXRhbG9nLCBGQUxMQkFDS19MT0NBTEUgd2hlbiBub25lIG1hdGNoZXNcbiAqL1xuZnVuY3Rpb24gcmVzb2x2ZUxvY2FsZShjYW5kaWRhdGVzLCBjYXRhbG9nTWFwID0gTE9DQUxFUykge1xuXHRjb25zdCBhdmFpbGFibGUgPSBuZXcgTWFwKE9iamVjdC5rZXlzKGNhdGFsb2dNYXApLm1hcChrZXkgPT4gW2tleS50b0xvd2VyQ2FzZSgpLCBrZXldKSlcblx0Zm9yKGNvbnN0IGNhbmRpZGF0ZSBvZiBjYW5kaWRhdGVzKSB7XG5cdFx0aWYodHlwZW9mIGNhbmRpZGF0ZSAhPT0gXCJzdHJpbmdcIiB8fCBjYW5kaWRhdGUgPT09IFwiXCIpIHtcblx0XHRcdGNvbnRpbnVlXG5cdFx0fVxuXHRcdGNvbnN0IHBhcnRzID0gY2FuZGlkYXRlLnRvTG93ZXJDYXNlKCkuc3BsaXQoL1stX10vKVxuXHRcdGZvcihsZXQgbGVuZ3RoID0gcGFydHMubGVuZ3RoOyBsZW5ndGggPiAwOyBsZW5ndGgtLSkge1xuXHRcdFx0Y29uc3QgbWF0Y2ggPSBhdmFpbGFibGUuZ2V0KHBhcnRzLnNsaWNlKDAsIGxlbmd0aCkuam9pbihcIi1cIikpXG5cdFx0XHRpZihtYXRjaCkge1xuXHRcdFx0XHRyZXR1cm4gbWF0Y2hcblx0XHRcdH1cblx0XHR9XG5cdH1cblx0cmV0dXJuIEZBTExCQUNLX0xPQ0FMRVxufVxuXG4vKipcbiAqIEByZXR1cm5zIHtzdHJpbmdbXX0gbGFuZ3VhZ2UgdGFncyBvZiB0aGUgcGFnZSwgdGhlbiBvZiB0aGUgYnJvd3NlclxuICovXG5mdW5jdGlvbiBkZXRlY3RDYW5kaWRhdGVzKCkge1xuXHRjb25zdCBjYW5kaWRhdGVzID0gW11cblx0Y29uc3QgZG9jID0gZ2xvYmFsVGhpcy5kb2N1bWVudFxuXHRpZihkb2M/LmRvY3VtZW50RWxlbWVudD8ubGFuZykge1xuXHRcdGNhbmRpZGF0ZXMucHVzaChkb2MuZG9jdW1lbnRFbGVtZW50LmxhbmcpXG5cdH1cblx0Y29uc3QgbmF2ID0gZ2xvYmFsVGhpcy5uYXZpZ2F0b3Jcblx0aWYobmF2Py5sYW5ndWFnZXMpIHtcblx0XHRjYW5kaWRhdGVzLnB1c2goLi4ubmF2Lmxhbmd1YWdlcylcblx0fVxuXHRpZihuYXY/Lmxhbmd1YWdlKSB7XG5cdFx0Y2FuZGlkYXRlcy5wdXNoKG5hdi5sYW5ndWFnZSlcblx0fVxuXHRyZXR1cm4gY2FuZGlkYXRlc1xufVxuXG4vKipcbiAqIEByZXR1cm5zIHtzdHJpbmd9IGNhdGFsb2cga2V5IGluIHVzZVxuICovXG5mdW5jdGlvbiBjdXJyZW50TG9jYWxlKCkge1xuXHRyZXR1cm4gZm9yY2VkTG9jYWxlID8/IHJlc29sdmVMb2NhbGUoZGV0ZWN0Q2FuZGlkYXRlcygpKVxufVxuXG4vKipcbiAqIEBwYXJhbSB7c3RyaW5nfG51bGx9IGxvY2FsZSAtIEEgY2F0YWxvZyBrZXkgb3IgYSBsYW5ndWFnZSB0YWcsIG51bGwgdG8gZ28gYmFjayB0byBkZXRlY3Rpb25cbiAqL1xuZnVuY3Rpb24gc2V0TG9jYWxlKGxvY2FsZSkge1xuXHRmb3JjZWRMb2NhbGUgPSBsb2NhbGUgPT09IG51bGwgPyBudWxsIDogcmVzb2x2ZUxvY2FsZShbbG9jYWxlXSlcbn1cblxuLyoqXG4gKiBUcmFuc2xhdGVzIGEga2V5IGFuZCBmaWxscyBpdHMge3BsYWNlaG9sZGVyc30uXG4gKlxuICogQSBtZXNzYWdlIG1heSBiZSBhIHBsYWluIHN0cmluZyBvciBhbiBvYmplY3Qga2V5ZWQgYnkgQ0xEUiBwbHVyYWwgY2F0ZWdvcnkgKHplcm8sIG9uZSwgdHdvLCBmZXcsIG1hbnksIG90aGVyKSxcbiAqIHNlbGVjdGVkIHdpdGggYHZhcnMuY291bnRgIHRocm91Z2ggSW50bC5QbHVyYWxSdWxlcywgc28gdGhhdCBldmVyeSBsYW5ndWFnZSBnZXRzIHRoZSByaWdodCBwbHVyYWwgZm9ybS5cbiAqXG4gKiBAcGFyYW0ge3N0cmluZ30ga2V5XG4gKiBAcGFyYW0ge29iamVjdH0gW3ZhcnNdIC0gUGxhY2Vob2xkZXIgdmFsdWVzLCBgY291bnRgIGFsc28gc2VsZWN0cyB0aGUgcGx1cmFsIGZvcm1cbiAqIEByZXR1cm5zIHtzdHJpbmd9XG4gKi9cbmZ1bmN0aW9uIHQoa2V5LCB2YXJzID0ge30pIHtcblx0Y29uc3QgbG9jYWxlID0gY3VycmVudExvY2FsZSgpXG5cdGxldCBtZXNzYWdlID0gTE9DQUxFU1tsb2NhbGVdPy5ba2V5XSA/PyBlbltrZXldXG5cdGlmKG1lc3NhZ2UgPT09IHVuZGVmaW5lZCkge1xuXHRcdHJldHVybiBrZXlcblx0fVxuXHRpZihBcnJheS5pc0FycmF5KG1lc3NhZ2UpKSB7XG5cdFx0cmV0dXJuIG1lc3NhZ2UubWFwKGl0ZW0gPT4gdHlwZW9mIGl0ZW0gPT09IFwic3RyaW5nXCIgPyBpdGVtLnJlcGxhY2UoL1xceyhcXHcrKVxcfS9nLCAocGxhY2Vob2xkZXIsIG5hbWUpID0+IChuYW1lIGluIHZhcnMgPyBTdHJpbmcodmFyc1tuYW1lXSkgOiBwbGFjZWhvbGRlcikpIDogaXRlbSlcblx0fVxuXHRpZih0eXBlb2YgbWVzc2FnZSA9PT0gXCJvYmplY3RcIikge1xuXHRcdGNvbnN0IGNhdGVnb3J5ID0gbmV3IEludGwuUGx1cmFsUnVsZXMobG9jYWxlKS5zZWxlY3QoTnVtYmVyKHZhcnMuY291bnQgPz8gMCkpXG5cdFx0bWVzc2FnZSA9IG1lc3NhZ2VbY2F0ZWdvcnldID8/IG1lc3NhZ2Uub3RoZXJcblx0fVxuXHRyZXR1cm4gU3RyaW5nKG1lc3NhZ2UpLnJlcGxhY2UoL1xceyhcXHcrKVxcfS9nLCAocGxhY2Vob2xkZXIsIG5hbWUpID0+IChuYW1lIGluIHZhcnMgPyBTdHJpbmcodmFyc1tuYW1lXSkgOiBwbGFjZWhvbGRlcikpXG59XG4iLCJpbXBvcnQgeyBPYnNlcnZhYmxlIH0gZnJvbSBcIi4uL2V2ZW50L29ic2VydmFibGUuanNcIlxuaW1wb3J0IHsgV29ya2Zsb3dNZXRyaWNzIH0gZnJvbSBcIi4vd29ya2Zsb3ctbWV0cmljcy5qc1wiXG5pbXBvcnQgeyBzbGVlcCwgYmFja29mZkRlbGF5IH0gZnJvbSBcIi4vdGltaW5nLmpzXCJcbmltcG9ydCB7IHQgfSBmcm9tIFwiLi4vaTE4bi9pMThuLmpzXCJcblxuZXhwb3J0IHsgV29ya2Zsb3csIFdvcmtmbG93QWJvcnRlZEVycm9yLCBwaXBlIH1cblxuLyoqXG4gKiBUaHJvd24gd2hlbiBhIHdvcmtmbG93IGlzIGFib3J0ZWQgKHVzZXIgc3RvcCwgcGFyZW50IGZhaWx1cmUsIHRpbWVvdXQuLi4pXG4gKlxuICogQHBhcmFtIHthbnl9IHJlYXNvblxuICogQHJldHVybnMge0Vycm9yfVxuICovXG5mdW5jdGlvbiBXb3JrZmxvd0Fib3J0ZWRFcnJvcihyZWFzb24pIHtcblx0Y29uc3QgZXJyb3IgPSBuZXcgRXJyb3IoYFdvcmtmbG93IGFib3J0ZWQ6ICR7cmVhc29ufWApXG5cdGVycm9yLm5hbWUgPSBcIldvcmtmbG93QWJvcnRlZEVycm9yXCJcblx0cmV0dXJuIGVycm9yXG59XG5cbi8qKlxuICogQmFzZSBjbGFzcyBvZiBldmVyeSB3b3JrZmxvdy5cbiAqXG4gKiBBIHdvcmtmbG93IGlzIGEgdW5pdCBvZiB3b3JrIHRoYXQgY2FuIGJlIGFib3J0ZWQsIHJldHJpZWQgd2l0aCBiYWNrb2ZmLFxuICogY29tcG9zZWQgd2l0aCBwaXBlKCkgYW5kIHRoYXQgcmVwb3J0cyBwcm9ncmVzcyB0aHJvdWdoIGl0cyBldmVudHM6XG4gKiAgLSBcIm1ldHJpY3NcIiAoeyB0eXBlLCBuYW1lLCB2YWx1ZSB9KVxuICogIC0gXCJzdGF0dXNcIiAgKHN0cmluZywgaHVtYW4gcmVhZGFibGUpXG4gKlxuICogQ2hpbGQgd29ya2Zsb3dzIHNoYXJlIHRoZSBBYm9ydENvbnRyb2xsZXIgb2YgdGhlaXIgcGFyZW50IHNvIHRoYXQgc3RvcHBpbmcgdGhlIHBhcmVudCBzdG9wcyBldmVyeXRoaW5nLlxuICpcbiAqIEBwYXJhbSB7QWJvcnRDb250cm9sbGVyfSBbYWJvcnRDb250cm9sbGVyXVxuICovXG5mdW5jdGlvbiBXb3JrZmxvdyhhYm9ydENvbnRyb2xsZXIgPSBuZXcgQWJvcnRDb250cm9sbGVyKCkpIHtcblx0T2JzZXJ2YWJsZS5jYWxsKHRoaXMpXG5cdHRoaXMuYWJvcnRDb250cm9sbGVyID0gYWJvcnRDb250cm9sbGVyXG5cdHRoaXMubWV0cmljcyA9IG5ldyBXb3JrZmxvd01ldHJpY3ModGhpcylcbn1cbldvcmtmbG93LnByb3RvdHlwZSA9IE9iamVjdC5jcmVhdGUoT2JzZXJ2YWJsZS5wcm90b3R5cGUpXG5Xb3JrZmxvdy5wcm90b3R5cGUuY29uc3RydWN0b3IgPSBXb3JrZmxvd1xuXG4vKipcbiAqIEByZXR1cm5zIHtQcm9taXNlPGFueT59XG4gKi9cbldvcmtmbG93LnByb3RvdHlwZS5ydW4gPSBmdW5jdGlvbigpIHtcblx0cmV0dXJuIFByb21pc2UucmVqZWN0KG5ldyBFcnJvcihcIk5vdCBpbXBsZW1lbnRlZFwiKSlcbn1cblxuLyoqXG4gKiBAcGFyYW0ge3N0cmluZ30gW3JlYXNvbl1cbiAqL1xuV29ya2Zsb3cucHJvdG90eXBlLmFib3J0ID0gZnVuY3Rpb24ocmVhc29uID0gXCJhYm9ydGVkXCIpIHtcblx0dGhpcy5hYm9ydENvbnRyb2xsZXIuYWJvcnQocmVhc29uKVxufVxuXG4vKipcbiAqIEByZXR1cm5zIHtib29sZWFufVxuICovXG5Xb3JrZmxvdy5wcm90b3R5cGUuaXNBYm9ydGVkID0gZnVuY3Rpb24oKSB7XG5cdHJldHVybiB0aGlzLmFib3J0Q29udHJvbGxlci5zaWduYWwuYWJvcnRlZFxufVxuXG4vKipcbiAqIEB0aHJvd3Mge0Vycm9yfSBXb3JrZmxvd0Fib3J0ZWRFcnJvciB3aGVuIHRoZSB3b3JrZmxvdyB3YXMgYWJvcnRlZFxuICovXG5Xb3JrZmxvdy5wcm90b3R5cGUudGhyb3dJZkFib3J0ZWQgPSBmdW5jdGlvbigpIHtcblx0aWYodGhpcy5pc0Fib3J0ZWQoKSkge1xuXHRcdHRocm93IFdvcmtmbG93QWJvcnRlZEVycm9yKHRoaXMuYWJvcnRDb250cm9sbGVyLnNpZ25hbC5yZWFzb24pXG5cdH1cbn1cblxuLyoqXG4gKiBAcGFyYW0ge3N0cmluZ30gdGV4dFxuICovXG5Xb3JrZmxvdy5wcm90b3R5cGUuc2V0U3RhdHVzID0gZnVuY3Rpb24odGV4dCkge1xuXHR0aGlzLmVtaXQoXCJzdGF0dXNcIiwgdGV4dClcbn1cblxuLyoqXG4gKiBSdW5zIHRhc2sgdW50aWwgaXQgc3VjY2VlZHMsIHJldHJ5aW5nIHdpdGggZXhwb25lbnRpYWwgYmFja29mZi5cbiAqIFRoZSBsYXN0IGVycm9yIGlzIHJldGhyb3duIHdoZW4gcmV0cmllcyBhcmUgZXhoYXVzdGVkLiBBYm9ydGluZyBzdG9wcyBpbW1lZGlhdGVseS5cbiAqXG4gKiBAcGFyYW0ge2Z1bmN0aW9uKCk6IFByb21pc2U8YW55Pn0gdGFza1xuICogQHBhcmFtIHtvYmplY3R9ICAgW29wdGlvbnNdXG4gKiBAcGFyYW0ge251bWJlcn0gICBbb3B0aW9ucy5yZXRyaWVzPTNdICAgICAgIC0gUmV0cmllcyBhZnRlciB0aGUgZmlyc3QgYXR0ZW1wdFxuICogQHBhcmFtIHtudW1iZXJ9ICAgW29wdGlvbnMuYmFzZU1zPTMwMDBdXG4gKiBAcGFyYW0ge251bWJlcn0gICBbb3B0aW9ucy5tYXhNcz02MDAwMF1cbiAqIEBwYXJhbSB7ZnVuY3Rpb24oRXJyb3IsIG51bWJlcik6IHZvaWR9IFtvcHRpb25zLm9uRmFpbHVyZV0gLSBDYWxsZWQgd2l0aCAoZXJyb3IsIGF0dGVtcHQpXG4gKiBAcmV0dXJucyB7UHJvbWlzZTxhbnk+fVxuICovXG5Xb3JrZmxvdy5wcm90b3R5cGUud2l0aEJhY2tvZmYgPSBhc3luYyBmdW5jdGlvbih0YXNrLCB7IHJldHJpZXMgPSAzLCBiYXNlTXMgPSAzMDAwLCBtYXhNcyA9IDYwMDAwLCBvbkZhaWx1cmUgfSA9IHt9KSB7XG5cdGZvcihsZXQgYXR0ZW1wdCA9IDE7IDsgYXR0ZW1wdCsrKSB7XG5cdFx0dGhpcy50aHJvd0lmQWJvcnRlZCgpXG5cdFx0dHJ5IHtcblx0XHRcdHJldHVybiBhd2FpdCB0YXNrKClcblx0XHR9IGNhdGNoKGVycm9yKSB7XG5cdFx0XHRpZihlcnJvcj8ubmFtZSA9PT0gXCJXb3JrZmxvd0Fib3J0ZWRFcnJvclwiIHx8IHRoaXMuaXNBYm9ydGVkKCkpIHtcblx0XHRcdFx0dGhyb3cgZXJyb3Jcblx0XHRcdH1cblx0XHRcdGlmKG9uRmFpbHVyZSkge1xuXHRcdFx0XHRvbkZhaWx1cmUoZXJyb3IsIGF0dGVtcHQpXG5cdFx0XHR9XG5cdFx0XHRpZihhdHRlbXB0ID4gcmV0cmllcykge1xuXHRcdFx0XHR0aHJvdyBlcnJvclxuXHRcdFx0fVxuXHRcdFx0Y29uc3QgZGVsYXkgPSBiYWNrb2ZmRGVsYXkoYXR0ZW1wdCwgYmFzZU1zLCBtYXhNcylcblx0XHRcdHRoaXMubWV0cmljcy5jb3VudChcInJldHJ5XCIpXG5cdFx0XHR0aGlzLm1ldHJpY3MuY291bnQoXCJiYWNrb2ZmTXNcIiwgZGVsYXkpXG5cdFx0XHR0aGlzLnNldFN0YXR1cyh0KFwid29ya2Zsb3cucmV0cnlpbmdcIiwgeyBzZWNvbmRzOiAoZGVsYXkgLyAxMDAwKS50b0ZpeGVkKDApLCBhdHRlbXB0LCByZXRyaWVzIH0pKVxuXHRcdFx0YXdhaXQgc2xlZXAoZGVsYXksIHRoaXMuYWJvcnRDb250cm9sbGVyLnNpZ25hbClcblx0XHR9XG5cdH1cbn1cblxuLyoqXG4gKiBBdHRhY2hlcyBhIGNoaWxkIHdvcmtmbG93IHNvIHRoYXQgaXRzIHN0YXR1cyBhbmQgbWV0cmljcyBhbHNvIGFwcGVhciBvbiB0aGlzIHdvcmtmbG93LlxuICogQ2hpbGQgY291bnRlcnMgYXJlIG1pcnJvcmVkIG9uIHRoaXMgd29ya2Zsb3cncyBtZXRyaWNzOyBwYXJlbnQgbGlzdGVuZXJzIHNlZSBldmVyeSBldmVudC5cbiAqXG4gKiBAcGFyYW0ge1dvcmtmbG93fSBjaGlsZFxuICogQHJldHVybnMge1dvcmtmbG93fSB0aGUgY2hpbGRcbiAqL1xuV29ya2Zsb3cucHJvdG90eXBlLmF0dGFjaENoaWxkID0gZnVuY3Rpb24oY2hpbGQpIHtcblx0Y2hpbGQub24oXCJzdGF0dXNcIiwgdGV4dCA9PiB0aGlzLnNldFN0YXR1cyh0ZXh0KSlcblx0Y2hpbGQub24oXCJtZXRyaWNzXCIsIG1ldHJpYyA9PiB7XG5cdFx0aWYobWV0cmljLnR5cGUgPT09IFwiY291bnRlclwiKSB7XG5cdFx0XHR0aGlzLm1ldHJpY3MuY291bnRlcnNbbWV0cmljLm5hbWVdID0gbWV0cmljLnZhbHVlXG5cdFx0fSBlbHNlIGlmKG1ldHJpYy50eXBlID09PSBcInN0YXRlXCIpIHtcblx0XHRcdHRoaXMubWV0cmljcy5zdGF0ZSA9IG1ldHJpYy5uYW1lXG5cdFx0fVxuXHRcdHRoaXMuZW1pdChcIm1ldHJpY3NcIiwgbWV0cmljKVxuXHR9KVxuXHRyZXR1cm4gY2hpbGRcbn1cblxuLyoqXG4gKiBBdHRhY2hlcyBhIGNoaWxkIHdvcmtmbG93IGFuZCBydW5zIGl0LiBJdHMgc3RhdHVzIGFuZCBtZXRyaWNzIGFyZSBmb3J3YXJkZWQgdG8gdGhpcyB3b3JrZmxvdy5cbiAqXG4gKiBAcGFyYW0ge1dvcmtmbG93fSBjaGlsZFxuICogQHJldHVybnMge1Byb21pc2U8YW55Pn0gdGhlIGNoaWxkIHJlc3VsdFxuICovXG5Xb3JrZmxvdy5wcm90b3R5cGUucnVuQ2hpbGQgPSBmdW5jdGlvbihjaGlsZCkge1xuXHRyZXR1cm4gdGhpcy5hdHRhY2hDaGlsZChjaGlsZCkucnVuKClcbn1cblxuLyoqXG4gKiBTbGVlcCB0aGF0IGlzIGN1dCBzaG9ydCAoYW5kIHRocm93cykgd2hlbiB0aGUgd29ya2Zsb3cgaXMgYWJvcnRlZFxuICpcbiAqIEBwYXJhbSB7bnVtYmVyfSBtc1xuICogQHJldHVybnMge1Byb21pc2U8dm9pZD59XG4gKi9cbldvcmtmbG93LnByb3RvdHlwZS53YWl0ID0gZnVuY3Rpb24obXMpIHtcblx0cmV0dXJuIHNsZWVwKG1zLCB0aGlzLmFib3J0Q29udHJvbGxlci5zaWduYWwpXG59XG5cbi8qKlxuICogUnVucyBzdGVwcyBvbmUgYWZ0ZXIgdGhlIG90aGVyLiBFYWNoIHN0ZXAgcmVjZWl2ZXMgdGhlIHByZXZpb3VzIHJlc3VsdCBhbmQgdGhlIGFib3J0IGNvbnRyb2xsZXIuXG4gKlxuICogQHBhcmFtIHtBYm9ydENvbnRyb2xsZXJ9IGFib3J0Q29udHJvbGxlclxuICogQHBhcmFtIHtBcnJheTxmdW5jdGlvbihhbnksIEFib3J0Q29udHJvbGxlcik6IGFueT59IHN0ZXBzXG4gKiBAcGFyYW0ge2FueX0gW2luaXRpYWxdXG4gKiBAcmV0dXJucyB7UHJvbWlzZTxhbnk+fVxuICovXG5mdW5jdGlvbiBwaXBlKGFib3J0Q29udHJvbGxlciwgc3RlcHMsIGluaXRpYWwpIHtcblx0cmV0dXJuIHN0ZXBzLnJlZHVjZShhc3luYyAocHJldmlvdXMsIHN0ZXApID0+IHtcblx0XHRjb25zdCB2YWx1ZSA9IGF3YWl0IHByZXZpb3VzXG5cdFx0aWYoYWJvcnRDb250cm9sbGVyLnNpZ25hbC5hYm9ydGVkKSB7XG5cdFx0XHR0aHJvdyBXb3JrZmxvd0Fib3J0ZWRFcnJvcihhYm9ydENvbnRyb2xsZXIuc2lnbmFsLnJlYXNvbilcblx0XHR9XG5cdFx0cmV0dXJuIHN0ZXAodmFsdWUsIGFib3J0Q29udHJvbGxlcilcblx0fSwgUHJvbWlzZS5yZXNvbHZlKGluaXRpYWwpKVxufVxuIiwiaW1wb3J0IHsgV29ya2Zsb3csIHBpcGUgfSBmcm9tIFwiLi4vd29ya2Zsb3cvd29ya2Zsb3cuanNcIlxuaW1wb3J0IHsgc2xlZXAgfSBmcm9tIFwiLi4vd29ya2Zsb3cvdGltaW5nLmpzXCJcbmltcG9ydCB7IGRpc21pc3NPdmVybGF5cyB9IGZyb20gXCIuLi9pbnN0YWdyYW0vb3ZlcmxheXMuanNcIlxuXG5leHBvcnQgeyBNZXNzYWdlVW5zZW5kLCBNZXNzYWdlVmFsaWRhdGVVbnNlbmQsIEZhaWxlZFdvcmtmbG93RXJyb3IsIExhdGVGYWlsdXJlV29ya2Zsb3dFcnJvciB9XG5cbi8qKiBQb2xsIGludGVydmFsIGFuZCBtYXhpbXVtIHRpbWUgZ2l2ZW4gdG8gSW5zdGFncmFtIHRvIHJlbW92ZSB0aGUgbWVzc2FnZSBmcm9tIHRoZSBET00gYWZ0ZXIgY29uZmlybWF0aW9uICovXG5jb25zdCBWQUxJREFUSU9OX1BPTExfTVMgPSAyNTBcbmNvbnN0IFZBTElEQVRJT05fVElNRU9VVF9NUyA9IDUwMDBcblxuLyoqXG4gKiBAcGFyYW0ge3N0cmluZ30gbWVzc2FnZVxuICogQHBhcmFtIHtFcnJvcn0gIFtjYXVzZV1cbiAqIEByZXR1cm5zIHtFcnJvcn1cbiAqL1xuZnVuY3Rpb24gRmFpbGVkV29ya2Zsb3dFcnJvcihtZXNzYWdlLCBjYXVzZSkge1xuXHRjb25zdCBlcnJvciA9IG5ldyBFcnJvcihtZXNzYWdlLCB7IGNhdXNlIH0pXG5cdGVycm9yLm5hbWUgPSBcIkZhaWxlZFdvcmtmbG93RXJyb3JcIlxuXHRyZXR1cm4gZXJyb3Jcbn1cblxuLyoqXG4gKiBUaGUgdW5zZW5kIGZsb3cgcmFuIHdpdGhvdXQgZXJyb3IgYnV0IHRoZSBtZXNzYWdlIGlzIHN0aWxsIHJlbmRlcmVkIGFmdGVyd2FyZHMgKGxpa2VseSBhIHJhdGUgbGltaXQpXG4gKlxuICogQHBhcmFtIHtzdHJpbmd9IG1lc3NhZ2VcbiAqIEByZXR1cm5zIHtFcnJvcn1cbiAqL1xuZnVuY3Rpb24gTGF0ZUZhaWx1cmVXb3JrZmxvd0Vycm9yKG1lc3NhZ2UpIHtcblx0Y29uc3QgZXJyb3IgPSBuZXcgRXJyb3IobWVzc2FnZSlcblx0ZXJyb3IubmFtZSA9IFwiTGF0ZUZhaWx1cmVXb3JrZmxvd0Vycm9yXCJcblx0cmV0dXJuIGVycm9yXG59XG5cbi8qKlxuICogUnVucyB0aGUgZm91ciBVSSBzdGVwcyB0aGF0IHVuc2VuZCBhIG1lc3NhZ2U6IGFjdGlvbnMgYnV0dG9uLCBhY3Rpb25zIG1lbnUsIGNvbmZpcm1hdGlvbiBkaWFsb2csIGNvbmZpcm0uXG4gKlxuICogVGhyb3dzIEZhaWxlZFdvcmtmbG93RXJyb3Igd2hlbiBhbnkgc3RlcCBmYWlscy4gVGhlIG92ZXJsYXlzIGxlZnQgb3BlbiBhcmUgdGhlbiBkaXNtaXNzZWQgYW5kXG4gKiB0aGUgbWVzc2FnZSBpcyBpZ25vcmVkIGZvciB0aGUgcmVzdCBvZiB0aGUgc2Nhbi5cbiAqXG4gKiBAcGFyYW0ge01lc3NhZ2V9ICAgICAgICAgbWVzc2FnZVxuICogQHBhcmFtIHtBYm9ydENvbnRyb2xsZXJ9IFthYm9ydENvbnRyb2xsZXJdXG4gKi9cbmZ1bmN0aW9uIE1lc3NhZ2VVbnNlbmQobWVzc2FnZSwgYWJvcnRDb250cm9sbGVyKSB7XG5cdFdvcmtmbG93LmNhbGwodGhpcywgYWJvcnRDb250cm9sbGVyKVxuXHR0aGlzLm1lc3NhZ2UgPSBtZXNzYWdlXG59XG5NZXNzYWdlVW5zZW5kLnByb3RvdHlwZSA9IE9iamVjdC5jcmVhdGUoV29ya2Zsb3cucHJvdG90eXBlKVxuTWVzc2FnZVVuc2VuZC5wcm90b3R5cGUuY29uc3RydWN0b3IgPSBNZXNzYWdlVW5zZW5kXG5cbi8qKlxuICogQHJldHVybnMge1Byb21pc2U8dm9pZD59XG4gKi9cbk1lc3NhZ2VVbnNlbmQucHJvdG90eXBlLnJ1biA9IGFzeW5jIGZ1bmN0aW9uKCkge1xuXHRjb25zdCB7IG1lc3NhZ2UgfSA9IHRoaXNcblx0Y29uc3QgZG9jdW1lbnQgPSBtZXNzYWdlLnJvb3Qub3duZXJEb2N1bWVudFxuXHR0cnkge1xuXHRcdGF3YWl0IHBpcGUodGhpcy5hYm9ydENvbnRyb2xsZXIsIFtcblx0XHRcdChfLCBhYykgPT4gbWVzc2FnZS5zaG93QWN0aW9uc01lbnVCdXR0b24oXywgYWMpLFxuXHRcdFx0KGFjdGlvbkJ1dHRvbiwgYWMpID0+IG1lc3NhZ2Uub3BlbkFjdGlvbnNNZW51KGFjdGlvbkJ1dHRvbiwgYWMpLFxuXHRcdFx0KHVuc2VuZEJ1dHRvbiwgYWMpID0+IG1lc3NhZ2Uub3BlbkNvbmZpcm1VbnNlbmRNb2RhbCh1bnNlbmRCdXR0b24sIGFjKSxcblx0XHRcdChkaWFsb2dCdXR0b24sIGFjKSA9PiBtZXNzYWdlLmNvbmZpcm1VbnNlbmQoZGlhbG9nQnV0dG9uLCBhYyksXG5cdFx0XSlcblx0fSBjYXRjaChlcnJvcikge1xuXHRcdGlmKHRoaXMuaXNBYm9ydGVkKCkpIHtcblx0XHRcdG1lc3NhZ2UuY2xlYXJJZ25vcmVkKClcblx0XHRcdHRocm93IGVycm9yXG5cdFx0fVxuXHRcdGNvbnNvbGUuZXJyb3IoZXJyb3IpXG5cdFx0bWVzc2FnZS5tYXJrSWdub3JlZCgpXG5cdFx0YXdhaXQgZGlzbWlzc092ZXJsYXlzKGRvY3VtZW50LCAobXMpID0+IHNsZWVwKG1zKSlcblx0XHR0aHJvdyBGYWlsZWRXb3JrZmxvd0Vycm9yKFwiRmFpbGVkIHRvIGV4ZWN1dGUgdGhlIHVuc2VuZCBmbG93IGZvciB0aGlzIG1lc3NhZ2VcIiwgZXJyb3IpXG5cdH1cbn1cblxuLyoqXG4gKiBWZXJpZmllcyB0aGF0IEluc3RhZ3JhbSBhY3R1YWxseSByZW1vdmVkIHRoZSBtZXNzYWdlOiBhIG1lc3NhZ2UgdGhhdCBpcyBzdGlsbCByZW5kZXJlZFxuICogYWZ0ZXIgdGhlIGNvbmZpcm1hdGlvbiBtZWFucyB0aGUgc2VydmVyIGRpZCBub3QgYWNjZXB0IHRoZSB1bnNlbmQuXG4gKlxuICogQHBhcmFtIHtNZXNzYWdlfSAgICAgICAgIG1lc3NhZ2VcbiAqIEBwYXJhbSB7QWJvcnRDb250cm9sbGVyfSBbYWJvcnRDb250cm9sbGVyXVxuICogQHBhcmFtIHtvYmplY3R9ICAgICAgICAgIFtvcHRpb25zXVxuICogQHBhcmFtIHtudW1iZXJ9ICAgICAgICAgIFtvcHRpb25zLnBvbGxNc11cbiAqIEBwYXJhbSB7bnVtYmVyfSAgICAgICAgICBbb3B0aW9ucy50aW1lb3V0TXNdXG4gKi9cbmZ1bmN0aW9uIE1lc3NhZ2VWYWxpZGF0ZVVuc2VuZChtZXNzYWdlLCBhYm9ydENvbnRyb2xsZXIsIG9wdGlvbnMgPSB7fSkge1xuXHRXb3JrZmxvdy5jYWxsKHRoaXMsIGFib3J0Q29udHJvbGxlcilcblx0dGhpcy5tZXNzYWdlID0gbWVzc2FnZVxuXHR0aGlzLm9wdGlvbnMgPSB7IHBvbGxNczogVkFMSURBVElPTl9QT0xMX01TLCB0aW1lb3V0TXM6IFZBTElEQVRJT05fVElNRU9VVF9NUywgLi4ub3B0aW9ucyB9XG59XG5NZXNzYWdlVmFsaWRhdGVVbnNlbmQucHJvdG90eXBlID0gT2JqZWN0LmNyZWF0ZShXb3JrZmxvdy5wcm90b3R5cGUpXG5NZXNzYWdlVmFsaWRhdGVVbnNlbmQucHJvdG90eXBlLmNvbnN0cnVjdG9yID0gTWVzc2FnZVZhbGlkYXRlVW5zZW5kXG5cbi8qKlxuICogQHJldHVybnMge1Byb21pc2U8dm9pZD59XG4gKiBAdGhyb3dzIHtMYXRlRmFpbHVyZVdvcmtmbG93RXJyb3J9IHdoZW4gdGhlIG1lc3NhZ2UgcmVtYWlucyBpbiB0aGUgRE9NXG4gKi9cbk1lc3NhZ2VWYWxpZGF0ZVVuc2VuZC5wcm90b3R5cGUucnVuID0gYXN5bmMgZnVuY3Rpb24oKSB7XG5cdGNvbnN0IGRlYWRsaW5lID0gRGF0ZS5ub3coKSArIHRoaXMub3B0aW9ucy50aW1lb3V0TXNcblx0ZG8ge1xuXHRcdGF3YWl0IHRoaXMud2FpdCh0aGlzLm9wdGlvbnMucG9sbE1zKVxuXHRcdGlmKCF0aGlzLm1lc3NhZ2UuZXhpc3RzKCkpIHtcblx0XHRcdHRoaXMubWVzc2FnZS5tYXJrVW5zZW50KClcblx0XHRcdHJldHVyblxuXHRcdH1cblx0fSB3aGlsZShEYXRlLm5vdygpIDwgZGVhZGxpbmUpXG5cdHRocm93IExhdGVGYWlsdXJlV29ya2Zsb3dFcnJvcihcIk1lc3NhZ2UgcmVtYWlucyBpbiB0aGUgRE9NIGFmdGVyIHVuc2VuZCwgcG9zc2libGUgcmF0ZSBsaW1pdC5cIilcbn1cbiIsImltcG9ydCB7IFdvcmtmbG93IH0gZnJvbSBcIi4uL3dvcmtmbG93L3dvcmtmbG93LmpzXCJcbmltcG9ydCB7IHQgfSBmcm9tIFwiLi4vaTE4bi9pMThuLmpzXCJcblxuZXhwb3J0IHsgTG9hZE1lc3NhZ2VzIH1cblxuLyoqXG4gKiBMb2FkcyB0aGUgd2hvbGUgaGlzdG9yeSBvZiBhIGNvbnZlcnNhdGlvbiwgcGFnZSBhZnRlciBwYWdlLCBhcyBpZiB0aGUgdXNlciBzY3JvbGxlZCB1cCB0byB0aGUgdmVyeSBmaXJzdCBtZXNzYWdlLlxuICpcbiAqIEBwYXJhbSB7TWVzc2FnZXNXcmFwcGVyfSBtZXNzYWdlc1dyYXBwZXJcbiAqIEBwYXJhbSB7QWJvcnRDb250cm9sbGVyfSBbYWJvcnRDb250cm9sbGVyXVxuICovXG5mdW5jdGlvbiBMb2FkTWVzc2FnZXMobWVzc2FnZXNXcmFwcGVyLCBhYm9ydENvbnRyb2xsZXIpIHtcblx0V29ya2Zsb3cuY2FsbCh0aGlzLCBhYm9ydENvbnRyb2xsZXIpXG5cdHRoaXMubWVzc2FnZXNXcmFwcGVyID0gbWVzc2FnZXNXcmFwcGVyXG59XG5Mb2FkTWVzc2FnZXMucHJvdG90eXBlID0gT2JqZWN0LmNyZWF0ZShXb3JrZmxvdy5wcm90b3R5cGUpXG5Mb2FkTWVzc2FnZXMucHJvdG90eXBlLmNvbnN0cnVjdG9yID0gTG9hZE1lc3NhZ2VzXG5cbi8qKlxuICogQHJldHVybnMge1Byb21pc2U8bnVtYmVyPn0gbnVtYmVyIG9mIHBhZ2VzIGxvYWRlZFxuICovXG5Mb2FkTWVzc2FnZXMucHJvdG90eXBlLnJ1biA9IGFzeW5jIGZ1bmN0aW9uKCkge1xuXHRsZXQgcGFnZXMgPSAwXG5cdHRoaXMubWV0cmljcy5zZXRTdGF0ZShcImxvYWRpbmdcIilcblx0Zm9yKDs7KSB7XG5cdFx0dGhpcy50aHJvd0lmQWJvcnRlZCgpXG5cdFx0dGhpcy5zZXRTdGF0dXModChcIndvcmtmbG93LmxvYWRpbmdOZXh0UGFnZVwiKSlcblx0XHRjb25zdCBkb25lID0gYXdhaXQgdGhpcy53aXRoQmFja29mZigoKSA9PiB0aGlzLm1lc3NhZ2VzV3JhcHBlci5sb2FkTW9yZSh0aGlzLmFib3J0Q29udHJvbGxlciksIHsgcmV0cmllczogMiwgYmFzZU1zOiAyMDAwIH0pXG5cdFx0aWYoZG9uZSkge1xuXHRcdFx0dGhpcy5zZXRTdGF0dXModChcIndvcmtmbG93LmFsbFBhZ2VzTG9hZGVkXCIsIHsgcGFnZXMgfSkpXG5cdFx0XHR0aGlzLm1ldHJpY3Muc2V0U3RhdGUobnVsbClcblx0XHRcdHJldHVybiBwYWdlc1xuXHRcdH1cblx0XHRwYWdlcysrXG5cdFx0dGhpcy5tZXRyaWNzLmNvdW50KFwicGFnZUxvYWRlZFwiKVxuXHR9XG59XG4iLCJpbXBvcnQgeyBXb3JrZmxvdyB9IGZyb20gXCIuLi93b3JrZmxvdy93b3JrZmxvdy5qc1wiXG5pbXBvcnQgeyBiYWNrb2ZmRGVsYXksIHJhbmRvbURlbGF5IH0gZnJvbSBcIi4uL3dvcmtmbG93L3RpbWluZy5qc1wiXG5pbXBvcnQgeyBNZXNzYWdlVW5zZW5kLCBNZXNzYWdlVmFsaWRhdGVVbnNlbmQgfSBmcm9tIFwiLi9tZXNzYWdlLXVuc2VuZC13b3JrZmxvdy5qc1wiXG5pbXBvcnQgeyBMb2FkTWVzc2FnZXMgfSBmcm9tIFwiLi9sb2FkLW1lc3NhZ2VzLmpzXCJcbmltcG9ydCB7IHQgfSBmcm9tIFwiLi4vaTE4bi9pMThuLmpzXCJcblxuZXhwb3J0IHsgVW5zZW5kV29ya2Zsb3csIERFRkFVTFRfT1BUSU9OUyB9XG5cbmNvbnN0IERFRkFVTFRfT1BUSU9OUyA9IHtcblx0LyoqIFN0b3AgYWZ0ZXIgdGhpcyBtYW55IHVuc2VuZHMgaW4gYSByb3cgZmFpbGVkICovXG5cdG1heENvbnNlY3V0aXZlRmFpbHVyZXM6IDUsXG5cdC8qKiBSYW5kb21pemVkIHBhdXNlIGJldHdlZW4gdHdvIHN1Y2Nlc3NmdWwgdW5zZW5kcywgdG8gbG9vayBsZXNzIGxpa2UgYSBib3QgKi9cblx0bWluRGVsYXlNczogMTAwMCxcblx0bWF4RGVsYXlNczogMjAwMCxcblx0LyoqIEJhY2tvZmYgYWZ0ZXIgYSBmYWlsZWQgdW5zZW5kICovXG5cdGZhaWx1cmVCYWNrb2ZmTXM6IDMwMDAsXG5cdC8qKiBCYWNrb2ZmIGFmdGVyIEluc3RhZ3JhbSBrZXB0IHRoZSBtZXNzYWdlIChsaWtlbHkgcmF0ZSBsaW1pdCkgKi9cblx0cmF0ZUxpbWl0QmFja29mZk1zOiA1MDAwLFxuXHRiYWNrb2ZmTWF4TXM6IDYwMDAwLFxuXHQvKiogV2hlbiBub3RoaW5nIGF0IGFsbCB3YXMgZm91bmQsIHJlc2NhbiB0aGlzIG1hbnkgdGltZXMgKHRoZSBwYWdlIG1heSBub3QgYmUgaHlkcmF0ZWQgeWV0KSAqL1xuXHRyZXNjYW5BdHRlbXB0czogMyxcblx0cmVzY2FuRGVsYXlNczogMjAwMCxcbn1cblxuLyoqXG4gKiBMb2FkcyBldmVyeSBwYWdlIG9mIGEgdGhyZWFkLCB0aGVuIHVuc2VuZHMgdGhlIG1lc3NhZ2VzIHNlbnQgYnkgdGhlIGN1cnJlbnQgdXNlciwgZnJvbSB0aGUgbmV3ZXN0IHRvIHRoZSBvbGRlc3QuXG4gKlxuICogRXZlbnRzOlxuICogIC0gXCJzdGFydFwiICgpXG4gKiAgLSBcImVuZFwiICAgKHJlc3VsdClcbiAqICAtIFwic3RhdHVzXCIgKHN0cmluZykgYW5kIFwibWV0cmljc1wiIChzZWUgV29ya2Zsb3cpXG4gKlxuICogQHBhcmFtIHtUaHJlYWR9ICAgICAgICAgIHRocmVhZFxuICogQHBhcmFtIHtvYmplY3R9ICAgICAgICAgIFtvcHRpb25zXSAtIE92ZXJyaWRlcyBvZiBERUZBVUxUX09QVElPTlNcbiAqIEBwYXJhbSB7QWJvcnRDb250cm9sbGVyfSBbYWJvcnRDb250cm9sbGVyXVxuICovXG5mdW5jdGlvbiBVbnNlbmRXb3JrZmxvdyh0aHJlYWQsIG9wdGlvbnMgPSB7fSwgYWJvcnRDb250cm9sbGVyKSB7XG5cdFdvcmtmbG93LmNhbGwodGhpcywgYWJvcnRDb250cm9sbGVyKVxuXHR0aGlzLnRocmVhZCA9IHRocmVhZFxuXHR0aGlzLm9wdGlvbnMgPSB7IC4uLkRFRkFVTFRfT1BUSU9OUywgLi4ub3B0aW9ucyB9XG5cdHRoaXMubGFzdFVuc2VuZEF0ID0gbnVsbFxufVxuVW5zZW5kV29ya2Zsb3cucHJvdG90eXBlID0gT2JqZWN0LmNyZWF0ZShXb3JrZmxvdy5wcm90b3R5cGUpXG5VbnNlbmRXb3JrZmxvdy5wcm90b3R5cGUuY29uc3RydWN0b3IgPSBVbnNlbmRXb3JrZmxvd1xuXG4vKipcbiAqIEByZXR1cm5zIHtQcm9taXNlPHsgb3V0Y29tZTogc3RyaW5nLCB1bnNlbnQ6IG51bWJlciwgZmFpbHVyZXM6IG51bWJlciB9Pn1cbiAqL1xuVW5zZW5kV29ya2Zsb3cucHJvdG90eXBlLnJ1biA9IGFzeW5jIGZ1bmN0aW9uKCkge1xuXHR0aGlzLmVtaXQoXCJzdGFydFwiKVxuXHRjb25zdCByZXN1bHQgPSB7IG91dGNvbWU6IFwiZG9uZVwiLCB1bnNlbnQ6IDAsIGZhaWx1cmVzOiAwIH1cblx0dHJ5IHtcblx0XHR0aGlzLmNsZWFySWdub3JlTWFya2VycygpXG5cdFx0dGhpcy50aHJlYWQuZGlzbWlzc1N0YWxlT3ZlcmxheXMoKVxuXHRcdGF3YWl0IHRoaXMucnVuQ2hpbGQobmV3IExvYWRNZXNzYWdlcyh0aGlzLnRocmVhZC5tZXNzYWdlc1dyYXBwZXIsIHRoaXMuYWJvcnRDb250cm9sbGVyKSlcblx0XHRmb3IobGV0IGF0dGVtcHQgPSAwOyBhdHRlbXB0IDw9IHRoaXMub3B0aW9ucy5yZXNjYW5BdHRlbXB0czsgYXR0ZW1wdCsrKSB7XG5cdFx0XHRpZihhdHRlbXB0ID4gMCkge1xuXHRcdFx0XHR0aGlzLnNldFN0YXR1cyh0KFwid29ya2Zsb3cubm9NZXNzYWdlc1JldHJ5XCIsIHsgYXR0ZW1wdCwgbWF4OiB0aGlzLm9wdGlvbnMucmVzY2FuQXR0ZW1wdHMgfSkpXG5cdFx0XHRcdGF3YWl0IHRoaXMud2FpdCh0aGlzLm9wdGlvbnMucmVzY2FuRGVsYXlNcylcblx0XHRcdFx0dGhpcy5jbGVhcklnbm9yZU1hcmtlcnMoKVxuXHRcdFx0XHRhd2FpdCB0aGlzLnJ1bkNoaWxkKG5ldyBMb2FkTWVzc2FnZXModGhpcy50aHJlYWQubWVzc2FnZXNXcmFwcGVyLCB0aGlzLmFib3J0Q29udHJvbGxlcikpXG5cdFx0XHR9XG5cdFx0XHRhd2FpdCB0aGlzLnVuc2VuZEFsbCgpXG5cdFx0XHRpZih0aGlzLm1ldHJpY3MuY291bnRlcnMudW5zZW50ID4gMCkge1xuXHRcdFx0XHRicmVha1xuXHRcdFx0fVxuXHRcdH1cblx0fSBjYXRjaChlcnJvcikge1xuXHRcdGlmKCF0aGlzLmlzQWJvcnRlZCgpKSB7XG5cdFx0XHRjb25zb2xlLmVycm9yKGVycm9yKVxuXHRcdFx0cmVzdWx0Lm91dGNvbWUgPSBcImVycm9yXCJcblx0XHR9IGVsc2Uge1xuXHRcdFx0cmVzdWx0Lm91dGNvbWUgPSBcImFib3J0ZWRcIlxuXHRcdH1cblx0fVxuXHRyZXN1bHQudW5zZW50ID0gdGhpcy5tZXRyaWNzLmNvdW50ZXJzLnVuc2VudCA/PyAwXG5cdHJlc3VsdC5mYWlsdXJlcyA9IHRoaXMubWV0cmljcy5jb3VudGVycy5mYWlsdXJlcyA/PyAwXG5cdHRoaXMubWV0cmljcy5zZXRTdGF0ZShyZXN1bHQub3V0Y29tZSlcblx0dGhpcy5zZXRTdGF0dXMoc3VtbWFyeShyZXN1bHQpKVxuXHR0aGlzLmVtaXQoXCJlbmRcIiwgcmVzdWx0KVxuXHRyZXR1cm4gcmVzdWx0XG59XG5cbi8qKlxuICogU3RvcHMgdGhlIHJ1bi4gVGhlIG1lc3NhZ2UgYmVpbmcgdW5zZW50IGlzIGxlZnQgYXMgaXQgaXMuXG4gKi9cblVuc2VuZFdvcmtmbG93LnByb3RvdHlwZS5zdG9wID0gZnVuY3Rpb24oKSB7XG5cdHRoaXMuYWJvcnQoXCJTdG9wcGVkIGJ5IHVzZXJcIilcbn1cblxuLyoqXG4gKiBSZW1vdmVzIHRoZSBpZ25vcmUgbWFya2VycyBsZWZ0IGJ5IGEgcHJldmlvdXMgcnVuIHNvIHRoYXQgbWVzc2FnZXMgY2FuIGJlIHBpY2tlZCBhZ2FpblxuICovXG5VbnNlbmRXb3JrZmxvdy5wcm90b3R5cGUuY2xlYXJJZ25vcmVNYXJrZXJzID0gZnVuY3Rpb24oKSB7XG5cdGNvbnN0IGRvYyA9IHRoaXMudGhyZWFkLnJvb3Qub3duZXJEb2N1bWVudFxuXHRkb2MucXVlcnlTZWxlY3RvckFsbChcIltkYXRhLWlkbXUtaWdub3JlXVwiKS5mb3JFYWNoKGVsZW1lbnQgPT4gZWxlbWVudC5yZW1vdmVBdHRyaWJ1dGUoXCJkYXRhLWlkbXUtaWdub3JlXCIpKVxuXHRjbGVhckJhZGdlcyhkb2MpXG59XG5cbi8qKlxuICogVW5zZW5kcyBtZXNzYWdlcyBvbmUgYWZ0ZXIgdGhlIG90aGVyIHVudGlsIG5vbmUgaXMgbGVmdCwgdGhlIHJ1biBpcyBzdG9wcGVkIG9yIHRvbyBtYW55IGZhaWx1cmVzIGhhcHBlbmVkIGluIGEgcm93XG4gKlxuICogQHJldHVybnMge1Byb21pc2U8dm9pZD59XG4gKi9cblVuc2VuZFdvcmtmbG93LnByb3RvdHlwZS51bnNlbmRBbGwgPSBhc3luYyBmdW5jdGlvbigpIHtcblx0Y29uc3QgeyBtZXNzYWdlc1dyYXBwZXIgfSA9IHRoaXMudGhyZWFkXG5cdGxldCBjb25zZWN1dGl2ZUZhaWx1cmVzID0gMFxuXHR3aGlsZSghdGhpcy5pc0Fib3J0ZWQoKSkge1xuXHRcdGlmKGNvbnNlY3V0aXZlRmFpbHVyZXMgPj0gdGhpcy5vcHRpb25zLm1heENvbnNlY3V0aXZlRmFpbHVyZXMpIHtcblx0XHRcdHRoaXMuc2V0U3RhdHVzKHQoXCJ3b3JrZmxvdy5zdG9wcGVkQ29uc2VjdXRpdmVcIiwgeyBjb3VudDogY29uc2VjdXRpdmVGYWlsdXJlcyB9KSlcblx0XHRcdHJldHVyblxuXHRcdH1cblx0XHRjb25zdCBtZXNzYWdlID0gYXdhaXQgbWVzc2FnZXNXcmFwcGVyLmZpbmROZXh0TWVzc2FnZSh0aGlzLmFib3J0Q29udHJvbGxlcilcblx0XHRpZighbWVzc2FnZSkge1xuXHRcdFx0cmV0dXJuXG5cdFx0fVxuXHRcdGF3YWl0IHRoaXMucGFjZSgpXG5cdFx0Y29uc3QgbmV4dEluZGV4ID0gKHRoaXMubWV0cmljcy5jb3VudGVycy51bnNlbnQgPz8gMCkgKyAxXG5cdFx0YmFkZ2VNZXNzYWdlKG1lc3NhZ2Uucm9vdCwgbmV4dEluZGV4LCBcImFjdGl2ZVwiKVxuXHRcdHRoaXMubWV0cmljcy5zZXRTdGF0ZShcInVuc2VuZGluZ1wiKVxuXHRcdHRoaXMuc2V0U3RhdHVzKHQoXCJ3b3JrZmxvdy51bnNlbmRpbmdcIiwgeyBjb3VudDogdGhpcy5tZXRyaWNzLmNvdW50ZXJzLnVuc2VudCA/PyAwIH0pKVxuXHRcdHRyeSB7XG5cdFx0XHRhd2FpdCB0aGlzLnJ1bkNoaWxkKG5ldyBNZXNzYWdlVW5zZW5kKG1lc3NhZ2UsIHRoaXMuYWJvcnRDb250cm9sbGVyKSlcblx0XHRcdGF3YWl0IHRoaXMucnVuQ2hpbGQobmV3IE1lc3NhZ2VWYWxpZGF0ZVVuc2VuZChtZXNzYWdlLCB0aGlzLmFib3J0Q29udHJvbGxlcikpXG5cdFx0XHRiYWRnZU1lc3NhZ2UobWVzc2FnZS5yb290LCBuZXh0SW5kZXgsIFwiZG9uZVwiKVxuXHRcdFx0dGhpcy5sYXN0VW5zZW5kQXQgPSBEYXRlLm5vdygpXG5cdFx0XHRjb25zZWN1dGl2ZUZhaWx1cmVzID0gMFxuXHRcdFx0Ly8gS2VlcCB0aGUgc2NhbiBwb3NpdGlvbjogcmVzdGFydGluZyBmcm9tIHRoZSBuZXdlc3QgbWVzc2FnZSBhZnRlciBldmVyeSB1bnNlbmRcblx0XHRcdC8vIG1ha2VzIGxvbmcgdGhyZWFkcyBzY3JvbGwgdGhyb3VnaCB0aGUgd2hvbGUgaGlzdG9yeSBhZ2FpbiBlYWNoIHRpbWUuXG5cdFx0XHR0aGlzLm1ldHJpY3MuY291bnQoXCJ1bnNlbnRcIilcblx0XHR9IGNhdGNoKGVycm9yKSB7XG5cdFx0XHRpZih0aGlzLmlzQWJvcnRlZCgpKSB7XG5cdFx0XHRcdGNsZWFyQmFkZ2UobWVzc2FnZS5yb290KVxuXHRcdFx0XHRtZXNzYWdlLmNsZWFySWdub3JlZCgpXG5cdFx0XHRcdHJldHVyblxuXHRcdFx0fVxuXHRcdFx0YmFkZ2VNZXNzYWdlKG1lc3NhZ2Uucm9vdCwgbmV4dEluZGV4LCBcImZhaWxlZFwiKVxuXHRcdFx0Y29uc2VjdXRpdmVGYWlsdXJlcysrXG5cdFx0XHR0aGlzLm1ldHJpY3MuY291bnQoXCJmYWlsdXJlc1wiKVxuXHRcdFx0bWVzc2FnZS5jbGVhcklnbm9yZWQoKVxuXHRcdFx0Y29uc3QgYmFzZSA9IGVycm9yLm5hbWUgPT09IFwiTGF0ZUZhaWx1cmVXb3JrZmxvd0Vycm9yXCIgPyB0aGlzLm9wdGlvbnMucmF0ZUxpbWl0QmFja29mZk1zIDogdGhpcy5vcHRpb25zLmZhaWx1cmVCYWNrb2ZmTXNcblx0XHRcdGNvbnN0IGRlbGF5ID0gYmFja29mZkRlbGF5KGNvbnNlY3V0aXZlRmFpbHVyZXMsIGJhc2UsIHRoaXMub3B0aW9ucy5iYWNrb2ZmTWF4TXMpXG5cdFx0XHR0aGlzLm1ldHJpY3Muc2V0U3RhdGUoXCJiYWNrb2ZmXCIpXG5cdFx0XHRjb25zb2xlLmRlYnVnKGBVbnNlbmRXb3JrZmxvdzogJHtlcnJvci5uYW1lfSAoJHtjb25zZWN1dGl2ZUZhaWx1cmVzfSBpbiBhIHJvdyksIGJhY2tpbmcgb2ZmICR7ZGVsYXl9bXNgLCBlcnJvcilcblx0XHRcdHRoaXMuc2V0U3RhdHVzKHQoXCJ3b3JrZmxvdy5mYWlsZWRSZXRyeVwiLCB7IGZhaWx1cmVzOiBjb25zZWN1dGl2ZUZhaWx1cmVzLCBtYXg6IHRoaXMub3B0aW9ucy5tYXhDb25zZWN1dGl2ZUZhaWx1cmVzLCBzZWNvbmRzOiAoZGVsYXkgLyAxMDAwKS50b0ZpeGVkKDApIH0pKVxuXHRcdFx0YXdhaXQgdGhpcy53YWl0KGRlbGF5KVxuXHRcdH1cblx0fVxufVxuXG4vKipcbiAqIFdhaXRzIHNvIHRoYXQgY29uc2VjdXRpdmUgdW5zZW5kcyBhcmUgYXQgbGVhc3QgbWluRGVsYXlNcy4ubWF4RGVsYXlNcyBhcGFydFxuICpcbiAqIEByZXR1cm5zIHtQcm9taXNlPHZvaWQ+fVxuICovXG5VbnNlbmRXb3JrZmxvdy5wcm90b3R5cGUucGFjZSA9IGFzeW5jIGZ1bmN0aW9uKCkge1xuXHRpZih0aGlzLmxhc3RVbnNlbmRBdCA9PT0gbnVsbCkge1xuXHRcdHJldHVyblxuXHR9XG5cdGNvbnN0IGRlbGF5ID0gcmFuZG9tRGVsYXkodGhpcy5vcHRpb25zLm1pbkRlbGF5TXMsIHRoaXMub3B0aW9ucy5tYXhEZWxheU1zKSAtIChEYXRlLm5vdygpIC0gdGhpcy5sYXN0VW5zZW5kQXQpXG5cdGlmKGRlbGF5ID4gMCkge1xuXHRcdGF3YWl0IHRoaXMud2FpdChkZWxheSlcblx0fVxufVxuXG4vKipcbiAqIEBwYXJhbSB7eyBvdXRjb21lOiBzdHJpbmcsIHVuc2VudDogbnVtYmVyLCBmYWlsdXJlczogbnVtYmVyIH19IHJlc3VsdFxuICogQHJldHVybnMge3N0cmluZ31cbiAqL1xuZnVuY3Rpb24gc3VtbWFyeSh7IG91dGNvbWUsIHVuc2VudCB9KSB7XG5cdGlmKG91dGNvbWUgPT09IFwiYWJvcnRlZFwiKSB7XG5cdFx0cmV0dXJuIHQoXCJzdW1tYXJ5LmFib3J0ZWRcIiwgeyBjb3VudDogdW5zZW50IH0pXG5cdH1cblx0aWYob3V0Y29tZSA9PT0gXCJlcnJvclwiKSB7XG5cdFx0cmV0dXJuIHQoXCJzdW1tYXJ5LmVycm9yZWRcIiwgeyBjb3VudDogdW5zZW50IH0pXG5cdH1cblx0cmV0dXJuIHQoXCJzdW1tYXJ5LmRvbmVcIiwgeyBjb3VudDogdW5zZW50IH0pXG59XG5cblxuZnVuY3Rpb24gYmFkZ2VNZXNzYWdlKHJvb3QsIGluZGV4LCBzdGF0ZSkge1xuXHRjb25zdCBkb2MgPSByb290Lm93bmVyRG9jdW1lbnRcblx0Y29uc3QgaWQgPSBcImlkbXUtYmFkZ2UtXCIgKyAocm9vdC5kYXRhc2V0LmlkbXVCYWRnZUlkIHx8IChyb290LmRhdGFzZXQuaWRtdUJhZGdlSWQgPSBNYXRoLnJhbmRvbSgpLnRvU3RyaW5nKDM2KS5zbGljZSgyKSkpXG5cdGxldCBiYWRnZSA9IGRvYy5nZXRFbGVtZW50QnlJZChpZClcblx0aWYoIWJhZGdlKSB7XG5cdFx0YmFkZ2UgPSBkb2MuY3JlYXRlRWxlbWVudChcImRpdlwiKVxuXHRcdGJhZGdlLmlkID0gaWRcblx0XHRiYWRnZS5zdHlsZS5wb3NpdGlvbiA9IFwiYWJzb2x1dGVcIlxuXHRcdGJhZGdlLnN0eWxlLnRvcCA9IFwiNHB4XCJcblx0XHRiYWRnZS5zdHlsZS5yaWdodCA9IFwiNHB4XCJcblx0XHRiYWRnZS5zdHlsZS56SW5kZXggPSBcIjEwMDFcIlxuXHRcdGJhZGdlLnN0eWxlLnBhZGRpbmcgPSBcIjJweCA2cHhcIlxuXHRcdGJhZGdlLnN0eWxlLmJvcmRlclJhZGl1cyA9IFwiOTk5cHhcIlxuXHRcdGJhZGdlLnN0eWxlLmZvbnRTaXplID0gXCIxMXB4XCJcblx0XHRiYWRnZS5zdHlsZS5mb250V2VpZ2h0ID0gXCI3MDBcIlxuXHRcdGJhZGdlLnN0eWxlLmZvbnRGYW1pbHkgPSBcInN5c3RlbS11aSwgc2Fucy1zZXJpZlwiXG5cdFx0YmFkZ2Uuc3R5bGUucG9pbnRlckV2ZW50cyA9IFwibm9uZVwiXG5cdFx0YmFkZ2Uuc3R5bGUuYm94U2hhZG93ID0gXCIwIDFweCA0cHggcmdiYSgwLDAsMCwwLjI1KVwiXG5cdFx0Y29uc3QgcG9zID0gZG9jLmRlZmF1bHRWaWV3LmdldENvbXB1dGVkU3R5bGUocm9vdCkucG9zaXRpb25cblx0XHRpZihwb3MgPT09IFwic3RhdGljXCIpIHJvb3Quc3R5bGUucG9zaXRpb24gPSBcInJlbGF0aXZlXCJcblx0XHRyb290LmFwcGVuZChiYWRnZSlcblx0fVxuXHRjb25zdCBsYWJlbEtleXMgPSB7IGFjdGl2ZTogXCJiYWRnZS51bnNlbmRpbmdcIiwgZG9uZTogXCJiYWRnZS51bnNlbnRcIiwgZmFpbGVkOiBcImJhZGdlLmZhaWxlZFwiIH1cblx0Y29uc3QgY29sb3JzID0geyBhY3RpdmU6IFwiIzAwOTVmNlwiLCBkb25lOiBcIiMyZTdkMzJcIiwgZmFpbGVkOiBcIiNlZDQ5NTZcIiB9XG5cdGJhZGdlLnRleHRDb250ZW50ID0gbGFiZWxLZXlzW3N0YXRlXSA/IHQobGFiZWxLZXlzW3N0YXRlXSwgeyBjb3VudDogaW5kZXggfSkgOiBgIyR7aW5kZXh9YFxuXHRiYWRnZS5zdHlsZS5iYWNrZ3JvdW5kID0gY29sb3JzW3N0YXRlXSB8fCBcIiMwMDk1ZjZcIlxuXHRiYWRnZS5zdHlsZS5jb2xvciA9IFwid2hpdGVcIlxufVxuXG4vKipcbiAqIFJlbW92ZXMgdGhlIGJhZGdlIG9mIGEgc2luZ2xlIG1lc3NhZ2UgKGZvciBleGFtcGxlIHdoZW4gdGhlIHJ1biBpcyBzdG9wcGVkIG1pZC13YXkpXG4gKlxuICogQHBhcmFtIHtFbGVtZW50fSByb290XG4gKi9cbmZ1bmN0aW9uIGNsZWFyQmFkZ2Uocm9vdCkge1xuXHRjb25zdCBpZCA9IHJvb3QuZGF0YXNldC5pZG11QmFkZ2VJZFxuXHRpZighaWQpIHtcblx0XHRyZXR1cm5cblx0fVxuXHRyb290Lm93bmVyRG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoXCJpZG11LWJhZGdlLVwiICsgaWQpPy5yZW1vdmUoKVxuXHRkZWxldGUgcm9vdC5kYXRhc2V0LmlkbXVCYWRnZUlkXG59XG5cbmZ1bmN0aW9uIGNsZWFyQmFkZ2VzKGRvYykge1xuXHRmb3IoY29uc3QgYmFkZ2Ugb2YgZG9jLnF1ZXJ5U2VsZWN0b3JBbGwoXCJbaWRePSdpZG11LWJhZGdlLSddXCIpKSBiYWRnZS5yZW1vdmUoKVxuXHRmb3IoY29uc3QgZWwgb2YgZG9jLnF1ZXJ5U2VsZWN0b3JBbGwoXCJbZGF0YS1pZG11LWJhZGdlLWlkXVwiKSkge1xuXHRcdGRlbGV0ZSBlbC5kYXRhc2V0LmlkbXVCYWRnZUlkXG5cdH1cbn1cbiIsIi8qKiBAbW9kdWxlIHRoZW1lIExpZ2h0L2RhcmsgdGhlbWUgdG9rZW5zIGZvciB0aGUgSURNVSBvdmVybGF5IFVJICovXG5cbmV4cG9ydCB7IGdldFRoZW1lLCB0aGVtZUNvbG9ycywgYXBwbHlQYW5lbFN0eWxlLCBhcHBseUJ1dHRvblRoZW1lLCBhcHBseVRoZW1lVmFycyB9XG5cbmZ1bmN0aW9uIGdldFRoZW1lKGRvY3VtZW50KSB7XG5cdGNvbnN0IHJvb3QgPSBkb2N1bWVudC5kb2N1bWVudEVsZW1lbnRcblx0Y29uc3QgYm9keSA9IGRvY3VtZW50LmJvZHlcblx0Y29uc3QgYmcgPSByZWFkQ3NzQ29sb3IoZG9jdW1lbnQsIGJvZHksIFwiLS1pZy1wcmltYXJ5LWJhY2tncm91bmRcIilcblx0XHR8fCByZWFkQ3NzQ29sb3IoZG9jdW1lbnQsIHJvb3QsIFwiLS1pZy1wcmltYXJ5LWJhY2tncm91bmRcIilcblx0XHR8fCByZWFkQ3NzQ29sb3IoZG9jdW1lbnQsIGJvZHksIFwiYmFja2dyb3VuZC1jb2xvclwiKVxuXHRcdHx8IFwiXCJcblx0Y29uc3QgaXNEYXJrID0gaXNEYXJrQ29sb3IoYmcpXG5cdFx0fHwgcm9vdC5jbGFzc0xpc3QuY29udGFpbnMoXCJfX2ZiLWRhcmstbW9kZVwiKVxuXHRcdHx8IGJvZHk/LmNsYXNzTGlzdC5jb250YWlucyhcIl9fZmItZGFyay1tb2RlXCIpXG5cdFx0fHwgZG9jdW1lbnQuZGVmYXVsdFZpZXc/Lm1hdGNoTWVkaWE/LihcIihwcmVmZXJzLWNvbG9yLXNjaGVtZTogZGFyaylcIik/Lm1hdGNoZXNcblx0cmV0dXJuIGlzRGFyayA/IFwiZGFya1wiIDogXCJsaWdodFwiXG59XG5cbmZ1bmN0aW9uIHJlYWRDc3NDb2xvcihkb2N1bWVudCwgZWxlbWVudCwgcHJvcCkge1xuXHRpZighZWxlbWVudCkgcmV0dXJuIFwiXCJcblx0Y29uc3QgdmlldyA9IGRvY3VtZW50LmRlZmF1bHRWaWV3XG5cdGlmKCF2aWV3Py5nZXRDb21wdXRlZFN0eWxlKSByZXR1cm4gXCJcIlxuXHRjb25zdCB2YWx1ZSA9IHByb3Auc3RhcnRzV2l0aChcIi0tXCIpID8gdmlldy5nZXRDb21wdXRlZFN0eWxlKGVsZW1lbnQpLmdldFByb3BlcnR5VmFsdWUocHJvcCkgOiB2aWV3LmdldENvbXB1dGVkU3R5bGUoZWxlbWVudClbcHJvcF1cblx0cmV0dXJuICh2YWx1ZSB8fCBcIlwiKS50cmltKClcbn1cblxuZnVuY3Rpb24gaXNEYXJrQ29sb3IodmFsdWUpIHtcblx0Y29uc3QgbSA9IFN0cmluZyh2YWx1ZSkubWF0Y2goL3JnYmE/XFwoKFxcZCspLFxccyooXFxkKyksXFxzKihcXGQrKS9pKVxuXHRpZighbSkge1xuXHRcdC8vIEluc3RhZ3JhbSBzb21ldGltZXMgc2V0cyByZ2IodmFyKC0taWctcHJpbWFyeS1iYWNrZ3JvdW5kKSkgYXMgXCIwLCAwLCAwXCJcblx0XHRjb25zdCBwYXJ0cyA9IFN0cmluZyh2YWx1ZSkuc3BsaXQoXCIsXCIpLm1hcCh4ID0+IE51bWJlci5wYXJzZUZsb2F0KHgudHJpbSgpKSkuZmlsdGVyKHggPT4gTnVtYmVyLmlzRmluaXRlKHgpKVxuXHRcdGlmKHBhcnRzLmxlbmd0aCA+PSAzKSByZXR1cm4gbHVtaW5hbmNlKHBhcnRzWzBdLCBwYXJ0c1sxXSwgcGFydHNbMl0pIDwgMC40XG5cdFx0cmV0dXJuIGZhbHNlXG5cdH1cblx0cmV0dXJuIGx1bWluYW5jZSgrbVsxXSwgK21bMl0sICttWzNdKSA8IDAuNFxufVxuXG5mdW5jdGlvbiBsdW1pbmFuY2UociwgZywgYikge1xuXHRyZXR1cm4gKDAuMjEyNiAqIHIgKyAwLjcxNTIgKiBnICsgMC4wNzIyICogYikgLyAyNTVcbn1cblxuZnVuY3Rpb24gdGhlbWVDb2xvcnModGhlbWUpIHtcblx0aWYodGhlbWUgPT09IFwiZGFya1wiKSB7XG5cdFx0cmV0dXJuIHtcblx0XHRcdHNjaGVtZTogXCJkYXJrXCIsXG5cdFx0XHRwYW5lbEJnOiBcInJnYmEoMjYsIDI3LCAzMSwgMC45NilcIixcblx0XHRcdHBhbmVsVGV4dDogXCIjZjRmNmY5XCIsXG5cdFx0XHRwYW5lbEJvcmRlcjogXCJyZ2JhKDI1NSwgMjU1LCAyNTUsIDAuMTMpXCIsXG5cdFx0XHRtdXRlZFRleHQ6IFwicmdiYSgyNDQsIDI0NiwgMjQ5LCAwLjY4KVwiLFxuXHRcdFx0YWNjZW50OiBcIiMyZjliZjVcIixcblx0XHRcdGFjY2VudFN0cm9uZzogXCIjMTg3N2YyXCIsXG5cdFx0XHRhY2NlbnRTb2Z0OiBcInJnYmEoNDcsIDE1NSwgMjQ1LCAwLjI0KVwiLFxuXHRcdFx0c3VjY2VzczogXCIjNGFkZTgwXCIsXG5cdFx0XHR3YXJuaW5nOiBcIiNmYmJmMjRcIixcblx0XHRcdGRhbmdlcjogXCIjZmI3MTg1XCIsXG5cdFx0XHRkYW5nZXJCZzogXCIjZWQ0OTU2XCIsXG5cdFx0XHRidXR0b25CZzogXCIjMTg3N2YyXCIsXG5cdFx0XHRidXR0b25UZXh0OiBcIiNmZmZmZmZcIixcblx0XHRcdGJ1dHRvblNlY29uZGFyeUJnOiBcInJnYmEoMjU1LCAyNTUsIDI1NSwgMC4wOClcIixcblx0XHRcdGJ1dHRvblNlY29uZGFyeVRleHQ6IFwiI2Y0ZjZmOVwiLFxuXHRcdFx0Y2hpcEJnOiBcInJnYmEoMjU1LCAyNTUsIDI1NSwgMC4wNilcIixcblx0XHRcdG92ZXJsYXlCZzogXCJyZ2JhKDAsIDAsIDAsIDAuMjgpXCIsXG5cdFx0XHRmb2N1c1Jpbmc6IFwicmdiYSg0NywgMTU1LCAyNDUsIDAuNzUpXCIsXG5cdFx0XHR0b3VyQmFja2Ryb3A6IFwicmdiYSgwLCAwLCAwLCAwLjY2KVwiLFxuXHRcdFx0c2hhZG93OiBcIjAgMThweCA0MnB4IHJnYmEoMCwgMCwgMCwgMC41KSwgMCAycHggOHB4IHJnYmEoMCwgMCwgMCwgMC4zKVwiLFxuXHRcdFx0bG9nQmc6IFwicmdiYSgwLCAwLCAwLCAwLjI0KVwiLFxuXHRcdH1cblx0fVxuXHRyZXR1cm4ge1xuXHRcdHNjaGVtZTogXCJsaWdodFwiLFxuXHRcdHBhbmVsQmc6IFwicmdiYSgyNTUsIDI1NSwgMjU1LCAwLjk2KVwiLFxuXHRcdHBhbmVsVGV4dDogXCIjMWYyMzI4XCIsXG5cdFx0cGFuZWxCb3JkZXI6IFwicmdiYSgwLCAwLCAwLCAwLjEpXCIsXG5cdFx0bXV0ZWRUZXh0OiBcInJnYmEoMzEsIDM1LCA0MCwgMC42NilcIixcblx0XHRhY2NlbnQ6IFwiIzAwOTVmNlwiLFxuXHRcdGFjY2VudFN0cm9uZzogXCIjMTg3N2YyXCIsXG5cdFx0YWNjZW50U29mdDogXCJyZ2JhKDAsIDE0OSwgMjQ2LCAwLjE0KVwiLFxuXHRcdHN1Y2Nlc3M6IFwiIzE1ODAzZFwiLFxuXHRcdHdhcm5pbmc6IFwiI2I0NTMwOVwiLFxuXHRcdGRhbmdlcjogXCIjZGMyNjI2XCIsXG5cdFx0ZGFuZ2VyQmc6IFwiI2VkNDk1NlwiLFxuXHRcdGJ1dHRvbkJnOiBcIiMwMDk1ZjZcIixcblx0XHRidXR0b25UZXh0OiBcIiNmZmZmZmZcIixcblx0XHRidXR0b25TZWNvbmRhcnlCZzogXCJyZ2JhKDAsIDAsIDAsIDAuMDU1KVwiLFxuXHRcdGJ1dHRvblNlY29uZGFyeVRleHQ6IFwiIzFmMjMyOFwiLFxuXHRcdGNoaXBCZzogXCJyZ2JhKDAsIDAsIDAsIDAuMDQpXCIsXG5cdFx0b3ZlcmxheUJnOiBcInJnYmEoMCwgMCwgMCwgMC4xOClcIixcblx0XHRmb2N1c1Jpbmc6IFwicmdiYSgwLCAxNDksIDI0NiwgMC41NSlcIixcblx0XHR0b3VyQmFja2Ryb3A6IFwicmdiYSgwLCAwLCAwLCAwLjU2KVwiLFxuXHRcdHNoYWRvdzogXCIwIDE2cHggNDBweCByZ2JhKDAsIDAsIDAsIDAuMTgpLCAwIDJweCA4cHggcmdiYSgwLCAwLCAwLCAwLjA4KVwiLFxuXHRcdGxvZ0JnOiBcInJnYmEoMCwgMCwgMCwgMC4wNDUpXCIsXG5cdH1cbn1cblxuZnVuY3Rpb24gY3NzVmFyTmFtZShrZXkpIHtcblx0cmV0dXJuIGAtLWlkbXUtJHtrZXkucmVwbGFjZSgvW0EtWl0vZywgbGV0dGVyID0+IGAtJHtsZXR0ZXIudG9Mb3dlckNhc2UoKX1gKX1gXG59XG5cbi8qKlxuICogU2V0cyB0aGUgdGhlbWUgdG9rZW5zIGFzIENTUyB2YXJpYWJsZXMgb24gb25lIGVsZW1lbnQsIHVuZGVyIGEgY2xhc3MvaWQgdGhhdCBtYXRjaGVzIHRoZSBJRE1VIHN0eWxlc2hlZXRcbiAqXG4gKiBAcGFyYW0ge0hUTUxFbGVtZW50fSBlbGVtZW50XG4gKiBAcGFyYW0ge1wiZGFya1wifFwibGlnaHRcIn0gdGhlbWVcbiAqL1xuZnVuY3Rpb24gYXBwbHlUaGVtZVZhcnMoZWxlbWVudCwgdGhlbWUpIHtcblx0Y29uc3QgY29sb3JzID0gdGhlbWVDb2xvcnModGhlbWUpXG5cdGVsZW1lbnQuZGF0YXNldC5pZG11VGhlbWUgPSB0aGVtZVxuXHRlbGVtZW50LmNsYXNzTGlzdC5hZGQoXCJpZG11LXVpXCIpXG5cdGZvcihjb25zdCBba2V5LCB2YWx1ZV0gb2YgT2JqZWN0LmVudHJpZXMoY29sb3JzKSkge1xuXHRcdGVsZW1lbnQuc3R5bGUuc2V0UHJvcGVydHkoY3NzVmFyTmFtZShrZXkpLCB2YWx1ZSlcblx0fVxufVxuXG5mdW5jdGlvbiBhcHBseVBhbmVsU3R5bGUoZWxlbWVudCwgdGhlbWUpIHtcblx0ZWxlbWVudC5jbGFzc0xpc3QuYWRkKFwiaWRtdS1wYW5lbFwiKVxuXHRhcHBseVRoZW1lVmFycyhlbGVtZW50LCB0aGVtZSlcbn1cblxuZnVuY3Rpb24gYXBwbHlCdXR0b25UaGVtZShidXR0b24sIHRoZW1lLCB2YXJpYW50ID0gXCJwcmltYXJ5XCIpIHtcblx0YXBwbHlUaGVtZVZhcnMoYnV0dG9uLCB0aGVtZSlcblx0YnV0dG9uLmNsYXNzTGlzdC5hZGQoXCJpZG11LWJ0blwiKVxuXHRidXR0b24uY2xhc3NMaXN0LnJlbW92ZShcImlkbXUtYnRuLS1wcmltYXJ5XCIsIFwiaWRtdS1idG4tLXNlY29uZGFyeVwiLCBcImlkbXUtYnRuLS1kYW5nZXJcIilcblx0YnV0dG9uLmNsYXNzTGlzdC5hZGQoYGlkbXUtYnRuLS0ke3ZhcmlhbnR9YClcbn1cbiIsIi8qKiBAbW9kdWxlIHN0eWxlIEhlbHBlcnMgdG8gc3R5bGUgSURNVSBidXR0b25zIHdpdGggdGhlIHNoYXJlZCB0aGVtZSB0b2tlbnMgKi9cblxuaW1wb3J0IHsgYXBwbHlUaGVtZVZhcnMsIGdldFRoZW1lIH0gZnJvbSBcIi4vdGhlbWUuanNcIlxuXG5leHBvcnQgeyBCVVRUT05fU1RZTEUsIGFwcGx5QnV0dG9uU3R5bGUsIHNldEJ1dHRvblZhcmlhbnQgfVxuXG5jb25zdCBCVVRUT05fU1RZTEUgPSB7XG5cdFBSSU1BUlk6IFwicHJpbWFyeVwiLFxuXHRTRUNPTkRBUlk6IFwic2Vjb25kYXJ5XCIsXG5cdERBTkdFUjogXCJkYW5nZXJcIixcbn1cblxuLyoqXG4gKiBAcGFyYW0ge0hUTUxCdXR0b25FbGVtZW50fSBidXR0b25FbGVtZW50XG4gKiBAcGFyYW0ge3N0cmluZ30gICAgICAgICAgICBbc3R5bGVOYW1lXVxuICovXG5mdW5jdGlvbiBhcHBseUJ1dHRvblN0eWxlKGJ1dHRvbkVsZW1lbnQsIHN0eWxlTmFtZSA9IEJVVFRPTl9TVFlMRS5QUklNQVJZKSB7XG5cdGJ1dHRvbkVsZW1lbnQudHlwZSA9IFwiYnV0dG9uXCJcblx0c2V0QnV0dG9uVmFyaWFudChidXR0b25FbGVtZW50LCBzdHlsZU5hbWUpXG59XG5cbi8qKlxuICogQHBhcmFtIHtIVE1MQnV0dG9uRWxlbWVudH0gYnV0dG9uRWxlbWVudFxuICogQHBhcmFtIHtzdHJpbmd9ICAgICAgICAgICAgc3R5bGVOYW1lXG4gKi9cbmZ1bmN0aW9uIHNldEJ1dHRvblZhcmlhbnQoYnV0dG9uRWxlbWVudCwgc3R5bGVOYW1lID0gQlVUVE9OX1NUWUxFLlBSSU1BUlkpIHtcblx0Y29uc3QgdGhlbWUgPSBnZXRUaGVtZShidXR0b25FbGVtZW50Lm93bmVyRG9jdW1lbnQpXG5cdGNvbnN0IHZhcmlhbnQgPSBzdHlsZU5hbWUgPT09IEJVVFRPTl9TVFlMRS5TRUNPTkRBUlkgPyBcInNlY29uZGFyeVwiIDogc3R5bGVOYW1lID09PSBCVVRUT05fU1RZTEUuREFOR0VSID8gXCJkYW5nZXJcIiA6IFwicHJpbWFyeVwiXG5cdGFwcGx5VGhlbWVWYXJzKGJ1dHRvbkVsZW1lbnQsIHRoZW1lKVxuXHRidXR0b25FbGVtZW50LmNsYXNzTGlzdC5hZGQoXCJpZG11LWJ0blwiKVxuXHRidXR0b25FbGVtZW50LmNsYXNzTGlzdC5yZW1vdmUoXCJpZG11LWJ0bi0tcHJpbWFyeVwiLCBcImlkbXUtYnRuLS1zZWNvbmRhcnlcIiwgXCJpZG11LWJ0bi0tZGFuZ2VyXCIpXG5cdGJ1dHRvbkVsZW1lbnQuY2xhc3NMaXN0LmFkZChgaWRtdS1idG4tLSR7dmFyaWFudH1gKVxufVxuIiwiLyoqIEBtb2R1bGUgaWNvbnMgU21hbGwgaW5saW5lIFNWRyBpY29ucyBmb3IgdGhlIElETVUgVUkgKG5vIGV4dGVybmFsIGFzc2V0cykgKi9cblxuZXhwb3J0IHsgY3JlYXRlSWNvbiB9XG5cbmNvbnN0IFNWR19OUyA9IFwiaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmdcIlxuXG5jb25zdCBQQVRIUyA9IHtcblx0c3BhcmtsZXM6ICc8cGF0aCBkPVwiTTEyIDNsMS45IDUuMUwxOSAxMGwtNS4xIDEuOUwxMiAxN2wtMS45LTUuMUw1IDEwbDUuMS0xLjlMMTIgM3pcIi8+PHBhdGggZD1cIk0xOSAxNWwuOSAyLjFMMjIgMThsLTIuMS45TDE5IDIxbC0uOS0yLjFMMTYgMThsMi4xLS45TDE5IDE1elwiLz4nLFxuXHRwbGF5OiAnPHBhdGggZD1cIk04IDUuNXYxM2wxMS02LjUtMTEtNi41elwiLz4nLFxuXHRzdG9wOiAnPHJlY3QgeD1cIjZcIiB5PVwiNlwiIHdpZHRoPVwiMTJcIiBoZWlnaHQ9XCIxMlwiIHJ4PVwiMlwiLz4nLFxuXHR0b3VyOiAnPGNpcmNsZSBjeD1cIjEyXCIgY3k9XCIxMlwiIHI9XCI5XCIvPjxwYXRoIGQ9XCJNMTUuNSA4LjVsLTIuMSA0LjktNC45IDIuMSAyLjEtNC45IDQuOS0yLjF6XCIvPicsXG5cdG5ld3M6ICc8cGF0aCBkPVwiTTUgNGgxMWEyIDIgMCAwIDEgMiAydjEySDdhMiAyIDAgMCAxLTItMlY0elwiLz48cGF0aCBkPVwiTTUgOEgzdjhhMiAyIDAgMCAwIDIgMlwiLz48cGF0aCBkPVwiTTkgOGg2TTkgMTJoNlwiLz4nLFxuXHRidWc6ICc8cGF0aCBkPVwiTTggOWE0IDQgMCAwIDEgOCAwdjRhNCA0IDAgMCAxLTggMFY5elwiLz48cGF0aCBkPVwiTTEyIDV2Mk04IDdsLTItMU0xNiA3bDItMU04IDExSDRNMTYgMTFoNE04IDE1bC0yIDFNMTYgMTVsMiAxTTkgMTlsLTEgMk0xNSAxOWwxIDJcIi8+Jyxcblx0YmFjazogJzxwYXRoIGQ9XCJNMTUgNmwtNiA2IDYgNlwiLz4nLFxuXHRuZXh0OiAnPHBhdGggZD1cIk05IDZsNiA2LTYgNlwiLz4nLFxuXHRjbG9zZTogJzxwYXRoIGQ9XCJNNiA2bDEyIDEyTTE4IDZMNiAxOFwiLz4nLFxuXHRjaGVjazogJzxwYXRoIGQ9XCJNNSAxMi41bDQuNSA0LjVMMTkgNy41XCIvPicsXG5cdHNjYW46ICc8cGF0aCBkPVwiTTQgOFY1YTEgMSAwIDAgMSAxLTFoM00xNiA0aDNhMSAxIDAgMCAxIDEgMXYzTTIwIDE2djNhMSAxIDAgMCAxLTEgMWgtM004IDIwSDVhMSAxIDAgMCAxLTEtMXYtM1wiLz48cGF0aCBkPVwiTTQgMTJoMTZcIi8+Jyxcblx0Y29weTogJzxyZWN0IHg9XCI5XCIgeT1cIjlcIiB3aWR0aD1cIjEwXCIgaGVpZ2h0PVwiMTFcIiByeD1cIjJcIi8+PHBhdGggZD1cIk01IDE1VjZhMiAyIDAgMCAxIDItMmg4XCIvPicsXG5cdHRyYXNoOiAnPHBhdGggZD1cIk00IDdoMTZNOSA3VjRoNnYzTTYgN2wxIDEzaDEwbDEtMTNcIi8+Jyxcblx0Z2l0aHViOiAnPHBhdGggZmlsbD1cImN1cnJlbnRDb2xvclwiIHN0cm9rZT1cIm5vbmVcIiBkPVwiTTEyIC41QzUuNjUuNS41IDUuNjUuNSAxMmMwIDUuMDggMy4yOSA5LjM5IDcuODYgMTAuOTEuNTguMTEuNzktLjI1Ljc5LS41NiAwLS4yOC0uMDEtMS4wMi0uMDItMi0zLjIuNy0zLjg4LTEuNTQtMy44OC0xLjU0LS41Mi0xLjMzLTEuMjgtMS42OC0xLjI4LTEuNjgtMS4wNS0uNzIuMDgtLjcxLjA4LS43MSAxLjE2LjA4IDEuNzcgMS4xOSAxLjc3IDEuMTkgMS4wMyAxLjc3IDIuNyAxLjI2IDMuMzYuOTYuMS0uNzUuNC0xLjI2LjczLTEuNTUtMi41NS0uMjktNS4yMy0xLjI4LTUuMjMtNS42OSAwLTEuMjYuNDUtMi4yOSAxLjE5LTMuMDktLjEyLS4yOS0uNTItMS40Ni4xMS0zLjA1IDAgMCAuOTctLjMxIDMuMTggMS4xOC45Mi0uMjYgMS45MS0uMzggMi45LS4zOS45OC4wMSAxLjk3LjEzIDIuOS4zOSAyLjItMS40OSAzLjE3LTEuMTggMy4xNy0xLjE4LjYzIDEuNTkuMjMgMi43Ni4xMSAzLjA1Ljc0LjggMS4xOSAxLjgzIDEuMTkgMy4wOSAwIDQuNDItMi42OSA1LjM5LTUuMjUgNS42OC40MS4zNS43OCAxLjA1Ljc4IDIuMTIgMCAxLjUzLS4wMSAyLjc2LS4wMSAzLjE0IDAgLjMxLjIxLjY4LjguNTZBMTEuNSAxMS41IDAgMDAyMy41IDEyQzIzLjUgNS42NSAxOC4zNS41IDEyIC41elwiLz4nLFxuXHRoZWFydDogJzxwYXRoIGQ9XCJNMTIgMjAuNXMtNy00LjMtOC43LTguNkMyIDguMiA0LjIgNC44IDcuNSA0LjhjMiAwIDMuNiAxLjEgNC41IDIuNy45LTEuNiAyLjUtMi43IDQuNS0yLjcgMy4zIDAgNS41IDMuNCA0LjIgNy4xLTEuNyA0LjMtOC43IDguNi04LjcgOC42elwiLz4nLFxufVxuXG4vKipcbiAqIEBwYXJhbSB7RG9jdW1lbnR9IGRvY3VtZW50XG4gKiBAcGFyYW0ge2tleW9mIHR5cGVvZiBQQVRIU30gbmFtZVxuICogQHJldHVybnMge1NWR1NWR0VsZW1lbnR9XG4gKi9cbmZ1bmN0aW9uIGNyZWF0ZUljb24oZG9jdW1lbnQsIG5hbWUpIHtcblx0Y29uc3Qgc3ZnID0gZG9jdW1lbnQuY3JlYXRlRWxlbWVudE5TKFNWR19OUywgXCJzdmdcIilcblx0c3ZnLnNldEF0dHJpYnV0ZShcInZpZXdCb3hcIiwgXCIwIDAgMjQgMjRcIilcblx0c3ZnLnNldEF0dHJpYnV0ZShcImZpbGxcIiwgXCJub25lXCIpXG5cdHN2Zy5zZXRBdHRyaWJ1dGUoXCJzdHJva2VcIiwgXCJjdXJyZW50Q29sb3JcIilcblx0c3ZnLnNldEF0dHJpYnV0ZShcInN0cm9rZS13aWR0aFwiLCBcIjEuOFwiKVxuXHRzdmcuc2V0QXR0cmlidXRlKFwic3Ryb2tlLWxpbmVjYXBcIiwgXCJyb3VuZFwiKVxuXHRzdmcuc2V0QXR0cmlidXRlKFwic3Ryb2tlLWxpbmVqb2luXCIsIFwicm91bmRcIilcblx0c3ZnLnNldEF0dHJpYnV0ZShcImFyaWEtaGlkZGVuXCIsIFwidHJ1ZVwiKVxuXHRzdmcuc2V0QXR0cmlidXRlKFwiZm9jdXNhYmxlXCIsIFwiZmFsc2VcIilcblx0c3ZnLnNldEF0dHJpYnV0ZShcImNsYXNzXCIsIFwiaWRtdS1pY29uXCIpXG5cdHN2Zy5pbm5lckhUTUwgPSBQQVRIU1tuYW1lXSB8fCBQQVRIUy5zcGFya2xlc1xuXHRyZXR1cm4gc3ZnXG59XG4iLCIvKiogQG1vZHVsZSB1bnNlbmQtYnV0dG9uIFRoZSBcIlVuc2VuZCBhbGwgRE1zXCIgYnV0dG9uLiBJdCBvbmx5IGVtaXRzIGludGVudHMsIHRoZSBmZWF0dXJlIGRlY2lkZXMgd2hhdCB0byBkbyAqL1xuXG5pbXBvcnQgeyBPYnNlcnZhYmxlIH0gZnJvbSBcIi4uLy4uLy4uLy4uL2V2ZW50L29ic2VydmFibGUuanNcIlxuaW1wb3J0IHsgQlVUVE9OX1NUWUxFLCBhcHBseUJ1dHRvblN0eWxlLCBzZXRCdXR0b25WYXJpYW50IH0gZnJvbSBcIi4vc3R5bGUuanNcIlxuaW1wb3J0IHsgY3JlYXRlSWNvbiB9IGZyb20gXCIuL2ljb25zLmpzXCJcbmltcG9ydCB7IHQgfSBmcm9tIFwiLi4vLi4vLi4vLi4vaTE4bi9pMThuLmpzXCJcblxuZXhwb3J0IHsgVW5zZW5kQnV0dG9uIH1cblxuLyoqXG4gKiBFbWl0cyBcInRvZ2dsZVwiIHdoZW4gY2xpY2tlZFxuICpcbiAqIEBwYXJhbSB7RG9jdW1lbnR9IGRvY3VtZW50XG4gKi9cbmZ1bmN0aW9uIFVuc2VuZEJ1dHRvbihkb2N1bWVudCkge1xuXHRPYnNlcnZhYmxlLmNhbGwodGhpcylcblx0dGhpcy5yb290ID0gZG9jdW1lbnQuY3JlYXRlRWxlbWVudChcImJ1dHRvblwiKVxuXHR0aGlzLnJvb3QuaWQgPSBcImlkbXUtYWN0aW9uLWJ1dHRvblwiXG5cdHRoaXMuaWNvbiA9IGNyZWF0ZUljb24oZG9jdW1lbnQsIFwicGxheVwiKVxuXHR0aGlzLmxhYmVsID0gZG9jdW1lbnQuY3JlYXRlRWxlbWVudChcInNwYW5cIilcblx0dGhpcy5sYWJlbC5jbGFzc05hbWUgPSBcImlkbXUtYnRuLWxhYmVsXCJcblx0dGhpcy5sYWJlbC50ZXh0Q29udGVudCA9IHQoXCJ1aS51bnNlbmRBbGxcIilcblx0dGhpcy5yb290LmFwcGVuZCh0aGlzLmljb24sIHRoaXMubGFiZWwpXG5cdGFwcGx5QnV0dG9uU3R5bGUodGhpcy5yb290LCBCVVRUT05fU1RZTEUuUFJJTUFSWSlcblx0dGhpcy5yb290LnNldEF0dHJpYnV0ZShcImFyaWEtcHJlc3NlZFwiLCBcImZhbHNlXCIpXG5cdHRoaXMucm9vdC5hZGRFdmVudExpc3RlbmVyKFwiY2xpY2tcIiwgKCkgPT4gdGhpcy5lbWl0KFwidG9nZ2xlXCIpKVxufVxuVW5zZW5kQnV0dG9uLnByb3RvdHlwZSA9IE9iamVjdC5jcmVhdGUoT2JzZXJ2YWJsZS5wcm90b3R5cGUpXG5VbnNlbmRCdXR0b24ucHJvdG90eXBlLmNvbnN0cnVjdG9yID0gVW5zZW5kQnV0dG9uXG5cbi8qKlxuICogQHBhcmFtIHtib29sZWFufSBydW5uaW5nXG4gKi9cblVuc2VuZEJ1dHRvbi5wcm90b3R5cGUuc2V0UnVubmluZyA9IGZ1bmN0aW9uKHJ1bm5pbmcpIHtcblx0Y29uc3QgZG9jdW1lbnQgPSB0aGlzLnJvb3Qub3duZXJEb2N1bWVudFxuXHR0aGlzLmxhYmVsLnRleHRDb250ZW50ID0gcnVubmluZyA/IHQoXCJ1aS5zdG9wUHJvY2Vzc2luZ1wiKSA6IHQoXCJ1aS51bnNlbmRBbGxcIilcblx0Y29uc3QgbmV4dEljb24gPSBjcmVhdGVJY29uKGRvY3VtZW50LCBydW5uaW5nID8gXCJzdG9wXCIgOiBcInBsYXlcIilcblx0dGhpcy5pY29uLnJlcGxhY2VXaXRoKG5leHRJY29uKVxuXHR0aGlzLmljb24gPSBuZXh0SWNvblxuXHRzZXRCdXR0b25WYXJpYW50KHRoaXMucm9vdCwgcnVubmluZyA/IEJVVFRPTl9TVFlMRS5EQU5HRVIgOiBCVVRUT05fU1RZTEUuUFJJTUFSWSlcblx0dGhpcy5yb290LnNldEF0dHJpYnV0ZShcImFyaWEtcHJlc3NlZFwiLCBydW5uaW5nID8gXCJ0cnVlXCIgOiBcImZhbHNlXCIpXG59XG4iLCIvKiogQG1vZHVsZSB1aS1zdHlsZXMgT25lIGluamVjdGVkIHN0eWxlc2hlZXQgZm9yIGV2ZXJ5IElETVUgVUkgZWxlbWVudCAobWVudSwgcGFuZWxzLCB0b3VyKSAqL1xuXG5leHBvcnQgeyBlbnN1cmVTdHlsZXMsIFNUWUxFX0lEIH1cblxuY29uc3QgU1RZTEVfSUQgPSBcImlkbXUtc3R5bGVzXCJcblxuY29uc3QgQ1NTID0gYFxuI2lkbXUtcm9vdCwgI2lkbXUtcm9vdCAqLCAjaWRtdS10b3VyLCAjaWRtdS10b3VyICogeyBib3gtc2l6aW5nOiBib3JkZXItYm94OyB9XG4uaWRtdS11aSB7XG5cdGZvbnQtZmFtaWx5OiAtYXBwbGUtc3lzdGVtLCBCbGlua01hY1N5c3RlbUZvbnQsIFwiU2Vnb2UgVUlcIiwgUm9ib3RvLCBIZWx2ZXRpY2EsIEFyaWFsLCBzYW5zLXNlcmlmO1xuXHRmb250LXNpemU6IDE0cHg7XG5cdGxpbmUtaGVpZ2h0OiAxLjM1O1xuXHRjb2xvcjogdmFyKC0taWRtdS1wYW5lbC10ZXh0KTtcblx0LXdlYmtpdC1mb250LXNtb290aGluZzogYW50aWFsaWFzZWQ7XG5cdGNvbG9yLXNjaGVtZTogdmFyKC0taWRtdS1zY2hlbWUpO1xufVxuLmlkbXUtaWNvbiB7IHdpZHRoOiAxNnB4OyBoZWlnaHQ6IDE2cHg7IGZsZXg6IDAgMCBhdXRvOyBkaXNwbGF5OiBibG9jazsgfVxuI2lkbXUtcm9vdCBidXR0b246Zm9jdXMtdmlzaWJsZSwgI2lkbXUtdG91ciBidXR0b246Zm9jdXMtdmlzaWJsZSB7XG5cdG91dGxpbmU6IDJweCBzb2xpZCB2YXIoLS1pZG11LWZvY3VzLXJpbmcpO1xuXHRvdXRsaW5lLW9mZnNldDogMnB4O1xufVxuXG4vKiBNZW51ICovXG4jaWRtdS1tZW51IHtcblx0cG9zaXRpb246IGZpeGVkO1xuXHR0b3A6IDE2cHg7XG5cdHJpZ2h0OiAxNnB4O1xuXHR6LWluZGV4OiA5OTk7XG5cdGRpc3BsYXk6IGZsZXg7XG5cdGZsZXgtZGlyZWN0aW9uOiBjb2x1bW47XG5cdGdhcDogMTBweDtcblx0d2lkdGg6IG1pbigzNjBweCwgY2FsYygxMDB2dyAtIDMycHgpKTtcblx0cGFkZGluZzogMTRweDtcblx0Ym9yZGVyOiAxcHggc29saWQgdmFyKC0taWRtdS1wYW5lbC1ib3JkZXIpO1xuXHRib3JkZXItcmFkaXVzOiAxOHB4O1xuXHRiYWNrZ3JvdW5kOiB2YXIoLS1pZG11LXBhbmVsLWJnKTtcblx0Ym94LXNoYWRvdzogdmFyKC0taWRtdS1zaGFkb3cpO1xuXHRiYWNrZHJvcC1maWx0ZXI6IGJsdXIoMTZweCkgc2F0dXJhdGUoMS4yNSk7XG5cdC13ZWJraXQtYmFja2Ryb3AtZmlsdGVyOiBibHVyKDE2cHgpIHNhdHVyYXRlKDEuMjUpO1xufVxuLmlkbXUtaGVhZGVyIHsgZGlzcGxheTogZmxleDsgYWxpZ24taXRlbXM6IGNlbnRlcjsgZ2FwOiAxMHB4OyBtaW4td2lkdGg6IDA7IH1cbi5pZG11LWxvZ28ge1xuXHRkaXNwbGF5OiBncmlkO1xuXHRwbGFjZS1pdGVtczogY2VudGVyO1xuXHR3aWR0aDogMzRweDtcblx0aGVpZ2h0OiAzNHB4O1xuXHRmbGV4OiAwIDAgYXV0bztcblx0Ym9yZGVyLXJhZGl1czogMTFweDtcblx0Y29sb3I6ICNmZmY7XG5cdGJhY2tncm91bmQ6IGxpbmVhci1ncmFkaWVudCgxMzVkZWcsIHZhcigtLWlkbXUtYWNjZW50KSwgdmFyKC0taWRtdS1hY2NlbnQtc3Ryb25nKSk7XG5cdGJveC1zaGFkb3c6IDAgNnB4IDE2cHggdmFyKC0taWRtdS1hY2NlbnQtc29mdCk7XG59XG4uaWRtdS1sb2dvIC5pZG11LWljb24geyB3aWR0aDogMTlweDsgaGVpZ2h0OiAxOXB4OyB9XG4uaWRtdS1icmFuZCB7IG1pbi13aWR0aDogMDsgZGlzcGxheTogZmxleDsgZmxleC1kaXJlY3Rpb246IGNvbHVtbjsgZ2FwOiAxcHg7IH1cbi5pZG11LWJyYW5kLXRpdGxlIHsgZm9udC1zaXplOiAxNHB4OyBmb250LXdlaWdodDogNzAwOyBsZXR0ZXItc3BhY2luZzogMC4wMmVtOyB9XG4uaWRtdS1icmFuZC1zdWJ0aXRsZSB7IGZvbnQtc2l6ZTogMTJweDsgY29sb3I6IHZhcigtLWlkbXUtbXV0ZWQtdGV4dCk7IHdoaXRlLXNwYWNlOiBub3dyYXA7IG92ZXJmbG93OiBoaWRkZW47IHRleHQtb3ZlcmZsb3c6IGVsbGlwc2lzOyB9XG4uaWRtdS1hY3Rpb24tcm93IHsgZGlzcGxheTogZmxleDsgfVxuLmlkbXUtYWN0aW9uLXJvdyAuaWRtdS1idG4geyB3aWR0aDogMTAwJTsgcGFkZGluZzogMTFweCAxNHB4OyBmb250LXNpemU6IDE0cHg7IH1cblxuLyogU3RhdHVzIGFuZCBwcm9ncmVzcyAqL1xuLmlkbXUtaW5mbyB7XG5cdGRpc3BsYXk6IGZsZXg7XG5cdGFsaWduLWl0ZW1zOiBjZW50ZXI7XG5cdGp1c3RpZnktY29udGVudDogc3BhY2UtYmV0d2Vlbjtcblx0Z2FwOiAxMHB4O1xuXHRmbGV4LXdyYXA6IHdyYXA7XG5cdHBhZGRpbmc6IDlweCAxMXB4O1xuXHRib3JkZXI6IDFweCBzb2xpZCB2YXIoLS1pZG11LXBhbmVsLWJvcmRlcik7XG5cdGJvcmRlci1yYWRpdXM6IDEycHg7XG5cdGJhY2tncm91bmQ6IHZhcigtLWlkbXUtY2hpcC1iZyk7XG59XG4uaWRtdS1zdGF0dXMgeyBkaXNwbGF5OiBmbGV4OyBhbGlnbi1pdGVtczogY2VudGVyOyBnYXA6IDdweDsgbWluLXdpZHRoOiAwOyBmbGV4OiAxIDEgMTQwcHg7IGZvbnQtc2l6ZTogMTIuNXB4OyBsaW5lLWhlaWdodDogMS4zNTsgfVxuLmlkbXUtc3RhdHVzLXRleHQgeyBtaW4td2lkdGg6IDA7IG92ZXJmbG93LXdyYXA6IGFueXdoZXJlOyB9XG4uaWRtdS1zdGF0ZS1kb3Qge1xuXHR3aWR0aDogOHB4O1xuXHRoZWlnaHQ6IDhweDtcblx0ZmxleDogMCAwIGF1dG87XG5cdGJvcmRlci1yYWRpdXM6IDk5OXB4O1xuXHRiYWNrZ3JvdW5kOiB2YXIoLS1pZG11LW11dGVkLXRleHQpO1xuXHRib3gtc2hhZG93OiAwIDAgMCAzcHggdHJhbnNwYXJlbnQ7XG5cdHRyYW5zaXRpb246IGJhY2tncm91bmQgMTYwbXMgZWFzZSwgYm94LXNoYWRvdyAxNjBtcyBlYXNlO1xufVxuI2lkbXUtcm9vdFtkYXRhLWlkbXUtc3RhdGU9XCJsb2FkaW5nXCJdIC5pZG11LXN0YXRlLWRvdCxcbiNpZG11LXJvb3RbZGF0YS1pZG11LXN0YXRlPVwidW5zZW5kaW5nXCJdIC5pZG11LXN0YXRlLWRvdCB7XG5cdGJhY2tncm91bmQ6IHZhcigtLWlkbXUtYWNjZW50KTtcblx0Ym94LXNoYWRvdzogMCAwIDAgM3B4IHZhcigtLWlkbXUtYWNjZW50LXNvZnQpO1xuXHRhbmltYXRpb246IGlkbXUtcHVsc2UgMS42cyBlYXNlLWluLW91dCBpbmZpbml0ZTtcbn1cbiNpZG11LXJvb3RbZGF0YS1pZG11LXN0YXRlPVwiYmFja29mZlwiXSAuaWRtdS1zdGF0ZS1kb3QgeyBiYWNrZ3JvdW5kOiB2YXIoLS1pZG11LXdhcm5pbmcpOyBib3gtc2hhZG93OiAwIDAgMCAzcHggdmFyKC0taWRtdS1hY2NlbnQtc29mdCk7IH1cbiNpZG11LXJvb3RbZGF0YS1pZG11LXN0YXRlPVwiZG9uZVwiXSAuaWRtdS1zdGF0ZS1kb3QgeyBiYWNrZ3JvdW5kOiB2YXIoLS1pZG11LXN1Y2Nlc3MpOyB9XG4jaWRtdS1yb290W2RhdGEtaWRtdS1zdGF0ZT1cImFib3J0ZWRcIl0gLmlkbXUtc3RhdGUtZG90IHsgYmFja2dyb3VuZDogdmFyKC0taWRtdS13YXJuaW5nKTsgfVxuI2lkbXUtcm9vdFtkYXRhLWlkbXUtc3RhdGU9XCJlcnJvclwiXSAuaWRtdS1zdGF0ZS1kb3QgeyBiYWNrZ3JvdW5kOiB2YXIoLS1pZG11LWRhbmdlcik7IH1cbiNpZG11LXByb2dyZXNzIHsgZmxleDogMCAwIGF1dG87IGZvbnQtc2l6ZTogMTJweDsgZm9udC12YXJpYW50LW51bWVyaWM6IHRhYnVsYXItbnVtczsgZm9udC13ZWlnaHQ6IDYwMDsgY29sb3I6IHZhcigtLWlkbXUtbXV0ZWQtdGV4dCk7IHdoaXRlLXNwYWNlOiBub3dyYXA7IH1cbkBrZXlmcmFtZXMgaWRtdS1wdWxzZSB7IDUwJSB7IG9wYWNpdHk6IDAuNDU7IH0gfVxuXG4vKiBCdXR0b25zICovXG4uaWRtdS1idG4ge1xuXHRhcHBlYXJhbmNlOiBub25lO1xuXHRkaXNwbGF5OiBpbmxpbmUtZmxleDtcblx0YWxpZ24taXRlbXM6IGNlbnRlcjtcblx0anVzdGlmeS1jb250ZW50OiBjZW50ZXI7XG5cdGdhcDogN3B4O1xuXHRwYWRkaW5nOiA5cHggMTJweDtcblx0Ym9yZGVyOiAxcHggc29saWQgdHJhbnNwYXJlbnQ7XG5cdGJvcmRlci1yYWRpdXM6IDEwcHg7XG5cdGZvbnQ6IGluaGVyaXQ7XG5cdGZvbnQtc2l6ZTogMTMuNXB4O1xuXHRmb250LXdlaWdodDogNjAwO1xuXHRsaW5lLWhlaWdodDogMS4yO1xuXHRjdXJzb3I6IHBvaW50ZXI7XG5cdHVzZXItc2VsZWN0OiBub25lO1xuXHR3aGl0ZS1zcGFjZTogbm93cmFwO1xuXHR0cmFuc2l0aW9uOiBiYWNrZ3JvdW5kIDE1MG1zIGVhc2UsIGZpbHRlciAxNTBtcyBlYXNlLCB0cmFuc2Zvcm0gMTIwbXMgZWFzZSwgYm94LXNoYWRvdyAxNTBtcyBlYXNlO1xufVxuLmlkbXUtYnRuOmhvdmVyIHsgZmlsdGVyOiBicmlnaHRuZXNzKDEuMDcpOyB9XG4uaWRtdS1idG46YWN0aXZlIHsgdHJhbnNmb3JtOiB0cmFuc2xhdGVZKDFweCkgc2NhbGUoMC45OSk7IH1cbi5pZG11LWJ0bi0tcHJpbWFyeSB7XG5cdGJhY2tncm91bmQ6IGxpbmVhci1ncmFkaWVudCgxMzVkZWcsIHZhcigtLWlkbXUtYWNjZW50KSwgdmFyKC0taWRtdS1hY2NlbnQtc3Ryb25nKSk7XG5cdGNvbG9yOiB2YXIoLS1pZG11LWJ1dHRvbi10ZXh0KTtcblx0Ym94LXNoYWRvdzogMCA1cHggMTRweCB2YXIoLS1pZG11LWFjY2VudC1zb2Z0KTtcbn1cbi5pZG11LWJ0bi0tc2Vjb25kYXJ5IHtcblx0YmFja2dyb3VuZDogdmFyKC0taWRtdS1idXR0b24tc2Vjb25kYXJ5LWJnKTtcblx0Y29sb3I6IHZhcigtLWlkbXUtYnV0dG9uLXNlY29uZGFyeS10ZXh0KTtcblx0Ym9yZGVyLWNvbG9yOiB2YXIoLS1pZG11LXBhbmVsLWJvcmRlcik7XG59XG4uaWRtdS1idG4tLXNlY29uZGFyeTpob3ZlciB7IGJhY2tncm91bmQ6IHZhcigtLWlkbXUtY2hpcC1iZyk7IGZpbHRlcjogbm9uZTsgfVxuLmlkbXUtYnRuLS1kYW5nZXIge1xuXHRiYWNrZ3JvdW5kOiB2YXIoLS1pZG11LWRhbmdlci1iZyk7XG5cdGNvbG9yOiB2YXIoLS1pZG11LWJ1dHRvbi10ZXh0KTtcblx0Ym94LXNoYWRvdzogMCA1cHggMTRweCByZ2JhKDIzNywgNzMsIDg2LCAwLjI4KTtcbn1cbi5pZG11LXVwZGF0ZS1ub3RpY2UgeyBkaXNwbGF5OiBmbGV4OyBhbGlnbi1pdGVtczogY2VudGVyOyBnYXA6IDhweDsgcGFkZGluZzogOHB4IDEwcHg7IGJvcmRlcjogMXB4IHNvbGlkIHZhcigtLWlkbXUtcGFuZWwtYm9yZGVyKTsgYm9yZGVyLXJhZGl1czogMTJweDsgYmFja2dyb3VuZDogdmFyKC0taWRtdS1hY2NlbnQtc29mdCk7IGZvbnQtc2l6ZTogMTJweDsgfVxuLmlkbXUtdXBkYXRlLW5vdGljZS10ZXh0IHsgZmxleDogMSAxIGF1dG87IG1pbi13aWR0aDogMDsgZm9udC13ZWlnaHQ6IDYwMDsgb3ZlcmZsb3ctd3JhcDogYW55d2hlcmU7IH1cbi5pZG11LXVwZGF0ZS1ub3RpY2UgLmlkbXUtYnRuIHsgZmxleDogMCAwIGF1dG87IHBhZGRpbmc6IDVweCA4cHg7IGZvbnQtc2l6ZTogMTEuNXB4OyB9XG4uaWRtdS10b29sYmFyIHsgZGlzcGxheTogZmxleDsgZ2FwOiA2cHg7IH1cbi5pZG11LXRvb2xiYXIgLmlkbXUtYnRuIHsgZmxleDogMSAxIDA7IG1pbi13aWR0aDogMDsgcGFkZGluZzogN3B4IDZweDsgZm9udC1zaXplOiAxMS41cHg7IGdhcDogNHB4OyB9XG4uaWRtdS10b29sYmFyIC5pZG11LWJ0biAuaWRtdS1pY29uIHsgd2lkdGg6IDE0cHg7IGhlaWdodDogMTRweDsgfVxuLmlkbXUtdG9vbGJhciAuaWRtdS1idG4gc3BhbiB7IHdoaXRlLXNwYWNlOiBub3dyYXA7IH1cbi5pZG11LWxpbmtzIHsgZGlzcGxheTogZmxleDsgYWxpZ24taXRlbXM6IGNlbnRlcjsganVzdGlmeS1jb250ZW50OiBjZW50ZXI7IGdhcDogMTZweDsgcGFkZGluZy10b3A6IDhweDsgYm9yZGVyLXRvcDogMXB4IHNvbGlkIHZhcigtLWlkbXUtcGFuZWwtYm9yZGVyKTsgfVxuLmlkbXUtbGluayB7IGRpc3BsYXk6IGlubGluZS1mbGV4OyBhbGlnbi1pdGVtczogY2VudGVyOyBnYXA6IDVweDsgZm9udC1zaXplOiAxMS41cHg7IGZvbnQtd2VpZ2h0OiA2MDA7IGNvbG9yOiB2YXIoLS1pZG11LW11dGVkLXRleHQpOyB0ZXh0LWRlY29yYXRpb246IG5vbmU7IH1cbi5pZG11LWxpbms6aG92ZXIgeyBjb2xvcjogdmFyKC0taWRtdS1wYW5lbC10ZXh0KTsgdGV4dC1kZWNvcmF0aW9uOiB1bmRlcmxpbmU7IHRleHQtdW5kZXJsaW5lLW9mZnNldDogMnB4OyB9XG4uaWRtdS1saW5rIC5pZG11LWljb24geyB3aWR0aDogMTRweDsgaGVpZ2h0OiAxNHB4OyB9XG5cbi8qIEZsb2F0aW5nIHBhbmVscyAoV2hhdCdzIG5ldywgRGVidWcpICovXG4uaWRtdS1mbG9hdGluZy1wYW5lbCB7XG5cdHBvc2l0aW9uOiBmaXhlZDtcblx0dG9wOiAxOTZweDtcblx0cmlnaHQ6IDE2cHg7XG5cdHotaW5kZXg6IDk5OTtcblx0Ym9yZGVyOiAxcHggc29saWQgdmFyKC0taWRtdS1wYW5lbC1ib3JkZXIpO1xuXHRib3JkZXItcmFkaXVzOiAxNnB4O1xuXHRiYWNrZ3JvdW5kOiB2YXIoLS1pZG11LXBhbmVsLWJnKTtcblx0Ym94LXNoYWRvdzogdmFyKC0taWRtdS1zaGFkb3cpO1xuXHRiYWNrZHJvcC1maWx0ZXI6IGJsdXIoMTZweCkgc2F0dXJhdGUoMS4yKTtcblx0LXdlYmtpdC1iYWNrZHJvcC1maWx0ZXI6IGJsdXIoMTZweCkgc2F0dXJhdGUoMS4yKTtcbn1cbiNpZG11LWNoYW5nZWxvZyB7IHdpZHRoOiBtaW4oMzYwcHgsIGNhbGMoMTAwdncgLSAzMnB4KSk7IG1heC1oZWlnaHQ6IDYwdmg7IG92ZXJmbG93LXk6IGF1dG87IHBhZGRpbmc6IDE2cHg7IGZvbnQtc2l6ZTogMTMuNXB4OyBsaW5lLWhlaWdodDogMS40NTsgfVxuLmlkbXUtcGFuZWwtaGVhZGVyIHsgZGlzcGxheTogZmxleDsgYWxpZ24taXRlbXM6IGNlbnRlcjsganVzdGlmeS1jb250ZW50OiBzcGFjZS1iZXR3ZWVuOyBnYXA6IDhweDsgbWFyZ2luLWJvdHRvbTogMTBweDsgZmxleC13cmFwOiB3cmFwOyB9XG4uaWRtdS1wYW5lbC10aXRsZSB7IGZvbnQtc2l6ZTogMTRweDsgZm9udC13ZWlnaHQ6IDcwMDsgbWFyZ2luOiAwOyB9XG4uaWRtdS1wYW5lbC1oZWFkZXIgLmlkbXUtYnRuIHsgcGFkZGluZzogNnB4IDlweDsgZm9udC1zaXplOiAxMnB4OyBib3JkZXItcmFkaXVzOiA4cHg7IH1cbi5pZG11LWNoYW5nZWxvZy1zZWN0aW9uIHsgcGFkZGluZy10b3A6IDEwcHg7IG1hcmdpbi10b3A6IDEwcHg7IGJvcmRlci10b3A6IDFweCBzb2xpZCB2YXIoLS1pZG11LXBhbmVsLWJvcmRlcik7IH1cbi5pZG11LWNoYW5nZWxvZy1zZWN0aW9uOmZpcnN0LW9mLXR5cGUgeyBib3JkZXItdG9wOiAwOyBtYXJnaW4tdG9wOiAwOyBwYWRkaW5nLXRvcDogMDsgfVxuLmlkbXUtY2hhbmdlbG9nLWhlYWRpbmcgeyBmb250LXdlaWdodDogNzAwOyBmb250LXNpemU6IDEzcHg7IH1cbi5pZG11LWNoYW5nZWxvZy1saXN0IHsgbWFyZ2luOiA2cHggMCAwOyBwYWRkaW5nLWxlZnQ6IDE4cHg7IGNvbG9yOiB2YXIoLS1pZG11LW11dGVkLXRleHQpOyB9XG4uaWRtdS1jaGFuZ2Vsb2ctbGlzdCBsaSB7IG1hcmdpbi1ib3R0b206IDRweDsgfVxuLmlkbXUtZW1wdHkgeyBjb2xvcjogdmFyKC0taWRtdS1tdXRlZC10ZXh0KTsgfVxuXG4jaWRtdS1kZWJ1Zy1wYW5lbCB7IHdpZHRoOiBtaW4oNTYwcHgsIGNhbGMoMTAwdncgLSAzMnB4KSk7IG1heC1oZWlnaHQ6IDUwdmg7IGRpc3BsYXk6IGZsZXg7IGZsZXgtZGlyZWN0aW9uOiBjb2x1bW47IHBhZGRpbmc6IDEycHg7IGZvbnQtc2l6ZTogMTJweDsgfVxuI2lkbXUtZGVidWctbG9nIHtcblx0b3ZlcmZsb3c6IGF1dG87XG5cdG1heC1oZWlnaHQ6IDQwdmg7XG5cdHBhZGRpbmc6IDhweDtcblx0Ym9yZGVyLXJhZGl1czogMTBweDtcblx0YmFja2dyb3VuZDogdmFyKC0taWRtdS1sb2ctYmcpO1xuXHRmb250LWZhbWlseTogdWktbW9ub3NwYWNlLCBTRk1vbm8tUmVndWxhciwgTWVubG8sIENvbnNvbGFzLCBtb25vc3BhY2U7XG5cdGZvbnQtc2l6ZTogMTFweDtcblx0bGluZS1oZWlnaHQ6IDEuNDU7XG5cdGNvbG9yOiB2YXIoLS1pZG11LXBhbmVsLXRleHQpO1xufVxuLmlkbXUtZGVidWctbGluZSB7IHBhZGRpbmc6IDJweCAwOyBib3JkZXItYm90dG9tOiAxcHggc29saWQgdmFyKC0taWRtdS1wYW5lbC1ib3JkZXIpOyB3aGl0ZS1zcGFjZTogcHJlLXdyYXA7IHdvcmQtYnJlYWs6IGJyZWFrLXdvcmQ7IH1cbi5pZG11LWRlYnVnLWxpbmU6bGFzdC1jaGlsZCB7IGJvcmRlci1ib3R0b206IDA7IH1cbi5pZG11LWRlYnVnLWxpbmUtLWVycm9yIHsgY29sb3I6IHZhcigtLWlkbXUtZGFuZ2VyKTsgfVxuLmlkbXUtZGVidWctbGluZS0td2FybiB7IGNvbG9yOiB2YXIoLS1pZG11LXdhcm5pbmcpOyB9XG5cbi8qIEJsb2NraW5nIG92ZXJsYXkgd2hpbGUgdW5zZW5kaW5nICovXG4jaWRtdS1vdmVybGF5IHtcblx0cG9zaXRpb246IGZpeGVkO1xuXHRpbnNldDogMDtcblx0ei1pbmRleDogOTk4O1xuXHR3aWR0aDogMTAwdnc7XG5cdGhlaWdodDogMTAwdmg7XG5cdHBvaW50ZXItZXZlbnRzOiBhdXRvO1xuXHRiYWNrZ3JvdW5kOiB2YXIoLS1pZG11LW92ZXJsYXktYmcpO1xuXHRiYWNrZHJvcC1maWx0ZXI6IGJsdXIoMXB4KTtcblx0b3V0bGluZTogbm9uZTtcbn1cblxuLyogSW50ZXJhY3RpdmUgdG91ciAqL1xuI2lkbXUtdG91ciB7IHBvc2l0aW9uOiBmaXhlZDsgaW5zZXQ6IDA7IHotaW5kZXg6IDEwMDAwOyBwb2ludGVyLWV2ZW50czogbm9uZTsgfVxuLmlkbXUtdG91ci1iYWNrZHJvcCB7IHBvc2l0aW9uOiBmaXhlZDsgaW5zZXQ6IDA7IHotaW5kZXg6IDA7IHBvaW50ZXItZXZlbnRzOiBhdXRvOyBiYWNrZ3JvdW5kOiB0cmFuc3BhcmVudDsgdHJhbnNpdGlvbjogYmFja2dyb3VuZCAxODBtcyBlYXNlOyB9XG4jaWRtdS10b3VyLmlkbXUtdG91ci0tY2VudGVyZWQgLmlkbXUtdG91ci1iYWNrZHJvcCB7IGJhY2tncm91bmQ6IHZhcigtLWlkbXUtdG91ci1iYWNrZHJvcCk7IGJhY2tkcm9wLWZpbHRlcjogYmx1cigycHgpOyB9XG4uaWRtdS10b3VyLXNwb3RsaWdodCB7XG5cdHBvc2l0aW9uOiBmaXhlZDtcblx0ei1pbmRleDogMTtcblx0ZGlzcGxheTogbm9uZTtcblx0cG9pbnRlci1ldmVudHM6IG5vbmU7XG5cdGJvcmRlcjogMnB4IHNvbGlkIHZhcigtLWlkbXUtYWNjZW50KTtcblx0Ym9yZGVyLXJhZGl1czogMTZweDtcblx0Ym94LXNoYWRvdzogMCAwIDAgOTk5OXB4IHZhcigtLWlkbXUtdG91ci1iYWNrZHJvcCksIDAgMCAwIDRweCB2YXIoLS1pZG11LWFjY2VudC1zb2Z0KTtcblx0dHJhbnNpdGlvbjogbGVmdCAxODBtcyBlYXNlLCB0b3AgMTgwbXMgZWFzZSwgd2lkdGggMTgwbXMgZWFzZSwgaGVpZ2h0IDE4MG1zIGVhc2U7XG59XG4uaWRtdS10b3VyLWNhcmQge1xuXHRwb3NpdGlvbjogZml4ZWQ7XG5cdHotaW5kZXg6IDI7XG5cdHdpZHRoOiBtaW4oNDAwcHgsIGNhbGMoMTAwdncgLSAzMnB4KSk7XG5cdG1heC1oZWlnaHQ6IGNhbGMoMTAwdmggLSAzMnB4KTtcblx0b3ZlcmZsb3c6IGF1dG87XG5cdHBhZGRpbmc6IDIwcHg7XG5cdHBvaW50ZXItZXZlbnRzOiBhdXRvO1xuXHRib3JkZXI6IDFweCBzb2xpZCB2YXIoLS1pZG11LXBhbmVsLWJvcmRlcik7XG5cdGJvcmRlci1yYWRpdXM6IDE4cHg7XG5cdGJhY2tncm91bmQ6IHZhcigtLWlkbXUtcGFuZWwtYmcpO1xuXHRib3gtc2hhZG93OiAwIDI0cHggNjRweCByZ2JhKDAsIDAsIDAsIDAuNDUpLCAwIDJweCAxMHB4IHJnYmEoMCwgMCwgMCwgMC4xNik7XG5cdGJhY2tkcm9wLWZpbHRlcjogYmx1cigxOHB4KSBzYXR1cmF0ZSgxLjI1KTtcblx0LXdlYmtpdC1iYWNrZHJvcC1maWx0ZXI6IGJsdXIoMThweCkgc2F0dXJhdGUoMS4yNSk7XG5cdHRyYW5zaXRpb246IGxlZnQgMTgwbXMgZWFzZSwgdG9wIDE4MG1zIGVhc2UsIHRyYW5zZm9ybSAxODBtcyBlYXNlO1xufVxuLmlkbXUtdG91ci10b3AgeyBkaXNwbGF5OiBmbGV4OyBhbGlnbi1pdGVtczogY2VudGVyOyBqdXN0aWZ5LWNvbnRlbnQ6IHNwYWNlLWJldHdlZW47IGdhcDogOHB4OyBtYXJnaW4tYm90dG9tOiAxNnB4OyB9XG4uaWRtdS10b3VyLXN0ZXAtbGFiZWwgeyBmb250LXNpemU6IDExcHg7IGZvbnQtd2VpZ2h0OiA3MDA7IGxldHRlci1zcGFjaW5nOiAwLjA4ZW07IHRleHQtdHJhbnNmb3JtOiB1cHBlcmNhc2U7IGNvbG9yOiB2YXIoLS1pZG11LW11dGVkLXRleHQpOyB9XG4uaWRtdS10b3VyLXNraXAge1xuXHRhcHBlYXJhbmNlOiBub25lO1xuXHRwYWRkaW5nOiAycHggMDtcblx0Ym9yZGVyOiAwO1xuXHRiYWNrZ3JvdW5kOiB0cmFuc3BhcmVudDtcblx0Y29sb3I6IHZhcigtLWlkbXUtbXV0ZWQtdGV4dCk7XG5cdGZvbnQ6IGluaGVyaXQ7XG5cdGZvbnQtc2l6ZTogMTJweDtcblx0Y3Vyc29yOiBwb2ludGVyO1xuXHR0ZXh0LWRlY29yYXRpb246IHVuZGVybGluZTtcblx0dGV4dC11bmRlcmxpbmUtb2Zmc2V0OiAycHg7XG59XG4uaWRtdS10b3VyLXNraXA6aG92ZXIgeyBjb2xvcjogdmFyKC0taWRtdS1wYW5lbC10ZXh0KTsgfVxuLmlkbXUtdG91ci1oZWFkIHsgZGlzcGxheTogZmxleDsgYWxpZ24taXRlbXM6IGZsZXgtc3RhcnQ7IGdhcDogMTJweDsgbWFyZ2luLWJvdHRvbTogMTBweDsgfVxuLmlkbXUtdG91ci1pY29uIHtcblx0ZGlzcGxheTogZ3JpZDtcblx0cGxhY2UtaXRlbXM6IGNlbnRlcjtcblx0d2lkdGg6IDM4cHg7XG5cdGhlaWdodDogMzhweDtcblx0ZmxleDogMCAwIGF1dG87XG5cdGJvcmRlci1yYWRpdXM6IDEycHg7XG5cdGNvbG9yOiB2YXIoLS1pZG11LWFjY2VudCk7XG5cdGJhY2tncm91bmQ6IHZhcigtLWlkbXUtYWNjZW50LXNvZnQpO1xufVxuLmlkbXUtdG91ci1pY29uIC5pZG11LWljb24geyB3aWR0aDogMjBweDsgaGVpZ2h0OiAyMHB4OyB9XG4uaWRtdS10b3VyLXRpdGxlIHsgbWFyZ2luOiAwOyBmb250LXNpemU6IDE5cHg7IGxpbmUtaGVpZ2h0OiAxLjI1OyBmb250LXdlaWdodDogNzAwOyBsZXR0ZXItc3BhY2luZzogLTAuMDFlbTsgfVxuLmlkbXUtdG91ci1ib2R5IHsgbWFyZ2luOiAwIDAgMTZweDsgZm9udC1zaXplOiAxNHB4OyBsaW5lLWhlaWdodDogMS41NTsgY29sb3I6IHZhcigtLWlkbXUtbXV0ZWQtdGV4dCk7IH1cbi5pZG11LXRvdXItZG90cyB7IGRpc3BsYXk6IGZsZXg7IGFsaWduLWl0ZW1zOiBjZW50ZXI7IGdhcDogNnB4OyBtYXJnaW4tYm90dG9tOiAxNnB4OyB9XG4uaWRtdS10b3VyLWRvdCB7XG5cdGFwcGVhcmFuY2U6IG5vbmU7XG5cdHdpZHRoOiA4cHg7XG5cdGhlaWdodDogOHB4O1xuXHRwYWRkaW5nOiAwO1xuXHRib3JkZXI6IDA7XG5cdGJvcmRlci1yYWRpdXM6IDk5OXB4O1xuXHRiYWNrZ3JvdW5kOiB2YXIoLS1pZG11LXBhbmVsLWJvcmRlcik7XG5cdGN1cnNvcjogcG9pbnRlcjtcblx0dHJhbnNpdGlvbjogd2lkdGggMTYwbXMgZWFzZSwgYmFja2dyb3VuZCAxNjBtcyBlYXNlO1xufVxuLmlkbXUtdG91ci1kb3Q6aG92ZXIgeyBiYWNrZ3JvdW5kOiB2YXIoLS1pZG11LW11dGVkLXRleHQpOyB9XG4uaWRtdS10b3VyLWRvdFthcmlhLWN1cnJlbnQ9XCJzdGVwXCJdIHsgd2lkdGg6IDIycHg7IGJhY2tncm91bmQ6IHZhcigtLWlkbXUtYWNjZW50KTsgfVxuLmlkbXUtdG91ci1mb290ZXIgeyBkaXNwbGF5OiBmbGV4OyBhbGlnbi1pdGVtczogY2VudGVyOyBqdXN0aWZ5LWNvbnRlbnQ6IHNwYWNlLWJldHdlZW47IGdhcDogMTBweDsgfVxuLmlkbXUtdG91ci1jb3VudGVyIHsgZm9udC1zaXplOiAxMnB4OyBjb2xvcjogdmFyKC0taWRtdS1tdXRlZC10ZXh0KTsgZm9udC12YXJpYW50LW51bWVyaWM6IHRhYnVsYXItbnVtczsgfVxuLmlkbXUtdG91ci1mb290ZXIgLmlkbXUtYnRuIHsgcGFkZGluZzogOXB4IDE0cHg7IH1cbi5pZG11LXRvdXItZm9vdGVyIC5pZG11LWJ0bltkaXNhYmxlZF0geyBvcGFjaXR5OiAwLjQ1OyBjdXJzb3I6IGRlZmF1bHQ7IGZpbHRlcjogbm9uZTsgdHJhbnNmb3JtOiBub25lOyB9XG5cbkBtZWRpYSAocHJlZmVycy1yZWR1Y2VkLW1vdGlvbjogcmVkdWNlKSB7XG5cdC5pZG11LXVpICosICNpZG11LXJvb3QgKiwgI2lkbXUtdG91ciAqIHsgYW5pbWF0aW9uOiBub25lICFpbXBvcnRhbnQ7IHRyYW5zaXRpb246IG5vbmUgIWltcG9ydGFudDsgfVxufVxuYFxuXG4vKipcbiAqIENyZWF0ZXMgdGhlIElETVUgc3R5bGVzaGVldCBvbmNlIHBlciBkb2N1bWVudFxuICpcbiAqIEBwYXJhbSB7RG9jdW1lbnR9IGRvY3VtZW50XG4gKi9cbmZ1bmN0aW9uIGVuc3VyZVN0eWxlcyhkb2N1bWVudCkge1xuXHRpZihkb2N1bWVudC5nZXRFbGVtZW50QnlJZChTVFlMRV9JRCkpIHJldHVyblxuXHRjb25zdCBzdHlsZSA9IGRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoXCJzdHlsZVwiKVxuXHRzdHlsZS5pZCA9IFNUWUxFX0lEXG5cdHN0eWxlLnRleHRDb250ZW50ID0gQ1NTXG5cdGNvbnN0IHBhcmVudCA9IGRvY3VtZW50LmhlYWQgfHwgZG9jdW1lbnQuZG9jdW1lbnRFbGVtZW50XG5cdHBhcmVudC5hcHBlbmQoc3R5bGUpXG59XG4iLCIvKiogQG1vZHVsZSBtZW51IElETVUncyBtYWluIG1lbnUgY29udGFpbmVyICovXG5cbmltcG9ydCB7IGVuc3VyZVN0eWxlcyB9IGZyb20gXCIuL3VpLXN0eWxlcy5qc1wiXG5cbmV4cG9ydCB7IGNyZWF0ZU1lbnVFbGVtZW50IH1cblxuLyoqXG4gKiBAcGFyYW0ge0RvY3VtZW50fSBkb2N1bWVudFxuICogQHJldHVybnMge0hUTUxEaXZFbGVtZW50fVxuICovXG5mdW5jdGlvbiBjcmVhdGVNZW51RWxlbWVudChkb2N1bWVudCkge1xuXHRlbnN1cmVTdHlsZXMoZG9jdW1lbnQpXG5cdGNvbnN0IG1lbnVFbGVtZW50ID0gZG9jdW1lbnQuY3JlYXRlRWxlbWVudChcImRpdlwiKVxuXHRtZW51RWxlbWVudC5pZCA9IFwiaWRtdS1tZW51XCJcblx0bWVudUVsZW1lbnQuY2xhc3NOYW1lID0gXCJpZG11LW1lbnVcIlxuXHRtZW51RWxlbWVudC5zZXRBdHRyaWJ1dGUoXCJyb2xlXCIsIFwicmVnaW9uXCIpXG5cdG1lbnVFbGVtZW50LnNldEF0dHJpYnV0ZShcImFyaWEtbGFiZWxcIiwgXCJpbnN0YWdyYW0tZG0tdW5zZW5kZXJcIilcblx0cmV0dXJuIG1lbnVFbGVtZW50XG59XG4iLCIvKiogQG1vZHVsZSBvdmVybGF5IElETVUncyBvdmVybGF5LCBibG9ja3MgdGhlIHBhZ2Ugd2hpbGUgdW5zZW5kaW5nICovXG5cbmV4cG9ydCB7IGNyZWF0ZU92ZXJsYXlFbGVtZW50IH1cblxuLyoqXG4gKiBAcGFyYW0ge0RvY3VtZW50fSBkb2N1bWVudFxuICogQHJldHVybnMge0hUTUxEaXZFbGVtZW50fVxuICovXG5mdW5jdGlvbiBjcmVhdGVPdmVybGF5RWxlbWVudChkb2N1bWVudCkge1xuXHRjb25zdCBvdmVybGF5RWxlbWVudCA9IGRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoXCJkaXZcIilcblx0b3ZlcmxheUVsZW1lbnQuaWQgPSBcImlkbXUtb3ZlcmxheVwiXG5cdG92ZXJsYXlFbGVtZW50LmNsYXNzTmFtZSA9IFwiaWRtdS1vdmVybGF5XCJcblx0b3ZlcmxheUVsZW1lbnQudGFiSW5kZXggPSAwXG5cdG92ZXJsYXlFbGVtZW50LnNldEF0dHJpYnV0ZShcImFyaWEtaGlkZGVuXCIsIFwidHJ1ZVwiKVxuXHRvdmVybGF5RWxlbWVudC5zdHlsZS5kaXNwbGF5ID0gXCJub25lXCJcblx0cmV0dXJuIG92ZXJsYXlFbGVtZW50XG59XG4iLCIvKiogQG1vZHVsZSBzdGF0dXMgSURNVSdzIHN0YXR1cyBsaW5lICovXG5cbmltcG9ydCB7IHQgfSBmcm9tIFwiLi4vLi4vLi4vLi4vaTE4bi9pMThuLmpzXCJcblxuZXhwb3J0IHsgY3JlYXRlU3RhdHVzRWxlbWVudCB9XG5cbi8qKlxuICogQHBhcmFtIHtEb2N1bWVudH0gZG9jdW1lbnRcbiAqIEByZXR1cm5zIHtIVE1MRGl2RWxlbWVudH1cbiAqL1xuZnVuY3Rpb24gY3JlYXRlU3RhdHVzRWxlbWVudChkb2N1bWVudCkge1xuXHRjb25zdCBzdGF0dXNFbGVtZW50ID0gZG9jdW1lbnQuY3JlYXRlRWxlbWVudChcImRpdlwiKVxuXHRzdGF0dXNFbGVtZW50LmlkID0gXCJpZG11LXN0YXR1c1wiXG5cdHN0YXR1c0VsZW1lbnQuY2xhc3NOYW1lID0gXCJpZG11LXN0YXR1c1wiXG5cdHN0YXR1c0VsZW1lbnQuc2V0QXR0cmlidXRlKFwicm9sZVwiLCBcInN0YXR1c1wiKVxuXHRzdGF0dXNFbGVtZW50LnNldEF0dHJpYnV0ZShcImFyaWEtbGl2ZVwiLCBcInBvbGl0ZVwiKVxuXHRzdGF0dXNFbGVtZW50LnNldEF0dHJpYnV0ZShcImFyaWEtYXRvbWljXCIsIFwidHJ1ZVwiKVxuXHRjb25zdCBkb3QgPSBkb2N1bWVudC5jcmVhdGVFbGVtZW50KFwic3BhblwiKVxuXHRkb3QuY2xhc3NOYW1lID0gXCJpZG11LXN0YXRlLWRvdFwiXG5cdGRvdC5zZXRBdHRyaWJ1dGUoXCJhcmlhLWhpZGRlblwiLCBcInRydWVcIilcblx0Y29uc3QgdGV4dCA9IGRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoXCJzcGFuXCIpXG5cdHRleHQuY2xhc3NOYW1lID0gXCJpZG11LXN0YXR1cy10ZXh0XCJcblx0dGV4dC50ZXh0Q29udGVudCA9IHQoXCJ1aS5yZWFkeVwiKVxuXHRzdGF0dXNFbGVtZW50LmFwcGVuZChkb3QsIHRleHQpXG5cdHJldHVybiBzdGF0dXNFbGVtZW50XG59XG4iLCIvKiogQG1vZHVsZSBjaGFuZ2Vsb2ctcGFuZWwgVGhlIFwiV2hhdCdzIG5ld1wiIHBhbmVsOiB0aGUgY2hhbmdlcyBvZiBlYWNoIHZlcnNpb24sIGZyb20gQ0hBTkdFTE9HLm1kICovXG5cbmltcG9ydCB7IHQgfSBmcm9tIFwiLi4vLi4vLi4vLi4vaTE4bi9pMThuLmpzXCJcbmltcG9ydCB7IGFwcGx5UGFuZWxTdHlsZSwgZ2V0VGhlbWUgfSBmcm9tIFwiLi90aGVtZS5qc1wiXG5pbXBvcnQgeyBCVVRUT05fU1RZTEUsIGFwcGx5QnV0dG9uU3R5bGUgfSBmcm9tIFwiLi9zdHlsZS5qc1wiXG5pbXBvcnQgeyBlbnN1cmVTdHlsZXMgfSBmcm9tIFwiLi91aS1zdHlsZXMuanNcIlxuXG5leHBvcnQgeyBjcmVhdGVDaGFuZ2Vsb2dQYW5lbCB9XG5cbi8qKlxuICogQHBhcmFtIHtEb2N1bWVudH0gZG9jdW1lbnRcbiAqIEBwYXJhbSB7eyB2ZXJzaW9uOiBzdHJpbmcsIGRhdGU6IHN0cmluZywgaXRlbXM6IHN0cmluZ1tdIH1bXX0gZW50cmllc1xuICogQHJldHVybnMge3sgcm9vdDogSFRNTERpdkVsZW1lbnQsIGlzVmlzaWJsZTogKCkgPT4gYm9vbGVhbiwgdG9nZ2xlOiAoKSA9PiB2b2lkLCBoaWRlOiAoKSA9PiB2b2lkIH19XG4gKi9cbmZ1bmN0aW9uIGNyZWF0ZUNoYW5nZWxvZ1BhbmVsKGRvY3VtZW50LCBlbnRyaWVzKSB7XG5cdGVuc3VyZVN0eWxlcyhkb2N1bWVudClcblx0Y29uc3QgdGhlbWUgPSBnZXRUaGVtZShkb2N1bWVudClcblx0Y29uc3Qgcm9vdCA9IGRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoXCJkaXZcIilcblx0cm9vdC5pZCA9IFwiaWRtdS1jaGFuZ2Vsb2dcIlxuXHRyb290LmNsYXNzTmFtZSA9IFwiaWRtdS1wYW5lbCBpZG11LWZsb2F0aW5nLXBhbmVsXCJcblx0cm9vdC5zZXRBdHRyaWJ1dGUoXCJyb2xlXCIsIFwicmVnaW9uXCIpXG5cdHJvb3Quc2V0QXR0cmlidXRlKFwiYXJpYS1sYWJlbFwiLCB0KFwidWkud2hhdHNOZXdcIikpXG5cdHJvb3Quc3R5bGUuZGlzcGxheSA9IFwibm9uZVwiXG5cdGFwcGx5UGFuZWxTdHlsZShyb290LCB0aGVtZSlcblxuXHRjb25zdCBoZWFkZXIgPSBkb2N1bWVudC5jcmVhdGVFbGVtZW50KFwiZGl2XCIpXG5cdGhlYWRlci5jbGFzc05hbWUgPSBcImlkbXUtcGFuZWwtaGVhZGVyXCJcblx0Y29uc3QgdGl0bGUgPSBkb2N1bWVudC5jcmVhdGVFbGVtZW50KFwic3Ryb25nXCIpXG5cdHRpdGxlLmNsYXNzTmFtZSA9IFwiaWRtdS1wYW5lbC10aXRsZVwiXG5cdHRpdGxlLnRleHRDb250ZW50ID0gdChcInVpLndoYXRzTmV3XCIpXG5cdGNvbnN0IGNsb3NlID0gZG9jdW1lbnQuY3JlYXRlRWxlbWVudChcImJ1dHRvblwiKVxuXHRjbG9zZS50ZXh0Q29udGVudCA9IHQoXCJ1aS5jbG9zZVwiKVxuXHRhcHBseUJ1dHRvblN0eWxlKGNsb3NlLCBCVVRUT05fU1RZTEUuU0VDT05EQVJZKVxuXHRjbG9zZS5hZGRFdmVudExpc3RlbmVyKFwiY2xpY2tcIiwgKCkgPT4gaGlkZSgpKVxuXHRoZWFkZXIuYXBwZW5kKHRpdGxlLCBjbG9zZSlcblx0cm9vdC5hcHBlbmQoaGVhZGVyKVxuXG5cdGlmKGVudHJpZXMubGVuZ3RoID09PSAwKSB7XG5cdFx0Y29uc3QgZW1wdHkgPSBkb2N1bWVudC5jcmVhdGVFbGVtZW50KFwiZGl2XCIpXG5cdFx0ZW1wdHkuY2xhc3NOYW1lID0gXCJpZG11LWVtcHR5XCJcblx0XHRlbXB0eS50ZXh0Q29udGVudCA9IHQoXCJ1aS5ub0NoYW5nZXNcIilcblx0XHRyb290LmFwcGVuZChlbXB0eSlcblx0fVxuXHRmb3IoY29uc3QgZW50cnkgb2YgZW50cmllcykge1xuXHRcdGNvbnN0IHNlY3Rpb24gPSBkb2N1bWVudC5jcmVhdGVFbGVtZW50KFwic2VjdGlvblwiKVxuXHRcdHNlY3Rpb24uY2xhc3NOYW1lID0gXCJpZG11LWNoYW5nZWxvZy1zZWN0aW9uXCJcblx0XHRjb25zdCBoZWFkaW5nID0gZG9jdW1lbnQuY3JlYXRlRWxlbWVudChcImRpdlwiKVxuXHRcdGhlYWRpbmcuY2xhc3NOYW1lID0gXCJpZG11LWNoYW5nZWxvZy1oZWFkaW5nXCJcblx0XHRoZWFkaW5nLnRleHRDb250ZW50ID0gZW50cnkuZGF0ZSA/IGAke2VudHJ5LnZlcnNpb259IOKAlCAke2VudHJ5LmRhdGV9YCA6IGVudHJ5LnZlcnNpb25cblx0XHRjb25zdCBsaXN0ID0gZG9jdW1lbnQuY3JlYXRlRWxlbWVudChcInVsXCIpXG5cdFx0bGlzdC5jbGFzc05hbWUgPSBcImlkbXUtY2hhbmdlbG9nLWxpc3RcIlxuXHRcdGZvcihjb25zdCBpdGVtIG9mIGVudHJ5Lml0ZW1zKSB7XG5cdFx0XHRjb25zdCBsaSA9IGRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoXCJsaVwiKVxuXHRcdFx0bGkudGV4dENvbnRlbnQgPSBpdGVtXG5cdFx0XHRsaXN0LmFwcGVuZChsaSlcblx0XHR9XG5cdFx0c2VjdGlvbi5hcHBlbmQoaGVhZGluZywgbGlzdClcblx0XHRyb290LmFwcGVuZChzZWN0aW9uKVxuXHR9XG5cblx0ZnVuY3Rpb24gc2hvdygpIHtcblx0XHRyb290LnN0eWxlLmRpc3BsYXkgPSBcIlwiXG5cdFx0cm9vdC5zZXRBdHRyaWJ1dGUoXCJhcmlhLWhpZGRlblwiLCBcImZhbHNlXCIpXG5cdH1cblx0ZnVuY3Rpb24gaGlkZSgpIHtcblx0XHRyb290LnN0eWxlLmRpc3BsYXkgPSBcIm5vbmVcIlxuXHRcdHJvb3Quc2V0QXR0cmlidXRlKFwiYXJpYS1oaWRkZW5cIiwgXCJ0cnVlXCIpXG5cdH1cblx0aGlkZSgpXG5cdHJldHVybiB7XG5cdFx0cm9vdCxcblx0XHRpc1Zpc2libGU6ICgpID0+IHJvb3Quc3R5bGUuZGlzcGxheSAhPT0gXCJub25lXCIsXG5cdFx0dG9nZ2xlOiAoKSA9PiAocm9vdC5zdHlsZS5kaXNwbGF5ID09PSBcIm5vbmVcIiA/IHNob3coKSA6IGhpZGUoKSksXG5cdFx0aGlkZSxcblx0fVxufVxuIiwiLyoqIEBtb2R1bGUgb3NkIElETVUncyBvbi1zY3JlZW4gZGlzcGxheTogbWVudSwgYnV0dG9uLCBzdGF0dXMgYW5kIHRoZSBvdmVybGF5IGJsb2NraW5nIHRoZSBwYWdlIHdoaWxlIHVuc2VuZGluZyAqL1xuXG5pbXBvcnQgeyBVbnNlbmRCdXR0b24gfSBmcm9tIFwiLi91bnNlbmQtYnV0dG9uLmpzXCJcbmltcG9ydCB7IGNyZWF0ZU1lbnVFbGVtZW50IH0gZnJvbSBcIi4vbWVudS5qc1wiXG5pbXBvcnQgeyBjcmVhdGVPdmVybGF5RWxlbWVudCB9IGZyb20gXCIuL292ZXJsYXkuanNcIlxuaW1wb3J0IHsgY3JlYXRlU3RhdHVzRWxlbWVudCB9IGZyb20gXCIuL3N0YXR1cy5qc1wiXG5pbXBvcnQgeyBjcmVhdGVDaGFuZ2Vsb2dQYW5lbCB9IGZyb20gXCIuL2NoYW5nZWxvZy1wYW5lbC5qc1wiXG5pbXBvcnQgeyBCVVRUT05fU1RZTEUsIGFwcGx5QnV0dG9uU3R5bGUgfSBmcm9tIFwiLi9zdHlsZS5qc1wiXG5pbXBvcnQgeyBDSEFOR0VMT0cgfSBmcm9tIFwiLi4vLi4vY2hhbmdlbG9nLmpzXCJcbmltcG9ydCB7IHQgfSBmcm9tIFwiLi4vLi4vLi4vLi4vaTE4bi9pMThuLmpzXCJcbmltcG9ydCB7IGFwcGx5UGFuZWxTdHlsZSwgYXBwbHlUaGVtZVZhcnMsIGdldFRoZW1lIH0gZnJvbSBcIi4vdGhlbWUuanNcIlxuaW1wb3J0IHsgZW5zdXJlU3R5bGVzIH0gZnJvbSBcIi4vdWktc3R5bGVzLmpzXCJcbmltcG9ydCB7IGNyZWF0ZUljb24gfSBmcm9tIFwiLi9pY29ucy5qc1wiXG5cbmV4cG9ydCB7IE9TRCwgR0lUSFVCX1VSTCwgU1BPTlNPUlNfVVJMIH1cblxuY29uc3QgR0lUSFVCX1VSTCA9IFwiaHR0cHM6Ly9naXRodWIuY29tL3Rob3VnaHRzdW5pZmljYXRvci9pbnN0YWdyYW0tZG0tdW5zZW5kZXJcIlxuY29uc3QgU1BPTlNPUlNfVVJMID0gXCJodHRwczovL2dpdGh1Yi5jb20vc3BvbnNvcnMvdGhvdWdodHN1bmlmaWNhdG9yXCJcblxuLyoqXG4gKiBAcGFyYW0ge0RvY3VtZW50fSBkb2N1bWVudFxuICogQHBhcmFtIHtvYmplY3R9ICAgaGFuZGxlcnNcbiAqIEBwYXJhbSB7ZnVuY3Rpb259IGhhbmRsZXJzLm9uVG9nZ2xlIC0gQ2FsbGVkIHdoZW4gdGhlIHVzZXIgY2xpY2tzIHRoZSBtYWluIGJ1dHRvblxuICogQHBhcmFtIHtmdW5jdGlvbn0gW2hhbmRsZXJzLm9uVG91cl0gLSBDYWxsZWQgd2hlbiB0aGUgdXNlciBjbGlja3MgdGhlIFRvdXIgYnV0dG9uXG4gKiBAcGFyYW0ge2ltcG9ydChcIi4uLy4uL2RlYnVnLmpzXCIpLkRlYnVnTG9nfSBbaGFuZGxlcnMuZGVidWdMb2ddXG4gKiBAcGFyYW0ge2Z1bmN0aW9uKCk6IHN0cmluZ30gW2hhbmRsZXJzLmdldERlYnVnUmVwb3J0XVxuICogQHBhcmFtIHtmdW5jdGlvbigpOiBvYmplY3R9IFtoYW5kbGVycy5vblNuYXBzaG90XVxuICogQHBhcmFtIHt7cHJldmlvdXM6IHN0cmluZywgY3VycmVudDogc3RyaW5nfXxudWxsfSBbaGFuZGxlcnMudXBkYXRlSW5mb10gLSBTZXQgYWZ0ZXIgYSB1c2Vyc2NyaXB0IHZlcnNpb24gY2hhbmdlXG4gKi9cbmZ1bmN0aW9uIE9TRChkb2N1bWVudCwgeyBvblRvZ2dsZSwgb25Ub3VyID0gbnVsbCwgZGVidWdMb2cgPSBudWxsLCBnZXREZWJ1Z1JlcG9ydCA9IG51bGwsIG9uU25hcHNob3QgPSBudWxsLCB1cGRhdGVJbmZvID0gbnVsbCB9KSB7XG5cdGVuc3VyZVN0eWxlcyhkb2N1bWVudClcblx0dGhpcy5kb2N1bWVudCA9IGRvY3VtZW50XG5cdHRoaXMuZGVidWdMb2cgPSBkZWJ1Z0xvZ1xuXHR0aGlzLmdldERlYnVnUmVwb3J0ID0gZ2V0RGVidWdSZXBvcnRcblx0dGhpcy5vblNuYXBzaG90ID0gb25TbmFwc2hvdFxuXHR0aGlzLnJvb3QgPSBkb2N1bWVudC5jcmVhdGVFbGVtZW50KFwiZGl2XCIpXG5cdHRoaXMucm9vdC5pZCA9IFwiaWRtdS1yb290XCJcblx0YXBwbHlUaGVtZVZhcnModGhpcy5yb290LCBnZXRUaGVtZShkb2N1bWVudCkpXG5cdHRoaXMubWVudUVsZW1lbnQgPSBjcmVhdGVNZW51RWxlbWVudChkb2N1bWVudClcblx0dGhpcy5vdmVybGF5RWxlbWVudCA9IGNyZWF0ZU92ZXJsYXlFbGVtZW50KGRvY3VtZW50KVxuXHR0aGlzLnN0YXR1c0VsZW1lbnQgPSBjcmVhdGVTdGF0dXNFbGVtZW50KGRvY3VtZW50KVxuXHR0aGlzLnN0YXR1c1RleHRFbGVtZW50ID0gdGhpcy5zdGF0dXNFbGVtZW50LnF1ZXJ5U2VsZWN0b3IoXCIuaWRtdS1zdGF0dXMtdGV4dFwiKVxuXHR0aGlzLnByb2dyZXNzRWxlbWVudCA9IGRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoXCJkaXZcIilcblx0dGhpcy5wcm9ncmVzc0VsZW1lbnQuaWQgPSBcImlkbXUtcHJvZ3Jlc3NcIlxuXHR0aGlzLnByb2dyZXNzRWxlbWVudC5jbGFzc05hbWUgPSBcImlkbXUtcHJvZ3Jlc3NcIlxuXG5cdHRoaXMuYnV0dG9uID0gbmV3IFVuc2VuZEJ1dHRvbihkb2N1bWVudClcblx0dGhpcy5idXR0b24ub24oXCJ0b2dnbGVcIiwgb25Ub2dnbGUpXG5cblx0dGhpcy5jaGFuZ2Vsb2cgPSBjcmVhdGVDaGFuZ2Vsb2dQYW5lbChkb2N1bWVudCwgQ0hBTkdFTE9HKVxuXHR0aGlzLndoYXRzTmV3QnV0dG9uID0gY3JlYXRlVG9vbGJhckJ1dHRvbihkb2N1bWVudCwgXCJpZG11LXdoYXRzLW5ld1wiLCBcIm5ld3NcIiwgdChcInVpLndoYXRzTmV3XCIpLCAoKSA9PiB7XG5cdFx0dGhpcy5wb3NpdGlvblBhbmVscygpXG5cdFx0dGhpcy5jaGFuZ2Vsb2cudG9nZ2xlKClcblx0fSlcblx0dGhpcy50b3VyQnV0dG9uID0gY3JlYXRlVG9vbGJhckJ1dHRvbihkb2N1bWVudCwgXCJpZG11LXRvdXItYnV0dG9uXCIsIFwidG91clwiLCB0KFwidWkudG91clwiKSwgKCkgPT4ge1xuXHRcdGlmKG9uVG91cikgb25Ub3VyKClcblx0fSlcblx0dGhpcy5kZWJ1Z0J1dHRvbiA9IGNyZWF0ZVRvb2xiYXJCdXR0b24oZG9jdW1lbnQsIFwiaWRtdS1kZWJ1Zy10b2dnbGVcIiwgXCJidWdcIiwgdChcInVpLmRlYnVnXCIpLCAoKSA9PiB7XG5cdFx0dGhpcy5wb3NpdGlvblBhbmVscygpXG5cdFx0dGhpcy50b2dnbGVEZWJ1Z1BhbmVsKClcblx0fSlcblxuXHR0aGlzLmRlYnVnUGFuZWwgPSBjcmVhdGVEZWJ1Z1BhbmVsKGRvY3VtZW50LCB7XG5cdFx0b25Db3B5OiAoKSA9PiB0aGlzLmNvcHlEZWJ1Z1JlcG9ydCgpLFxuXHRcdG9uU25hcHNob3Q6ICgpID0+IHRoaXMucnVuU25hcHNob3QoKSxcblx0XHRvbkNsZWFyOiAoKSA9PiB0aGlzLmRlYnVnTG9nPy5jbGVhcigpLFxuXHR9KVxuXHR0aGlzLnRvZ2dsZURlYnVnUGFuZWwoKVxuXG5cdGNvbnN0IGhlYWRlciA9IGRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoXCJkaXZcIilcblx0aGVhZGVyLmNsYXNzTmFtZSA9IFwiaWRtdS1oZWFkZXJcIlxuXHRjb25zdCBsb2dvID0gZG9jdW1lbnQuY3JlYXRlRWxlbWVudChcInNwYW5cIilcblx0bG9nby5jbGFzc05hbWUgPSBcImlkbXUtbG9nb1wiXG5cdGxvZ28uc2V0QXR0cmlidXRlKFwiYXJpYS1oaWRkZW5cIiwgXCJ0cnVlXCIpXG5cdGxvZ28uYXBwZW5kKGNyZWF0ZUljb24oZG9jdW1lbnQsIFwic3BhcmtsZXNcIikpXG5cdGNvbnN0IGJyYW5kID0gZG9jdW1lbnQuY3JlYXRlRWxlbWVudChcImRpdlwiKVxuXHRicmFuZC5jbGFzc05hbWUgPSBcImlkbXUtYnJhbmRcIlxuXHRjb25zdCBicmFuZFRpdGxlID0gZG9jdW1lbnQuY3JlYXRlRWxlbWVudChcImRpdlwiKVxuXHRicmFuZFRpdGxlLmNsYXNzTmFtZSA9IFwiaWRtdS1icmFuZC10aXRsZVwiXG5cdGJyYW5kVGl0bGUudGV4dENvbnRlbnQgPSB0KFwidWkuYnJhbmRUaXRsZVwiKVxuXHRjb25zdCBicmFuZFN1YnRpdGxlID0gZG9jdW1lbnQuY3JlYXRlRWxlbWVudChcImRpdlwiKVxuXHRicmFuZFN1YnRpdGxlLmNsYXNzTmFtZSA9IFwiaWRtdS1icmFuZC1zdWJ0aXRsZVwiXG5cdGJyYW5kU3VidGl0bGUudGV4dENvbnRlbnQgPSB0KFwidWkuYnJhbmRTdWJ0aXRsZVwiKVxuXHRicmFuZC5hcHBlbmQoYnJhbmRUaXRsZSwgYnJhbmRTdWJ0aXRsZSlcblx0aGVhZGVyLmFwcGVuZChsb2dvLCBicmFuZClcblxuXHRjb25zdCBhY3Rpb25Sb3cgPSBkb2N1bWVudC5jcmVhdGVFbGVtZW50KFwiZGl2XCIpXG5cdGFjdGlvblJvdy5jbGFzc05hbWUgPSBcImlkbXUtYWN0aW9uLXJvd1wiXG5cdGFjdGlvblJvdy5hcHBlbmQodGhpcy5idXR0b24ucm9vdClcblxuXHRjb25zdCBpbmZvRWxlbWVudCA9IGRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoXCJkaXZcIilcblx0aW5mb0VsZW1lbnQuaWQgPSBcImlkbXUtaW5mb1wiXG5cdGluZm9FbGVtZW50LmNsYXNzTmFtZSA9IFwiaWRtdS1pbmZvXCJcblx0aW5mb0VsZW1lbnQuYXBwZW5kKHRoaXMuc3RhdHVzRWxlbWVudCwgdGhpcy5wcm9ncmVzc0VsZW1lbnQpXG5cblx0Y29uc3QgdG9vbGJhciA9IGRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoXCJkaXZcIilcblx0dG9vbGJhci5pZCA9IFwiaWRtdS10b29sYmFyXCJcblx0dG9vbGJhci5jbGFzc05hbWUgPSBcImlkbXUtdG9vbGJhclwiXG5cdHRvb2xiYXIuYXBwZW5kKHRoaXMudG91ckJ1dHRvbiwgdGhpcy53aGF0c05ld0J1dHRvbiwgdGhpcy5kZWJ1Z0J1dHRvbilcblxuXHRjb25zdCBsaW5rcyA9IGRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoXCJkaXZcIilcblx0bGlua3MuY2xhc3NOYW1lID0gXCJpZG11LWxpbmtzXCJcblx0bGlua3MuYXBwZW5kKFxuXHRcdGNyZWF0ZUxpbmtFbGVtZW50KGRvY3VtZW50LCBcImlkbXUtZ2l0aHViLWxpbmtcIiwgXCJnaXRodWJcIiwgdChcInVpLmdpdGh1YlwiKSwgR0lUSFVCX1VSTCksXG5cdFx0Y3JlYXRlTGlua0VsZW1lbnQoZG9jdW1lbnQsIFwiaWRtdS1kb25hdGUtbGlua1wiLCBcImhlYXJ0XCIsIHQoXCJ1aS5kb25hdGVcIiksIFNQT05TT1JTX1VSTCksXG5cdClcblxuXHRsZXQgdXBkYXRlTm90aWNlID0gbnVsbFxuXHRpZih1cGRhdGVJbmZvPy5jdXJyZW50KSB7XG5cdFx0dXBkYXRlTm90aWNlID0gZG9jdW1lbnQuY3JlYXRlRWxlbWVudChcImRpdlwiKVxuXHRcdHVwZGF0ZU5vdGljZS5pZCA9IFwiaWRtdS11cGRhdGUtbm90aWNlXCJcblx0XHR1cGRhdGVOb3RpY2UuY2xhc3NOYW1lID0gXCJpZG11LXVwZGF0ZS1ub3RpY2VcIlxuXHRcdHVwZGF0ZU5vdGljZS5zZXRBdHRyaWJ1dGUoXCJyb2xlXCIsIFwic3RhdHVzXCIpXG5cdFx0Y29uc3Qgbm90aWNlVGV4dCA9IGRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoXCJzcGFuXCIpXG5cdFx0bm90aWNlVGV4dC5jbGFzc05hbWUgPSBcImlkbXUtdXBkYXRlLW5vdGljZS10ZXh0XCJcblx0XHRub3RpY2VUZXh0LnRleHRDb250ZW50ID0gdChcInVpLnVwZGF0ZWRcIiwgeyB2ZXJzaW9uOiB1cGRhdGVJbmZvLmN1cnJlbnQgfSlcblx0XHRjb25zdCByZXZpZXdCdXR0b24gPSBkb2N1bWVudC5jcmVhdGVFbGVtZW50KFwiYnV0dG9uXCIpXG5cdFx0cmV2aWV3QnV0dG9uLmlkID0gXCJpZG11LXVwZGF0ZS13aGF0cy1uZXdcIlxuXHRcdHJldmlld0J1dHRvbi50eXBlID0gXCJidXR0b25cIlxuXHRcdHJldmlld0J1dHRvbi50ZXh0Q29udGVudCA9IHQoXCJ1aS53aGF0c05ld1wiKVxuXHRcdGFwcGx5QnV0dG9uU3R5bGUocmV2aWV3QnV0dG9uLCBCVVRUT05fU1RZTEUuU0VDT05EQVJZKVxuXHRcdHJldmlld0J1dHRvbi5hZGRFdmVudExpc3RlbmVyKFwiY2xpY2tcIiwgKCkgPT4ge1xuXHRcdFx0dGhpcy5wb3NpdGlvblBhbmVscygpXG5cdFx0XHRpZighdGhpcy5jaGFuZ2Vsb2cuaXNWaXNpYmxlKCkpIHRoaXMuY2hhbmdlbG9nLnRvZ2dsZSgpXG5cdFx0fSlcblx0XHRjb25zdCBkaXNtaXNzQnV0dG9uID0gZG9jdW1lbnQuY3JlYXRlRWxlbWVudChcImJ1dHRvblwiKVxuXHRcdGRpc21pc3NCdXR0b24uaWQgPSBcImlkbXUtdXBkYXRlLWRpc21pc3NcIlxuXHRcdGRpc21pc3NCdXR0b24udHlwZSA9IFwiYnV0dG9uXCJcblx0XHRkaXNtaXNzQnV0dG9uLnRleHRDb250ZW50ID0gXCLDl1wiXG5cdFx0ZGlzbWlzc0J1dHRvbi5zZXRBdHRyaWJ1dGUoXCJhcmlhLWxhYmVsXCIsIHQoXCJ1aS5jbG9zZVwiKSlcblx0XHRhcHBseUJ1dHRvblN0eWxlKGRpc21pc3NCdXR0b24sIEJVVFRPTl9TVFlMRS5TRUNPTkRBUlkpXG5cdFx0ZGlzbWlzc0J1dHRvbi5hZGRFdmVudExpc3RlbmVyKFwiY2xpY2tcIiwgKCkgPT4gdXBkYXRlTm90aWNlLnJlbW92ZSgpKVxuXHRcdHVwZGF0ZU5vdGljZS5hcHBlbmQobm90aWNlVGV4dCwgcmV2aWV3QnV0dG9uLCBkaXNtaXNzQnV0dG9uKVxuXHR9XG5cdHRoaXMubWVudUVsZW1lbnQuYXBwZW5kKC4uLltoZWFkZXIsIHVwZGF0ZU5vdGljZSwgYWN0aW9uUm93LCBpbmZvRWxlbWVudCwgdG9vbGJhciwgbGlua3NdLmZpbHRlcihCb29sZWFuKSlcblx0dGhpcy5yb290LmFwcGVuZCh0aGlzLm1lbnVFbGVtZW50LCB0aGlzLmNoYW5nZWxvZy5yb290LCB0aGlzLmRlYnVnUGFuZWwucm9vdClcblx0dGhpcy5zZXRQcm9ncmVzcyh7IHVuc2VudDogMCwgZmFpbHVyZXM6IDAgfSlcblxuXHR0aGlzLm9uV2luZG93UmVzaXplID0gKCkgPT4gdGhpcy5wb3NpdGlvblBhbmVscygpXG5cdHRoaXMuZGVidWdVbnN1YnNjcmliZSA9IG51bGxcblx0aWYodGhpcy5kZWJ1Z0xvZykge1xuXHRcdHRoaXMuZGVidWdVbnN1YnNjcmliZSA9IHRoaXMuZGVidWdMb2cuc3Vic2NyaWJlKGVudHJ5ID0+IHRoaXMuYXBwZW5kRGVidWdFbnRyeShlbnRyeSkpXG5cdFx0dGhpcy5kZWJ1Z0xvZy5lbnRyaWVzLmZvckVhY2goZW50cnkgPT4gdGhpcy5hcHBlbmREZWJ1Z0VudHJ5KGVudHJ5KSlcblx0fVxufVxuXG5PU0QucHJvdG90eXBlLnJlbmRlciA9IGZ1bmN0aW9uKCkge1xuXHR0aGlzLmRvY3VtZW50LmJvZHkuYXBwZW5kKHRoaXMucm9vdCwgdGhpcy5vdmVybGF5RWxlbWVudClcblx0dGhpcy5kb2N1bWVudC5kZWZhdWx0Vmlldz8uYWRkRXZlbnRMaXN0ZW5lcj8uKFwicmVzaXplXCIsIHRoaXMub25XaW5kb3dSZXNpemUpXG5cdHRoaXMucG9zaXRpb25QYW5lbHMoKVxufVxuXG5PU0QucHJvdG90eXBlLnJlbW92ZSA9IGZ1bmN0aW9uKCkge1xuXHR0aGlzLmRlYnVnVW5zdWJzY3JpYmU/LigpXG5cdHRoaXMuZG9jdW1lbnQuZGVmYXVsdFZpZXc/LnJlbW92ZUV2ZW50TGlzdGVuZXI/LihcInJlc2l6ZVwiLCB0aGlzLm9uV2luZG93UmVzaXplKVxuXHR0aGlzLnJvb3QucmVtb3ZlKClcblx0dGhpcy5vdmVybGF5RWxlbWVudC5yZW1vdmUoKVxufVxuXG5PU0QucHJvdG90eXBlLnBvc2l0aW9uUGFuZWxzID0gZnVuY3Rpb24oKSB7XG5cdGNvbnN0IHJlY3QgPSB0aGlzLm1lbnVFbGVtZW50LmdldEJvdW5kaW5nQ2xpZW50UmVjdD8uKClcblx0aWYoIXJlY3QgfHwgcmVjdC5oZWlnaHQgPT09IDApIHJldHVyblxuXHRjb25zdCB2aWV3V2lkdGggPSB0aGlzLmRvY3VtZW50LmRlZmF1bHRWaWV3Py5pbm5lcldpZHRoIHx8IHJlY3QucmlnaHRcblx0Y29uc3QgdG9wID0gYCR7TWF0aC5yb3VuZChyZWN0LmJvdHRvbSArIDEyKX1weGBcblx0Y29uc3QgcmlnaHQgPSBgJHtNYXRoLnJvdW5kKE1hdGgubWF4KDE2LCB2aWV3V2lkdGggLSByZWN0LnJpZ2h0KSl9cHhgXG5cdGZvcihjb25zdCBwYW5lbCBvZiBbdGhpcy5jaGFuZ2Vsb2cucm9vdCwgdGhpcy5kZWJ1Z1BhbmVsLnJvb3RdKSB7XG5cdFx0cGFuZWwuc3R5bGUudG9wID0gdG9wXG5cdFx0cGFuZWwuc3R5bGUucmlnaHQgPSByaWdodFxuXHR9XG59XG5cbk9TRC5wcm90b3R5cGUuc2V0U3RhdHVzID0gZnVuY3Rpb24odGV4dCkge1xuXHRpZih0aGlzLnN0YXR1c1RleHRFbGVtZW50KSB7XG5cdFx0dGhpcy5zdGF0dXNUZXh0RWxlbWVudC50ZXh0Q29udGVudCA9IHRleHRcblx0fSBlbHNlIHtcblx0XHR0aGlzLnN0YXR1c0VsZW1lbnQudGV4dENvbnRlbnQgPSB0ZXh0XG5cdH1cbn1cblxuLyoqXG4gKiBSZWNvcmRzIHRoZSBjdXJyZW50IHdvcmtmbG93IHN0YXRlIG9uIHRoZSBtZW51IHJvb3QgZm9yIHN0eWxpbmcvZGVidWdnaW5nXG4gKlxuICogQHBhcmFtIHtzdHJpbmd8bnVsbH0gc3RhdGVcbiAqL1xuT1NELnByb3RvdHlwZS5zZXRTdGF0ZSA9IGZ1bmN0aW9uKHN0YXRlKSB7XG5cdHRoaXMucm9vdC5kYXRhc2V0LmlkbXVTdGF0ZSA9IHN0YXRlIHx8IFwiXCJcbn1cblxuT1NELnByb3RvdHlwZS5zZXRQcm9ncmVzcyA9IGZ1bmN0aW9uKHsgdW5zZW50LCBmYWlsdXJlcyB9KSB7XG5cdHRoaXMucHJvZ3Jlc3NFbGVtZW50LnRleHRDb250ZW50ID0gdChcInVpLnByb2dyZXNzXCIsIHsgdW5zZW50LCBmYWlsdXJlcyB9KVxufVxuXG5PU0QucHJvdG90eXBlLnNldFJ1bm5pbmcgPSBmdW5jdGlvbihydW5uaW5nKSB7XG5cdHRoaXMub3ZlcmxheUVsZW1lbnQuc3R5bGUuZGlzcGxheSA9IHJ1bm5pbmcgPyBcIlwiIDogXCJub25lXCJcblx0dGhpcy5vdmVybGF5RWxlbWVudC5zZXRBdHRyaWJ1dGUoXCJhcmlhLWhpZGRlblwiLCBydW5uaW5nID8gXCJmYWxzZVwiIDogXCJ0cnVlXCIpXG5cdGlmKHJ1bm5pbmcpIHRoaXMub3ZlcmxheUVsZW1lbnQuZm9jdXMoKVxuXHR0aGlzLmJ1dHRvbi5zZXRSdW5uaW5nKHJ1bm5pbmcpXG59XG5cbk9TRC5wcm90b3R5cGUuZm9jdXNPdmVybGF5ID0gZnVuY3Rpb24oKSB7XG5cdHRoaXMub3ZlcmxheUVsZW1lbnQuZm9jdXMoKVxufVxuXG5PU0QucHJvdG90eXBlLnRvZ2dsZURlYnVnUGFuZWwgPSBmdW5jdGlvbigpIHtcblx0Y29uc3QgdmlzaWJsZSA9IHRoaXMuZGVidWdQYW5lbC5yb290LnN0eWxlLmRpc3BsYXkgPT09IFwibm9uZVwiXG5cdHRoaXMuZGVidWdQYW5lbC5yb290LnN0eWxlLmRpc3BsYXkgPSB2aXNpYmxlID8gXCJcIiA6IFwibm9uZVwiXG5cdHRoaXMuZGVidWdQYW5lbC5yb290LnNldEF0dHJpYnV0ZShcImFyaWEtaGlkZGVuXCIsIHZpc2libGUgPyBcImZhbHNlXCIgOiBcInRydWVcIilcbn1cblxuT1NELnByb3RvdHlwZS5hcHBlbmREZWJ1Z0VudHJ5ID0gZnVuY3Rpb24oZW50cnkpIHtcblx0aWYodGhpcy5kZWJ1Z1BhbmVsLmxvZ0VsZW1lbnQuY2hpbGRFbGVtZW50Q291bnQgPT09IDAgfHwgdGhpcy5kZWJ1Z1BhbmVsLmxvZ0VsZW1lbnQudGV4dENvbnRlbnQgPT09IHQoXCJ1aS5kZWJ1Z0VtcHR5XCIpKSB7XG5cdFx0dGhpcy5kZWJ1Z1BhbmVsLmxvZ0VsZW1lbnQudGV4dENvbnRlbnQgPSBcIlwiXG5cdH1cblx0aWYoZW50cnkubWVzc2FnZSA9PT0gXCJEZWJ1ZyBsb2cgY2xlYXJlZFwiICYmIHRoaXMuZGVidWdMb2c/LmVudHJpZXMubGVuZ3RoID09PSAxKSB7XG5cdFx0dGhpcy5kZWJ1Z1BhbmVsLmxvZ0VsZW1lbnQudGV4dENvbnRlbnQgPSBcIlwiXG5cdH1cblx0Y29uc3QgbGluZSA9IHRoaXMuZG9jdW1lbnQuY3JlYXRlRWxlbWVudChcImRpdlwiKVxuXHRsaW5lLmNsYXNzTmFtZSA9IFwiaWRtdS1kZWJ1Zy1saW5lXCJcblx0aWYoZW50cnkubGV2ZWwgPT09IFwiZXJyb3JcIikgbGluZS5jbGFzc0xpc3QuYWRkKFwiaWRtdS1kZWJ1Zy1saW5lLS1lcnJvclwiKVxuXHRpZihlbnRyeS5sZXZlbCA9PT0gXCJ3YXJuXCIpIGxpbmUuY2xhc3NMaXN0LmFkZChcImlkbXUtZGVidWctbGluZS0td2FyblwiKVxuXHRjb25zdCB0aW1lID0gKGVudHJ5LmF0IHx8IFwiXCIpLnNsaWNlKDExLCAxOSlcblx0Y29uc3QgZGF0YSA9IGVudHJ5LmRhdGEgPT09IHVuZGVmaW5lZCA/IFwiXCIgOiBgICR7SlNPTi5zdHJpbmdpZnkoZW50cnkuZGF0YSl9YFxuXHRsaW5lLnRleHRDb250ZW50ID0gYFske3RpbWV9XSAke2VudHJ5LmxldmVsLnRvVXBwZXJDYXNlKCl9ICR7ZW50cnkubWVzc2FnZX0ke2RhdGF9YFxuXHR0aGlzLmRlYnVnUGFuZWwubG9nRWxlbWVudC5hcHBlbmQobGluZSlcblx0d2hpbGUodGhpcy5kZWJ1Z1BhbmVsLmxvZ0VsZW1lbnQuY2hpbGRFbGVtZW50Q291bnQgPiAxNTApIHtcblx0XHR0aGlzLmRlYnVnUGFuZWwubG9nRWxlbWVudC5maXJzdENoaWxkLnJlbW92ZSgpXG5cdH1cblx0dGhpcy5kZWJ1Z1BhbmVsLmxvZ0VsZW1lbnQuc2Nyb2xsVG9wID0gdGhpcy5kZWJ1Z1BhbmVsLmxvZ0VsZW1lbnQuc2Nyb2xsSGVpZ2h0XG59XG5cbk9TRC5wcm90b3R5cGUuY29weURlYnVnUmVwb3J0ID0gYXN5bmMgZnVuY3Rpb24oKSB7XG5cdGNvbnN0IHRleHQgPSB0aGlzLmdldERlYnVnUmVwb3J0ID8gdGhpcy5nZXREZWJ1Z1JlcG9ydCgpIDogKHRoaXMuZGVidWdMb2c/LmZvcm1hdFRleHQoKSB8fCBcIlwiKVxuXHR0cnkge1xuXHRcdGF3YWl0IHRoaXMuZG9jdW1lbnQuZGVmYXVsdFZpZXcubmF2aWdhdG9yLmNsaXBib2FyZC53cml0ZVRleHQodGV4dClcblx0XHR0aGlzLnNldFN0YXR1cyh0KFwidWkuZGVidWdDb3BpZWRcIikpXG5cdH0gY2F0Y2goZXJyb3IpIHtcblx0XHRjb25zb2xlLmVycm9yKGVycm9yKVxuXHRcdGNvbnN0IHRhID0gdGhpcy5kb2N1bWVudC5jcmVhdGVFbGVtZW50KFwidGV4dGFyZWFcIilcblx0XHR0YS52YWx1ZSA9IHRleHRcblx0XHR0YS5zdHlsZS5wb3NpdGlvbiA9IFwiZml4ZWRcIlxuXHRcdHRhLnN0eWxlLm9wYWNpdHkgPSBcIjBcIlxuXHRcdHRoaXMuZG9jdW1lbnQuYm9keS5hcHBlbmQodGEpXG5cdFx0dGEuc2VsZWN0KClcblx0XHRjb25zdCBvayA9IHRoaXMuZG9jdW1lbnQuZXhlY0NvbW1hbmQ/LihcImNvcHlcIilcblx0XHR0YS5yZW1vdmUoKVxuXHRcdHRoaXMuc2V0U3RhdHVzKG9rID8gdChcInVpLmRlYnVnQ29waWVkXCIpIDogdChcInVpLmRlYnVnQ29weUZhaWxlZFwiKSlcblx0fVxufVxuXG5PU0QucHJvdG90eXBlLnJ1blNuYXBzaG90ID0gZnVuY3Rpb24oKSB7XG5cdGlmKCF0aGlzLm9uU25hcHNob3QpIHJldHVyblxuXHRjb25zdCBzbmFwc2hvdCA9IHRoaXMub25TbmFwc2hvdCgpXG5cdHRoaXMuZGVidWdMb2c/LmluZm8oXCJET00gc25hcHNob3RcIiwgc25hcHNob3QpXG5cdGlmKHRoaXMuZGVidWdQYW5lbC5yb290LnN0eWxlLmRpc3BsYXkgPT09IFwibm9uZVwiKSB0aGlzLnRvZ2dsZURlYnVnUGFuZWwoKVxufVxuXG5mdW5jdGlvbiBjcmVhdGVUb29sYmFyQnV0dG9uKGRvY3VtZW50LCBpZCwgaWNvbk5hbWUsIGxhYmVsLCBvbkNsaWNrKSB7XG5cdGNvbnN0IGJ1dHRvbiA9IGRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoXCJidXR0b25cIilcblx0YnV0dG9uLmlkID0gaWRcblx0Y29uc3QgaWNvbiA9IGNyZWF0ZUljb24oZG9jdW1lbnQsIGljb25OYW1lKVxuXHRjb25zdCB0ZXh0ID0gZG9jdW1lbnQuY3JlYXRlRWxlbWVudChcInNwYW5cIilcblx0dGV4dC50ZXh0Q29udGVudCA9IGxhYmVsXG5cdGJ1dHRvbi5hcHBlbmQoaWNvbiwgdGV4dClcblx0YXBwbHlCdXR0b25TdHlsZShidXR0b24sIEJVVFRPTl9TVFlMRS5TRUNPTkRBUlkpXG5cdGJ1dHRvbi5hZGRFdmVudExpc3RlbmVyKFwiY2xpY2tcIiwgb25DbGljaylcblx0cmV0dXJuIGJ1dHRvblxufVxuXG5mdW5jdGlvbiBjcmVhdGVMaW5rRWxlbWVudChkb2N1bWVudCwgaWQsIGljb25OYW1lLCBsYWJlbCwgaHJlZikge1xuXHRjb25zdCBsaW5rID0gZG9jdW1lbnQuY3JlYXRlRWxlbWVudChcImFcIilcblx0bGluay5pZCA9IGlkXG5cdGxpbmsuY2xhc3NOYW1lID0gXCJpZG11LWxpbmtcIlxuXHRsaW5rLmhyZWYgPSBocmVmXG5cdGxpbmsudGFyZ2V0ID0gXCJfYmxhbmtcIlxuXHRsaW5rLnJlbCA9IFwibm9vcGVuZXIgbm9yZWZlcnJlclwiXG5cdGNvbnN0IGljb24gPSBjcmVhdGVJY29uKGRvY3VtZW50LCBpY29uTmFtZSlcblx0Y29uc3QgdGV4dCA9IGRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoXCJzcGFuXCIpXG5cdHRleHQudGV4dENvbnRlbnQgPSBsYWJlbFxuXHRsaW5rLmFwcGVuZChpY29uLCB0ZXh0KVxuXHRyZXR1cm4gbGlua1xufVxuXG5mdW5jdGlvbiBjcmVhdGVEZWJ1Z1BhbmVsKGRvY3VtZW50LCB7IG9uQ29weSwgb25TbmFwc2hvdCwgb25DbGVhciB9KSB7XG5cdGNvbnN0IHRoZW1lID0gZ2V0VGhlbWUoZG9jdW1lbnQpXG5cdGNvbnN0IHJvb3QgPSBkb2N1bWVudC5jcmVhdGVFbGVtZW50KFwiZGl2XCIpXG5cdHJvb3QuaWQgPSBcImlkbXUtZGVidWctcGFuZWxcIlxuXHRyb290LmNsYXNzTmFtZSA9IFwiaWRtdS1wYW5lbCBpZG11LWZsb2F0aW5nLXBhbmVsXCJcblx0cm9vdC5zZXRBdHRyaWJ1dGUoXCJyb2xlXCIsIFwicmVnaW9uXCIpXG5cdHJvb3Quc2V0QXR0cmlidXRlKFwiYXJpYS1sYWJlbFwiLCB0KFwidWkuZGVidWdcIikpXG5cdGFwcGx5UGFuZWxTdHlsZShyb290LCB0aGVtZSlcblxuXHRjb25zdCBoZWFkZXIgPSBkb2N1bWVudC5jcmVhdGVFbGVtZW50KFwiZGl2XCIpXG5cdGhlYWRlci5jbGFzc05hbWUgPSBcImlkbXUtcGFuZWwtaGVhZGVyXCJcblx0Y29uc3QgdGl0bGUgPSBkb2N1bWVudC5jcmVhdGVFbGVtZW50KFwic3Ryb25nXCIpXG5cdHRpdGxlLmNsYXNzTmFtZSA9IFwiaWRtdS1wYW5lbC10aXRsZVwiXG5cdHRpdGxlLnRleHRDb250ZW50ID0gdChcInVpLmRlYnVnXCIpXG5cdGNvbnN0IHNuYXBCdG4gPSBjcmVhdGVEZWJ1Z0J1dHRvbihkb2N1bWVudCwgXCJzY2FuXCIsIHQoXCJ1aS5kZWJ1Z1NuYXBzaG90XCIpLCBvblNuYXBzaG90KVxuXHRjb25zdCBjb3B5QnRuID0gY3JlYXRlRGVidWdCdXR0b24oZG9jdW1lbnQsIFwiY29weVwiLCB0KFwidWkuY29weURlYnVnXCIpLCBvbkNvcHkpXG5cdGNvbnN0IGNsZWFyQnRuID0gY3JlYXRlRGVidWdCdXR0b24oZG9jdW1lbnQsIFwidHJhc2hcIiwgdChcInVpLmRlYnVnQ2xlYXJcIiksIG9uQ2xlYXIpXG5cdGhlYWRlci5hcHBlbmQodGl0bGUsIHNuYXBCdG4sIGNvcHlCdG4sIGNsZWFyQnRuKVxuXG5cdGNvbnN0IGxvZ0VsZW1lbnQgPSBkb2N1bWVudC5jcmVhdGVFbGVtZW50KFwiZGl2XCIpXG5cdGxvZ0VsZW1lbnQuaWQgPSBcImlkbXUtZGVidWctbG9nXCJcblx0bG9nRWxlbWVudC5jbGFzc05hbWUgPSBcImlkbXUtZGVidWctbG9nXCJcblx0bG9nRWxlbWVudC50ZXh0Q29udGVudCA9IHQoXCJ1aS5kZWJ1Z0VtcHR5XCIpXG5cblx0cm9vdC5hcHBlbmQoaGVhZGVyLCBsb2dFbGVtZW50KVxuXHRyZXR1cm4geyByb290LCBsb2dFbGVtZW50IH1cbn1cblxuZnVuY3Rpb24gY3JlYXRlRGVidWdCdXR0b24oZG9jdW1lbnQsIGljb25OYW1lLCBsYWJlbCwgb25DbGljaykge1xuXHRjb25zdCBidXR0b24gPSBkb2N1bWVudC5jcmVhdGVFbGVtZW50KFwiYnV0dG9uXCIpXG5cdGNvbnN0IGljb24gPSBjcmVhdGVJY29uKGRvY3VtZW50LCBpY29uTmFtZSlcblx0Y29uc3QgdGV4dCA9IGRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoXCJzcGFuXCIpXG5cdHRleHQudGV4dENvbnRlbnQgPSBsYWJlbFxuXHRidXR0b24uYXBwZW5kKGljb24sIHRleHQpXG5cdGFwcGx5QnV0dG9uU3R5bGUoYnV0dG9uLCBCVVRUT05fU1RZTEUuU0VDT05EQVJZKVxuXHRidXR0b24uYWRkRXZlbnRMaXN0ZW5lcihcImNsaWNrXCIsIG9uQ2xpY2spXG5cdHJldHVybiBidXR0b25cbn1cbiIsIi8qKlxuICogQG1vZHVsZSBkZWJ1ZyBET00vcXVlcnkgZGVidWdnaW5nIGhlbHBlcnMgZm9yIGluc3RhZ3JhbS1kbS11bnNlbmRlci5cbiAqXG4gKiBFeHBvc2VkIG9uIHdpbmRvdy5fX2lkbXVEZWJ1ZyB3aGVuIHRoZSB1c2Vyc2NyaXB0IHJ1bnMuIFRoZSBkZWJ1ZyBwYW5lbFxuICogaW4gdGhlIE9TRCBzdWJzY3JpYmVzIHRvIGxvZyBlbnRyaWVzIGVtaXR0ZWQgaGVyZSwgc28gZmFpbHVyZXMgY2FuIGJlXG4gKiBkaWFnbm9zZWQgZnJvbSB0aGUgVUkgd2l0aG91dCBvcGVuaW5nIERldlRvb2xzLlxuICovXG5cbmltcG9ydCB7IExBQkVMX1BBVFRFUk5TLCBVTlNFTkRfVEVYVF9WQVJJQU5UUyB9IGZyb20gXCIuLi8uLi9pbnN0YWdyYW0vbWVzc2FnZXMuanNcIlxuaW1wb3J0IHsgZmluZEFjdGlvbkJ1dHRvbiwgZmluZFVuc2VuZE1lbnVJdGVtIH0gZnJvbSBcIi4uLy4uL2luc3RhZ3JhbS9tZXNzYWdlLmpzXCJcbmltcG9ydCB7IGdldE1lc3NhZ2VzSW5uZXJDb250YWluZXIsIGlzU2VudEJ5Q3VycmVudFVzZXIgfSBmcm9tIFwiLi4vLi4vaW5zdGFncmFtL21lc3NhZ2VzLXdyYXBwZXIuanNcIlxuXG5leHBvcnQgeyBEZWJ1Z0xvZywgaW5zdGFsbERlYnVnR2xvYmFsLCBzbmFwc2hvdE1lc3NhZ2VSb3csIHNuYXBzaG90VGhyZWFkLCBleHBsYWluUm93LCBleHBsYWluU2NhbiB9XG5cbmNvbnN0IE1BWF9FTlRSSUVTID0gMjAwXG5cbi8qKlxuICogUmluZyBidWZmZXIgb2YgZGVidWcgZW50cmllcy4gRW1pdHMgXCJlbnRyeVwiIGZvciBldmVyeSBuZXcgbG9nIGxpbmUuXG4gKlxuICogQHBhcmFtIHtudW1iZXJ9IFtsaW1pdF1cbiAqL1xuZnVuY3Rpb24gRGVidWdMb2cobGltaXQgPSBNQVhfRU5UUklFUykge1xuXHR0aGlzLmxpbWl0ID0gbGltaXRcblx0dGhpcy5lbnRyaWVzID0gW11cblx0dGhpcy5saXN0ZW5lcnMgPSBuZXcgU2V0KClcbn1cblxuLyoqXG4gKiBAcGFyYW0ge1wiZGVidWdcInxcImluZm9cInxcIndhcm5cInxcImVycm9yXCJ9IGxldmVsXG4gKiBAcGFyYW0ge3N0cmluZ30gbWVzc2FnZVxuICogQHBhcmFtIHthbnl9ICAgIFtkYXRhXVxuICovXG5EZWJ1Z0xvZy5wcm90b3R5cGUubG9nID0gZnVuY3Rpb24obGV2ZWwsIG1lc3NhZ2UsIGRhdGEpIHtcblx0Y29uc3QgZW50cnkgPSB7XG5cdFx0YXQ6IG5ldyBEYXRlKCkudG9JU09TdHJpbmcoKSxcblx0XHRsZXZlbCxcblx0XHRtZXNzYWdlLFxuXHRcdGRhdGE6IGRhdGEgPT09IHVuZGVmaW5lZCA/IHVuZGVmaW5lZCA6IHNhZmVDbG9uZShkYXRhKSxcblx0fVxuXHR0aGlzLmVudHJpZXMucHVzaChlbnRyeSlcblx0aWYodGhpcy5lbnRyaWVzLmxlbmd0aCA+IHRoaXMubGltaXQpIHtcblx0XHR0aGlzLmVudHJpZXMuc2hpZnQoKVxuXHR9XG5cdGZvcihjb25zdCBsaXN0ZW5lciBvZiB0aGlzLmxpc3RlbmVycykge1xuXHRcdHRyeSB7XG5cdFx0XHRsaXN0ZW5lcihlbnRyeSlcblx0XHR9IGNhdGNoKGVycm9yKSB7XG5cdFx0XHRjb25zb2xlLmVycm9yKFwiRGVidWdMb2cgbGlzdGVuZXIgZmFpbGVkXCIsIGVycm9yKVxuXHRcdH1cblx0fVxuXHRjb25zdCBwcmVmaXggPSBgW2lkbXU6JHtsZXZlbH1dYFxuXHRjb25zdCBmbiA9IGNvbnNvbGVbbGV2ZWxdIHx8IGNvbnNvbGUuZGVidWdcblx0aWYoZGF0YSA9PT0gdW5kZWZpbmVkKSB7XG5cdFx0Zm4ocHJlZml4LCBtZXNzYWdlKVxuXHR9IGVsc2Uge1xuXHRcdGZuKHByZWZpeCwgbWVzc2FnZSwgZGF0YSlcblx0fVxufVxuXG5EZWJ1Z0xvZy5wcm90b3R5cGUuZGVidWcgPSBmdW5jdGlvbihtZXNzYWdlLCBkYXRhKSB7IHRoaXMubG9nKFwiZGVidWdcIiwgbWVzc2FnZSwgZGF0YSkgfVxuRGVidWdMb2cucHJvdG90eXBlLmluZm8gPSBmdW5jdGlvbihtZXNzYWdlLCBkYXRhKSB7IHRoaXMubG9nKFwiaW5mb1wiLCBtZXNzYWdlLCBkYXRhKSB9XG5EZWJ1Z0xvZy5wcm90b3R5cGUud2FybiA9IGZ1bmN0aW9uKG1lc3NhZ2UsIGRhdGEpIHsgdGhpcy5sb2coXCJ3YXJuXCIsIG1lc3NhZ2UsIGRhdGEpIH1cbkRlYnVnTG9nLnByb3RvdHlwZS5lcnJvciA9IGZ1bmN0aW9uKG1lc3NhZ2UsIGRhdGEpIHsgdGhpcy5sb2coXCJlcnJvclwiLCBtZXNzYWdlLCBkYXRhKSB9XG5cbkRlYnVnTG9nLnByb3RvdHlwZS5zdWJzY3JpYmUgPSBmdW5jdGlvbihsaXN0ZW5lcikge1xuXHR0aGlzLmxpc3RlbmVycy5hZGQobGlzdGVuZXIpXG5cdHJldHVybiAoKSA9PiB0aGlzLmxpc3RlbmVycy5kZWxldGUobGlzdGVuZXIpXG59XG5cbkRlYnVnTG9nLnByb3RvdHlwZS5jbGVhciA9IGZ1bmN0aW9uKCkge1xuXHR0aGlzLmVudHJpZXMubGVuZ3RoID0gMFxuXHR0aGlzLmxvZyhcImluZm9cIiwgXCJEZWJ1ZyBsb2cgY2xlYXJlZFwiKVxufVxuXG4vKipcbiAqIEByZXR1cm5zIHtzdHJpbmd9XG4gKi9cbkRlYnVnTG9nLnByb3RvdHlwZS5mb3JtYXRUZXh0ID0gZnVuY3Rpb24oKSB7XG5cdHJldHVybiB0aGlzLmVudHJpZXMubWFwKGVudHJ5ID0+IHtcblx0XHRjb25zdCBkYXRhID0gZW50cnkuZGF0YSA9PT0gdW5kZWZpbmVkID8gXCJcIiA6IGAgJHtKU09OLnN0cmluZ2lmeShlbnRyeS5kYXRhKX1gXG5cdFx0cmV0dXJuIGAke2VudHJ5LmF0fSAke2VudHJ5LmxldmVsLnRvVXBwZXJDYXNlKCl9ICR7ZW50cnkubWVzc2FnZX0ke2RhdGF9YFxuXHR9KS5qb2luKFwiXFxuXCIpXG59XG5cbi8qKlxuICogQHBhcmFtIHthbnl9IHZhbHVlXG4gKiBAcmV0dXJucyB7YW55fVxuICovXG5mdW5jdGlvbiBzYWZlQ2xvbmUodmFsdWUpIHtcblx0dHJ5IHtcblx0XHRyZXR1cm4gSlNPTi5wYXJzZShKU09OLnN0cmluZ2lmeSh2YWx1ZSkpXG5cdH0gY2F0Y2gge1xuXHRcdHJldHVybiBTdHJpbmcodmFsdWUpXG5cdH1cbn1cblxuLyoqXG4gKiBTdW1tYXJpemUgd2hhdCB0aGUgRE9NIHF1ZXJ5IGxvZ2ljIHNlZXMgZm9yIGEgc2luZ2xlIG1lc3NhZ2Ugcm93LlxuICpcbiAqIEBwYXJhbSB7RWxlbWVudH0gcm9vdFxuICogQHJldHVybnMge29iamVjdH1cbiAqL1xuZnVuY3Rpb24gc25hcHNob3RNZXNzYWdlUm93KHJvb3QpIHtcblx0Y29uc3Qgd2luID0gcm9vdC5vd25lckRvY3VtZW50LmRlZmF1bHRWaWV3XG5cdGNvbnN0IGFjdGlvbkJ1dHRvbiA9IGZpbmRBY3Rpb25CdXR0b24ocm9vdClcblx0Y29uc3QgbWVudUl0ZW0gPSBmaW5kVW5zZW5kTWVudUl0ZW0ocm9vdC5vd25lckRvY3VtZW50KVxuXHRjb25zdCByZWN0ID0gcm9vdC5nZXRCb3VuZGluZ0NsaWVudFJlY3QoKVxuXHRjb25zdCBzdHlsZUhpbnRzID0gW11cblx0Y29uc3QgcXVldWUgPSBbeyBlbGVtZW50OiByb290LCBkZXB0aDogMCB9XVxuXHR3aGlsZShxdWV1ZS5sZW5ndGggPiAwKSB7XG5cdFx0Y29uc3QgeyBlbGVtZW50LCBkZXB0aCB9ID0gcXVldWUuc2hpZnQoKVxuXHRcdGNvbnN0IGp1c3RpZnkgPSB3aW4uZ2V0Q29tcHV0ZWRTdHlsZShlbGVtZW50KS5qdXN0aWZ5Q29udGVudFxuXHRcdGlmKFtcImZsZXgtZW5kXCIsIFwiZW5kXCIsIFwiZmxvdy1lbmRcIl0uaW5jbHVkZXMoanVzdGlmeSkpIHtcblx0XHRcdHN0eWxlSGludHMucHVzaCh7IGRlcHRoLCB0YWc6IGVsZW1lbnQudGFnTmFtZS50b0xvd2VyQ2FzZSgpLCBqdXN0aWZ5IH0pXG5cdFx0fVxuXHRcdGlmKGRlcHRoIDwgNCkge1xuXHRcdFx0Zm9yKGNvbnN0IGNoaWxkIG9mIGVsZW1lbnQuY2hpbGRyZW4pIHtcblx0XHRcdFx0cXVldWUucHVzaCh7IGVsZW1lbnQ6IGNoaWxkLCBkZXB0aDogZGVwdGggKyAxIH0pXG5cdFx0XHR9XG5cdFx0fVxuXHR9XG5cdHJldHVybiB7XG5cdFx0dGFnOiByb290LnRhZ05hbWUudG9Mb3dlckNhc2UoKSxcblx0XHRpZDogcm9vdC5pZCB8fCBudWxsLFxuXHRcdGNsYXNzTmFtZTogdHlwZW9mIHJvb3QuY2xhc3NOYW1lID09PSBcInN0cmluZ1wiID8gcm9vdC5jbGFzc05hbWUuc2xpY2UoMCwgMTIwKSA6IG51bGwsXG5cdFx0Y2hpbGRDb3VudDogcm9vdC5jaGlsZHJlbi5sZW5ndGgsXG5cdFx0dGV4dFByZXZpZXc6IChyb290LnRleHRDb250ZW50IHx8IFwiXCIpLnJlcGxhY2UoL1xccysvZywgXCIgXCIpLnRyaW0oKS5zbGljZSgwLCAxMjApLFxuXHRcdHJlY3Q6IHsgeDogTWF0aC5yb3VuZChyZWN0LngpLCB5OiBNYXRoLnJvdW5kKHJlY3QueSksIHdpZHRoOiBNYXRoLnJvdW5kKHJlY3Qud2lkdGgpLCBoZWlnaHQ6IE1hdGgucm91bmQocmVjdC5oZWlnaHQpIH0sXG5cdFx0aXNDb25uZWN0ZWQ6IHJvb3QuaXNDb25uZWN0ZWQsXG5cdFx0c2VudEJ5Q3VycmVudFVzZXI6IGlzU2VudEJ5Q3VycmVudFVzZXIocm9vdCwgd2luKSxcblx0XHRmbGV4RW5kSGludHM6IHN0eWxlSGludHMuc2xpY2UoMCwgOCksXG5cdFx0YWN0aW9uQnV0dG9uOiBkZXNjcmliZUVsZW1lbnQoYWN0aW9uQnV0dG9uKSxcblx0XHR1bnNlbmRNZW51SXRlbVZpc2libGU6IGRlc2NyaWJlRWxlbWVudChtZW51SXRlbSksXG5cdFx0YXJpYUxhYmVsczogY29sbGVjdEFyaWFMYWJlbHMocm9vdCkuc2xpY2UoMCwgMjApLFxuXHR9XG59XG5cbi8qKlxuICogU3VtbWFyaXplIHRoZSBjdXJyZW50IHRocmVhZC9tZXNzYWdlIGNvbnRhaW5lciBzdGF0ZSBmb3IgYnVnIHJlcG9ydHMuXG4gKlxuICogQHBhcmFtIHtvYmplY3R9IHRocmVhZCAtIFRocmVhZCBpbnN0YW5jZSB3aXRoIG1lc3NhZ2VzV3JhcHBlci5yb290XG4gKiBAcmV0dXJucyB7b2JqZWN0fVxuICovXG5mdW5jdGlvbiBzbmFwc2hvdFRocmVhZCh0aHJlYWQpIHtcblx0aWYoIXRocmVhZD8ubWVzc2FnZXNXcmFwcGVyPy5yb290KSB7XG5cdFx0cmV0dXJuIHsgZXJyb3I6IFwiTm8gdGhyZWFkL21lc3NhZ2VzV3JhcHBlciBhdmFpbGFibGVcIiB9XG5cdH1cblx0Y29uc3Qgcm9vdCA9IHRocmVhZC5tZXNzYWdlc1dyYXBwZXIucm9vdFxuXHRjb25zdCB3aW4gPSByb290Lm93bmVyRG9jdW1lbnQuZGVmYXVsdFZpZXdcblx0Y29uc3QgaW5uZXIgPSBnZXRNZXNzYWdlc0lubmVyQ29udGFpbmVyKHJvb3QpXG5cdGNvbnN0IHJvd3MgPSBbLi4uaW5uZXIuY2hpbGRyZW5dLnNsaWNlKDAsIDMwKS5tYXAoY2hpbGQgPT4gc25hcHNob3RNZXNzYWdlUm93KGNoaWxkKSlcblx0cmV0dXJuIHtcblx0XHR1cmw6IHdpbi5sb2NhdGlvbi5ocmVmLFxuXHRcdHVzZXJBZ2VudDogd2luLm5hdmlnYXRvci51c2VyQWdlbnQsXG5cdFx0c2Nyb2xsVG9wOiByb290LnNjcm9sbFRvcCxcblx0XHRzY3JvbGxIZWlnaHQ6IHJvb3Quc2Nyb2xsSGVpZ2h0LFxuXHRcdGNsaWVudEhlaWdodDogcm9vdC5jbGllbnRIZWlnaHQsXG5cdFx0ZmxleERpcmVjdGlvbjogd2luLmdldENvbXB1dGVkU3R5bGUocm9vdCkuZmxleERpcmVjdGlvbixcblx0XHRpbm5lckNoaWxkQ291bnQ6IGlubmVyLmNoaWxkcmVuLmxlbmd0aCxcblx0XHRsYWJlbFBhdHRlcm5zOiBMQUJFTF9QQVRURVJOUyxcblx0XHR1bnNlbmRWYXJpYW50c0NvdW50OiBVTlNFTkRfVEVYVF9WQVJJQU5UUy5sZW5ndGgsXG5cdFx0cm93cyxcblx0fVxufVxuXG4vKipcbiAqIEBwYXJhbSB7RWxlbWVudHxudWxsfHVuZGVmaW5lZH0gZWxlbWVudFxuICogQHJldHVybnMge29iamVjdHxudWxsfVxuICovXG5mdW5jdGlvbiBkZXNjcmliZUVsZW1lbnQoZWxlbWVudCkge1xuXHRpZighZWxlbWVudCkge1xuXHRcdHJldHVybiBudWxsXG5cdH1cblx0Y29uc3QgcmVjdCA9IGVsZW1lbnQuZ2V0Qm91bmRpbmdDbGllbnRSZWN0Py4oKVxuXHRyZXR1cm4ge1xuXHRcdHRhZzogZWxlbWVudC50YWdOYW1lPy50b0xvd2VyQ2FzZSgpLFxuXHRcdHJvbGU6IGVsZW1lbnQuZ2V0QXR0cmlidXRlPy4oXCJyb2xlXCIpIHx8IG51bGwsXG5cdFx0YXJpYUxhYmVsOiBlbGVtZW50LmdldEF0dHJpYnV0ZT8uKFwiYXJpYS1sYWJlbFwiKSB8fCBlbGVtZW50LnF1ZXJ5U2VsZWN0b3I/LihcIlthcmlhLWxhYmVsXVwiKT8uZ2V0QXR0cmlidXRlKFwiYXJpYS1sYWJlbFwiKSB8fCBudWxsLFxuXHRcdHRleHQ6IChlbGVtZW50LnRleHRDb250ZW50IHx8IFwiXCIpLnJlcGxhY2UoL1xccysvZywgXCIgXCIpLnRyaW0oKS5zbGljZSgwLCA4MCksXG5cdFx0dmlzaWJsZTogcmVjdCA/IHJlY3Qud2lkdGggPiAwICYmIHJlY3QuaGVpZ2h0ID4gMCA6IG51bGwsXG5cdH1cbn1cblxuLyoqXG4gKiBAcGFyYW0ge0VsZW1lbnR9IHJvb3RcbiAqIEByZXR1cm5zIHtzdHJpbmdbXX1cbiAqL1xuZnVuY3Rpb24gY29sbGVjdEFyaWFMYWJlbHMocm9vdCkge1xuXHRjb25zdCBsYWJlbHMgPSBbXVxuXHRmb3IoY29uc3QgZWwgb2Ygcm9vdC5xdWVyeVNlbGVjdG9yQWxsKFwiW2FyaWEtbGFiZWxdXCIpKSB7XG5cdFx0Y29uc3QgbGFiZWwgPSBlbC5nZXRBdHRyaWJ1dGUoXCJhcmlhLWxhYmVsXCIpXG5cdFx0aWYobGFiZWwgJiYgIWxhYmVscy5pbmNsdWRlcyhsYWJlbCkpIHtcblx0XHRcdGxhYmVscy5wdXNoKGxhYmVsKVxuXHRcdH1cblx0fVxuXHRyZXR1cm4gbGFiZWxzXG59XG5cbi8qKlxuICogRXhwbGFpbiB3aHkgYSByb3cgd291bGQgb3Igd291bGQgbm90IGJlIHNlbGVjdGVkL3Vuc2VudC5cbiAqIEBwYXJhbSB7RWxlbWVudH0gcm9vdFxuICogQHJldHVybnMge29iamVjdH1cbiAqL1xuZnVuY3Rpb24gZXhwbGFpblJvdyhyb290KSB7XG5cdGNvbnN0IHdpbiA9IHJvb3Qub3duZXJEb2N1bWVudC5kZWZhdWx0Vmlld1xuXHRjb25zdCBhcmlhID0gWy4uLnJvb3QucXVlcnlTZWxlY3RvckFsbChcIlthcmlhLWxhYmVsXVwiKV0ubWFwKGVsID0+IGVsLmdldEF0dHJpYnV0ZShcImFyaWEtbGFiZWxcIikgfHwgXCJcIilcblx0Y29uc3Qgb3duTGFiZWwgPSBhcmlhLmZpbmQobCA9PiAvXFxiKHlvdSBzZW50fHlvdXIgbWVzc2FnZXx2b3VzIGF2ZXogZW52b3nDqXx2b3RyZSBtZXNzYWdlfHR1IGFzIGVudm95w6l8aGFpIGludmlhdG98dHUgbWVuc2FqZXxlbnZpYXN0ZXxkZWluZSBuYWNocmljaHR8ZHUgaGFzdCBnZXNlbmRldHxzdWEgbWVuc2FnZW18dm9jw6ogZW52aW91KVxcYi9pLnRlc3QobCkpXG5cdGNvbnN0IG90aGVyTGFiZWwgPSBhcmlhLmZpbmQobCA9PiAvXFxiKG1lc3NhZ2UgZGUgfG1lc3NhZ2UgZnJvbSB8bWVuc2FqZSBkZSB8bWVuc2FnZW0gZGUgfG5hY2hyaWNodCB2b24gKS9pLnRlc3QobCkpXG5cdGNvbnN0IHRleHQgPSAocm9vdC50ZXh0Q29udGVudCB8fCBcIlwiKS5yZXBsYWNlKC9cXHMrL2csIFwiIFwiKS50cmltKClcblx0Y29uc3QgbGF5b3V0SGl0cyA9IFtdXG5cdGNvbnN0IHEgPSBbeyBub2RlOiByb290LCBkZXB0aDogMCB9XVxuXHR3aGlsZShxLmxlbmd0aCkge1xuXHRcdGNvbnN0IHsgbm9kZSwgZGVwdGggfSA9IHEuc2hpZnQoKVxuXHRcdGNvbnN0IHN0eWxlID0gd2luLmdldENvbXB1dGVkU3R5bGUobm9kZSlcblx0XHRpZihbXCJmbGV4LWVuZFwiLFwiZW5kXCIsXCJmbG93LWVuZFwiXS5pbmNsdWRlcyhzdHlsZS5qdXN0aWZ5Q29udGVudCkpIGxheW91dEhpdHMucHVzaCh7IGRlcHRoLCBwcm9wOiBcImp1c3RpZnlDb250ZW50XCIsIHZhbHVlOiBzdHlsZS5qdXN0aWZ5Q29udGVudCB9KVxuXHRcdGlmKFtcImZsZXgtZW5kXCIsXCJlbmRcIixcImZsb3ctZW5kXCJdLmluY2x1ZGVzKHN0eWxlLmFsaWduU2VsZikpIGxheW91dEhpdHMucHVzaCh7IGRlcHRoLCBwcm9wOiBcImFsaWduU2VsZlwiLCB2YWx1ZTogc3R5bGUuYWxpZ25TZWxmIH0pXG5cdFx0aWYoc3R5bGUubWFyZ2luTGVmdCA9PT0gXCJhdXRvXCIgJiYgc3R5bGUubWFyZ2luUmlnaHQgIT09IFwiYXV0b1wiKSBsYXlvdXRIaXRzLnB1c2goeyBkZXB0aCwgcHJvcDogXCJtYXJnaW5MZWZ0XCIsIHZhbHVlOiBcImF1dG9cIiB9KVxuXHRcdGlmKGRlcHRoIDwgMTApIGZvcihjb25zdCBjaGlsZCBvZiBub2RlLmNoaWxkcmVuKSBxLnB1c2goeyBub2RlOiBjaGlsZCwgZGVwdGg6IGRlcHRoICsgMSB9KVxuXHR9XG5cdGNvbnN0IGFjdGlvbkJ1dHRvbiA9IGZpbmRBY3Rpb25CdXR0b24ocm9vdClcblx0Y29uc3QgbWVudUl0ZW0gPSBmaW5kVW5zZW5kTWVudUl0ZW0ocm9vdC5vd25lckRvY3VtZW50KVxuXHRjb25zdCBzZW50QnlDdXJyZW50VXNlciA9IGlzU2VudEJ5Q3VycmVudFVzZXIocm9vdCwgd2luKVxuXHRjb25zdCByZWFzb25zID0gW11cblx0aWYob3duTGFiZWwpIHJlYXNvbnMucHVzaCh7IHNpZ25hbDogXCJvd24tYXJpYS1sYWJlbFwiLCB2YWx1ZTogb3duTGFiZWwgfSlcblx0aWYob3RoZXJMYWJlbCkgcmVhc29ucy5wdXNoKHsgc2lnbmFsOiBcIm90aGVyLWFyaWEtbGFiZWxcIiwgdmFsdWU6IG90aGVyTGFiZWwsIGJsb2NrczogIW93bkxhYmVsIH0pXG5cdGlmKC9cXGIoeW91IHNlbnR8dm91cyBhdmV6IGVudm95w6kpXFxiL2kudGVzdCh0ZXh0LnNsaWNlKDAsMTIwKSkpIHJlYXNvbnMucHVzaCh7IHNpZ25hbDogXCJvd24tdGV4dFwiIH0pXG5cdGZvcihjb25zdCBoIG9mIGxheW91dEhpdHMpIHJlYXNvbnMucHVzaCh7IHNpZ25hbDogXCJsYXlvdXRcIiwgLi4uaCwgYmxvY2tzOiBCb29sZWFuKG90aGVyTGFiZWwpICYmICFvd25MYWJlbCB9KVxuXHRpZihyZWFzb25zLmxlbmd0aCA9PT0gMCkgcmVhc29ucy5wdXNoKHsgc2lnbmFsOiBcIm5vLW1hdGNoXCIgfSlcblx0cmV0dXJuIHtcblx0XHRzZW50QnlDdXJyZW50VXNlcixcblx0XHRzZWxlY3RlZEZvclVuc2VuZDogc2VudEJ5Q3VycmVudFVzZXIgJiYgIXJvb3QuaGFzQXR0cmlidXRlKFwiZGF0YS1pZG11LWlnbm9yZVwiKSAmJiAhcm9vdC5oYXNBdHRyaWJ1dGUoXCJkYXRhLWlkbXUtdW5zZW50XCIpLFxuXHRcdGlnbm9yZWQ6IHJvb3QuaGFzQXR0cmlidXRlKFwiZGF0YS1pZG11LWlnbm9yZVwiKSxcblx0XHR1bnNlbnQ6IHJvb3QuaGFzQXR0cmlidXRlKFwiZGF0YS1pZG11LXVuc2VudFwiKSxcblx0XHRhY3Rpb25CdXR0b246IGRlc2NyaWJlRWxlbWVudChhY3Rpb25CdXR0b24pLFxuXHRcdHVuc2VuZE1lbnVJdGVtVmlzaWJsZTogZGVzY3JpYmVFbGVtZW50KG1lbnVJdGVtKSxcblx0XHRyZWFzb25zLFxuXHRcdGFyaWFMYWJlbHM6IGFyaWEuc2xpY2UoMCwgMjApLFxuXHRcdHRleHRQcmV2aWV3OiB0ZXh0LnNsaWNlKDAsIDEyMCksXG5cdH1cbn1cblxuZnVuY3Rpb24gZXhwbGFpblNjYW4odGhyZWFkKSB7XG5cdGlmKCF0aHJlYWQ/Lm1lc3NhZ2VzV3JhcHBlcj8ucm9vdCkgcmV0dXJuIHsgZXJyb3I6IFwiTm8gdGhyZWFkIGF2YWlsYWJsZVwiIH1cblx0Y29uc3Qgcm9vdCA9IHRocmVhZC5tZXNzYWdlc1dyYXBwZXIucm9vdFxuXHRjb25zdCBpbm5lciA9IGdldE1lc3NhZ2VzSW5uZXJDb250YWluZXIocm9vdClcblx0cmV0dXJuIFsuLi5pbm5lci5jaGlsZHJlbl0uc2xpY2UoMCwgNTApLm1hcCgocm93LCBpKSA9PiAoeyBpbmRleDogaSwgLi4uZXhwbGFpblJvdyhyb3cpIH0pKVxufVxuXG4vKipcbiAqIEluc3RhbGwgd2luZG93Ll9faWRtdURlYnVnIGZvciBtYW51YWwgY29uc29sZSBkZWJ1Z2dpbmcuXG4gKlxuICogQHBhcmFtIHtXaW5kb3d9IHdpbmRvd1xuICogQHBhcmFtIHtvYmplY3R9IGN0eFxuICogQHBhcmFtIHtEZWJ1Z0xvZ30gY3R4LmxvZ1xuICogQHBhcmFtIHsoKSA9PiBvYmplY3R8bnVsbH0gY3R4LmdldFRocmVhZFxuICogQHJldHVybnMge29iamVjdH1cbiAqL1xuZnVuY3Rpb24gaW5zdGFsbERlYnVnR2xvYmFsKHdpbmRvdywgeyBsb2csIGdldFRocmVhZCB9KSB7XG5cdGNvbnN0IGFwaSA9IHtcblx0XHR2ZXJzaW9uOiAxLFxuXHRcdGxvZyxcblx0XHRnZXRFbnRyaWVzOiAoKSA9PiBsb2cuZW50cmllcy5zbGljZSgpLFxuXHRcdGZvcm1hdFRleHQ6ICgpID0+IGxvZy5mb3JtYXRUZXh0KCksXG5cdFx0Y2xlYXI6ICgpID0+IGxvZy5jbGVhcigpLFxuXHRcdHNuYXBzaG90VGhyZWFkOiAoKSA9PiBzbmFwc2hvdFRocmVhZChnZXRUaHJlYWQoKSksXG5cdFx0c25hcHNob3RWaXNpYmxlUm93czogKCkgPT4ge1xuXHRcdFx0Y29uc3QgdGhyZWFkID0gZ2V0VGhyZWFkKClcblx0XHRcdGlmKCF0aHJlYWQ/Lm1lc3NhZ2VzV3JhcHBlcj8ucm9vdCkge1xuXHRcdFx0XHRyZXR1cm4geyBlcnJvcjogXCJObyB0aHJlYWQgYXZhaWxhYmxlXCIgfVxuXHRcdFx0fVxuXHRcdFx0Y29uc3Qgcm9vdCA9IHRocmVhZC5tZXNzYWdlc1dyYXBwZXIucm9vdFxuXHRcdFx0Y29uc3QgaW5uZXIgPSBnZXRNZXNzYWdlc0lubmVyQ29udGFpbmVyKHJvb3QpXG5cdFx0XHRyZXR1cm4gWy4uLmlubmVyLmNoaWxkcmVuXVxuXHRcdFx0XHQuZmlsdGVyKGVsID0+IGVsLmdldEJvdW5kaW5nQ2xpZW50UmVjdCgpLmhlaWdodCA+IDApXG5cdFx0XHRcdC5zbGljZSgwLCAyMClcblx0XHRcdFx0Lm1hcChzbmFwc2hvdE1lc3NhZ2VSb3cpXG5cdFx0fSxcblx0XHRoaWdobGlnaHRBY3Rpb25CdXR0b25zOiAoKSA9PiB7XG5cdFx0XHRjb25zdCB0aHJlYWQgPSBnZXRUaHJlYWQoKVxuXHRcdFx0aWYoIXRocmVhZD8ubWVzc2FnZXNXcmFwcGVyPy5yb290KSB7XG5cdFx0XHRcdHJldHVybiAwXG5cdFx0XHR9XG5cdFx0XHRjb25zdCByb290ID0gdGhyZWFkLm1lc3NhZ2VzV3JhcHBlci5yb290XG5cdFx0XHRjb25zdCBpbm5lciA9IGdldE1lc3NhZ2VzSW5uZXJDb250YWluZXIocm9vdClcblx0XHRcdGxldCBjb3VudCA9IDBcblx0XHRcdGZvcihjb25zdCByb3cgb2YgaW5uZXIuY2hpbGRyZW4pIHtcblx0XHRcdFx0Y29uc3QgYnRuID0gZmluZEFjdGlvbkJ1dHRvbihyb3cpXG5cdFx0XHRcdGlmKGJ0bikge1xuXHRcdFx0XHRcdGJ0bi5zdHlsZS5vdXRsaW5lID0gXCIzcHggc29saWQgI2ZmMDBmZlwiXG5cdFx0XHRcdFx0YnRuLnN0eWxlLm91dGxpbmVPZmZzZXQgPSBcIjJweFwiXG5cdFx0XHRcdFx0Y291bnQrK1xuXHRcdFx0XHR9XG5cdFx0XHR9XG5cdFx0XHRsb2cuaW5mbyhcIkhpZ2hsaWdodGVkIGFjdGlvbiBidXR0b25zXCIsIHsgY291bnQgfSlcblx0XHRcdHJldHVybiBjb3VudFxuXHRcdH0sXG5cdFx0cHJvYmVTZWxlY3RvcnM6ICgpID0+IHtcblx0XHRcdGNvbnN0IHRocmVhZCA9IGdldFRocmVhZCgpXG5cdFx0XHRjb25zdCByb290ID0gdGhyZWFkPy5tZXNzYWdlc1dyYXBwZXI/LnJvb3Rcblx0XHRcdGlmKCFyb290KSB7XG5cdFx0XHRcdHJldHVybiB7IGVycm9yOiBcIk5vIHRocmVhZCBhdmFpbGFibGVcIiB9XG5cdFx0XHR9XG5cdFx0XHRjb25zdCBpbm5lciA9IGdldE1lc3NhZ2VzSW5uZXJDb250YWluZXIocm9vdClcblx0XHRcdGNvbnN0IHJvd3MgPSBbLi4uaW5uZXIuY2hpbGRyZW5dLnNsaWNlKDAsIDEwKVxuXHRcdFx0cmV0dXJuIHJvd3MubWFwKChyb3csIGluZGV4KSA9PiB7XG5cdFx0XHRcdGNvbnN0IGFyaWEgPSBbLi4ucm93LnF1ZXJ5U2VsZWN0b3JBbGwoXCJbYXJpYS1sYWJlbF1cIildLm1hcChlbCA9PiBlbC5nZXRBdHRyaWJ1dGUoXCJhcmlhLWxhYmVsXCIpKVxuXHRcdFx0XHRjb25zdCBoYXNNZW51ID0gQm9vbGVhbihyb3cucXVlcnlTZWxlY3RvcihcIltyb2xlPWJ1dHRvbl1bYXJpYS1oYXNwb3B1cD0nbWVudSddLCBidXR0b25bYXJpYS1oYXNwb3B1cD0nbWVudSddXCIpKVxuXHRcdFx0XHRyZXR1cm4ge1xuXHRcdFx0XHRcdGluZGV4LFxuXHRcdFx0XHRcdHNlbnRCeUN1cnJlbnRVc2VyOiBpc1NlbnRCeUN1cnJlbnRVc2VyKHJvdywgcm93Lm93bmVyRG9jdW1lbnQuZGVmYXVsdFZpZXcpLFxuXHRcdFx0XHRcdGFjdGlvbkJ1dHRvbjogZGVzY3JpYmVFbGVtZW50KGZpbmRBY3Rpb25CdXR0b24ocm93KSksXG5cdFx0XHRcdFx0aGFzTWVudUFyaWFIYXNwb3B1cDogaGFzTWVudSxcblx0XHRcdFx0XHRhcmlhTGFiZWxzOiBhcmlhLnNsaWNlKDAsIDE1KSxcblx0XHRcdFx0XHR0ZXh0OiAocm93LnRleHRDb250ZW50IHx8IFwiXCIpLnJlcGxhY2UoL1xccysvZywgXCIgXCIpLnRyaW0oKS5zbGljZSgwLCA4MCksXG5cdFx0XHRcdH1cblx0XHRcdH0pXG5cdFx0fSxcblx0XHRwcm9iZVVuc2VuZE1lbnU6ICgpID0+IHtcblx0XHRcdGNvbnN0IGl0ZW0gPSBmaW5kVW5zZW5kTWVudUl0ZW0od2luZG93LmRvY3VtZW50KVxuXHRcdFx0Y29uc3QgbWVudXMgPSBbLi4ud2luZG93LmRvY3VtZW50LnF1ZXJ5U2VsZWN0b3JBbGwoXCJbcm9sZT1tZW51XSwgW3JvbGU9bWVudWl0ZW1dLCBbcm9sZT1kaWFsb2ddOm5vdCguaWRtdS11aSlcIildXG5cdFx0XHRcdC5tYXAoZWwgPT4gKHsgcm9sZTogZWwuZ2V0QXR0cmlidXRlKFwicm9sZVwiKSwgdGV4dDogKGVsLnRleHRDb250ZW50IHx8IFwiXCIpLnJlcGxhY2UoL1xccysvZywgXCIgXCIpLnRyaW0oKS5zbGljZSgwLCAxMjApIH0pKVxuXHRcdFx0cmV0dXJuIHsgZm91bmQ6IGRlc2NyaWJlRWxlbWVudChpdGVtKSwgbWVudXMgfVxuXHRcdH0sXG5cdFx0ZXhwbGFpblJvdzogKGVsKSA9PiBleHBsYWluUm93KGVsKSxcblx0XHRleHBsYWluU2NhbjogKCkgPT4gZXhwbGFpblNjYW4oZ2V0VGhyZWFkKCkpLFxuXHRcdGhlbHA6ICgpID0+IFtcblx0XHRcdFwiX19pZG11RGVidWcuZ2V0RW50cmllcygpIC0gZGVidWcgbG9nIGVudHJpZXNcIixcblx0XHRcdFwiX19pZG11RGVidWcuZm9ybWF0VGV4dCgpIC0gbG9nIGFzIHBsYWluIHRleHRcIixcblx0XHRcdFwiX19pZG11RGVidWcuc25hcHNob3RUaHJlYWQoKSAtIHRocmVhZC9jb250YWluZXIvcm93IHNuYXBzaG90XCIsXG5cdFx0XHRcIl9faWRtdURlYnVnLnNuYXBzaG90VmlzaWJsZVJvd3MoKSAtIHZpc2libGUgcm93cyBvbmx5XCIsXG5cdFx0XHRcIl9faWRtdURlYnVnLmhpZ2hsaWdodEFjdGlvbkJ1dHRvbnMoKSAtIG91dGxpbmUgZGV0ZWN0ZWQgYWN0aW9uIGJ1dHRvbnNcIixcblx0XHRcdFwiX19pZG11RGVidWcucHJvYmVTZWxlY3RvcnMoKSAtIHBlci1yb3cgc2VsZWN0b3IgcHJvYmUgZm9yIHRvcCAxMCByb3dzXCIsXG5cdFx0XHRcIl9faWRtdURlYnVnLnByb2JlVW5zZW5kTWVudSgpIC0gaW5zcGVjdCBjdXJyZW50bHkgb3BlbiBtZW51cy9kaWFsb2dzIGZvciB1bnNlbmQgaXRlbVwiLFxuXHRcdFx0XCJfX2lkbXVEZWJ1Zy5leHBsYWluUm93KGVsKSAtIHdoeSBhIHJvdyBpcy9pc24ndCBzZWxlY3RlZCBmb3IgdW5zZW5kXCIsXG5cdFx0XHRcIl9faWRtdURlYnVnLmV4cGxhaW5TY2FuKCkgLSBleHBsYWluIHNlbGVjdGlvbiBmb3IgdG9wIHJvd3NcIixcblx0XHRcdFwiX19pZG11RGVidWcuY2xlYXIoKSAtIGNsZWFyIGRlYnVnIGxvZ1wiLFxuXHRcdF0uam9pbihcIlxcblwiKSxcblx0fVxuXHR3aW5kb3cuX19pZG11RGVidWcgPSBhcGlcblx0bG9nLmluZm8oXCJEZWJ1ZyBBUEkgaW5zdGFsbGVkIG9uIHdpbmRvdy5fX2lkbXVEZWJ1Z1wiLCB7IGhlbHA6IGFwaS5oZWxwKCkgfSlcblx0cmV0dXJuIGFwaVxufVxuIiwiLyoqIEBtb2R1bGUgdG91ciBJbnRlcmFjdGl2ZSBzcG90bGlnaHQgdG91ciBmb3IgbmV3Y29tZXJzLCByZXBsYXlhYmxlIGZyb20gdGhlIG1lbnUgKi9cblxuaW1wb3J0IHsgdCB9IGZyb20gXCIuLi8uLi8uLi8uLi9pMThuL2kxOG4uanNcIlxuaW1wb3J0IHsgYXBwbHlCdXR0b25TdHlsZSwgQlVUVE9OX1NUWUxFIH0gZnJvbSBcIi4vc3R5bGUuanNcIlxuaW1wb3J0IHsgYXBwbHlUaGVtZVZhcnMsIGdldFRoZW1lIH0gZnJvbSBcIi4vdGhlbWUuanNcIlxuaW1wb3J0IHsgZW5zdXJlU3R5bGVzIH0gZnJvbSBcIi4vdWktc3R5bGVzLmpzXCJcbmltcG9ydCB7IGNyZWF0ZUljb24gfSBmcm9tIFwiLi9pY29ucy5qc1wiXG5cbmV4cG9ydCB7IGNyZWF0ZVRvdXIsIHNob3VsZFNob3dUb3VyLCBtYXJrVG91clNlZW4sIFRPVVJfU1RPUkFHRV9LRVksIFRPVVJfTEVHQUNZX1NUT1JBR0VfS0VZLCBUT1VSX1NURVBTIH1cblxuY29uc3QgVE9VUl9TVE9SQUdFX0tFWSA9IFwiaWRtdV90b3VyX3NlZW5fdjFcIlxuY29uc3QgVE9VUl9MRUdBQ1lfU1RPUkFHRV9LRVkgPSBcImlkbXVfb25ib2FyZGluZ19zZWVuX3YxXCJcblxuY29uc3QgVE9VUl9TVEVQUyA9IFtcblx0eyB0YXJnZXQ6IG51bGwsIGljb246IFwic3BhcmtsZXNcIiwgdGl0bGVLZXk6IFwidWkudG91ci5zdGVwMS50aXRsZVwiLCBib2R5S2V5OiBcInVpLnRvdXIuc3RlcDEuYm9keVwiIH0sXG5cdHsgdGFyZ2V0OiBcIiNpZG11LWFjdGlvbi1idXR0b25cIiwgaWNvbjogXCJwbGF5XCIsIHRpdGxlS2V5OiBcInVpLnRvdXIuc3RlcDIudGl0bGVcIiwgYm9keUtleTogXCJ1aS50b3VyLnN0ZXAyLmJvZHlcIiB9LFxuXHR7IHRhcmdldDogXCIjaWRtdS1pbmZvXCIsIGljb246IFwic2NhblwiLCB0aXRsZUtleTogXCJ1aS50b3VyLnN0ZXAzLnRpdGxlXCIsIGJvZHlLZXk6IFwidWkudG91ci5zdGVwMy5ib2R5XCIgfSxcblx0eyB0YXJnZXQ6IFwiI2lkbXUtdG9vbGJhclwiLCBpY29uOiBcInRvdXJcIiwgdGl0bGVLZXk6IFwidWkudG91ci5zdGVwNC50aXRsZVwiLCBib2R5S2V5OiBcInVpLnRvdXIuc3RlcDQuYm9keVwiIH0sXG5cdHsgdGFyZ2V0OiBudWxsLCBpY29uOiBcImNoZWNrXCIsIHRpdGxlS2V5OiBcInVpLnRvdXIuc3RlcDUudGl0bGVcIiwgYm9keUtleTogXCJ1aS50b3VyLnN0ZXA1LmJvZHlcIiB9LFxuXVxuXG5mdW5jdGlvbiBzaG91bGRTaG93VG91cih3aW5kb3cpIHtcblx0dHJ5IHtcblx0XHRjb25zdCBzdG9yYWdlID0gd2luZG93Py5sb2NhbFN0b3JhZ2Vcblx0XHRpZighc3RvcmFnZSkgcmV0dXJuIHRydWVcblx0XHRyZXR1cm4gc3RvcmFnZS5nZXRJdGVtKFRPVVJfU1RPUkFHRV9LRVkpICE9PSBcIjFcIiAmJiBzdG9yYWdlLmdldEl0ZW0oVE9VUl9MRUdBQ1lfU1RPUkFHRV9LRVkpICE9PSBcIjFcIlxuXHR9IGNhdGNoIHtcblx0XHRyZXR1cm4gdHJ1ZVxuXHR9XG59XG5cbmZ1bmN0aW9uIG1hcmtUb3VyU2Vlbih3aW5kb3cpIHtcblx0dHJ5IHtcblx0XHR3aW5kb3c/LmxvY2FsU3RvcmFnZT8uc2V0SXRlbShUT1VSX1NUT1JBR0VfS0VZLCBcIjFcIilcblx0XHR3aW5kb3c/LmxvY2FsU3RvcmFnZT8uc2V0SXRlbShUT1VSX0xFR0FDWV9TVE9SQUdFX0tFWSwgXCIxXCIpXG5cdH0gY2F0Y2gge31cbn1cblxuLyoqXG4gKiBAcGFyYW0ge0RvY3VtZW50fSBkb2N1bWVudFxuICogQHBhcmFtIHtvYmplY3R9ICAgW29wdGlvbnNdXG4gKiBAcGFyYW0ge2Z1bmN0aW9uKHttYXJrU2VlbjogYm9vbGVhbn0pOiB2b2lkfSBbb3B0aW9ucy5vbkNsb3NlXVxuICovXG5mdW5jdGlvbiBjcmVhdGVUb3VyKGRvY3VtZW50LCBvcHRpb25zID0ge30pIHtcblx0ZW5zdXJlU3R5bGVzKGRvY3VtZW50KVxuXHRjb25zdCB3aW5kb3cgPSBkb2N1bWVudC5kZWZhdWx0Vmlld1xuXHRjb25zdCBzdGF0ZSA9IHsgb3BlbjogZmFsc2UsIGluZGV4OiAwLCBwcmV2aW91c0ZvY3VzOiBudWxsIH1cblxuXHRjb25zdCByb290ID0gZG9jdW1lbnQuY3JlYXRlRWxlbWVudChcImRpdlwiKVxuXHRyb290LmlkID0gXCJpZG11LXRvdXJcIlxuXHRyb290LmNsYXNzTmFtZSA9IFwiaWRtdS10b3VyXCJcblx0cm9vdC5zZXRBdHRyaWJ1dGUoXCJyb2xlXCIsIFwiZGlhbG9nXCIpXG5cdHJvb3Quc2V0QXR0cmlidXRlKFwiYXJpYS1tb2RhbFwiLCBcInRydWVcIilcblx0cm9vdC5zZXRBdHRyaWJ1dGUoXCJhcmlhLWxhYmVsbGVkYnlcIiwgXCJpZG11LXRvdXItdGl0bGVcIilcblx0YXBwbHlUaGVtZVZhcnMocm9vdCwgZ2V0VGhlbWUoZG9jdW1lbnQpKVxuXG5cdGNvbnN0IGJhY2tkcm9wID0gZG9jdW1lbnQuY3JlYXRlRWxlbWVudChcImRpdlwiKVxuXHRiYWNrZHJvcC5jbGFzc05hbWUgPSBcImlkbXUtdG91ci1iYWNrZHJvcFwiXG5cdGNvbnN0IHNwb3RsaWdodCA9IGRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoXCJkaXZcIilcblx0c3BvdGxpZ2h0LmNsYXNzTmFtZSA9IFwiaWRtdS10b3VyLXNwb3RsaWdodFwiXG5cdHNwb3RsaWdodC5zZXRBdHRyaWJ1dGUoXCJhcmlhLWhpZGRlblwiLCBcInRydWVcIilcblxuXHRjb25zdCBjYXJkID0gZG9jdW1lbnQuY3JlYXRlRWxlbWVudChcImRpdlwiKVxuXHRjYXJkLmNsYXNzTmFtZSA9IFwiaWRtdS10b3VyLWNhcmRcIlxuXG5cdGNvbnN0IHRvcCA9IGRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoXCJkaXZcIilcblx0dG9wLmNsYXNzTmFtZSA9IFwiaWRtdS10b3VyLXRvcFwiXG5cdGNvbnN0IHN0ZXBMYWJlbCA9IGRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoXCJzcGFuXCIpXG5cdHN0ZXBMYWJlbC5pZCA9IFwiaWRtdS10b3VyLXN0ZXAtbGFiZWxcIlxuXHRzdGVwTGFiZWwuY2xhc3NOYW1lID0gXCJpZG11LXRvdXItc3RlcC1sYWJlbFwiXG5cdGNvbnN0IHNraXAgPSBkb2N1bWVudC5jcmVhdGVFbGVtZW50KFwiYnV0dG9uXCIpXG5cdHNraXAuaWQgPSBcImlkbXUtdG91ci1za2lwXCJcblx0c2tpcC5jbGFzc05hbWUgPSBcImlkbXUtdG91ci1za2lwXCJcblx0c2tpcC50eXBlID0gXCJidXR0b25cIlxuXHRza2lwLnRleHRDb250ZW50ID0gdChcInVpLnRvdXJTa2lwXCIpXG5cdHNraXAuYWRkRXZlbnRMaXN0ZW5lcihcImNsaWNrXCIsICgpID0+IGNsb3NlKHRydWUpKVxuXHR0b3AuYXBwZW5kKHN0ZXBMYWJlbCwgc2tpcClcblxuXHRjb25zdCBoZWFkID0gZG9jdW1lbnQuY3JlYXRlRWxlbWVudChcImRpdlwiKVxuXHRoZWFkLmNsYXNzTmFtZSA9IFwiaWRtdS10b3VyLWhlYWRcIlxuXHRjb25zdCBpY29uV3JhcCA9IGRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoXCJzcGFuXCIpXG5cdGljb25XcmFwLmNsYXNzTmFtZSA9IFwiaWRtdS10b3VyLWljb25cIlxuXHRpY29uV3JhcC5zZXRBdHRyaWJ1dGUoXCJhcmlhLWhpZGRlblwiLCBcInRydWVcIilcblx0Y29uc3QgdGl0bGUgPSBkb2N1bWVudC5jcmVhdGVFbGVtZW50KFwiaDJcIilcblx0dGl0bGUuaWQgPSBcImlkbXUtdG91ci10aXRsZVwiXG5cdHRpdGxlLmNsYXNzTmFtZSA9IFwiaWRtdS10b3VyLXRpdGxlXCJcblx0aGVhZC5hcHBlbmQoaWNvbldyYXAsIHRpdGxlKVxuXG5cdGNvbnN0IGJvZHkgPSBkb2N1bWVudC5jcmVhdGVFbGVtZW50KFwicFwiKVxuXHRib2R5LmlkID0gXCJpZG11LXRvdXItYm9keVwiXG5cdGJvZHkuY2xhc3NOYW1lID0gXCJpZG11LXRvdXItYm9keVwiXG5cblx0Y29uc3QgZG90cyA9IGRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoXCJkaXZcIilcblx0ZG90cy5jbGFzc05hbWUgPSBcImlkbXUtdG91ci1kb3RzXCJcblx0ZG90cy5zZXRBdHRyaWJ1dGUoXCJyb2xlXCIsIFwiZ3JvdXBcIilcblx0ZG90cy5zZXRBdHRyaWJ1dGUoXCJhcmlhLWxhYmVsXCIsIHQoXCJ1aS50b3VyRG90c1wiKSlcblx0Y29uc3QgZG90QnV0dG9ucyA9IFRPVVJfU1RFUFMubWFwKChzdGVwLCBpbmRleCkgPT4ge1xuXHRcdGNvbnN0IGRvdCA9IGRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoXCJidXR0b25cIilcblx0XHRkb3QudHlwZSA9IFwiYnV0dG9uXCJcblx0XHRkb3QuY2xhc3NOYW1lID0gXCJpZG11LXRvdXItZG90XCJcblx0XHRkb3Quc2V0QXR0cmlidXRlKFwiYXJpYS1sYWJlbFwiLCB0KFwidWkudG91ckdvVG9TdGVwXCIsIHsgc3RlcDogaW5kZXggKyAxIH0pKVxuXHRcdGRvdC5hZGRFdmVudExpc3RlbmVyKFwiY2xpY2tcIiwgKCkgPT4gZ29UbyhpbmRleCkpXG5cdFx0ZG90cy5hcHBlbmQoZG90KVxuXHRcdHJldHVybiBkb3Rcblx0fSlcblxuXHRjb25zdCBmb290ZXIgPSBkb2N1bWVudC5jcmVhdGVFbGVtZW50KFwiZGl2XCIpXG5cdGZvb3Rlci5jbGFzc05hbWUgPSBcImlkbXUtdG91ci1mb290ZXJcIlxuXHRjb25zdCBiYWNrID0gZG9jdW1lbnQuY3JlYXRlRWxlbWVudChcImJ1dHRvblwiKVxuXHRiYWNrLmlkID0gXCJpZG11LXRvdXItYmFja1wiXG5cdGJhY2sudGV4dENvbnRlbnQgPSB0KFwidWkudG91ckJhY2tcIilcblx0YXBwbHlCdXR0b25TdHlsZShiYWNrLCBCVVRUT05fU1RZTEUuU0VDT05EQVJZKVxuXHRiYWNrLmFkZEV2ZW50TGlzdGVuZXIoXCJjbGlja1wiLCAoKSA9PiBiYWNrU3RlcCgpKVxuXHRjb25zdCBjb3VudGVyID0gZG9jdW1lbnQuY3JlYXRlRWxlbWVudChcInNwYW5cIilcblx0Y291bnRlci5pZCA9IFwiaWRtdS10b3VyLWNvdW50ZXJcIlxuXHRjb3VudGVyLmNsYXNzTmFtZSA9IFwiaWRtdS10b3VyLWNvdW50ZXJcIlxuXHRjb25zdCBuZXh0ID0gZG9jdW1lbnQuY3JlYXRlRWxlbWVudChcImJ1dHRvblwiKVxuXHRuZXh0LmlkID0gXCJpZG11LXRvdXItbmV4dFwiXG5cdG5leHQudGV4dENvbnRlbnQgPSB0KFwidWkudG91ck5leHRcIilcblx0YXBwbHlCdXR0b25TdHlsZShuZXh0LCBCVVRUT05fU1RZTEUuUFJJTUFSWSlcblx0bmV4dC5hZGRFdmVudExpc3RlbmVyKFwiY2xpY2tcIiwgKCkgPT4gbmV4dFN0ZXAoKSlcblx0Zm9vdGVyLmFwcGVuZChiYWNrLCBjb3VudGVyLCBuZXh0KVxuXG5cdGNhcmQuYXBwZW5kKHRvcCwgaGVhZCwgYm9keSwgZG90cywgZm9vdGVyKVxuXHRyb290LmFwcGVuZChiYWNrZHJvcCwgc3BvdGxpZ2h0LCBjYXJkKVxuXG5cdGZ1bmN0aW9uIHJlcG9zaXRpb24oKSB7XG5cdFx0aWYoIXN0YXRlLm9wZW4pIHJldHVyblxuXHRcdGNvbnN0IHN0ZXAgPSBUT1VSX1NURVBTW3N0YXRlLmluZGV4XVxuXHRcdGNvbnN0IHRhcmdldCA9IHN0ZXAudGFyZ2V0ID8gZG9jdW1lbnQucXVlcnlTZWxlY3RvcihzdGVwLnRhcmdldCkgOiBudWxsXG5cdFx0Y29uc3QgcmVjdCA9IHRhcmdldD8uZ2V0Qm91bmRpbmdDbGllbnRSZWN0Py4oKVxuXHRcdGNvbnN0IGhhc1RhcmdldCA9IEJvb2xlYW4ocmVjdCAmJiByZWN0LndpZHRoID4gMCAmJiByZWN0LmhlaWdodCA+IDApXG5cdFx0cm9vdC5jbGFzc0xpc3QudG9nZ2xlKFwiaWRtdS10b3VyLS1jZW50ZXJlZFwiLCAhaGFzVGFyZ2V0KVxuXHRcdGlmKCFoYXNUYXJnZXQpIHtcblx0XHRcdHNwb3RsaWdodC5zdHlsZS5kaXNwbGF5ID0gXCJub25lXCJcblx0XHRcdGNhcmQuc3R5bGUubGVmdCA9IFwiNTAlXCJcblx0XHRcdGNhcmQuc3R5bGUudG9wID0gXCI1MCVcIlxuXHRcdFx0Y2FyZC5zdHlsZS50cmFuc2Zvcm0gPSBcInRyYW5zbGF0ZSgtNTAlLCAtNTAlKVwiXG5cdFx0XHRyZXR1cm5cblx0XHR9XG5cdFx0Y29uc3QgcGFkZGluZyA9IDhcblx0XHRzcG90bGlnaHQuc3R5bGUuZGlzcGxheSA9IFwiYmxvY2tcIlxuXHRcdHNwb3RsaWdodC5zdHlsZS5sZWZ0ID0gYCR7TWF0aC5tYXgoNCwgcmVjdC5sZWZ0IC0gcGFkZGluZyl9cHhgXG5cdFx0c3BvdGxpZ2h0LnN0eWxlLnRvcCA9IGAke01hdGgubWF4KDQsIHJlY3QudG9wIC0gcGFkZGluZyl9cHhgXG5cdFx0c3BvdGxpZ2h0LnN0eWxlLndpZHRoID0gYCR7cmVjdC53aWR0aCArIHBhZGRpbmcgKiAyfXB4YFxuXHRcdHNwb3RsaWdodC5zdHlsZS5oZWlnaHQgPSBgJHtyZWN0LmhlaWdodCArIHBhZGRpbmcgKiAyfXB4YFxuXHRcdGNvbnN0IHZ3ID0gd2luZG93Py5pbm5lcldpZHRoIHx8IGRvY3VtZW50LmRvY3VtZW50RWxlbWVudD8uY2xpZW50V2lkdGggfHwgMTAyNFxuXHRcdGNvbnN0IHZoID0gd2luZG93Py5pbm5lckhlaWdodCB8fCBkb2N1bWVudC5kb2N1bWVudEVsZW1lbnQ/LmNsaWVudEhlaWdodCB8fCA3Njhcblx0XHRjb25zdCBjYXJkV2lkdGggPSBjYXJkLm9mZnNldFdpZHRoIHx8IDQwMFxuXHRcdGNvbnN0IGNhcmRIZWlnaHQgPSBjYXJkLm9mZnNldEhlaWdodCB8fCAyMzBcblx0XHRjb25zdCBnYXAgPSAxOFxuXHRcdGNvbnN0IG1hcmdpbiA9IDE2XG5cdFx0bGV0IGNhcmRMZWZ0XG5cdFx0bGV0IGNhcmRUb3Bcblx0XHRpZihyZWN0LmxlZnQgLSBnYXAgLSBjYXJkV2lkdGggPj0gbWFyZ2luKSB7XG5cdFx0XHRjYXJkTGVmdCA9IHJlY3QubGVmdCAtIGdhcCAtIGNhcmRXaWR0aFxuXHRcdFx0Y2FyZFRvcCA9IHJlY3QudG9wICsgcmVjdC5oZWlnaHQgLyAyIC0gY2FyZEhlaWdodCAvIDJcblx0XHR9IGVsc2UgaWYocmVjdC5yaWdodCArIGdhcCArIGNhcmRXaWR0aCA8PSB2dyAtIG1hcmdpbikge1xuXHRcdFx0Y2FyZExlZnQgPSByZWN0LnJpZ2h0ICsgZ2FwXG5cdFx0XHRjYXJkVG9wID0gcmVjdC50b3AgKyByZWN0LmhlaWdodCAvIDIgLSBjYXJkSGVpZ2h0IC8gMlxuXHRcdH0gZWxzZSBpZihyZWN0LmJvdHRvbSArIGdhcCArIGNhcmRIZWlnaHQgPD0gdmggLSBtYXJnaW4pIHtcblx0XHRcdGNhcmRUb3AgPSByZWN0LmJvdHRvbSArIGdhcFxuXHRcdFx0Y2FyZExlZnQgPSByZWN0LnJpZ2h0IC0gY2FyZFdpZHRoXG5cdFx0fSBlbHNlIGlmKHJlY3QudG9wIC0gZ2FwIC0gY2FyZEhlaWdodCA+PSBtYXJnaW4pIHtcblx0XHRcdGNhcmRUb3AgPSByZWN0LnRvcCAtIGdhcCAtIGNhcmRIZWlnaHRcblx0XHRcdGNhcmRMZWZ0ID0gcmVjdC5yaWdodCAtIGNhcmRXaWR0aFxuXHRcdH0gZWxzZSB7XG5cdFx0XHRjYXJkVG9wID0gcmVjdC50b3AgKyByZWN0LmhlaWdodCAvIDIgLSBjYXJkSGVpZ2h0IC8gMlxuXHRcdFx0Y2FyZExlZnQgPSAodncgLSBjYXJkV2lkdGgpIC8gMlxuXHRcdH1cblx0XHRjYXJkTGVmdCA9IE1hdGgubWF4KG1hcmdpbiwgTWF0aC5taW4oY2FyZExlZnQsIHZ3IC0gbWFyZ2luIC0gY2FyZFdpZHRoKSlcblx0XHRjYXJkVG9wID0gTWF0aC5tYXgobWFyZ2luLCBNYXRoLm1pbihjYXJkVG9wLCB2aCAtIG1hcmdpbiAtIGNhcmRIZWlnaHQpKVxuXHRcdGNhcmQuc3R5bGUubGVmdCA9IGAke2NhcmRMZWZ0fXB4YFxuXHRcdGNhcmQuc3R5bGUudG9wID0gYCR7Y2FyZFRvcH1weGBcblx0XHRjYXJkLnN0eWxlLnRyYW5zZm9ybSA9IFwibm9uZVwiXG5cdH1cblxuXHRmdW5jdGlvbiBnb1RvKGluZGV4KSB7XG5cdFx0c3RhdGUuaW5kZXggPSBNYXRoLm1heCgwLCBNYXRoLm1pbihUT1VSX1NURVBTLmxlbmd0aCAtIDEsIGluZGV4KSlcblx0XHRjb25zdCBzdGVwID0gVE9VUl9TVEVQU1tzdGF0ZS5pbmRleF1cblx0XHRzdGVwTGFiZWwudGV4dENvbnRlbnQgPSB0KFwidWkudG91clN0ZXBcIiwgeyBjdXJyZW50OiBzdGF0ZS5pbmRleCArIDEsIHRvdGFsOiBUT1VSX1NURVBTLmxlbmd0aCB9KVxuXHRcdHRpdGxlLnRleHRDb250ZW50ID0gdChzdGVwLnRpdGxlS2V5KVxuXHRcdGJvZHkudGV4dENvbnRlbnQgPSB0KHN0ZXAuYm9keUtleSlcblx0XHRpY29uV3JhcC5yZXBsYWNlQ2hpbGRyZW4oY3JlYXRlSWNvbihkb2N1bWVudCwgc3RlcC5pY29uKSlcblx0XHRkb3RCdXR0b25zLmZvckVhY2goKGRvdCwgZG90SW5kZXgpID0+IHtcblx0XHRcdGlmKGRvdEluZGV4ID09PSBzdGF0ZS5pbmRleCkge1xuXHRcdFx0XHRkb3Quc2V0QXR0cmlidXRlKFwiYXJpYS1jdXJyZW50XCIsIFwic3RlcFwiKVxuXHRcdFx0fSBlbHNlIHtcblx0XHRcdFx0ZG90LnJlbW92ZUF0dHJpYnV0ZShcImFyaWEtY3VycmVudFwiKVxuXHRcdFx0fVxuXHRcdH0pXG5cdFx0YmFjay5kaXNhYmxlZCA9IHN0YXRlLmluZGV4ID09PSAwXG5cdFx0bmV4dC50ZXh0Q29udGVudCA9IHN0YXRlLmluZGV4ID09PSBUT1VSX1NURVBTLmxlbmd0aCAtIDEgPyB0KFwidWkudG91ckZpbmlzaFwiKSA6IHQoXCJ1aS50b3VyTmV4dFwiKVxuXHRcdGNvdW50ZXIudGV4dENvbnRlbnQgPSBgJHtzdGF0ZS5pbmRleCArIDF9IC8gJHtUT1VSX1NURVBTLmxlbmd0aH1gXG5cdFx0cmVwb3NpdGlvbigpXG5cdFx0bmV4dC5mb2N1cz8uKClcblx0fVxuXG5cdGZ1bmN0aW9uIG5leHRTdGVwKCkge1xuXHRcdGlmKHN0YXRlLmluZGV4ID49IFRPVVJfU1RFUFMubGVuZ3RoIC0gMSkge1xuXHRcdFx0Y2xvc2UodHJ1ZSlcblx0XHR9IGVsc2Uge1xuXHRcdFx0Z29UbyhzdGF0ZS5pbmRleCArIDEpXG5cdFx0fVxuXHR9XG5cblx0ZnVuY3Rpb24gYmFja1N0ZXAoKSB7XG5cdFx0aWYoc3RhdGUuaW5kZXggPiAwKSBnb1RvKHN0YXRlLmluZGV4IC0gMSlcblx0fVxuXG5cdGZ1bmN0aW9uIG9uS2V5RG93bihldmVudCkge1xuXHRcdGlmKCFzdGF0ZS5vcGVuKSByZXR1cm5cblx0XHRpZihldmVudC5rZXkgPT09IFwiRXNjYXBlXCIpIHtcblx0XHRcdGV2ZW50LnByZXZlbnREZWZhdWx0KClcblx0XHRcdGV2ZW50LnN0b3BQcm9wYWdhdGlvbigpXG5cdFx0XHRjbG9zZSh0cnVlKVxuXHRcdFx0cmV0dXJuXG5cdFx0fVxuXHRcdGlmKGV2ZW50LmtleSA9PT0gXCJBcnJvd1JpZ2h0XCIpIHtcblx0XHRcdGV2ZW50LnByZXZlbnREZWZhdWx0KClcblx0XHRcdGV2ZW50LnN0b3BQcm9wYWdhdGlvbigpXG5cdFx0XHRuZXh0U3RlcCgpXG5cdFx0XHRyZXR1cm5cblx0XHR9XG5cdFx0aWYoZXZlbnQua2V5ID09PSBcIkFycm93TGVmdFwiKSB7XG5cdFx0XHRldmVudC5wcmV2ZW50RGVmYXVsdCgpXG5cdFx0XHRldmVudC5zdG9wUHJvcGFnYXRpb24oKVxuXHRcdFx0YmFja1N0ZXAoKVxuXHRcdFx0cmV0dXJuXG5cdFx0fVxuXHRcdGlmKGV2ZW50LmtleSA9PT0gXCJUYWJcIikge1xuXHRcdFx0Y29uc3QgZm9jdXNhYmxlcyA9IFsuLi5jYXJkLnF1ZXJ5U2VsZWN0b3JBbGwoXCJidXR0b246bm90KFtkaXNhYmxlZF0pXCIpXVxuXHRcdFx0aWYoZm9jdXNhYmxlcy5sZW5ndGggPT09IDApIHJldHVyblxuXHRcdFx0Y29uc3QgZmlyc3QgPSBmb2N1c2FibGVzWzBdXG5cdFx0XHRjb25zdCBsYXN0ID0gZm9jdXNhYmxlc1tmb2N1c2FibGVzLmxlbmd0aCAtIDFdXG5cdFx0XHRjb25zdCBhY3RpdmUgPSBkb2N1bWVudC5hY3RpdmVFbGVtZW50XG5cdFx0XHRpZihldmVudC5zaGlmdEtleSAmJiAoYWN0aXZlID09PSBmaXJzdCB8fCAhY2FyZC5jb250YWlucyhhY3RpdmUpKSkge1xuXHRcdFx0XHRldmVudC5wcmV2ZW50RGVmYXVsdCgpXG5cdFx0XHRcdGxhc3QuZm9jdXMoKVxuXHRcdFx0fSBlbHNlIGlmKCFldmVudC5zaGlmdEtleSAmJiAoYWN0aXZlID09PSBsYXN0IHx8ICFjYXJkLmNvbnRhaW5zKGFjdGl2ZSkpKSB7XG5cdFx0XHRcdGV2ZW50LnByZXZlbnREZWZhdWx0KClcblx0XHRcdFx0Zmlyc3QuZm9jdXMoKVxuXHRcdFx0fVxuXHRcdH1cblx0fVxuXG5cdGZ1bmN0aW9uIG9wZW4oc3RhcnRJbmRleCA9IDApIHtcblx0XHRpZihzdGF0ZS5vcGVuKSByZXR1cm5cblx0XHRzdGF0ZS5vcGVuID0gdHJ1ZVxuXHRcdHN0YXRlLnByZXZpb3VzRm9jdXMgPSBkb2N1bWVudC5hY3RpdmVFbGVtZW50IHx8IG51bGxcblx0XHRpZighcm9vdC5pc0Nvbm5lY3RlZCkgZG9jdW1lbnQuYm9keS5hcHBlbmQocm9vdClcblx0XHR3aW5kb3c/LmFkZEV2ZW50TGlzdGVuZXI/LihcInJlc2l6ZVwiLCByZXBvc2l0aW9uKVxuXHRcdHdpbmRvdz8uYWRkRXZlbnRMaXN0ZW5lcj8uKFwic2Nyb2xsXCIsIHJlcG9zaXRpb24sIHRydWUpXG5cdFx0ZG9jdW1lbnQuYWRkRXZlbnRMaXN0ZW5lcihcImtleWRvd25cIiwgb25LZXlEb3duLCB0cnVlKVxuXHRcdGdvVG8oc3RhcnRJbmRleClcblx0fVxuXG5cdGZ1bmN0aW9uIGNsb3NlKG1hcmtTZWVuID0gdHJ1ZSkge1xuXHRcdGlmKCFzdGF0ZS5vcGVuICYmICFyb290LmlzQ29ubmVjdGVkKSByZXR1cm5cblx0XHRzdGF0ZS5vcGVuID0gZmFsc2Vcblx0XHRpZihtYXJrU2VlbikgbWFya1RvdXJTZWVuKHdpbmRvdylcblx0XHRyb290LnJlbW92ZSgpXG5cdFx0d2luZG93Py5yZW1vdmVFdmVudExpc3RlbmVyPy4oXCJyZXNpemVcIiwgcmVwb3NpdGlvbilcblx0XHR3aW5kb3c/LnJlbW92ZUV2ZW50TGlzdGVuZXI/LihcInNjcm9sbFwiLCByZXBvc2l0aW9uLCB0cnVlKVxuXHRcdGRvY3VtZW50LnJlbW92ZUV2ZW50TGlzdGVuZXIoXCJrZXlkb3duXCIsIG9uS2V5RG93biwgdHJ1ZSlcblx0XHRjb25zdCBmb2N1c1RhcmdldCA9IHN0YXRlLnByZXZpb3VzRm9jdXNcblx0XHRzdGF0ZS5wcmV2aW91c0ZvY3VzID0gbnVsbFxuXHRcdGlmKGZvY3VzVGFyZ2V0ICYmIHR5cGVvZiBmb2N1c1RhcmdldC5mb2N1cyA9PT0gXCJmdW5jdGlvblwiICYmIGRvY3VtZW50LmNvbnRhaW5zKGZvY3VzVGFyZ2V0KSkge1xuXHRcdFx0Zm9jdXNUYXJnZXQuZm9jdXMoKVxuXHRcdH1cblx0XHRpZih0eXBlb2Ygb3B0aW9ucy5vbkNsb3NlID09PSBcImZ1bmN0aW9uXCIpIG9wdGlvbnMub25DbG9zZSh7IG1hcmtTZWVuIH0pXG5cdH1cblxuXHRyZXR1cm4ge1xuXHRcdHJvb3QsXG5cdFx0Y2FyZCxcblx0XHRvcGVuLFxuXHRcdGNsb3NlLFxuXHRcdGdvVG8sXG5cdFx0bmV4dDogbmV4dFN0ZXAsXG5cdFx0YmFjazogYmFja1N0ZXAsXG5cdFx0aXNPcGVuOiAoKSA9PiBzdGF0ZS5vcGVuLFxuXHRcdGN1cnJlbnRTdGVwOiAoKSA9PiBzdGF0ZS5pbmRleCxcblx0XHRzdGVwczogVE9VUl9TVEVQUyxcblx0fVxufVxuIiwiLyoqIEBtb2R1bGUgdW5zZW5kLWZlYXR1cmUgVW5zZW5kIGFsbCB0aGUgbWVzc2FnZXMgb2YgYSBjb252ZXJzYXRpb24gKi9cblxuaW1wb3J0IHsgUGFnZU5hdmlnYXRpb24gfSBmcm9tIFwiLi4vLi4vcGFnZS1uYXZpZ2F0aW9uLmpzXCJcbmltcG9ydCB7IFVuc2VuZFdvcmtmbG93IH0gZnJvbSBcIi4uLy4uLy4uLy4uL3Vuc2VuZC13b3JrZmxvdy91bnNlbmQtd29ya2Zsb3cuanNcIlxuaW1wb3J0IHsgT1NEIH0gZnJvbSBcIi4vb3NkLmpzXCJcbmltcG9ydCB7IHQgfSBmcm9tIFwiLi4vLi4vLi4vLi4vaTE4bi9pMThuLmpzXCJcbmltcG9ydCB7IERlYnVnTG9nLCBpbnN0YWxsRGVidWdHbG9iYWwsIHNuYXBzaG90VGhyZWFkIH0gZnJvbSBcIi4uLy4uL2RlYnVnLmpzXCJcbmltcG9ydCB7IGNoZWNrVmVyc2lvblVwZGF0ZSB9IGZyb20gXCIuLi8uLi92ZXJzaW9uLmpzXCJcbmltcG9ydCB7IGNyZWF0ZVRvdXIsIHNob3VsZFNob3dUb3VyIH0gZnJvbSBcIi4vdG91ci5qc1wiXG5cbmV4cG9ydCB7IFVuc2VuZEZlYXR1cmUgfVxuXG5jb25zdCBCVUdfUkVQT1JUX1VSTCA9IFwiaHR0cHM6Ly9naXRodWIuY29tL3Rob3VnaHRzdW5pZmljYXRvci9pbnN0YWdyYW0tZG0tdW5zZW5kZXIvaXNzdWVzL25ldz90ZW1wbGF0ZT1idWdfcmVwb3J0Lm1kXCJcblxuLyoqXG4gKiBTaG93cyB0aGUgT1NEIG9uIGV2ZXJ5IGNvbnZlcnNhdGlvbiBhbmQgcnVucyBhbiBVbnNlbmRXb3JrZmxvdyBvbiBkZW1hbmQuXG4gKlxuICogV2hpbGUgdGhlIHdvcmtmbG93IHJ1bnMsIGtleWJvYXJkIGludGVyYWN0aW9uIHdpdGggdGhlIHBhZ2UgaXMgY2FuY2VsbGVkIHNvIHRoYXQgaXQgY2Fubm90IGNvcnJ1cHQgdGhlIHJ1bi5cbiAqXG4gKiBAcGFyYW0ge1dpbmRvd30gd2luZG93XG4gKi9cbmZ1bmN0aW9uIFVuc2VuZEZlYXR1cmUod2luZG93KSB7XG5cdHRoaXMud2luZG93ID0gd2luZG93XG5cdHRoaXMubmF2aWdhdGlvbiA9IG5ldyBQYWdlTmF2aWdhdGlvbih3aW5kb3cpXG5cdHRoaXMudGhyZWFkID0gbnVsbFxuXHR0aGlzLm9zZCA9IG51bGxcblx0dGhpcy50b3VyID0gbnVsbFxuXHR0aGlzLndvcmtmbG93ID0gbnVsbFxuXHR0aGlzLmxhc3RXb3JrZmxvd1N0YXRlID0gbnVsbFxuXHR0aGlzLnVwZGF0ZUluZm8gPSBjaGVja1ZlcnNpb25VcGRhdGUod2luZG93KVxuXHR0aGlzLmRlYnVnTG9nID0gbmV3IERlYnVnTG9nKClcblx0dGhpcy5uYXZpZ2F0aW9uLm9uKFwiZW50ZXJcIiwgdGhyZWFkID0+IHRoaXMub25FbnRlclRocmVhZCh0aHJlYWQpKVxuXHR0aGlzLm5hdmlnYXRpb24ub24oXCJsZWF2ZVwiLCAoKSA9PiB0aGlzLm9uTGVhdmVUaHJlYWQoKSlcblx0dGhpcy5uYXZpZ2F0aW9uLm9uKFwiZXJyb3JcIiwgZXJyb3IgPT4ge1xuXHRcdHRoaXMuZGVidWdMb2cuZXJyb3IoXCJOYXZpZ2F0aW9uIGVycm9yXCIsIHsgbWVzc2FnZTogZXJyb3I/Lm1lc3NhZ2UsIHN0YWNrOiBlcnJvcj8uc3RhY2sgfSlcblx0XHRjb25zb2xlLmVycm9yKGVycm9yKVxuXHR9KVxuXHR0aGlzLm9uS2V5RXZlbnQgPSBldmVudCA9PiB0aGlzLmZpbHRlcktleUV2ZW50KGV2ZW50KVxuXHQvLyBDYXB0dXJlIHBoYXNlOiBydW5zIGJlZm9yZSB0aGUgcGFnZSdzIG93biBoYW5kbGVyc1xuXHR3aW5kb3cuZG9jdW1lbnQuYWRkRXZlbnRMaXN0ZW5lcihcImtleWRvd25cIiwgdGhpcy5vbktleUV2ZW50LCB0cnVlKVxuXHR3aW5kb3cuZG9jdW1lbnQuYWRkRXZlbnRMaXN0ZW5lcihcImtleXVwXCIsIHRoaXMub25LZXlFdmVudCwgdHJ1ZSlcblx0aW5zdGFsbERlYnVnR2xvYmFsKHdpbmRvdywge1xuXHRcdGxvZzogdGhpcy5kZWJ1Z0xvZyxcblx0XHRnZXRUaHJlYWQ6ICgpID0+IHRoaXMudGhyZWFkLFxuXHR9KVxuXHR3aW5kb3cuX19pZG11RmVhdHVyZSA9IHRoaXNcbn1cblxuVW5zZW5kRmVhdHVyZS5wcm90b3R5cGUuc3RhcnQgPSBmdW5jdGlvbigpIHtcblx0dGhpcy5uYXZpZ2F0aW9uLnN0YXJ0KClcbn1cblxuLyoqXG4gKiBAcmV0dXJucyB7Ym9vbGVhbn0gdHJ1ZSB3aGlsZSBhIHdvcmtmbG93IGlzIHJ1bm5pbmdcbiAqL1xuVW5zZW5kRmVhdHVyZS5wcm90b3R5cGUuaXNSdW5uaW5nID0gZnVuY3Rpb24oKSB7XG5cdHJldHVybiB0aGlzLndvcmtmbG93ICE9PSBudWxsXG59XG5cblVuc2VuZEZlYXR1cmUucHJvdG90eXBlLm9uRW50ZXJUaHJlYWQgPSBmdW5jdGlvbih0aHJlYWQpIHtcblx0aWYodGhpcy5vc2QpIHtcblx0XHR0aGlzLmRlYnVnTG9nLndhcm4oXCJEdXBsaWNhdGUgT1NEIGRldGVjdGVkOyByZW1vdmluZyBwcmV2aW91cyBpbnN0YW5jZVwiKVxuXHRcdHRoaXMub3NkLnJlbW92ZSgpXG5cdFx0dGhpcy5vc2QgPSBudWxsXG5cdH1cblx0dGhpcy50aHJlYWQgPSB0aHJlYWRcblx0dGhpcy5kZWJ1Z0xvZy5pbmZvKFwiRW50ZXJlZCB0aHJlYWRcIiwgeyB1cmw6IHRoaXMud2luZG93LmxvY2F0aW9uLmhyZWYgfSlcblx0dGhpcy5vc2QgPSBuZXcgT1NEKHRoaXMud2luZG93LmRvY3VtZW50LCB7XG5cdFx0b25Ub2dnbGU6ICgpID0+IHRoaXMudG9nZ2xlKCksXG5cdFx0b25Ub3VyOiAoKSA9PiB0aGlzLnNob3dUb3VyKCksXG5cdFx0ZGVidWdMb2c6IHRoaXMuZGVidWdMb2csXG5cdFx0Z2V0RGVidWdSZXBvcnQ6ICgpID0+IHRoaXMuYnVpbGREZWJ1Z1JlcG9ydCgpLFxuXHRcdG9uU25hcHNob3Q6ICgpID0+IHNuYXBzaG90VGhyZWFkKHRoaXMudGhyZWFkKSxcblx0XHR1cGRhdGVJbmZvOiB0aGlzLnVwZGF0ZUluZm8sXG5cdH0pXG5cdHRoaXMub3NkLnJlbmRlcigpXG5cdHRoaXMuaW5zdGFsbFRlc3RBcGkoKVxuXHRpZihzaG91bGRTaG93VG91cih0aGlzLndpbmRvdykpIHtcblx0XHR0aGlzLnNob3dUb3VyKClcblx0fVxufVxuXG4vKipcbiAqIE9wZW5zIHRoZSBpbnRlcmFjdGl2ZSB0b3VyIChmaXJzdCBydW4gb3IgZnJvbSB0aGUgVG91ciBidXR0b24pXG4gKlxuICogQHJldHVybnMge29iamVjdH0gdGhlIHRvdXIgY29udHJvbGxlclxuICovXG5VbnNlbmRGZWF0dXJlLnByb3RvdHlwZS5zaG93VG91ciA9IGZ1bmN0aW9uKCkge1xuXHRpZih0aGlzLnRvdXI/LmlzT3Blbj8uKCkpIHJldHVybiB0aGlzLnRvdXJcblx0Y29uc3QgdG91ciA9IGNyZWF0ZVRvdXIodGhpcy53aW5kb3cuZG9jdW1lbnQsIHtcblx0XHRvbkNsb3NlOiAoKSA9PiB7XG5cdFx0XHRpZih0aGlzLnRvdXIgPT09IHRvdXIpIHRoaXMudG91ciA9IG51bGxcblx0XHR9LFxuXHR9KVxuXHR0aGlzLnRvdXIgPSB0b3VyXG5cdHRvdXIub3BlbigpXG5cdHJldHVybiB0b3VyXG59XG5cblVuc2VuZEZlYXR1cmUucHJvdG90eXBlLm9uTGVhdmVUaHJlYWQgPSBmdW5jdGlvbigpIHtcblx0dGhpcy5kZWJ1Z0xvZy5pbmZvKFwiTGVhdmluZyB0aHJlYWRcIilcblx0dGhpcy5zdG9wKClcblx0dGhpcy50b3VyPy5jbG9zZShmYWxzZSlcblx0dGhpcy50b3VyID0gbnVsbFxuXHRpZih0aGlzLm9zZCkge1xuXHRcdHRoaXMub3NkLnJlbW92ZSgpXG5cdH1cblx0dGhpcy5vc2QgPSBudWxsXG5cdHRoaXMudGhyZWFkID0gbnVsbFxufVxuXG5VbnNlbmRGZWF0dXJlLnByb3RvdHlwZS50b2dnbGUgPSBmdW5jdGlvbigpIHtcblx0aWYodGhpcy5pc1J1bm5pbmcoKSkge1xuXHRcdGNvbnNvbGUuZGVidWcoXCJVc2VyIGFza2VkIGZvciBtZXNzYWdlcyB1bnNlbmRpbmcgdG8gc3RvcFwiKVxuXHRcdHRoaXMuZGVidWdMb2cuaW5mbyhcIlVzZXIgcmVxdWVzdGVkIHN0b3BcIilcblx0XHR0aGlzLnN0b3AoKVxuXHR9IGVsc2Uge1xuXHRcdGNvbnNvbGUuZGVidWcoXCJVc2VyIGFza2VkIGZvciBtZXNzYWdlcyB1bnNlbmRpbmcgdG8gc3RhcnRcIilcblx0XHR0aGlzLmRlYnVnTG9nLmluZm8oXCJVc2VyIHJlcXVlc3RlZCBzdGFydFwiKVxuXHRcdHRoaXMucnVuKClcblx0fVxufVxuXG5VbnNlbmRGZWF0dXJlLnByb3RvdHlwZS5ydW4gPSBmdW5jdGlvbigpIHtcblx0Y29uc3QgeyBvc2QgfSA9IHRoaXNcblx0Y29uc3Qgd29ya2Zsb3cgPSBuZXcgVW5zZW5kV29ya2Zsb3codGhpcy50aHJlYWQpXG5cdHRoaXMud29ya2Zsb3cgPSB3b3JrZmxvd1xuXHR3b3JrZmxvdy5vbihcInN0YXR1c1wiLCB0ZXh0ID0+IHtcblx0XHRvc2Quc2V0U3RhdHVzKHRleHQpXG5cdFx0dGhpcy5kZWJ1Z0xvZy5kZWJ1ZyhcIldvcmtmbG93IHN0YXR1c1wiLCB7IHRleHQgfSlcblx0fSlcblx0d29ya2Zsb3cub24oXCJtZXRyaWNzXCIsIG1ldHJpYyA9PiB7XG5cdFx0aWYobWV0cmljLnR5cGUgPT09IFwiY291bnRlclwiICYmIChtZXRyaWMubmFtZSA9PT0gXCJ1bnNlbnRcIiB8fCBtZXRyaWMubmFtZSA9PT0gXCJmYWlsdXJlc1wiKSkge1xuXHRcdFx0b3NkLnNldFByb2dyZXNzKHsgdW5zZW50OiB3b3JrZmxvdy5tZXRyaWNzLmNvdW50ZXJzLnVuc2VudCA/PyAwLCBmYWlsdXJlczogd29ya2Zsb3cubWV0cmljcy5jb3VudGVycy5mYWlsdXJlcyA/PyAwIH0pXG5cdFx0fVxuXHRcdGlmKG1ldHJpYy50eXBlID09PSBcInN0YXRlXCIpIHtcblx0XHRcdG9zZC5zZXRTdGF0ZShtZXRyaWMubmFtZSlcblx0XHR9XG5cdFx0dGhpcy5kZWJ1Z0xvZy5kZWJ1ZyhcIldvcmtmbG93IG1ldHJpY1wiLCBtZXRyaWMpXG5cdH0pXG5cdG9zZC5zZXRQcm9ncmVzcyh7IHVuc2VudDogMCwgZmFpbHVyZXM6IDAgfSlcblx0d29ya2Zsb3cub24oXCJzdGFydFwiLCAoKSA9PiB7XG5cdFx0b3NkLnNldFJ1bm5pbmcodHJ1ZSlcblx0XHR0aGlzLmRlYnVnTG9nLmluZm8oXCJXb3JrZmxvdyBzdGFydGVkXCIpXG5cdH0pXG5cdHdvcmtmbG93Lm9uKFwiZW5kXCIsIHJlc3VsdCA9PiB7XG5cdFx0b3NkLnNldFJ1bm5pbmcoZmFsc2UpXG5cdFx0dGhpcy5sYXN0V29ya2Zsb3dTdGF0ZSA9IHdvcmtmbG93Lm1ldHJpY3Muc3RhdGVcblx0XHR0aGlzLmRlYnVnTG9nLmluZm8oXCJXb3JrZmxvdyBlbmRlZFwiLCByZXN1bHQpXG5cdFx0aWYodGhpcy53b3JrZmxvdyA9PT0gd29ya2Zsb3cpIHtcblx0XHRcdHRoaXMud29ya2Zsb3cgPSBudWxsXG5cdFx0fVxuXHR9KVxuXHR3b3JrZmxvdy5ydW4oKS5jYXRjaChlcnJvciA9PiB7XG5cdFx0Y29uc29sZS5lcnJvcihlcnJvcilcblx0XHR0aGlzLmRlYnVnTG9nLmVycm9yKFwiV29ya2Zsb3cgY3Jhc2hlZFwiLCB7IG1lc3NhZ2U6IGVycm9yPy5tZXNzYWdlLCBzdGFjazogZXJyb3I/LnN0YWNrLCBuYW1lOiBlcnJvcj8ubmFtZSB9KVxuXHRcdG9zZC5zZXRTdGF0dXModChcInVpLmVycm9yXCIsIHsgdXJsOiBCVUdfUkVQT1JUX1VSTCB9KSlcblx0fSlcbn1cblxuVW5zZW5kRmVhdHVyZS5wcm90b3R5cGUuc3RvcCA9IGZ1bmN0aW9uKCkge1xuXHRpZih0aGlzLndvcmtmbG93KSB7XG5cdFx0dGhpcy5vc2Q/LnNldFN0YXR1cyh0KFwidWkuc3RvcHBpbmdcIikpXG5cdFx0dGhpcy53b3JrZmxvdy5zdG9wKClcblx0fVxufVxuXG5VbnNlbmRGZWF0dXJlLnByb3RvdHlwZS5pbnN0YWxsVGVzdEFwaSA9IGZ1bmN0aW9uKCkge1xuXHRjb25zdCBzZWxmID0gdGhpc1xuXHR0aGlzLndpbmRvdy5fX2lkbXVUZXN0ID0ge1xuXHRcdHN0YXJ0OiAoKSA9PiB7IGlmKCFzZWxmLmlzUnVubmluZygpKSBzZWxmLnJ1bigpIH0sXG5cdFx0c3RvcDogKCkgPT4gc2VsZi5zdG9wKCksXG5cdFx0dG9nZ2xlOiAoKSA9PiBzZWxmLnRvZ2dsZSgpLFxuXHRcdGlzUnVubmluZzogKCkgPT4gc2VsZi5pc1J1bm5pbmcoKSxcblx0XHRnZXRTdGF0ZTogKCkgPT4gKHtcblx0XHRcdHJ1bm5pbmc6IHNlbGYuaXNSdW5uaW5nKCksXG5cdFx0XHRzdGF0ZTogc2VsZi5sYXN0V29ya2Zsb3dTdGF0ZSxcblx0XHRcdHN0YXR1czogc2VsZi5vc2Q/LnN0YXR1c0VsZW1lbnQ/LnRleHRDb250ZW50IHx8IG51bGwsXG5cdFx0XHRwcm9ncmVzczogc2VsZi5vc2Q/LnByb2dyZXNzRWxlbWVudD8udGV4dENvbnRlbnQgfHwgbnVsbCxcblx0XHRcdHVuc2VudDogc2VsZi53b3JrZmxvdz8ubWV0cmljcz8uY291bnRlcnM/LnVuc2VudCA/PyAwLFxuXHRcdFx0ZmFpbHVyZXM6IHNlbGYud29ya2Zsb3c/Lm1ldHJpY3M/LmNvdW50ZXJzPy5mYWlsdXJlcyA/PyAwLFxuXHRcdFx0cmV0cmllczogc2VsZi53b3JrZmxvdz8ubWV0cmljcz8uY291bnRlcnM/LnJldHJ5ID8/IDAsXG5cdFx0fSksXG5cdFx0d2FpdEZvckVuZDogKHRpbWVvdXRNcyA9IDMwMDAwKSA9PiBuZXcgUHJvbWlzZSgocmVzb2x2ZSwgcmVqZWN0KSA9PiB7XG5cdFx0XHRjb25zdCBzdGFydCA9IERhdGUubm93KClcblx0XHRcdGNvbnN0IHRpY2sgPSAoKSA9PiB7XG5cdFx0XHRcdGNvbnN0IGVuZGVkID0gKHNlbGYuZGVidWdMb2c/LmdldEVudHJpZXM/LigpIHx8IFtdKS5maWx0ZXIoZSA9PiBlLm1lc3NhZ2UgPT09IFwiV29ya2Zsb3cgZW5kZWRcIikuYXQoLTEpXG5cdFx0XHRcdGlmKGVuZGVkKSByZXR1cm4gcmVzb2x2ZShlbmRlZC5kYXRhIHx8IGVuZGVkKVxuXHRcdFx0XHRpZihEYXRlLm5vdygpIC0gc3RhcnQgPiB0aW1lb3V0TXMpIHJldHVybiByZWplY3QobmV3IEVycm9yKFwid2FpdEZvckVuZCB0aW1lb3V0XCIpKVxuXHRcdFx0XHRzZXRUaW1lb3V0KHRpY2ssIDEwMClcblx0XHRcdH1cblx0XHRcdHRpY2soKVxuXHRcdH0pLFxuXHRcdGdldERlYnVnUmVwb3J0OiAoKSA9PiBzZWxmLmJ1aWxkRGVidWdSZXBvcnQoKSxcblx0XHRzbmFwc2hvdDogKCkgPT4gc25hcHNob3RUaHJlYWQoc2VsZi50aHJlYWQpLFxuXHRcdG9wZW5Ub3VyOiAoKSA9PiBzZWxmLnNob3dUb3VyKCksXG5cdFx0aXNUb3VyT3BlbjogKCkgPT4gQm9vbGVhbihzZWxmLnRvdXI/LmlzT3Blbj8uKCkpLFxuXHR9XG59XG5cblVuc2VuZEZlYXR1cmUucHJvdG90eXBlLmJ1aWxkRGVidWdSZXBvcnQgPSBmdW5jdGlvbigpIHtcblx0Y29uc3Qgc25hcHNob3QgPSBzbmFwc2hvdFRocmVhZCh0aGlzLnRocmVhZClcblx0Y29uc3QgbGluZXMgPSBbXG5cdFx0XCIjIGluc3RhZ3JhbS1kbS11bnNlbmRlciBkZWJ1ZyByZXBvcnRcIixcblx0XHRgdXJsOiAke3RoaXMud2luZG93LmxvY2F0aW9uLmhyZWZ9YCxcblx0XHRgdXNlckFnZW50OiAke3RoaXMud2luZG93Lm5hdmlnYXRvci51c2VyQWdlbnR9YCxcblx0XHRgcnVubmluZzogJHt0aGlzLmlzUnVubmluZygpfWAsXG5cdFx0XCJcIixcblx0XHRcIiMjIFNuYXBzaG90XCIsXG5cdFx0SlNPTi5zdHJpbmdpZnkoc25hcHNob3QsIG51bGwsIDIpLFxuXHRcdFwiXCIsXG5cdFx0XCIjIyBMb2dcIixcblx0XHR0aGlzLmRlYnVnTG9nLmZvcm1hdFRleHQoKSxcblx0XVxuXHRyZXR1cm4gbGluZXMuam9pbihcIlxcblwiKVxufVxuXG4vKipcbiAqIEBwYXJhbSB7S2V5Ym9hcmRFdmVudH0gZXZlbnRcbiAqL1xuVW5zZW5kRmVhdHVyZS5wcm90b3R5cGUuZmlsdGVyS2V5RXZlbnQgPSBmdW5jdGlvbihldmVudCkge1xuXHRpZih0aGlzLmlzUnVubmluZygpICYmIHRoaXMub3NkKSB7XG5cdFx0Y29uc29sZS5sb2coXCJVc2VyIGludGVyYWN0aW9uIGlzIGRpc2FibGVkIHdoaWxlIHVuc2VuZGluZyBpcyBydW5uaW5nOyBzdG9wIHRoZSBleGVjdXRpb24gZmlyc3QuXCIpXG5cdFx0ZXZlbnQuc3RvcEltbWVkaWF0ZVByb3BhZ2F0aW9uKClcblx0XHRldmVudC5wcmV2ZW50RGVmYXVsdCgpXG5cdFx0ZXZlbnQuc3RvcFByb3BhZ2F0aW9uKClcblx0XHR0aGlzLm9zZC5mb2N1c092ZXJsYXkoKVxuXHR9XG59XG4iLCJpbXBvcnQgeyBVbnNlbmRGZWF0dXJlIH0gZnJvbSBcIi4vZmVhdHVyZXMvdW5zZW5kL3Vuc2VuZC1mZWF0dXJlLmpzXCJcblxuZXhwb3J0IHsgc3RhcnRGZWF0dXJlcywgRkVBVFVSRVMgfVxuXG4vKipcbiAqIEV2ZXJ5IGZlYXR1cmUgb2YgdGhlIHVzZXJzY3JpcHQuIEVhY2ggb25lIGlzIHN0YXJ0ZWQgb24gdGhlIHBhZ2VcbiAqL1xuY29uc3QgRkVBVFVSRVMgPSBbVW5zZW5kRmVhdHVyZV1cblxuLyoqXG4gKiBAcGFyYW0ge1dpbmRvd30gd2luZG93XG4gKiBAcmV0dXJucyB7b2JqZWN0W119IHRoZSBzdGFydGVkIGZlYXR1cmVzXG4gKi9cbmZ1bmN0aW9uIHN0YXJ0RmVhdHVyZXMod2luZG93KSB7XG5cdHJldHVybiBGRUFUVVJFUy5tYXAoRmVhdHVyZSA9PiB7XG5cdFx0Y29uc3QgZmVhdHVyZSA9IG5ldyBGZWF0dXJlKHdpbmRvdylcblx0XHRmZWF0dXJlLnN0YXJ0KClcblx0XHRyZXR1cm4gZmVhdHVyZVxuXHR9KVxufVxuIiwiLyoqXG4gKiBFbnRyeXBvaW50IGZvciB0aGUgdXNlcnNjcmlwdCBydW50aW1lXG4gKi9cbmltcG9ydCB7IHN0YXJ0RmVhdHVyZXMgfSBmcm9tIFwiLi9mZWF0dXJlcy5qc1wiXG5cbmV4cG9ydCB7IG1haW4gfVxuXG4vKipcbiAqIEBwYXJhbSB7V2luZG93fSB3aW5kb3dcbiAqIEByZXR1cm5zIHtvYmplY3RbXX0gdGhlIHN0YXJ0ZWQgZmVhdHVyZXNcbiAqL1xuZnVuY3Rpb24gbWFpbih3aW5kb3cpIHtcblx0cmV0dXJuIHN0YXJ0RmVhdHVyZXMod2luZG93KVxufVxuXG4vKipcbiAqIFJ1biBpbiByZWFsbXMgd2hlcmUgV2luZG93IGdsb2JhbCBvYmplY3QgaXMgZGVmaW5lZFxuICovXG5pZih0eXBlb2Ygd2luZG93ICE9PSBcInVuZGVmaW5lZFwiKSB7XG5cdG1haW4od2luZG93KVxufVxuIl0sIm5hbWVzIjpbImVuIiwibm9ybWFsaXplVGV4dCIsIklHTk9SRURfQVRUUklCVVRFIiwiVU5TRU5UX0FUVFJJQlVURSJdLCJtYXBwaW5ncyI6Ijs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7OztDQUVBO0NBQ0E7Q0FDQTtDQUNBLFNBQVMsVUFBVSxHQUFHO0NBQ3RCLENBQUMsSUFBSSxDQUFDLFVBQVUsR0FBRyxJQUFJLEdBQUcsR0FBRTtDQUM1QixDQUFDO0FBQ0Q7Q0FDQTtDQUNBO0NBQ0E7Q0FDQTtDQUNBO0NBQ0EsVUFBVSxDQUFDLFNBQVMsQ0FBQyxFQUFFLEdBQUcsU0FBUyxJQUFJLEVBQUUsUUFBUSxFQUFFO0NBQ25ELENBQUMsR0FBRyxDQUFDLElBQUksQ0FBQyxVQUFVLENBQUMsR0FBRyxDQUFDLElBQUksQ0FBQyxFQUFFO0NBQ2hDLEVBQUUsSUFBSSxDQUFDLFVBQVUsQ0FBQyxHQUFHLENBQUMsSUFBSSxFQUFFLEVBQUUsRUFBQztDQUMvQixFQUFFO0NBQ0YsQ0FBQyxJQUFJLENBQUMsVUFBVSxDQUFDLEdBQUcsQ0FBQyxJQUFJLENBQUMsQ0FBQyxJQUFJLENBQUMsUUFBUSxFQUFDO0NBQ3pDLENBQUMsT0FBTyxJQUFJO0NBQ1osRUFBQztBQUNEO0NBQ0E7Q0FDQTtDQUNBO0NBQ0E7Q0FDQTtDQUNBLFVBQVUsQ0FBQyxTQUFTLENBQUMsR0FBRyxHQUFHLFNBQVMsSUFBSSxFQUFFLFFBQVEsRUFBRTtDQUNwRCxDQUFDLE1BQU0sU0FBUyxHQUFHLElBQUksQ0FBQyxVQUFVLENBQUMsR0FBRyxDQUFDLElBQUksRUFBQztDQUM1QyxDQUFDLEdBQUcsU0FBUyxFQUFFO0NBQ2YsRUFBRSxJQUFJLENBQUMsVUFBVSxDQUFDLEdBQUcsQ0FBQyxJQUFJLEVBQUUsU0FBUyxDQUFDLE1BQU0sQ0FBQyxTQUFTLElBQUksU0FBUyxLQUFLLFFBQVEsQ0FBQyxFQUFDO0NBQ2xGLEVBQUU7Q0FDRixDQUFDLE9BQU8sSUFBSTtDQUNaLEVBQUM7QUFDRDtDQUNBO0NBQ0E7Q0FDQTtDQUNBO0NBQ0E7Q0FDQTtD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TUFBTSxDQUFDLEdBQUcsTUFBTSxDQUFDLEtBQUssQ0FBQyxDQUFDLEtBQUssQ0FBQyxpQ0FBaUMsRUFBQztDQUNqRSxDQUFDLEdBQUcsQ0FBQyxDQUFDLEVBQUU7Q0FDUjtDQUNBLEVBQUUsTUFBTSxLQUFLLEdBQUcsTUFBTSxDQUFDLEtBQUssQ0FBQyxDQUFDLEtBQUssQ0FBQyxHQUFHLENBQUMsQ0FBQyxHQUFHLENBQUMsQ0FBQyxJQUFJLE1BQU0sQ0FBQyxVQUFVLENBQUMsQ0FBQyxDQUFDLElBQUksRUFBRSxDQUFDLENBQUMsQ0FBQyxNQUFNLENBQUMsQ0FBQyxJQUFJLE1BQU0sQ0FBQyxRQUFRLENBQUMsQ0FBQyxDQUFDLEVBQUM7Q0FDOUcsRUFBRSxHQUFHLEtBQUssQ0FBQyxNQUFNLElBQUksQ0FBQyxFQUFFLE9BQU8sU0FBUyxDQUFDLEtBQUssQ0FBQyxDQUFDLENBQUMsRUFBRSxLQUFLLENBQUMsQ0FBQyxDQUFDLEVBQUUsS0FBSyxDQUFDLENBQUMsQ0FBQyxDQUFDLEdBQUcsR0FBRztDQUM1RSxFQUFFLE9BQU8sS0FBSztDQUNkLEVBQUU7Q0FDRixDQUFDLE9BQU8sU0FBUyxDQUFDLENBQUMsQ0FBQyxDQUFDLENBQUMsQ0FBQyxFQUFFLENBQUMsQ0FBQyxDQUFDLENBQUMsQ0FBQyxFQUFFLENBQUMsQ0FBQyxDQUFDLENBQUMsQ0FBQyxDQUFDLEdBQUcsR0FBRztDQUM1QyxDQUFDO0FBQ0Q7Q0FDQSxTQUFTLFNBQVMsQ0FBQyxDQUFDLEVBQUUsQ0FBQyxFQUFFLENBQUMsRUFBRTtDQUM1QixDQUFDLE9BQU8sQ0FBQyxNQUFNLEdBQUcsQ0FBQyxHQUFHLE1BQU0sR0FBRyxDQUFDLEdBQUcsTUFBTSxHQUFHLENBQUMsSUFBSSxHQUFHO0NBQ3BELENBQUM7QUFDRDtDQUNBLFNBQVMsV0FBVyxDQUFDLEtBQUssRUFBRTtDQUM1QixDQUFDLEdBQUcsS0FBSyxLQUFLLE1BQU0sRUFBRTtDQUN0QixFQUFFLE9BQU87Q0FDVCxHQUFHLE1BQU0sRUFBRSxNQUFNO0NBQ2pCLEdBQUcsT0FBTyxFQUFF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RyxjQUFhO0FBQzlCO0NBQ0EsTUFBTSxHQUFHLEdBQUcsQ0FBQztBQUNiO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQTtBQUNBO0FBQ0E7QUFDQSxFQUFDO0FBQ0Q7Q0FDQTtDQUNBO0NBQ0E7Q0FDQTtDQUNBO0NBQ0EsU0FBUyxZQUFZLENBQUMsUUFBUSxFQUFFO0NBQ2hDLENBQUMsR0FBRyxRQUFRLENBQUMsY0FBYyxDQUFDLFFBQVEsQ0FBQyxFQUFFLE1BQU07Q0FDN0MsQ0FBQyxNQUFNLEtBQUssR0FBRyxRQUFRLENBQUMsYUFBYSxDQUFDLE9BQU8sRUFBQztDQUM5QyxDQUFDLEtBQUssQ0FBQyxFQUFFLEdBQUcsU0FBUTtDQUNwQixDQUFDLEtBQUssQ0FBQyxXQUFXLEdBQUcsSUFBRztDQUN4QixDQUFDLE1BQU0sTUFBTSxHQUFHLFFBQVEsQ0FBQyxJQUFJLElBQUksUUFBUSxDQUFDLGdCQUFlO0NBQ3pELENBQUMsTUFBTSxDQUFDLE1BQU0sQ0FBQyxLQUFLLEVBQUM7Q0FDckI7O0NDclNBO0FBQ0E7QUFJQTtDQUNBO0NBQ0E7Q0FDQTtDQUNBO0NBQ0EsU0FBUyxpQkFBaUIsQ0FBQyxRQUFRLEVBQUU7Q0FDckMsQ0FBQyxZQUFZLENBQUMsUUFBUSxFQUFDO0NBQ3ZCLENBQUMsTUFBTSxXQUFXLEdBQUcsUUFBUSxDQUFDLGFBQWEsQ0FBQyxLQUFLLEVBQUM7Q0FDbEQsQ0FBQyxXQUFXLENBQUMsRUFBRSxHQUFHLFlBQVc7Q0FDN0IsQ0FBQyxXQUFXLENBQUMsU0FBUyxHQUFHLFlBQVc7Q0FDcEMsQ0FBQyxXQUFXLENBQUMsWUFBWSxDQUFDLE1BQU0sRUFBRSxRQUFRLEVBQUM7Q0FDM0MsQ0FBQyxXQUFXLENBQUMsWUFBWSxDQUFDLFlBQVksRUFBRSx1QkFBdUIsRUFBQztDQUNoRSxDQUFDLE9BQU8sV0FBVztDQUNuQjs7Q0NsQkE7QUFDQTtBQUVBO0NBQ0E7Q0FDQTtDQUNBO0NBQ0E7Q0FDQSxTQUFTLG9CQUFvQixDQUFDLFFBQVEsRUFBRTtDQUN4QyxDQUFDLE1BQU0sY0FBYyxHQUFHLFFBQVEsQ0FBQyxhQUFhLENBQUMsS0FBSyxFQUFDO0NBQ3JELENBQUMsY0FBYyxDQUFDLEVBQUUsR0FBRyxlQUFjO0NBQ25DLENBQUMsY0FBYyxDQUFDLFNBQVMsR0FBRyxlQUFjO0NBQzFDLENBQUMsY0FBYyxDQUFDLFFBQVEsR0FBRyxFQUFDO0NBQzVCLENBQUMsY0FBYyxDQUFDLFlBQVksQ0FBQyxhQUFhLEVBQUUsTUFBTSxFQUFDO0NBQ25ELENBQUMsY0FBYyxDQUFDLEtBQUssQ0FBQyxPQUFPLEdBQUcsT0FBTTtDQUN0QyxDQUFDLE9BQU8sY0FBYztDQUN0Qjs7Q0NoQkE7QUFDQTtBQUlBO0NBQ0E7Q0FDQTtDQUNBO0NBQ0E7Q0FDQSxTQUFTLG1CQUFtQixDQUFDLFFBQVEsRUFBRTtDQUN2QyxDQUFDLE1BQU0sYUFBYSxHQUFHLFFBQVEsQ0FBQyxhQUFhLENBQUMsS0FBSyxFQUFDO0NBQ3BELENBQUMsYUFBYSxDQUFDLEVBQUUsR0FBRyxjQUFhO0NBQ2pDLENBQUMsYUFBYSxDQUFDLFNBQVMsR0FBRyxjQUFhO0NBQ3hDLENBQUMsYUFBYSxDQUFDLFlBQVksQ0FBQyxNQUFNLEVBQUUsUUFBUSxFQUFDO0NBQzdDLENBQUMsYUFBYSxDQUFDLFlBQVksQ0FBQyxXQUFXLEVBQUUsUUFBUSxFQUFDO0NBQ2xELENBQUMsYUFBYSxDQUFDLFlBQVksQ0FBQyxhQUFhLEVBQUUsTUFBTSxFQUFDO0NBQ2xELENBQUMsTUFBTSxHQUFHLEdBQUcsUUFBUSxDQUFDLGFBQWEsQ0FBQyxNQUFNLEVBQUM7Q0FDM0MsQ0FBQyxHQUFHLENBQUMsU0FBUyxHQUFHLGlCQUFnQjtDQUNqQyxDQUFDLEdBQUcsQ0FBQyxZQUFZLENBQUMsYUFBYSxFQUFFLE1BQU0sRUFBQztDQUN4QyxDQUFDLE1BQU0sSUFBSSxHQUFHLFFBQVEsQ0FBQyxhQUFhLENBQUMsTUFBTSxFQUFDO0NBQzVDLENBQUMsSUFBSSxDQUFDLFNBQVMsR0FBRyxtQkFBa0I7Q0FDcEMsQ0FBQyxJQUFJLENBQUMsV0FBVyxHQUFHLENBQUMsQ0FBQyxVQUFVLEVBQUM7Q0FDakMsQ0FBQyxhQUFhLENBQUMsTUFBTSxDQUFDLEdBQUcsRUFBRSxJQUFJLEVBQUM7Q0FDaEMsQ0FBQyxPQUFPLGFBQWE7Q0FDckI7O0NDekJBO0FBQ0E7QUFPQTtDQUNBO0NBQ0E7Q0FDQTtDQUNBO0NBQ0E7Q0FDQSxTQUFTLG9CQUFvQixDQUFDLFFBQVEsRUFBRSxPQUFPLEVBQUU7Q0FDakQsQ0FBQyxZQUFZLENBQUMsUUFBUSxFQUFDO0NBQ3ZCLENBQUMsTUFBTSxLQUFLLEdBQUcsUUFBUSxDQUFDLFFBQVEsRUFBQztDQUNqQyxDQUFDLE1BQU0sSUFBSSxHQUFHLFFBQVEsQ0FBQyxhQUFhLENBQUMsS0FBSyxFQUFDO0NBQzNDLENBQUMsSUFBSSxDQUFDLEVBQUUsR0FBRyxpQkFBZ0I7Q0FDM0IsQ0FBQyxJQUFJLENBQUMsU0FBUyxHQUFHLGlDQUFnQztDQUNsRCxDQUFDLElBQUksQ0FBQyxZQUFZLENBQUMsTUFBTSxFQUFFLFFBQVEsRUFBQztDQUNwQyxDQUFDLElBQUksQ0FBQyxZQUFZLENBQUMsWUFBWSxFQUFFLENBQUMsQ0FBQyxhQUFhLENBQUMsRUFBQztDQUNsRCxDQUFDLElBQUksQ0FBQyxLQUFLLENBQUMsT0FBTyxHQUFHLE9BQU07Q0FDNUIsQ0FBQyxlQUFlLENBQUMsSUFBSSxFQUFFLEtBQUssRUFBQztBQUM3QjtDQUNBLENBQUMsTUFBTSxNQUFNLEdBQUcsUUFBUSxDQUFDLGFBQWEsQ0FBQyxLQUFLLEVBQUM7Q0FDN0MsQ0FBQyxNQUFNLENBQUMsU0FBUyxHQUFHLG9CQUFtQjtDQUN2QyxDQUFDLE1BQU0sS0FBSyxHQUFHLFFBQVEsQ0FBQyxhQUFhLENBQUMsUUFBUSxFQUFDO0NBQy9DLENBQUMsS0FBSyxDQUFDLFNBQVMsR0FBRyxtQkFBa0I7Q0FDckMsQ0FBQyxLQUFLLENBQUMsV0FBVyxHQUFHLENBQUMsQ0FBQyxhQUFhLEVBQUM7Q0FDckMsQ0FBQyxNQUFNLEtBQUssR0FBRyxRQUFRLENBQUMsYUFBYSxDQUFDLFFBQVEsRUFBQztDQUMvQyxDQUFDLEtBQUssQ0FBQyxXQUFXLEdBQUcsQ0FBQyxDQUFDLFVBQVUsRUFBQztDQUNsQyxDQUFDLGdCQUFnQixDQUFDLEtBQUssRUFBRSxZQUFZLENBQUMsU0FBUyxFQUFDO0NBQ2hELENBQUMsS0FBSyxDQUFDLGdCQUFnQixDQUFDLE9BQU8sRUFBRSxNQUFNLElBQUksRUFBRSxFQUFDO0NBQzlDLENBQUMsTUFBTSxDQUFDLE1BQU0sQ0FBQyxLQUFLLEVBQUUsS0FBSyxFQUFDO0NBQzVCLENBQUMsSUFBSSxDQUFDLE1BQU0sQ0FBQyxNQUFNLEVBQUM7QUFDcEI7Q0FDQSxDQUFDLEdBQUcsT0FBTyxDQUFDLE1BQU0sS0FBSyxDQUFDLEVBQUU7Q0FDMUIsRUFBRSxNQUFNLEtBQUssR0FBRyxRQUFRLENBQUMsYUFBYSxDQUFDLEtBQUssRUFBQztDQUM3QyxFQUFFLEtBQUssQ0FBQyxTQUFTLEdBQUcsYUFBWTtDQUNoQyxFQUFFLEtBQUssQ0FBQyxXQUFXLEdBQUcsQ0FBQyxDQUFDLGNBQWMsRUFBQztDQUN2QyxFQUFFLElBQUksQ0FBQyxNQUFNLENBQUMsS0FBSyxFQUFDO0NBQ3BCLEVBQUU7Q0FDRixDQUFDLElBQUksTUFBTSxLQUFLLElBQUksT0FBTyxFQUFFO0NBQzdCLEVBQUUsTUFBTSxPQUFPLEdBQUcsUUFBUSxDQUFDLGFBQWEsQ0FBQyxTQUFTLEVBQUM7Q0FDbkQsRUFBRSxPQUFPLENBQUMsU0FBUyxHQUFHLHlCQUF3QjtDQUM5QyxFQUFFLE1BQU0sT0FBTyxHQUFHLFFBQVEsQ0FBQyxhQUFhLENBQUMsS0FBSyxFQUFDO0NBQy9DLEVBQUUsT0FBTyxDQUFDLFNBQVMsR0FBRyx5QkFBd0I7Q0FDOUMsRUFBRSxPQUFPLENBQUMsV0FBVyxHQUFHLEtBQUssQ0FBQyxJQUFJLEdBQUcsQ0FBQyxFQUFFLEtBQUssQ0FBQyxPQUFPLENBQUMsR0FBRyxFQUFFLEtBQUssQ0FBQyxJQUFJLENBQUMsQ0FBQyxHQUFHLEtBQUssQ0FBQyxRQUFPO0NBQ3ZGLEVBQUUsTUFBTSxJQUFJLEdBQUcsUUFBUSxDQUFDLGFBQWEsQ0FBQyxJQUFJLEVBQUM7Q0FDM0MsRUFBRSxJQUFJLENBQUMsU0FBUyxHQUFHLHNCQUFxQjtDQUN4QyxFQUFFLElBQUksTUFBTSxJQUFJLElBQUksS0FBSyxDQUFDLEtBQUssRUFBRTtDQUNqQyxHQUFHLE1BQU0sRUFBRSxHQUFHLFFBQVEsQ0FBQyxhQUFhLENBQUMsSUFBSSxFQUFDO0NBQzFDLEdBQUcsRUFBRSxDQUFDLFdBQVcsR0FBRyxLQUFJO0NBQ3hCLEdBQUcsSUFBSSxDQUFDLE1BQU0sQ0FBQyxFQUFFLEVBQUM7Q0FDbEIsR0FBRztDQUNILEVBQUUsT0FBTyxDQUFDLE1BQU0sQ0FBQyxPQUFPLEVBQUUsSUFBSSxFQUFDO0NBQy9CLEVBQUUsSUFBSSxDQUFDLE1BQU0sQ0FBQyxPQUFPLEVBQUM7Q0FDdEIsRUFBRTtBQUNGO0NBQ0EsQ0FBQyxTQUFTLElBQUksR0FBRztDQUNqQixFQUFFLElBQUksQ0FBQyxLQUFLLENBQUMsT0FBTyxHQUFHLEdBQUU7Q0FDekIsRUFBRSxJQUFJLENBQUMsWUFBWSxDQUFDLGFBQWEsRUFBRSxPQUFPLEVBQUM7Q0FDM0MsRUFBRTtDQUNGLENBQUMsU0FBUyxJQUFJLEdBQUc7Q0FDakIsRUFBRSxJQUFJLENBQUMsS0FBSyxDQUFDLE9BQU8sR0FBRyxPQUFNO0NBQzdCLEVBQUUsSUFBSSxDQUFDLFlBQVksQ0FBQyxhQUFhLEVBQUUsTUFBTSxFQUFDO0NBQzFDLEVBQUU7Q0FDRixDQUFDLElBQUksR0FBRTtDQUNQLENBQUMsT0FBTztDQUNSLEVBQUUsSUFBSTtDQUNOLEVBQUUsU0FBUyxFQUFFLE1BQU0sSUFBSSxDQUFDLEtBQUssQ0FBQyxPQUFPLEtBQUssTUFBTTtDQUNoRCxFQUFFLE1BQU0sRUFBRSxPQUFPLElBQUksQ0FBQyxLQUFLLENBQUMsT0FBTyxLQUFLLE1BQU0sR0FBRyxJQUFJLEVBQUUsR0FBRyxJQUFJLEVBQUUsQ0FBQztDQUNqRSxFQUFFLElBQUk7Q0FDTixFQUFFO0NBQ0Y7Ozs7Ozs7Ozs7OztDQzNFQTtBQUNBO0FBY0E7Q0FDQSxNQUFNLFVBQVUsR0FBRyw4REFBNkQ7Q0FDaEYsTUFBTSxZQUFZLEdBQUcsaURBQWdEO0FBQ3JFO0NBQ0E7Q0FDQTtDQUNBO0NBQ0E7Q0FDQTtDQUNBO0NBQ0E7Q0FDQTtDQUNBO0NBQ0E7Q0FDQSxTQUFTLEdBQUcsQ0FBQyxRQUFRLEVBQUUsRUFBRSxRQUFRLEVBQUUsTUFBTSxHQUFHLElBQUksRUFBRSxRQUFRLEdBQUcsSUFBSSxFQUFFLGNBQWMsR0FBRyxJQUFJLEVBQUUsVUFBVSxHQUFHLElBQUksRUFBRSxVQUFVLEdBQUcsSUFBSSxFQUFFLEVBQUU7Q0FDbEksQ0FBQyxZQUFZLENBQUMsUUFBUSxFQUFDO0NBQ3ZCLENBQUMsSUFBSSxDQUFDLFFBQVEsR0FBRyxTQUFRO0NBQ3pCLENBQUMsSUFBSSxDQUFDLFFBQVEsR0FBRyxTQUFRO0NBQ3pCLENBQUMsSUFBSSxDQUFDLGNBQWMsR0FBRyxlQUFjO0NBQ3JDLENBQUMsSUFBSSxDQUFDLFVBQVUsR0FBRyxXQUFVO0NBQzdCLENBQUMsSUFBSSxDQUFDLElBQUksR0FBRyxRQUFRLENBQUMsYUFBYSxDQUFDLEtBQUssRUFBQztDQUMxQyxDQUFDLElBQUksQ0FBQyxJQUFJLENBQUMsRUFBRSxHQUFHLFlBQVc7Q0FDM0IsQ0FBQyxjQUFjLENBQUMsSUFBSSxDQUFDLElBQUksRUFBRSxRQUFRLENBQUMsUUFBUSxDQUFDLEVBQUM7Q0FDOUMsQ0FBQyxJQUFJLENBQUMsV0FBVyxHQUFHLGlCQUFpQixDQUFDLFFBQVEsRUFBQztDQUMvQyxDQUFDLElBQUksQ0FBQyxjQUFjLEdBQUcsb0JBQW9CLENBQUMsUUFBUSxFQUFDO0NBQ3JELENBQUMsSUFBSSxDQUFDLGFBQWEsR0FBRyxtQkFBbUIsQ0FBQyxRQUFRLEVBQUM7Q0FDbkQsQ0FBQyxJQUFJLENBQUMsaUJBQWlCLEdBQUcsSUFBSSxDQUFDLGFBQWEsQ0FBQyxhQUFhLENBQUMsbUJBQW1CLEVBQUM7Q0FDL0UsQ0FBQyxJQUFJLENBQUMsZUFBZSxHQUFHLFFBQVEsQ0FBQyxhQUFhLENBQUMsS0FBSyxFQUFDO0NBQ3JELENBQUMsSUFBSSxDQUFDLGVBQWUsQ0FBQyxFQUFFLEdBQUcsZ0JBQWU7Q0FDMUMsQ0FBQyxJQUFJLENBQUMsZUFBZSxDQUFDLFNBQVMsR0FBRyxnQkFBZTtBQUNqRDtDQUNBLENBQUMsSUFBSSxDQUFDLE1BQU0sR0FBRyxJQUFJLFlBQVksQ0FBQyxRQUFRLEVBQUM7Q0FDekMsQ0FBQyxJQUFJLENBQUMsTUFBTSxDQUFDLEVBQUUsQ0FBQyxRQUFRLEVBQUUsUUFBUSxFQUFDO0FBQ25DO0NBQ0EsQ0FBQyxJQUFJLENBQUMsU0FBUyxHQUFHLG9CQUFvQixDQUFDLFFBQVEsRUFBRSxTQUFTLEVBQUM7Q0FDM0QsQ0FBQyxJQUFJLENBQUMsY0FBYyxHQUFHLG1CQUFtQixDQUFDLFFBQVEsRUFBRSxnQkFBZ0IsRUFBRSxNQUFNLEVBQUUsQ0FBQyxDQUFDLGFBQWEsQ0FBQyxFQUFFLE1BQU07Q0FDdkcsRUFBRSxJQUFJLENBQUMsY0FBYyxHQUFFO0NBQ3ZCLEVBQUUsSUFBSSxDQUFDLFNBQVMsQ0FBQyxNQUFNLEdBQUU7Q0FDekIsRUFBRSxFQUFDO0NBQ0gsQ0FBQyxJQUFJLENBQUMsVUFBVSxHQUFHLG1CQUFtQixDQUFDLFFBQVEsRUFBRSxrQkFBa0IsRUFBRSxNQUFNLEVBQUUsQ0FBQyxDQUFDLFNBQVMsQ0FBQyxFQUFFLE1BQU07Q0FDakcsRUFBRSxHQUFHLE1BQU0sRUFBRSxNQUFNLEdBQUU7Q0FDckIsRUFBRSxFQUFDO0NBQ0gsQ0FBQyxJQUFJLENBQUMsV0FBVyxHQUFHLG1CQUFtQixDQUFDLFFBQVEsRUFBRSxtQkFBbUIsRUFBRSxLQUFLLEVBQUUsQ0FBQyxDQUFDLFVBQVUsQ0FBQyxFQUFFLE1BQU07Q0FDbkcsRUFBRSxJQUFJLENBQUMsY0FBYyxHQUFFO0NBQ3ZCLEVBQUUsSUFBSSxDQUFDLGdCQUFnQixHQUFFO0NBQ3pCLEVBQUUsRUFBQztBQUNIO0NBQ0EsQ0FBQyxJQUFJLENBQUMsVUFBVSxHQUFHLGdCQUFnQixDQUFDLFFBQVEsRUFBRTtDQUM5QyxFQUFFLE1BQU0sRUFBRSxNQUFNLElBQUksQ0FBQyxlQUFlLEVBQUU7Q0FDdEMsRUFBRSxVQUFVLEVBQUUsTUFBTSxJQUFJLENBQUMsV0FBVyxFQUFFO0NBQ3RDLEVBQUUsT0FBTyxFQUFFLE1BQU0sSUFBSSxDQUFDLFFBQVEsRUFBRSxLQUFLLEVBQUU7Q0FDdkMsRUFBRSxFQUFDO0NBQ0gsQ0FBQyxJQUFJLENBQUMsZ0JBQWdCLEdBQUU7QUFDeEI7Q0FDQSxDQUFDLE1BQU0sTUFBTSxHQUFHLFFBQVEsQ0FBQyxhQUFhLENBQUMsS0FBSyxFQUFDO0NBQzdDLENBQUMsTUFBTSxDQUFDLFNBQVMsR0FBRyxjQUFhO0NBQ2pDLENBQUMsTUFBTSxJQUFJLEdBQUcsUUFBUSxDQUFDLGFBQWEsQ0FBQyxNQUFNLEVBQUM7Q0FDNUMsQ0FBQyxJQUFJLENBQUMsU0FBUyxHQUFHLFlBQVc7Q0FDN0IsQ0FBQyxJQUFJLENBQUMsWUFBWSxDQUFDLGFBQWEsRUFBRSxNQUFNLEVBQUM7Q0FDekMsQ0FBQyxJQUFJLENBQUMsTUFBTSxDQUFDLFVBQVUsQ0FBQyxRQUFRLEVBQUUsVUFBVSxDQUFDLEVBQUM7Q0FDOUMsQ0FBQyxNQUFNLEtBQUssR0FBRyxRQUFRLENBQUMsYUFBYSxDQUFDLEtBQUssRUFBQztDQUM1QyxDQUFDLEtBQUssQ0FBQyxTQUFTLEdBQUcsYUFBWTtDQUMvQixDQUFDLE1BQU0sVUFBVSxHQUFHLFFBQVEsQ0FBQyxhQUFhLENBQUMsS0FBSyxFQUFDO0NBQ2pELENBQUMsVUFBVSxDQUFDLFNBQVMsR0FBRyxtQkFBa0I7Q0FDMUMsQ0FBQyxVQUFVLENBQUMsV0FBVyxHQUFHLENBQUMsQ0FBQyxlQUFlLEVBQUM7Q0FDNUMsQ0FBQyxNQUFNLGFBQWEsR0FBRyxRQUFRLENBQUMsYUFBYSxDQUFDLEtBQUssRUFBQztDQUNwRCxDQUFDLGFBQWEsQ0FBQyxTQUFTLEdBQUcsc0JBQXFCO0NBQ2hELENBQUMsYUFBYSxDQUFDLFdBQVcsR0FBRyxDQUFDLENBQUMsa0JBQWtCLEVBQUM7Q0FDbEQsQ0FBQyxLQUFLLENBQUMsTUFBTSxDQUFDLFVBQVUsRUFBRSxhQUFhLEVBQUM7Q0FDeEMsQ0FBQyxNQUFNLENBQUMsTUFBTSxDQUFDLElBQUksRUFBRSxLQUFLLEVBQUM7QUFDM0I7Q0FDQSxDQUFDLE1BQU0sU0FBUyxHQUFHLFFBQVEsQ0FBQyxhQUFhLENBQUMsS0FBSyxFQUFDO0NBQ2hELENBQUMsU0FBUyxDQUFDLFNBQVMsR0FBRyxrQkFBaUI7Q0FDeEMsQ0FBQyxTQUFTLENBQUMsTUFBTSxDQUFDLElBQUksQ0FBQyxNQUFNLENBQUMsSUFBSSxFQUFDO0FBQ25DO0NBQ0EsQ0FBQyxNQUFNLFdBQVcsR0FBRyxRQUFRLENBQUMsYUFBYSxDQUFDLEtBQUssRUFBQztDQUNsRCxDQUFDLFdBQVcsQ0FBQyxFQUFFLEdBQUcsWUFBVztDQUM3QixDQUFDLFdBQVcsQ0FBQyxTQUFTLEdBQUcsWUFBVztDQUNwQyxDQUFDLFdBQVcsQ0FBQyxNQUFNLENBQUMsSUFBSSxDQUFDLGFBQWEsRUFBRSxJQUFJLENBQUMsZUFBZSxFQUFDO0FBQzdEO0NBQ0EsQ0FBQyxNQUFNLE9BQU8sR0FBRyxRQUFRLENBQUMsYUFBYSxDQUFDLEtBQUssRUFBQztDQUM5QyxDQUFDLE9BQU8sQ0FBQyxFQUFFLEdBQUcsZUFBYztDQUM1QixDQUFDLE9BQU8sQ0FBQyxTQUFTLEdBQUcsZUFBYztDQUNuQyxDQUFDLE9BQU8sQ0FBQyxNQUFNLENBQUMsSUFBSSxDQUFDLFVBQVUsRUFBRSxJQUFJLENBQUMsY0FBYyxFQUFFLElBQUksQ0FBQyxXQUFXLEVBQUM7QUFDdkU7Q0FDQSxDQUFDLE1BQU0sS0FBSyxHQUFHLFFBQVEsQ0FBQyxhQUFhLENBQUMsS0FBSyxFQUFDO0NBQzVDLENBQUMsS0FBSyxDQUFDLFNBQVMsR0FBRyxhQUFZO0NBQy9CLENBQUMsS0FBSyxDQUFDLE1BQU07Q0FDYixFQUFFLGlCQUFpQixDQUFDLFFBQVEsRUFBRSxrQkFBa0IsRUFBRSxRQUFRLEVBQUUsQ0FBQyxDQUFDLFdBQVcsQ0FBQyxFQUFFLFVBQVUsQ0FBQztDQUN2RixFQUFFLGlCQUFpQixDQUFDLFFBQVEsRUFBRSxrQkFBa0IsRUFBRSxPQUFPLEVBQUUsQ0FBQyxDQUFDLFdBQVcsQ0FBQyxFQUFFLFlBQVksQ0FBQztDQUN4RixHQUFFO0FBQ0Y7Q0FDQSxDQUFDLElBQUksWUFBWSxHQUFHLEtBQUk7Q0FDeEIsQ0FBQyxHQUFHLFVBQVUsRUFBRSxPQUFPLEVBQUU7Q0FDekIsRUFBRSxZQUFZLEdBQUcsUUFBUSxDQUFDLGFBQWEsQ0FBQyxLQUFLLEVBQUM7Q0FDOUMsRUFBRSxZQUFZLENBQUMsRUFBRSxHQUFHLHFCQUFvQjtDQUN4QyxFQUFFLFlBQVksQ0FBQyxTQUFTLEdBQUcscUJBQW9CO0NBQy9DLEVBQUUsWUFBWSxDQUFDLFlBQVksQ0FBQyxNQUFNLEVBQUUsUUFBUSxFQUFDO0NBQzdDLEVBQUUsTUFBTSxVQUFVLEdBQUcsUUFBUSxDQUFDLGFBQWEsQ0FBQyxNQUFNLEVBQUM7Q0FDbkQsRUFBRSxVQUFVLENBQUMsU0FBUyxHQUFHLDBCQUF5QjtDQUNsRCxFQUFFLFVBQVUsQ0FBQyxXQUFXLEdBQUcsQ0FBQyxDQUFDLFlBQVksRUFBRSxFQUFFLE9BQU8sRUFBRSxVQUFVLENBQUMsT0FBTyxFQUFFLEVBQUM7Q0FDM0UsRUFBRSxNQUFNLFlBQVksR0FBRyxRQUFRLENBQUMsYUFBYSxDQUFDLFFBQVEsRUFBQztDQUN2RCxFQUFFLFlBQVksQ0FBQyxFQUFFLEdBQUcsd0JBQXVCO0NBQzNDLEVBQUUsWUFBWSxDQUFDLElBQUksR0FBRyxTQUFRO0NBQzlCLEVBQUUsWUFBWSxDQUFDLFdBQVcsR0FBRyxDQUFDLENBQUMsYUFBYSxFQUFDO0NBQzdDLEVBQUUsZ0JBQWdCLENBQUMsWUFBWSxFQUFFLFlBQVksQ0FBQyxTQUFTLEVBQUM7Q0FDeEQsRUFBRSxZQUFZLENBQUMsZ0JBQWdCLENBQUMsT0FBTyxFQUFFLE1BQU07Q0FDL0MsR0FBRyxJQUFJLENBQUMsY0FBYyxHQUFFO0NBQ3hCLEdBQUcsR0FBRyxDQUFDLElBQUksQ0FBQyxTQUFTLENBQUMsU0FBUyxFQUFFLEVBQUUsSUFBSSxDQUFDLFNBQVMsQ0FBQyxNQUFNLEdBQUU7Q0FDMUQsR0FBRyxFQUFDO0NBQ0osRUFBRSxNQUFNLGFBQWEsR0FBRyxRQUFRLENBQUMsYUFBYSxDQUFDLFFBQVEsRUFBQztDQUN4RCxFQUFFLGFBQWEsQ0FBQyxFQUFFLEdBQUcsc0JBQXFCO0NBQzFDLEVBQUUsYUFBYSxDQUFDLElBQUksR0FBRyxTQUFRO0NBQy9CLEVBQUUsYUFBYSxDQUFDLFdBQVcsR0FBRyxJQUFHO0NBQ2pDLEVBQUUsYUFBYSxDQUFDLFlBQVksQ0FBQyxZQUFZLEVBQUUsQ0FBQyxDQUFDLFVBQVUsQ0FBQyxFQUFDO0NBQ3pELEVBQUUsZ0JBQWdCLENBQUMsYUFBYSxFQUFFLFlBQVksQ0FBQyxTQUFTLEVBQUM7Q0FDekQsRUFBRSxhQUFhLENBQUMsZ0JBQWdCLENBQUMsT0FBTyxFQUFFLE1BQU0sWUFBWSxDQUFDLE1BQU0sRUFBRSxFQUFDO0NBQ3RFLEVBQUUsWUFBWSxDQUFDLE1BQU0sQ0FBQyxVQUFVLEVBQUUsWUFBWSxFQUFFLGFBQWEsRUFBQztDQUM5RCxFQUFFO0NBQ0YsQ0FBQyxJQUFJLENBQUMsV0FBVyxDQUFDLE1BQU0sQ0FBQyxHQUFHLENBQUMsTUFBTSxFQUFFLFlBQVksRUFBRSxTQUFTLEVBQUUsV0FBVyxFQUFFLE9BQU8sRUFBRSxLQUFLLENBQUMsQ0FBQyxNQUFNLENBQUMsT0FBTyxDQUFDLEVBQUM7Q0FDM0csQ0FBQyxJQUFJLENBQUMsSUFBSSxDQUFDLE1BQU0sQ0FBQyxJQUFJLENBQUMsV0FBVyxFQUFFLElBQUksQ0FBQyxTQUFTLENBQUMsSUFBSSxFQUFFLElBQUksQ0FBQyxVQUFVLENBQUMsSUFBSSxFQUFDO0NBQzlFLENBQUMsSUFBSSxDQUFDLFdBQVcsQ0FBQyxFQUFFLE1BQU0sRUFBRSxDQUFDLEVBQUUsUUFBUSxFQUFFLENBQUMsRUFBRSxFQUFDO0FBQzdDO0NBQ0EsQ0FBQyxJQUFJLENBQUMsY0FBYyxHQUFHLE1BQU0sSUFBSSxDQUFDLGNBQWMsR0FBRTtDQUNsRCxDQUFDLElBQUksQ0FBQyxnQkFBZ0IsR0FBRyxLQUFJO0NBQzdCLENBQUMsR0FBRyxJQUFJLENBQUMsUUFBUSxFQUFFO0NBQ25CLEVBQUUsSUFBSSxDQUFDLGdCQUFnQixHQUFHLElBQUksQ0FBQyxRQUFRLENBQUMsU0FBUyxDQUFDLEtBQUssSUFBSSxJQUFJLENBQUMsZ0JBQWdCLENBQUMsS0FBSyxDQUFDLEVBQUM7Q0FDeEYsRUFBRSxJQUFJLENBQUMsUUFBUSxDQUFDLE9BQU8sQ0FBQyxPQUFPLENBQUMsS0FBSyxJQUFJLElBQUksQ0FBQyxnQkFBZ0IsQ0FBQyxLQUFLLENBQUMsRUFBQztDQUN0RSxFQUFFO0NBQ0YsQ0FBQztBQUNEO0NBQ0EsR0FBRyxDQUFDLFNBQVMsQ0FBQyxNQUFNLEdBQUcsV0FBVztDQUNsQyxDQUFDLElBQUksQ0FBQyxRQUFRLENBQUMsSUFBSSxDQUFDLE1BQU0sQ0FBQyxJQUFJLENBQUMsSUFBSSxFQUFFLElBQUksQ0FBQyxjQUFjLEVBQUM7Q0FDMUQsQ0FBQyxJQUFJLENBQUMsUUFBUSxDQUFDLFdBQVcsRUFBRSxnQkFBZ0IsR0FBRyxRQUFRLEVBQUUsSUFBSSxDQUFDLGNBQWMsRUFBQztDQUM3RSxDQUFDLElBQUksQ0FBQyxjQUFjLEdBQUU7Q0FDdEIsRUFBQztBQUNEO0NBQ0EsR0FBRyxDQUFDLFNBQVMsQ0FBQyxNQUFNLEdBQUcsV0FBVztDQUNsQyxDQUFDLElBQUksQ0FBQyxnQkFBZ0IsS0FBSTtDQUMxQixDQUFDLElBQUksQ0FBQyxRQUFRLENBQUMsV0FBVyxFQUFFLG1CQUFtQixHQUFHLFFBQVEsRUFBRSxJQUFJLENBQUMsY0FBYyxFQUFDO0NBQ2hGLENBQUMsSUFBSSxDQUFDLElBQUksQ0FBQyxNQUFNLEdBQUU7Q0FDbkIsQ0FBQyxJQUFJLENBQUMsY0FBYyxDQUFDLE1BQU0sR0FBRTtDQUM3QixFQUFDO0FBQ0Q7Q0FDQSxHQUFHLENBQUMsU0FBUyxDQUFDLGNBQWMsR0FBRyxXQUFXO0NBQzFDLENBQUMsTUFBTSxJQUFJLEdBQUcsSUFBSSxDQUFDLFdBQVcsQ0FBQyxxQkFBcUIsS0FBSTtDQUN4RCxDQUFDLEdBQUcsQ0FBQyxJQUFJLElBQUksSUFBSSxDQUFDLE1BQU0sS0FBSyxDQUFDLEVBQUUsTUFBTTtDQUN0QyxDQUFDLE1BQU0sU0FBUyxHQUFHLElBQUksQ0FBQyxRQUFRLENBQUMsV0FBVyxFQUFFLFVBQVUsSUFBSSxJQUFJLENBQUMsTUFBSztDQUN0RSxDQUFDLE1BQU0sR0FBRyxHQUFHLENBQUMsRUFBRSxJQUFJLENBQUMsS0FBSyxDQUFDLElBQUksQ0FBQyxNQUFNLEdBQUcsRUFBRSxDQUFDLENBQUMsRUFBRSxFQUFDO0NBQ2hELENBQUMsTUFBTSxLQUFLLEdBQUcsQ0FBQyxFQUFFLElBQUksQ0FBQyxLQUFLLENBQUMsSUFBSSxDQUFDLEdBQUcsQ0FBQyxFQUFFLEVBQUUsU0FBUyxHQUFHLElBQUksQ0FBQyxLQUFLLENBQUMsQ0FBQyxDQUFDLEVBQUUsRUFBQztDQUN0RSxDQUFDLElBQUksTUFBTSxLQUFLLElBQUksQ0FBQyxJQUFJLENBQUMsU0FBUyxDQUFDLElBQUksRUFBRSxJQUFJLENBQUMsVUFBVSxDQUFDLElBQUksQ0FBQyxFQUFFO0NBQ2pFLEVBQUUsS0FBSyxDQUFDLEtBQUssQ0FBQyxHQUFHLEdBQUcsSUFBRztDQUN2QixFQUFFLEtBQUssQ0FBQyxLQUFLLENBQUMsS0FBSyxHQUFHLE1BQUs7Q0FDM0IsRUFBRTtDQUNGLEVBQUM7QUFDRDtDQUNBLEdBQUcsQ0FBQyxTQUFTLENBQUMsU0FBUyxHQUFHLFNBQVMsSUFBSSxFQUFFO0NBQ3pDLENBQUMsR0FBRyxJQUFJLENBQUMsaUJBQWlCLEVBQUU7Q0FDNUIsRUFBRSxJQUFJLENBQUMsaUJBQWlCLENBQUMsV0FBVyxHQUFHLEtBQUk7Q0FDM0MsRUFBRSxNQUFNO0NBQ1IsRUFBRSxJQUFJLENBQUMsYUFBYSxDQUFDLFdBQVcsR0FBRyxLQUFJO0NBQ3ZDLEVBQUU7Q0FDRixFQUFDO0FBQ0Q7Q0FDQTtDQUNBO0NBQ0E7Q0FDQTtDQUNBO0NBQ0EsR0FBRyxDQUFDLFNBQVMsQ0FBQyxRQUFRLEdBQUcsU0FBUyxLQUFLLEVBQUU7Q0FDekMsQ0FBQyxJQUFJLENBQUMsSUFBSSxDQUFDLE9BQU8sQ0FBQyxTQUFTLEdBQUcsS0FBSyxJQUFJLEdBQUU7Q0FDMUMsRUFBQztBQUNEO0NBQ0EsR0FBRyxDQUFDLFNBQVMsQ0FBQyxXQUFXLEdBQUcsU0FBUyxFQUFFLE1BQU0sRUFBRSxRQUFRLEVBQUUsRUFBRTtDQUMzRCxDQUFDLElBQUksQ0FBQyxlQUFlLENBQUMsV0FBVyxHQUFHLENBQUMsQ0FBQyxhQUFhLEVBQUUsRUFBRSxNQUFNLEVBQUUsUUFBUSxFQUFFLEVBQUM7Q0FDMUUsRUFBQztBQUNEO0NBQ0EsR0FBRyxDQUFDLFNBQVMsQ0FBQyxVQUFVLEdBQUcsU0FBUyxPQUFPLEVBQUU7Q0FDN0MsQ0FBQyxJQUFJLENBQUMsY0FBYyxDQUFDLEtBQUssQ0FBQyxPQUFPLEdBQUcsT0FBTyxHQUFHLEVBQUUsR0FBRyxPQUFNO0NBQzFELENBQUMsSUFBSSxDQUFDLGNBQWMsQ0FBQyxZQUFZLENBQUMsYUFBYSxFQUFFLE9BQU8sR0FBRyxPQUFPLEdBQUcsTUFBTSxFQUFDO0NBQzVFLENBQUMsR0FBRyxPQUFPLEVBQUUsSUFBSSxDQUFDLGNBQWMsQ0FBQyxLQUFLLEdBQUU7Q0FDeEMsQ0FBQyxJQUFJLENBQUMsTUFBTSxDQUFDLFVBQVUsQ0FBQyxPQUFPLEVBQUM7Q0FDaEMsRUFBQztBQUNEO0NBQ0EsR0FBRyxDQUFDLFNBQVMsQ0FBQyxZQUFZLEdBQUcsV0FBVztDQUN4QyxDQUFDLElBQUksQ0FBQyxjQUFjLENBQUMsS0FBSyxHQUFFO0NBQzVCLEVBQUM7QUFDRDtDQUNBLEdBQUcsQ0FBQyxTQUFTLENBQUMsZ0JBQWdCLEdBQUcsV0FBVztDQUM1QyxDQUFDLE1BQU0sT0FBTyxHQUFHLElBQUksQ0FBQyxVQUFVLENBQUMsSUFBSSxDQUFDLEtBQUssQ0FBQyxPQUFPLEtBQUssT0FBTTtDQUM5RCxDQUFDLElBQUksQ0FBQyxVQUFVLENBQUMsSUFBSSxDQUFDLEtBQUssQ0FBQyxPQUFPLEdBQUcsT0FBTyxHQUFHLEVBQUUsR0FBRyxPQUFNO0NBQzNELENBQUMsSUFBSSxDQUFDLFVBQVUsQ0FBQyxJQUFJLENBQUMsWUFBWSxDQUFDLGFBQWEsRUFBRSxPQUFPLEdBQUcsT0FBTyxHQUFHLE1BQU0sRUFBQztDQUM3RSxFQUFDO0FBQ0Q7Q0FDQSxHQUFHLENBQUMsU0FBUyxDQUFDLGdCQUFnQixHQUFHLFNBQVMsS0FBSyxFQUFFO0NBQ2pELENBQUMsR0FBRyxJQUFJLENBQUMsVUFBVSxDQUFDLFVBQVUsQ0FBQyxpQkFBaUIsS0FBSyxDQUFDLElBQUksSUFBSSxDQUFDLFVBQVUsQ0FBQyxVQUFVLENBQUMsV0FBVyxLQUFLLENBQUMsQ0FBQyxlQUFlLENBQUMsRUFBRTtDQUN6SCxFQUFFLElBQUksQ0FBQyxVQUFVLENBQUMsVUFBVSxDQUFDLFdBQVcsR0FBRyxHQUFFO0NBQzdDLEVBQUU7Q0FDRixDQUFDLEdBQUcsS0FBSyxDQUFDLE9BQU8sS0FBSyxtQkFBbUIsSUFBSSxJQUFJLENBQUMsUUFBUSxFQUFFLE9BQU8sQ0FBQyxNQUFNLEtBQUssQ0FBQyxFQUFFO0NBQ2xGLEVBQUUsSUFBSSxDQUFDLFVBQVUsQ0FBQyxVQUFVLENBQUMsV0FBVyxHQUFHLEdBQUU7Q0FDN0MsRUFBRTtDQUNGLENBQUMsTUFBTSxJQUFJLEdBQUcsSUFBSSxDQUFDLFFBQVEsQ0FBQyxhQUFhLENBQUMsS0FBSyxFQUFDO0NBQ2hELENBQUMsSUFBSSxDQUFDLFNBQVMsR0FBRyxrQkFBaUI7Q0FDbkMsQ0FBQyxHQUFHLEtBQUssQ0FBQyxLQUFLLEtBQUssT0FBTyxFQUFFLElBQUksQ0FBQyxTQUFTLENBQUMsR0FBRyxDQUFDLHdCQUF3QixFQUFDO0NBQ3pFLENBQUMsR0FBRyxLQUFLLENBQUMsS0FBSyxLQUFLLE1BQU0sRUFBRSxJQUFJLENBQUMsU0FBUyxDQUFDLEdBQUcsQ0FBQyx1QkFBdUIsRUFBQztDQUN2RSxDQUFDLE1BQU0sSUFBSSxHQUFHLENBQUMsS0FBSyxDQUFDLEVBQUUsSUFBSSxFQUFFLEVBQUUsS0FBSyxDQUFDLEVBQUUsRUFBRSxFQUFFLEVBQUM7Q0FDNUMsQ0FBQyxNQUFNLElBQUksR0FBRyxLQUFLLENBQUMsSUFBSSxLQUFLLFNBQVMsR0FBRyxFQUFFLEdBQUcsQ0FBQyxDQUFDLEVBQUUsSUFBSSxDQUFDLFNBQVMsQ0FBQyxLQUFLLENBQUMsSUFBSSxDQUFDLENBQUMsRUFBQztDQUM5RSxDQUFDLElBQUksQ0FBQyxXQUFXLEdBQUcsQ0FBQyxDQUFDLEVBQUUsSUFBSSxDQUFDLEVBQUUsRUFBRSxLQUFLLENBQUMsS0FBSyxDQUFDLFdBQVcsRUFBRSxDQUFDLENBQUMsRUFBRSxLQUFLLENBQUMsT0FBTyxDQUFDLEVBQUUsSUFBSSxDQUFDLEVBQUM7Q0FDcEYsQ0FBQyxJQUFJLENBQUMsVUFBVSxDQUFDLFVBQVUsQ0FBQyxNQUFNLENBQUMsSUFBSSxFQUFDO0NBQ3hDLENBQUMsTUFBTSxJQUFJLENBQUMsVUFBVSxDQUFDLFVBQVUsQ0FBQyxpQkFBaUIsR0FBRyxHQUFHLEVBQUU7Q0FDM0QsRUFBRSxJQUFJLENBQUMsVUFBVSxDQUFDLFVBQVUsQ0FBQyxVQUFVLENBQUMsTUFBTSxHQUFFO0NBQ2hELEVBQUU7Q0FDRixDQUFDLElBQUksQ0FBQyxVQUFVLENBQUMsVUFBVSxDQUFDLFNBQVMsR0FBRyxJQUFJLENBQUMsVUFBVSxDQUFDLFVBQVUsQ0FBQyxhQUFZO0NBQy9FLEVBQUM7QUFDRDtDQUNBLEdBQUcsQ0FBQyxTQUFTLENBQUMsZUFBZSxHQUFHLGlCQUFpQjtDQUNqRCxDQUFDLE1BQU0sSUFBSSxHQUFHLElBQUksQ0FBQyxjQUFjLEdBQUcsSUFBSSxDQUFDLGNBQWMsRUFBRSxJQUFJLElBQUksQ0FBQyxRQUFRLEVBQUUsVUFBVSxFQUFFLElBQUksRUFBRSxFQUFDO0NBQy9GLENBQUMsSUFBSTtDQUNMLEVBQUUsTUFBTSxJQUFJLENBQUMsUUFBUSxDQUFDLFdBQVcsQ0FBQyxTQUFTLENBQUMsU0FBUyxDQUFDLFNBQVMsQ0FBQyxJQUFJLEVBQUM7Q0FDckUsRUFBRSxJQUFJLENBQUMsU0FBUyxDQUFDLENBQUMsQ0FBQyxnQkFBZ0IsQ0FBQyxFQUFDO0NBQ3JDLEVBQUUsQ0FBQyxNQUFNLEtBQUssRUFBRTtDQUNoQixFQUFFLE9BQU8sQ0FBQyxLQUFLLENBQUMsS0FBSyxFQUFDO0NBQ3RCLEVBQUUsTUFBTSxFQUFFLEdBQUcsSUFBSSxDQUFDLFFBQVEsQ0FBQyxhQUFhLENBQUMsVUFBVSxFQUFDO0NBQ3BELEVBQUUsRUFBRSxDQUFDLEtBQUssR0FBRyxLQUFJO0NBQ2pCLEVBQUUsRUFBRSxDQUFDLEtBQUssQ0FBQyxRQUFRLEdBQUcsUUFBTztDQUM3QixFQUFFLEVBQUUsQ0FBQyxLQUFLLENBQUMsT0FBTyxHQUFHLElBQUc7Q0FDeEIsRUFBRSxJQUFJLENBQUMsUUFBUSxDQUFDLElBQUksQ0FBQyxNQUFNLENBQUMsRUFBRSxFQUFDO0NBQy9CLEVBQUUsRUFBRSxDQUFDLE1BQU0sR0FBRTtDQUNiLEVBQUUsTUFBTSxFQUFFLEdBQUcsSUFBSSxDQUFDLFFBQVEsQ0FBQyxXQUFXLEdBQUcsTUFBTSxFQUFDO0NBQ2hELEVBQUUsRUFBRSxDQUFDLE1BQU0sR0FBRTtDQUNiLEVBQUUsSUFBSSxDQUFDLFNBQVMsQ0FBQyxFQUFFLEdBQUcsQ0FBQyxDQUFDLGdCQUFnQixDQUFDLEdBQUcsQ0FBQyxDQUFDLG9CQUFvQixDQUFDLEVBQUM7Q0FDcEUsRUFBRTtDQUNGLEVBQUM7QUFDRDtDQUNBLEdBQUcsQ0FBQyxTQUFTLENBQUMsV0FBVyxHQUFHLFdBQVc7Q0FDdkMsQ0FBQyxHQUFHLENBQUMsSUFBSSxDQUFDLFVBQVUsRUFBRSxNQUFNO0NBQzVCLENBQUMsTUFBTSxRQUFRLEdBQUcsSUFBSSxDQUFDLFVBQVUsR0FBRTtDQUNuQyxDQUFDLElBQUksQ0FBQyxRQUFRLEVBQUUsSUFBSSxDQUFDLGNBQWMsRUFBRSxRQUFRLEVBQUM7Q0FDOUMsQ0FBQyxHQUFHLElBQUksQ0FBQyxVQUFVLENBQUMsSUFBSSxDQUFDLEtBQUssQ0FBQyxPQUFPLEtBQUssTUFBTSxFQUFFLElBQUksQ0FBQyxnQkFBZ0IsR0FBRTtDQUMxRSxFQUFDO0FBQ0Q7Q0FDQSxTQUFTLG1CQUFtQixDQUFDLFFBQVEsRUFBRSxFQUFFLEVBQUUsUUFBUSxFQUFFLEtBQUssRUFBRSxPQUFPLEVBQUU7Q0FDckUsQ0FBQyxNQUFNLE1BQU0sR0FBRyxRQUFRLENBQUMsYUFBYSxDQUFDLFFBQVEsRUFBQztDQUNoRCxDQUFDLE1BQU0sQ0FBQyxFQUFFLEdBQUcsR0FBRTtDQUNmLENBQUMsTUFBTSxJQUFJLEdBQUcsVUFBVSxDQUFDLFFBQVEsRUFBRSxRQUFRLEVBQUM7Q0FDNUMsQ0FBQyxNQUFNLElBQUksR0FBRyxRQUFRLENBQUMsYUFBYSxDQUFDLE1BQU0sRUFBQztDQUM1QyxDQUFDLElBQUksQ0FBQyxXQUFXLEdBQUcsTUFBSztDQUN6QixDQUFDLE1BQU0sQ0FBQyxNQUFNLENBQUMsSUFBSSxFQUFFLElBQUksRUFBQztDQUMxQixDQUFDLGdCQUFnQixDQUFDLE1BQU0sRUFBRSxZQUFZLENBQUMsU0FBUyxFQUFDO0NBQ2pELENBQUMsTUFBTSxDQUFDLGdCQUFnQixDQUFDLE9BQU8sRUFBRSxPQUFPLEVBQUM7Q0FDMUMsQ0FBQyxPQUFPLE1BQU07Q0FDZCxDQUFDO0FBQ0Q7Q0FDQSxTQUFTLGlCQUFpQixDQUFDLFFBQVEsRUFBRSxFQUFFLEVBQUUsUUFBUSxFQUFFLEtBQUssRUFBRSxJQUFJLEVBQUU7Q0FDaEUsQ0FBQyxNQUFNLElBQUksR0FBRyxRQUFRLENBQUMsYUFBYSxDQUFDLEdBQUcsRUFBQztDQUN6QyxDQUFDLElBQUksQ0FBQyxFQUFFLEdBQUcsR0FBRTtDQUNiLENBQUMsSUFBSSxDQUFDLFNBQVMsR0FBRyxZQUFXO0NBQzdCLENBQUMsSUFBSSxDQUFDLElBQUksR0FBRyxLQUFJO0NBQ2pCLENBQUMsSUFBSSxDQUFDLE1BQU0sR0FBRyxTQUFRO0NBQ3ZCLENBQUMsSUFBSSxDQUFDLEdBQUcsR0FBRyxzQkFBcUI7Q0FDakMsQ0FBQyxNQUFNLElBQUksR0FBRyxVQUFVLENBQUMsUUFBUSxFQUFFLFFBQVEsRUFBQztDQUM1QyxDQUFDLE1BQU0sSUFBSSxHQUFHLFFBQVEsQ0FBQyxhQUFhLENBQUMsTUFBTSxFQUFDO0NBQzVDLENBQUMsSUFBSSxDQUFDLFdBQVcsR0FBRyxNQUFLO0NBQ3pCLENBQUMsSUFBSSxDQUFDLE1BQU0sQ0FBQyxJQUFJLEVBQUUsSUFBSSxFQUFDO0NBQ3hCLENBQUMsT0FBTyxJQUFJO0NBQ1osQ0FBQztBQUNEO0NBQ0EsU0FBUyxnQkFBZ0IsQ0FBQyxRQUFRLEVBQUUsRUFBRSxNQUFNLEVBQUUsVUFBVSxFQUFFLE9BQU8sRUFBRSxFQUFFO0NBQ3JFLENBQUMsTUFBTSxLQUFLLEdBQUcsUUFBUSxDQUFDLFFBQVEsRUFBQztDQUNqQyxDQUFDLE1BQU0sSUFBSSxHQUFHLFFBQVEsQ0FBQyxhQUFhLENBQUMsS0FBSyxFQUFDO0NBQzNDLENBQUMsSUFBSSxDQUFDLEVBQUUsR0FBRyxtQkFBa0I7Q0FDN0IsQ0FBQyxJQUFJLENBQUMsU0FBUyxHQUFHLGlDQUFnQztDQUNsRCxDQUFDLElBQUksQ0FBQyxZQUFZLENBQUMsTUFBTSxFQUFFLFFBQVEsRUFBQztDQUNwQyxDQUFDLElBQUksQ0FBQyxZQUFZLENBQUMsWUFBWSxFQUFFLENBQUMsQ0FBQyxVQUFVLENBQUMsRUFBQztDQUMvQyxDQUFDLGVBQWUsQ0FBQyxJQUFJLEVBQUUsS0FBSyxFQUFDO0FBQzdCO0NBQ0EsQ0FBQyxNQUFNLE1BQU0sR0FBRyxRQUFRLENBQUMsYUFBYSxDQUFDLEtBQUssRUFBQztDQUM3QyxDQUFDLE1BQU0sQ0FBQyxTQUFTLEdBQUcsb0JBQW1CO0NBQ3ZDLENBQUMsTUFBTSxLQUFLLEdBQUcsUUFBUSxDQUFDLGFBQWEsQ0FBQyxRQUFRLEVBQUM7Q0FDL0MsQ0FBQyxLQUFLLENBQUMsU0FBUyxHQUFHLG1CQUFrQjtDQUNyQyxDQUFDLEtBQUssQ0FBQyxXQUFXLEdBQUcsQ0FBQyxDQUFDLFVBQVUsRUFBQztDQUNsQyxDQUFDLE1BQU0sT0FBTyxHQUFHLGlCQUFpQixDQUFDLFFBQVEsRUFBRSxNQUFNLEVBQUUsQ0FBQyxDQUFDLGtCQUFrQixDQUFDLEVBQUUsVUFBVSxFQUFDO0NBQ3ZGLENBQUMsTUFBTSxPQUFPLEdBQUcsaUJBQWlCLENBQUMsUUFBUSxFQUFFLE1BQU0sRUFBRSxDQUFDLENBQUMsY0FBYyxDQUFDLEVBQUUsTUFBTSxFQUFDO0NBQy9FLENBQUMsTUFBTSxRQUFRLEdBQUcsaUJBQWlCLENBQUMsUUFBUSxFQUFFLE9BQU8sRUFBRSxDQUFDLENBQUMsZUFBZSxDQUFDLEVBQUUsT0FBTyxFQUFDO0NBQ25GLENBQUMsTUFBTSxDQUFDLE1BQU0sQ0FBQyxLQUFLLEVBQUUsT0FBTyxFQUFFLE9BQU8sRUFBRSxRQUFRLEVBQUM7QUFDakQ7Q0FDQSxDQUFDLE1BQU0sVUFBVSxHQUFHLFFBQVEsQ0FBQyxhQUFhLENBQUMsS0FBSyxFQUFDO0NBQ2pELENBQUMsVUFBVSxDQUFDLEVBQUUsR0FBRyxpQkFBZ0I7Q0FDakMsQ0FBQyxVQUFVLENBQUMsU0FBUyxHQUFHLGlCQUFnQjtDQUN4QyxDQUFDLFVBQVUsQ0FBQyxXQUFXLEdBQUcsQ0FBQyxDQUFDLGVBQWUsRUFBQztBQUM1QztDQUNBLENBQUMsSUFBSSxDQUFDLE1BQU0sQ0FBQyxNQUFNLEVBQUUsVUFBVSxFQUFDO0NBQ2hDLENBQUMsT0FBTyxFQUFFLElBQUksRUFBRSxVQUFVLEVBQUU7Q0FDNUIsQ0FBQztBQUNEO0NBQ0EsU0FBUyxpQkFBaUIsQ0FBQyxRQUFRLEVBQUUsUUFBUSxFQUFFLEtBQUssRUFBRSxPQUFPLEVBQUU7Q0FDL0QsQ0FBQyxNQUFNLE1BQU0sR0FBRyxRQUFRLENBQUMsYUFBYSxDQUFDLFFBQVEsRUFBQztDQUNoRCxDQUFDLE1BQU0sSUFBSSxHQUFHLFVBQVUsQ0FBQyxRQUFRLEVBQUUsUUFBUSxFQUFDO0NBQzVDLENBQUMsTUFBTSxJQUFJLEdBQUcsUUFBUSxDQUFDLGFBQWEsQ0FBQyxNQUFNLEVBQUM7Q0FDNUMsQ0FBQyxJQUFJLENBQUMsV0FBVyxHQUFHLE1BQUs7Q0FDekIsQ0FBQyxNQUFNLENBQUMsTUFBTSxDQUFDLElBQUksRUFBRSxJQUFJLEVBQUM7Q0FDMUIsQ0FBQyxnQkFBZ0IsQ0FBQyxNQUFNLEVBQUUsWUFBWSxDQUFDLFNBQVMsRUFBQztDQUNqRCxDQUFDLE1BQU0sQ0FBQyxnQkFBZ0IsQ0FBQyxPQUFPLEVBQUUsT0FBTyxFQUFDO0NBQzFDLENBQUMsT0FBTyxNQUFNO0NBQ2Q7O0NDL1RBO0NBQ0E7Q0FDQTtDQUNBO0NBQ0E7Q0FDQTtDQUNBO0FBQ0E7QUFNQTtDQUNBLE1BQU0sV0FBVyxHQUFHLElBQUc7QUFDdkI7Q0FDQTtDQUNBO0NBQ0E7Q0FDQTtDQUNBO0NBQ0EsU0FBUyxRQUFRLENBQUMsS0FBSyxHQUFHLFdBQVcsRUFBRTtDQUN2QyxDQUFDLElBQUksQ0FBQyxLQUFLLEdBQUcsTUFBSztDQUNuQixDQUFDLElBQUksQ0FBQyxPQUFPLEdBQUcsR0FBRTtDQUNsQixDQUFDLElBQUksQ0FBQyxTQUFTLEdBQUcsSUFBSSxHQUFHLEdBQUU7Q0FDM0IsQ0FBQztBQUNEO0NBQ0E7Q0FDQTtDQUNBO0NBQ0E7Q0FDQTtDQUNBLFFBQVEsQ0FBQyxTQUFTLENBQUMsR0FBRyxHQUFHLFNBQVMsS0FBSyxFQUFFLE9BQU8sRUFBRSxJQUFJLEVBQUU7Q0FDeEQsQ0FBQyxNQUFNLEtBQUssR0FBRztDQUNmLEVBQUUsRUFBRSxFQUFFLElBQUksSUFBSSxFQUFFLENBQUMsV0FBVyxFQUFFO0NBQzlCLEVBQUUsS0FBSztDQUNQLEVBQUUsT0FBTztDQUNULEVBQUUsSUFBSSxFQUFFLElBQUksS0FBSyxTQUFTLEdBQUcsU0FBUyxHQUFHLFNBQVMsQ0FBQyxJQUFJLENBQUM7Q0FDeEQsR0FBRTtDQUNGLENBQUMsSUFBSSxDQUFDLE9BQU8sQ0FBQyxJQUFJLENBQUMsS0FBSyxFQUFDO0NBQ3pCLENBQUMsR0FBRyxJQUFJLENBQUMsT0FBTyxDQUFDLE1BQU0sR0FBRyxJQUFJLENBQUMsS0FBSyxFQUFFO0NBQ3RDLEVBQUUsSUFBSSxDQUFDLE9BQU8sQ0FBQyxLQUFLLEdBQUU7Q0FDdEIsRUFBRTtDQUNGLENBQUMsSUFBSSxNQUFNLFFBQVEsSUFBSSxJQUFJLENBQUMsU0FBUyxFQUFFO0NBQ3ZDLEVBQUUsSUFBSTtDQUNOLEdBQUcsUUFBUSxDQUFDLEtBQUssRUFBQztDQUNsQixHQUFHLENBQUMsTUFBTSxLQUFLLEVBQUU7Q0FDakIsR0FBRyxPQUFPLENBQUMsS0FBSyxDQUFDLDBCQUEwQixFQUFFLEtBQUssRUFBQztDQUNuRCxHQUFHO0NBQ0gsRUFBRTtDQUNGLENBQUMsTUFBTSxNQUFNLEdBQUcsQ0FBQyxNQUFNLEVBQUUsS0FBSyxDQUFDLENBQUMsRUFBQztDQUNqQyxDQUFDLE1BQU0sRUFBRSxHQUFHLE9BQU8sQ0FBQyxLQUFLLENBQUMsSUFBSSxPQUFPLENBQUMsTUFBSztDQUMzQyxDQUFDLEdBQUcsSUFBSSxLQUFLLFNBQVMsRUFBRTtDQUN4QixFQUFFLEVBQUUsQ0FBQyxNQUFNLEVBQUUsT0FBTyxFQUFDO0NBQ3JCLEVBQUUsTUFBTTtDQUNSLEVBQUUsRUFBRSxDQUFDLE1BQU0sRUFBRSxPQUFPLEVBQUUsSUFBSSxFQUFDO0NBQzNCLEVBQUU7Q0FDRixFQUFDO0FBQ0Q7Q0FDQSxRQUFRLENBQUMsU0FBUyxDQUFDLEtBQUssR0FBRyxTQUFTLE9BQU8sRUFBRSxJQUFJLEVBQUUsRUFBRSxJQUFJLENBQUMsR0FBRyxDQUFDLE9BQU8sRUFBRSxPQUFPLEVBQUUsSUFBSSxFQUFDLEdBQUU7Q0FDdkYsUUFBUSxDQUFDLFNBQVMsQ0FBQyxJQUFJLEdBQUcsU0FBUyxPQUFPLEVBQUUsSUFBSSxFQUFFLEVBQUUsSUFBSSxDQUFDLEdBQUcsQ0FBQyxNQUFNLEVBQUUsT0FBTyxFQUFFLElBQUksRUFBQyxHQUFFO0NBQ3JGLFFBQVEsQ0FBQyxTQUFTLENBQUMsSUFBSSxHQUFHLFNBQVMsT0FBTyxFQUFFLElBQUksRUFBRSxFQUFFLElBQUksQ0FBQyxHQUFHLENBQUMsTUFBTSxFQUFFLE9BQU8sRUFBRSxJQUFJLEVBQUMsR0FBRTtDQUNyRixRQUFRLENBQUMsU0FBUyxDQUFDLEtBQUssR0FBRyxTQUFTLE9BQU8sRUFBRSxJQUFJLEVBQUUsRUFBRSxJQUFJLENBQUMsR0FBRyxDQUFDLE9BQU8sRUFBRSxPQUFPLEVBQUUsSUFBSSxFQUFDLEdBQUU7QUFDdkY7Q0FDQSxRQUFRLENBQUMsU0FBUyxDQUFDLFNBQVMsR0FBRyxTQUFTLFFBQVEsRUFBRTtDQUNsRCxDQUFDLElBQUksQ0FBQyxTQUFTLENBQUMsR0FBRyxDQUFDLFFBQVEsRUFBQztDQUM3QixDQUFDLE9BQU8sTUFBTSxJQUFJLENBQUMsU0FBUyxDQUFDLE1BQU0sQ0FBQyxRQUFRLENBQUM7Q0FDN0MsRUFBQztBQUNEO0NBQ0EsUUFBUSxDQUFDLFNBQVMsQ0FBQyxLQUFLLEdBQUcsV0FBVztDQUN0QyxDQUFDLElBQUksQ0FBQyxPQUFPLENBQUMsTUFBTSxHQUFHLEVBQUM7Q0FDeEIsQ0FBQyxJQUFJLENBQUMsR0FBRyxDQUFDLE1BQU0sRUFBRSxtQkFBbUIsRUFBQztDQUN0QyxFQUFDO0FBQ0Q7Q0FDQTtDQUNBO0NBQ0E7Q0FDQSxRQUFRLENBQUMsU0FBUyxDQUFDLFVBQVUsR0FBRyxXQUFXO0NBQzNDLENBQUMsT0FBTyxJQUFJLENBQUMsT0FBTyxDQUFDLEdBQUcsQ0FBQyxLQUFLLElBQUk7Q0FDbEMsRUFBRSxNQUFNLElBQUksR0FBRyxLQUFLLENBQUMsSUFBSSxLQUFLLFNBQVMsR0FBRyxFQUFFLEdBQUcsQ0FBQyxDQUFDLEVBQUUsSUFBSSxDQUFDLFNBQVMsQ0FBQyxLQUFLLENBQUMsSUFBSSxDQUFDLENBQUMsRUFBQztDQUMvRSxFQUFFLE9BQU8sQ0FBQyxFQUFFLEtBQUssQ0FBQyxFQUFFLENBQUMsQ0FBQyxFQUFFLEtBQUssQ0FBQyxLQUFLLENBQUMsV0FBVyxFQUFFLENBQUMsQ0FBQyxFQUFFLEtBQUssQ0FBQyxPQUFPLENBQUMsRUFBRSxJQUFJLENBQUMsQ0FBQztDQUMzRSxFQUFFLENBQUMsQ0FBQyxJQUFJLENBQUMsSUFBSSxDQUFDO0NBQ2QsRUFBQztBQUNEO0NBQ0E7Q0FDQTtDQUNBO0NBQ0E7Q0FDQSxTQUFTLFNBQVMsQ0FBQyxLQUFLLEVBQUU7Q0FDMUIsQ0FBQyxJQUFJO0NBQ0wsRUFBRSxPQUFPLElBQUksQ0FBQyxLQUFLLENBQUMsSUFBSSxDQUFDLFNBQVMsQ0FBQyxLQUFLLENBQUMsQ0FBQztDQUMxQyxFQUFFLENBQUMsTUFBTTtDQUNULEVBQUUsT0FBTyxNQUFNLENBQUMsS0FBSyxDQUFDO0NBQ3RCLEVBQUU7Q0FDRixDQUFDO0FBQ0Q7Q0FDQTtDQUNBO0NBQ0E7Q0FDQTtDQUNBO0NBQ0E7Q0FDQSxTQUFTLGtCQUFrQixDQUFDLElBQUksRUFBRTtDQUNsQyxDQUFDLE1BQU0sR0FBRyxHQUFHLElBQUksQ0FBQyxhQUFhLENBQUMsWUFBVztDQUMzQyxDQUFDLE1BQU0sWUFBWSxHQUFHLGdCQUFnQixDQUFDLElBQUksRUFBQztDQUM1QyxDQUFDLE1BQU0sUUFBUSxHQUFHLGtCQUFrQixDQUFDLElBQUksQ0FBQyxhQUFhLEVBQUM7Q0FDeEQsQ0FBQyxNQUFNLElBQUksR0FBRyxJQUFJLENBQUMscUJBQXFCLEdBQUU7Q0FDMUMsQ0FBQyxNQUFNLFVBQVUsR0FBRyxHQUFFO0NBQ3RCLENBQUMsTUFBTSxLQUFLLEdBQUcsQ0FBQyxFQUFFLE9BQU8sRUFBRSxJQUFJLEVBQUUsS0FBSyxFQUFFLENBQUMsRUFBRSxFQUFDO0NBQzVDLENBQUMsTUFBTSxLQUFLLENBQUMsTUFBTSxHQUFHLENBQUMsRUFBRTtDQUN6QixFQUFFLE1BQU0sRUFBRSxPQUFPLEVBQUUsS0FBSyxFQUFFLEdBQUcsS0FBSyxDQUFDLEtBQUssR0FBRTtDQUMxQyxFQUFFLE1BQU0sT0FBTyxHQUFHLEdBQUcsQ0FBQyxnQkFBZ0IsQ0FBQyxPQUFPLENBQUMsQ0FBQyxlQUFjO0NBQzlELEVBQUUsR0FBRyxDQUFDLFVBQVUsRUFBRSxLQUFLLEVBQUUsVUFBVSxDQUFDLENBQUMsUUFBUSxDQUFDLE9BQU8sQ0FBQyxFQUFFO0NBQ3hELEdBQUcsVUFBVSxDQUFDLElBQUksQ0FBQyxFQUFFLEtBQUssRUFBRSxHQUFHLEVBQUUsT0FBTyxDQUFDLE9BQU8sQ0FBQyxXQUFXLEVBQUUsRUFBRSxPQUFPLEVBQUUsRUFBQztDQUMxRSxHQUFHO0NBQ0gsRUFBRSxHQUFHLEtBQUssR0FBRyxDQUFDLEVBQUU7Q0FDaEIsR0FBRyxJQUFJLE1BQU0sS0FBSyxJQUFJLE9BQU8sQ0FBQyxRQUFRLEVBQUU7Q0FDeEMsSUFBSSxLQUFLLENBQUMsSUFBSSxDQUFDLEVBQUUsT0FBTyxFQUFFLEtBQUssRUFBRSxLQUFLLEVBQUUsS0FBSyxHQUFHLENBQUMsRUFBRSxFQUFDO0NBQ3BELElBQUk7Q0FDSixHQUFHO0NBQ0gsRUFBRTtDQUNGLENBQUMsT0FBTztDQUNSLEVBQUUsR0FBRyxFQUFFLElBQUksQ0FBQyxPQUFPLENBQUMsV0FBVyxFQUFFO0NBQ2pDLEVBQUUsRUFBRSxFQUFFLElBQUksQ0FBQyxFQUFFLElBQUksSUFBSTtDQUNyQixFQUFFLFNBQVMsRUFBRSxPQUFPLElBQUksQ0FBQyxTQUFTLEtBQUssUUFBUSxHQUFHLElBQUksQ0FBQyxTQUFTLENBQUMsS0FBSyxDQUFDLENBQUMsRUFBRSxHQUFHLENBQUMsR0FBRyxJQUFJO0NBQ3JGLEVBQUUsVUFBVSxFQUFFLElBQUksQ0FBQyxRQUFRLENBQUMsTUFBTTtDQUNsQyxFQUFFLFdBQVcsRUFBRSxDQUFDLElBQUksQ0FBQyxXQUFXLElBQUksRUFBRSxFQUFFLE9BQU8sQ0FBQyxNQUFNLEVBQUUsR0FBRyxDQUFDLENBQUMsSUFBSSxFQUFFLENBQUMsS0FBSyxDQUFDLENBQUMsRUFBRSxHQUFHLENBQUM7Q0FDakYsRUFBRSxJQUFJLEVBQUUsRUFBRSxDQUFDLEVBQUUsSUFBSSxDQUFDLEtBQUssQ0FBQyxJQUFJLENBQUMsQ0FBQyxDQUFDLEVBQUUsQ0FBQyxFQUFFLElBQUksQ0FBQyxLQUFLLENBQUMsSUFBSSxDQUFDLENBQUMsQ0FBQyxFQUFFLEtBQUssRUFBRSxJQUFJLENBQUMsS0FBSyxDQUFDLElBQUksQ0FBQyxLQUFLLENBQUMsRUFBRSxNQUFNLEVBQUUsSUFBSSxDQUFDLEtBQUssQ0FBQyxJQUFJLENBQUMsTUFBTSxDQUFDLEVBQUU7Q0FDeEgsRUFBRSxXQUFXLEVBQUUsSUFBSSxDQUFDLFdBQVc7Q0FDL0IsRUFBRSxpQkFBaUIsRUFBRSxtQkFBbUIsQ0FBQyxJQUFJLEVBQUUsR0FBRyxDQUFDO0NBQ25ELEVBQUUsWUFBWSxFQUFFLFVBQVUsQ0FBQyxLQUFLLENBQUMsQ0FBQyxFQUFFLENBQUMsQ0FBQztDQUN0QyxFQUFFLFlBQVksRUFBRSxlQUFlLENBQUMsWUFBWSxDQUFDO0NBQzdDLEVBQUUscUJBQXFCLEVBQUUsZUFBZSxDQUFDLFFBQVEsQ0FBQztDQUNsRCxFQUFFLFVBQVUsRUFBRSxpQkFBaUIsQ0FBQyxJQUFJLENBQUMsQ0FBQyxLQUFLLENBQUMsQ0FBQyxFQUFFLEVBQUUsQ0FBQztDQUNsRCxFQUFFO0NBQ0YsQ0FBQztBQUNEO0NBQ0E7Q0FDQTtDQUNBO0NBQ0E7Q0FDQTtDQUNBO0NBQ0EsU0FBUyxjQUFjLENBQUMsTUFBTSxFQUFFO0NBQ2hDLENBQUMsR0FBRyxDQUFDLE1BQU0sRUFBRSxlQUFlLEVBQUUsSUFBSSxFQUFFO0NBQ3BDLEVBQUUsT0FBTyxFQUFFLEtBQUssRUFBRSxxQ0FBcUMsRUFBRTtDQUN6RCxFQUFFO0NBQ0YsQ0FBQyxNQUFNLElBQUksR0FBRyxNQUFNLENBQUMsZUFBZSxDQUFDLEtBQUk7Q0FDekMsQ0FBQyxNQUFNLEdBQUcsR0FBRyxJQUFJLENBQUMsYUFBYSxDQUFDLFlBQVc7Q0FDM0MsQ0FBQyxNQUFNLEtBQUssR0FBRyx5QkFBeUIsQ0FBQyxJQUFJLEVBQUM7Q0FDOUMsQ0FBQyxNQUFNLElBQUksR0FBRyxDQUFDLEdBQUcsS0FBSyxDQUFDLFFBQVEsQ0FBQyxDQUFDLEtBQUssQ0FBQyxDQUFDLEVBQUUsRUFBRSxDQUFDLENBQUMsR0FBRyxDQUFDLEtBQUssSUFBSSxrQkFBa0IsQ0FBQyxLQUFLLENBQUMsRUFBQztDQUN0RixDQUFDLE9BQU87Q0FDUixFQUFFLEdBQUcsRUFBRSxHQUFHLENBQUMsUUFBUSxDQUFDLElBQUk7Q0FDeEIsRUFBRSxTQUFTLEVBQUUsR0FBRyxDQUFDLFNBQVMsQ0FBQyxTQUFTO0NBQ3BDLEVBQUUsU0FBUyxFQUFFLElBQUksQ0FBQyxTQUFTO0NBQzNCLEVBQUUsWUFBWSxFQUFFLElBQUksQ0FBQyxZQUFZO0NBQ2pDLEVBQUUsWUFBWSxFQUFFLElBQUksQ0FBQyxZQUFZO0NBQ2pDLEVBQUUsYUFBYSxFQUFFLEdBQUcsQ0FBQyxnQkFBZ0IsQ0FBQyxJQUFJLENBQUMsQ0FBQyxhQUFhO0NBQ3pELEVBQUUsZUFBZSxFQUFFLEtBQUssQ0FBQyxRQUFRLENBQUMsTUFBTTtDQUN4QyxFQUFFLGFBQWEsRUFBRSxjQUFjO0NBQy9CLEVBQUUsbUJBQW1CLEVBQUUsb0JBQW9CLENBQUMsTUFBTTtDQUNsRCxFQUFFLElBQUk7Q0FDTixFQUFFO0NBQ0YsQ0FBQztBQUNEO0NBQ0E7Q0FDQTtDQUNBO0NBQ0E7Q0FDQSxTQUFTLGVBQWUsQ0FBQyxPQUFPLEVBQUU7Q0FDbEMsQ0FBQyxHQUFHLENBQUMsT0FBTyxFQUFFO0NBQ2QsRUFBRSxPQUFPLElBQUk7Q0FDYixFQUFFO0NBQ0YsQ0FBQyxNQUFNLElBQUksR0FBRyxPQUFPLENBQUMscUJBQXFCLEtBQUk7Q0FDL0MsQ0FBQyxPQUFPO0NBQ1IsRUFBRSxHQUFHLEVBQUUsT0FBTyxDQUFDLE9BQU8sRUFBRSxXQUFXLEVBQUU7Q0FDckMsRUFBRSxJQUFJLEVBQUUsT0FBTyxDQUFDLFlBQVksR0FBRyxNQUFNLENBQUMsSUFBSSxJQUFJO0NBQzlDLEVBQUUsU0FBUyxFQUFFLE9BQU8sQ0FBQyxZQUFZLEdBQUcsWUFBWSxDQUFDLElBQUksT0FBTyxDQUFDLGFBQWEsR0FBRyxjQUFjLENBQUMsRUFBRSxZQUFZLENBQUMsWUFBWSxDQUFDLElBQUksSUFBSTtDQUNoSSxFQUFFLElBQUksRUFBRSxDQUFDLE9BQU8sQ0FBQyxXQUFXLElBQUksRUFBRSxFQUFFLE9BQU8sQ0FBQyxNQUFNLEVBQUUsR0FBRyxDQUFDLENBQUMsSUFBSSxFQUFFLENBQUMsS0FBSyxDQUFDLENBQUMsRUFBRSxFQUFFLENBQUM7Q0FDNUUsRUFBRSxPQUFPLEVBQUUsSUFBSSxHQUFHLElBQUksQ0FBQyxLQUFLLEdBQUcsQ0FBQyxJQUFJLElBQUksQ0FBQyxNQUFNLEdBQUcsQ0FBQyxHQUFHLElBQUk7Q0FDMUQsRUFBRTtDQUNGLENBQUM7QUFDRDtDQUNBO0NBQ0E7Q0FDQTtDQUNBO0NBQ0EsU0FBUyxpQkFBaUIsQ0FBQyxJQUFJLEVBQUU7Q0FDakMsQ0FBQyxNQUFNLE1BQU0sR0FBRyxHQUFFO0NBQ2xCLENBQUMsSUFBSSxNQUFNLEVBQUUsSUFBSSxJQUFJLENBQUMsZ0JBQWdCLENBQUMsY0FBYyxDQUFDLEVBQUU7Q0FDeEQsRUFBRSxNQUFNLEtBQUssR0FBRyxFQUFFLENBQUMsWUFBWSxDQUFDLFlBQVksRUFBQztDQUM3QyxFQUFFLEdBQUcsS0FBSyxJQUFJLENBQUMsTUFBTSxDQUFDLFFBQVEsQ0FBQyxLQUFLLENBQUMsRUFBRTtDQUN2QyxHQUFHLE1BQU0sQ0FBQyxJQUFJLENBQUMsS0FBSyxFQUFDO0NBQ3JCLEdBQUc7Q0FDSCxFQUFFO0NBQ0YsQ0FBQyxPQUFPLE1BQU07Q0FDZCxDQUFDO0FBQ0Q7Q0FDQTtDQUNBO0NBQ0E7Q0FDQTtDQUNBO0NBQ0EsU0FBUyxVQUFVLENBQUMsSUFBSSxFQUFFO0NBQzFCLENBQUMsTUFBTSxHQUFHLEdBQUcsSUFBSSxDQUFDLGFBQWEsQ0FBQyxZQUFXO0NBQzNDLENBQUMsTUFBTSxJQUFJLEdBQUcsQ0FBQyxHQUFHLElBQUksQ0FBQyxnQkFBZ0IsQ0FBQyxjQUFjLENBQUMsQ0FBQyxDQUFDLEdBQUcsQ0FBQyxFQUFFLElBQUksRUFBRSxDQUFDLFlBQVksQ0FBQyxZQUFZLENBQUMsSUFBSSxFQUFFLEVBQUM7Q0FDdkcsQ0FBQyxNQUFNLFFBQVEsR0FBRyxJQUFJLENBQUMsSUFBSSxDQUFDLENBQUMsSUFBSSxvS0FBb0ssQ0FBQyxJQUFJLENBQUMsQ0FBQyxDQUFDLEVBQUM7Q0FDOU0sQ0FBQyxNQUFNLFVBQVUsR0FBRyxJQUFJLENBQUMsSUFBSSxDQUFDLENBQUMsSUFBSSx3RUFBd0UsQ0FBQyxJQUFJLENBQUMsQ0FBQyxDQUFDLEVBQUM7Q0FDcEgsQ0FBQyxNQUFNLElBQUksR0FBRyxDQUFDLElBQUksQ0FBQyxXQUFXLElBQUksRUFBRSxFQUFFLE9BQU8sQ0FBQyxNQUFNLEVBQUUsR0FBRyxDQUFDLENBQUMsSUFBSSxHQUFFO0NBQ2xFLENBQUMsTUFBTSxVQUFVLEdBQUcsR0FBRTtDQUN0QixDQUFDLE1BQU0sQ0FBQyxHQUFHLENBQUMsRUFBRSxJQUFJLEVBQUUsSUFBSSxFQUFFLEtBQUssRUFBRSxDQUFDLEVBQUUsRUFBQztDQUNyQyxDQUFDLE1BQU0sQ0FBQyxDQUFDLE1BQU0sRUFBRTtDQUNqQixFQUFFLE1BQU0sRUFBRSxJQUFJLEVBQUUsS0FBSyxFQUFFLEdBQUcsQ0FBQyxDQUFDLEtBQUssR0FBRTtDQUNuQyxFQUFFLE1BQU0sS0FBSyxHQUFHLEdBQUcsQ0FBQyxnQkFBZ0IsQ0FBQyxJQUFJLEVBQUM7Q0FDMUMsRUFBRSxHQUFHLENBQUMsVUFBVSxDQUFDLEtBQUssQ0FBQyxVQUFVLENBQUMsQ0FBQyxRQUFRLENBQUMsS0FBSyxDQUFDLGNBQWMsQ0FBQyxFQUFFLFVBQVUsQ0FBQyxJQUFJLENBQUMsRUFBRSxLQUFLLEVBQUUsSUFBSSxFQUFFLGdCQUFnQixFQUFFLEtBQUssRUFBRSxLQUFLLENBQUMsY0FBYyxFQUFFLEVBQUM7Q0FDbEosRUFBRSxHQUFHLENBQUMsVUFBVSxDQUFDLEtBQUssQ0FBQyxVQUFVLENBQUMsQ0FBQyxRQUFRLENBQUMsS0FBSyxDQUFDLFNBQVMsQ0FBQyxFQUFFLFVBQVUsQ0FBQyxJQUFJLENBQUMsRUFBRSxLQUFLLEVBQUUsSUFBSSxFQUFFLFdBQVcsRUFBRSxLQUFLLEVBQUUsS0FBSyxDQUFDLFNBQVMsRUFBRSxFQUFDO0NBQ25JLEVBQUUsR0FBRyxLQUFLLENBQUMsVUFBVSxLQUFLLE1BQU0sSUFBSSxLQUFLLENBQUMsV0FBVyxLQUFLLE1BQU0sRUFBRSxVQUFVLENBQUMsSUFBSSxDQUFDLEVBQUUsS0FBSyxFQUFFLElBQUksRUFBRSxZQUFZLEVBQUUsS0FBSyxFQUFFLE1BQU0sRUFBRSxFQUFDO0NBQy9ILEVBQUUsR0FBRyxLQUFLLEdBQUcsRUFBRSxFQUFFLElBQUksTUFBTSxLQUFLLElBQUksSUFBSSxDQUFDLFFBQVEsRUFBRSxDQUFDLENBQUMsSUFBSSxDQUFDLEVBQUUsSUFBSSxFQUFFLEtBQUssRUFBRSxLQUFLLEVBQUUsS0FBSyxHQUFHLENBQUMsRUFBRSxFQUFDO0NBQzVGLEVBQUU7Q0FDRixDQUFDLE1BQU0sWUFBWSxHQUFHLGdCQUFnQixDQUFDLElBQUksRUFBQztDQUM1QyxDQUFDLE1BQU0sUUFBUSxHQUFHLGtCQUFrQixDQUFDLElBQUksQ0FBQyxhQUFhLEVBQUM7Q0FDeEQsQ0FBQyxNQUFNLGlCQUFpQixHQUFHLG1CQUFtQixDQUFDLElBQUksRUFBRSxHQUFHLEVBQUM7Q0FDekQsQ0FBQyxNQUFNLE9BQU8sR0FBRyxHQUFFO0NBQ25CLENBQUMsR0FBRyxRQUFRLEVBQUUsT0FBTyxDQUFDLElBQUksQ0FBQyxFQUFFLE1BQU0sRUFBRSxnQkFBZ0IsRUFBRSxLQUFLLEVBQUUsUUFBUSxFQUFFLEVBQUM7Q0FDekUsQ0FBQyxHQUFHLFVBQVUsRUFBRSxPQUFPLENBQUMsSUFBSSxDQUFDLEVBQUUsTUFBTSxFQUFFLGtCQUFrQixFQUFFLEtBQUssRUFBRSxVQUFVLEVBQUUsTUFBTSxFQUFFLENBQUMsUUFBUSxFQUFFLEVBQUM7Q0FDbEcsQ0FBQyxHQUFHLGtDQUFrQyxDQUFDLElBQUksQ0FBQyxJQUFJLENBQUMsS0FBSyxDQUFDLENBQUMsQ0FBQyxHQUFHLENBQUMsQ0FBQyxFQUFFLE9BQU8sQ0FBQyxJQUFJLENBQUMsRUFBRSxNQUFNLEVBQUUsVUFBVSxFQUFFLEVBQUM7Q0FDcEcsQ0FBQyxJQUFJLE1BQU0sQ0FBQyxJQUFJLFVBQVUsRUFBRSxPQUFPLENBQUMsSUFBSSxDQUFDLEVBQUUsTUFBTSxFQUFFLFFBQVEsRUFBRSxHQUFHLENBQUMsRUFBRSxNQUFNLEVBQUUsT0FBTyxDQUFDLFVBQVUsQ0FBQyxJQUFJLENBQUMsUUFBUSxFQUFFLEVBQUM7Q0FDOUcsQ0FBQyxHQUFHLE9BQU8sQ0FBQyxNQUFNLEtBQUssQ0FBQyxFQUFFLE9BQU8sQ0FBQyxJQUFJLENBQUMsRUFBRSxNQUFNLEVBQUUsVUFBVSxFQUFFLEVBQUM7Q0FDOUQsQ0FBQyxPQUFPO0NBQ1IsRUFBRSxpQkFBaUI7Q0FDbkIsRUFBRSxpQkFBaUIsRUFBRSxpQkFBaUIsSUFBSSxDQUFDLElBQUksQ0FBQyxZQUFZLENBQUMsa0JBQWtCLENBQUMsSUFBSSxDQUFDLElBQUksQ0FBQyxZQUFZLENBQUMsa0JBQWtCLENBQUM7Q0FDMUgsRUFBRSxPQUFPLEVBQUUsSUFBSSxDQUFDLFlBQVksQ0FBQyxrQkFBa0IsQ0FBQztDQUNoRCxFQUFFLE1BQU0sRUFBRSxJQUFJLENBQUMsWUFBWSxDQUFDLGtCQUFrQixDQUFDO0NBQy9DLEVBQUUsWUFBWSxFQUFFLGVBQWUsQ0FBQyxZQUFZLENBQUM7Q0FDN0MsRUFBRSxxQkFBcUIsRUFBRSxlQUFlLENBQUMsUUFBUSxDQUFDO0NBQ2xELEVBQUUsT0FBTztDQUNULEVBQUUsVUFBVSxFQUFFLElBQUksQ0FBQyxLQUFLLENBQUMsQ0FBQyxFQUFFLEVBQUUsQ0FBQztDQUMvQixFQUFFLFdBQVcsRUFBRSxJQUFJLENBQUMsS0FBSyxDQUFDLENBQUMsRUFBRSxHQUFHLENBQUM7Q0FDakMsRUFBRTtDQUNGLENBQUM7QUFDRDtDQUNBLFNBQVMsV0FBVyxDQUFDLE1BQU0sRUFBRTtDQUM3QixDQUFDLEdBQUcsQ0FBQyxNQUFNLEVBQUUsZUFBZSxFQUFFLElBQUksRUFBRSxPQUFPLEVBQUUsS0FBSyxFQUFFLHFCQUFxQixFQUFFO0NBQzNFLENBQUMsTUFBTSxJQUFJLEdBQUcsTUFBTSxDQUFDLGVBQWUsQ0FBQyxLQUFJO0NBQ3pDLENBQUMsTUFBTSxLQUFLLEdBQUcseUJBQXlCLENBQUMsSUFBSSxFQUFDO0NBQzlDLENBQUMsT0FBTyxDQUFDLEdBQUcsS0FBSyxDQUFDLFFBQVEsQ0FBQyxDQUFDLEtBQUssQ0FBQyxDQUFDLEVBQUUsRUFBRSxDQUFDLENBQUMsR0FBRyxDQUFDLENBQUMsR0FBRyxFQUFFLENBQUMsTUFBTSxFQUFFLEtBQUssRUFBRSxDQUFDLEVBQUUsR0FBRyxVQUFVLENBQUMsR0FBRyxDQUFDLEVBQUUsQ0FBQyxDQUFDO0NBQzVGLENBQUM7QUFDRDtDQUNBO0NBQ0E7Q0FDQTtDQUNBO0NBQ0E7Q0FDQTtDQUNBO0NBQ0E7Q0FDQTtDQUNBLFNBQVMsa0JBQWtCLENBQUMsTUFBTSxFQUFFLEVBQUUsR0FBRyxFQUFFLFNBQVMsRUFBRSxFQUFFO0NBQ3hELENBQUMsTUFBTSxHQUFHLEdBQUc7Q0FDYixFQUFFLE9BQU8sRUFBRSxDQUFDO0NBQ1osRUFBRSxHQUFHO0NBQ0wsRUFBRSxVQUFVLEVBQUUsTUFBTSxHQUFHLENBQUMsT0FBTyxDQUFDLEtBQUssRUFBRTtDQUN2QyxFQUFFLFVBQVUsRUFBRSxNQUFNLEdBQUcsQ0FBQyxVQUFVLEVBQUU7Q0FDcEMsRUFBRSxLQUFLLEVBQUUsTUFBTSxHQUFHLENBQUMsS0FBSyxFQUFFO0NBQzFCLEVBQUUsY0FBYyxFQUFFLE1BQU0sY0FBYyxDQUFDLFNBQVMsRUFBRSxDQUFDO0NBQ25ELEVBQUUsbUJBQW1CLEVBQUUsTUFBTTtDQUM3QixHQUFHLE1BQU0sTUFBTSxHQUFHLFNBQVMsR0FBRTtDQUM3QixHQUFHLEdBQUcsQ0FBQyxNQUFNLEVBQUUsZUFBZSxFQUFFLElBQUksRUFBRTtDQUN0QyxJQUFJLE9BQU8sRUFBRSxLQUFLLEVBQUUscUJBQXFCLEVBQUU7Q0FDM0MsSUFBSTtDQUNKLEdBQUcsTUFBTSxJQUFJLEdBQUcsTUFBTSxDQUFDLGVBQWUsQ0FBQyxLQUFJO0NBQzNDLEdBQUcsTUFBTSxLQUFLLEdBQUcseUJBQXlCLENBQUMsSUFBSSxFQUFDO0NBQ2hELEdBQUcsT0FBTyxDQUFDLEdBQUcsS0FBSyxDQUFDLFFBQVEsQ0FBQztDQUM3QixLQUFLLE1BQU0sQ0FBQyxFQUFFLElBQUksRUFBRSxDQUFDLHFCQUFxQixFQUFFLENBQUMsTUFBTSxHQUFHLENBQUMsQ0FBQztDQUN4RCxLQUFLLEtBQUssQ0FBQyxDQUFDLEVBQUUsRUFBRSxDQUFDO0NBQ2pCLEtBQUssR0FBRyxDQUFDLGtCQUFrQixDQUFDO0NBQzVCLEdBQUc7Q0FDSCxFQUFFLHNCQUFzQixFQUFFLE1BQU07Q0FDaEMsR0FBRyxNQUFNLE1BQU0sR0FBRyxTQUFTLEdBQUU7Q0FDN0IsR0FBRyxHQUFHLENBQUMsTUFBTSxFQUFFLGVBQWUsRUFBRSxJQUFJLEVBQUU7Q0FDdEMsSUFBSSxPQUFPLENBQUM7Q0FDWixJQUFJO0NBQ0osR0FBRyxNQUFNLElBQUksR0FBRyxNQUFNLENBQUMsZUFBZSxDQUFDLEtBQUk7Q0FDM0MsR0FBRyxNQUFNLEtBQUssR0FBRyx5QkFBeUIsQ0FBQyxJQUFJLEVBQUM7Q0FDaEQsR0FBRyxJQUFJLEtBQUssR0FBRyxFQUFDO0NBQ2hCLEdBQUcsSUFBSSxNQUFNLEdBQUcsSUFBSSxLQUFLLENBQUMsUUFBUSxFQUFFO0NBQ3BDLElBQUksTUFBTSxHQUFHLEdBQUcsZ0JBQWdCLENBQUMsR0FBRyxFQUFDO0NBQ3JDLElBQUksR0FBRyxHQUFHLEVBQUU7Q0FDWixLQUFLLEdBQUcsQ0FBQyxLQUFLLENBQUMsT0FBTyxHQUFHLG9CQUFtQjtDQUM1QyxLQUFLLEdBQUcsQ0FBQyxLQUFLLENBQUMsYUFBYSxHQUFHLE1BQUs7Q0FDcEMsS0FBSyxLQUFLLEdBQUU7Q0FDWixLQUFLO0NBQ0wsSUFBSTtDQUNKLEdBQUcsR0FBRyxDQUFDLElBQUksQ0FBQyw0QkFBNEIsRUFBRSxFQUFFLEtBQUssRUFBRSxFQUFDO0NBQ3BELEdBQUcsT0FBTyxLQUFLO0NBQ2YsR0FBRztDQUNILEVBQUUsY0FBYyxFQUFFLE1BQU07Q0FDeEIsR0FBRyxNQUFNLE1BQU0sR0FBRyxTQUFTLEdBQUU7Q0FDN0IsR0FBRyxNQUFNLElBQUksR0FBRyxNQUFNLEVBQUUsZUFBZSxFQUFFLEtBQUk7Q0FDN0MsR0FBRyxHQUFHLENBQUMsSUFBSSxFQUFFO0NBQ2IsSUFBSSxPQUFPLEVBQUUsS0FBSyxFQUFFLHFCQUFxQixFQUFFO0NBQzNDLElBQUk7Q0FDSixHQUFHLE1BQU0sS0FBSyxHQUFHLHlCQUF5QixDQUFDLElBQUksRUFBQztDQUNoRCxHQUFHLE1BQU0sSUFBSSxHQUFHLENBQUMsR0FBRyxLQUFLLENBQUMsUUFBUSxDQUFDLENBQUMsS0FBSyxDQUFDLENBQUMsRUFBRSxFQUFFLEVBQUM7Q0FDaEQsR0FBRyxPQUFPLElBQUksQ0FBQyxHQUFHLENBQUMsQ0FBQyxHQUFHLEVBQUUsS0FBSyxLQUFLO0NBQ25DLElBQUksTUFBTSxJQUFJLEdBQUcsQ0FBQyxHQUFHLEdBQUcsQ0FBQyxnQkFBZ0IsQ0FBQyxjQUFjLENBQUMsQ0FBQyxDQUFDLEdBQUcsQ0FBQyxFQUFFLElBQUksRUFBRSxDQUFDLFlBQVksQ0FBQyxZQUFZLENBQUMsRUFBQztDQUNuRyxJQUFJLE1BQU0sT0FBTyxHQUFHLE9BQU8sQ0FBQyxHQUFHLENBQUMsYUFBYSxDQUFDLG1FQUFtRSxDQUFDLEVBQUM7Q0FDbkgsSUFBSSxPQUFPO0NBQ1gsS0FBSyxLQUFLO0NBQ1YsS0FBSyxpQkFBaUIsRUFBRSxtQkFBbUIsQ0FBQyxHQUFHLEVBQUUsR0FBRyxDQUFDLGFBQWEsQ0FBQyxXQUFXLENBQUM7Q0FDL0UsS0FBSyxZQUFZLEVBQUUsZUFBZSxDQUFDLGdCQUFnQixDQUFDLEdBQUcsQ0FBQyxDQUFDO0NBQ3pELEtBQUssbUJBQW1CLEVBQUUsT0FBTztDQUNqQyxLQUFLLFVBQVUsRUFBRSxJQUFJLENBQUMsS0FBSyxDQUFDLENBQUMsRUFBRSxFQUFFLENBQUM7Q0FDbEMsS0FBSyxJQUFJLEVBQUUsQ0FBQyxHQUFHLENBQUMsV0FBVyxJQUFJLEVBQUUsRUFBRSxPQUFPLENBQUMsTUFBTSxFQUFFLEdBQUcsQ0FBQyxDQUFDLElBQUksRUFBRSxDQUFDLEtBQUssQ0FBQyxDQUFDLEVBQUUsRUFBRSxDQUFDO0NBQzNFLEtBQUs7Q0FDTCxJQUFJLENBQUM7Q0FDTCxHQUFHO0NBQ0gsRUFBRSxlQUFlLEVBQUUsTUFBTTtDQUN6QixHQUFHLE1BQU0sSUFBSSxHQUFHLGtCQUFrQixDQUFDLE1BQU0sQ0FBQyxRQUFRLEVBQUM7Q0FDbkQsR0FBRyxNQUFNLEtBQUssR0FBRyxDQUFDLEdBQUcsTUFBTSxDQUFDLFFBQVEsQ0FBQyxnQkFBZ0IsQ0FBQywyREFBMkQsQ0FBQyxDQUFDO0NBQ25ILEtBQUssR0FBRyxDQUFDLEVBQUUsS0FBSyxFQUFFLElBQUksRUFBRSxFQUFFLENBQUMsWUFBWSxDQUFDLE1BQU0sQ0FBQyxFQUFFLElBQUksRUFBRSxDQUFDLEVBQUUsQ0FBQyxXQUFXLElBQUksRUFBRSxFQUFFLE9BQU8sQ0FBQyxNQUFNLEVBQUUsR0FBRyxDQUFDLENBQUMsSUFBSSxFQUFFLENBQUMsS0FBSyxDQUFDLENBQUMsRUFBRSxHQUFHLENBQUMsRUFBRSxDQUFDLEVBQUM7Q0FDM0gsR0FBRyxPQUFPLEVBQUUsS0FBSyxFQUFFLGVBQWUsQ0FBQyxJQUFJLENBQUMsRUFBRSxLQUFLLEVBQUU7Q0FDakQsR0FBRztDQUNILEVBQUUsVUFBVSxFQUFFLENBQUMsRUFBRSxLQUFLLFVBQVUsQ0FBQyxFQUFFLENBQUM7Q0FDcEMsRUFBRSxXQUFXLEVBQUUsTUFBTSxXQUFXLENBQUMsU0FBUyxFQUFFLENBQUM7Q0FDN0MsRUFBRSxJQUFJLEVBQUUsTUFBTTtDQUNkLEdBQUcsOENBQThDO0NBQ2pELEdBQUcsOENBQThDO0NBQ2pELEdBQUcsOERBQThEO0NBQ2pFLEdBQUcsdURBQXVEO0NBQzFELEdBQUcsd0VBQXdFO0NBQzNFLEdBQUcsdUVBQXVFO0NBQzFFLEdBQUcsc0ZBQXNGO0NBQ3pGLEdBQUcscUVBQXFFO0NBQ3hFLEdBQUcsNERBQTREO0NBQy9ELEdBQUcsdUNBQXVDO0NBQzFDLEdBQUcsQ0FBQyxJQUFJLENBQUMsSUFBSSxDQUFDO0NBQ2QsR0FBRTtDQUNGLENBQUMsTUFBTSxDQUFDLFdBQVcsR0FBRyxJQUFHO0NBQ3pCLENBQUMsR0FBRyxDQUFDLElBQUksQ0FBQywyQ0FBMkMsRUFBRSxFQUFFLElBQUksRUFBRSxHQUFHLENBQUMsSUFBSSxFQUFFLEVBQUUsRUFBQztDQUM1RSxDQUFDLE9BQU8sR0FBRztDQUNYOzs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7O0NDclZBO0FBQ0E7QUFRQTtDQUNBLE1BQU0sZ0JBQWdCLEdBQUcsb0JBQW1CO0NBQzVDLE1BQU0sdUJBQXVCLEdBQUcsMEJBQXlCO0FBQ3pEO0NBQ0EsTUFBTSxVQUFVLEdBQUc7Q0FDbkIsQ0FBQyxFQUFFLE1BQU0sRUFBRSxJQUFJLEVBQUUsSUFBSSxFQUFFLFVBQVUsRUFBRSxRQUFRLEVBQUUscUJBQXFCLEVBQUUsT0FBTyxFQUFFLG9CQUFvQixFQUFFO0NBQ25HLENBQUMsRUFBRSxNQUFNLEVBQUUscUJBQXFCLEVBQUUsSUFBSSxFQUFFLE1BQU0sRUFBRSxRQUFRLEVBQUUscUJBQXFCLEVBQUUsT0FBTyxFQUFFLG9CQUFvQixFQUFFO0NBQ2hILENBQUMsRUFBRSxNQUFNLEVBQUUsWUFBWSxFQUFFLElBQUksRUFBRSxNQUFNLEVBQUUsUUFBUSxFQUFFLHFCQUFxQixFQUFFLE9BQU8sRUFBRSxvQkFBb0IsRUFBRTtDQUN2RyxDQUFDLEVBQUUsTUFBTSxFQUFFLGVBQWUsRUFBRSxJQUFJLEVBQUUsTUFBTSxFQUFFLFFBQVEsRUFBRSxxQkFBcUIsRUFBRSxPQUFPLEVBQUUsb0JBQW9CLEVBQUU7Q0FDMUcsQ0FBQyxFQUFFLE1BQU0sRUFBRSxJQUFJLEVBQUUsSUFBSSxFQUFFLE9BQU8sRUFBRSxRQUFRLEVBQUUscUJBQXFCLEVBQUUsT0FBTyxFQUFFLG9CQUFvQixFQUFFO0NBQ2hHLEVBQUM7QUFDRDtDQUNBLFNBQVMsY0FBYyxDQUFDLE1BQU0sRUFBRTtDQUNoQyxDQUFDLElBQUk7Q0FDTCxFQUFFLE1BQU0sT0FBTyxHQUFHLE1BQU0sRUFBRSxhQUFZO0NBQ3RDLEVBQUUsR0FBRyxDQUFDLE9BQU8sRUFBRSxPQUFPLElBQUk7Q0FDMUIsRUFBRSxPQUFPLE9BQU8sQ0FBQyxPQUFPLENBQUMsZ0JBQWdCLENBQUMsS0FBSyxHQUFHLElBQUksT0FBTyxDQUFDLE9BQU8sQ0FBQyx1QkFBdUIsQ0FBQyxLQUFLLEdBQUc7Q0FDdEcsRUFBRSxDQUFDLE1BQU07Q0FDVCxFQUFFLE9BQU8sSUFBSTtDQUNiLEVBQUU7Q0FDRixDQUFDO0FBQ0Q7Q0FDQSxTQUFTLFlBQVksQ0FBQyxNQUFNLEVBQUU7Q0FDOUIsQ0FBQyxJQUFJO0NBQ0wsRUFBRSxNQUFNLEVBQUUsWUFBWSxFQUFFLE9BQU8sQ0FBQyxnQkFBZ0IsRUFBRSxHQUFHLEVBQUM7Q0FDdEQsRUFBRSxNQUFNLEVBQUUsWUFBWSxFQUFFLE9BQU8sQ0FBQyx1QkFBdUIsRUFBRSxHQUFHLEVBQUM7Q0FDN0QsRUFBRSxDQUFDLE1BQU0sRUFBRTtDQUNYLENBQUM7QUFDRDtDQUNBO0NBQ0E7Q0FDQTtDQUNBO0NBQ0E7Q0FDQSxTQUFTLFVBQVUsQ0FBQyxRQUFRLEVBQUUsT0FBTyxHQUFHLEVBQUUsRUFBRTtDQUM1QyxDQUFDLFlBQVksQ0FBQyxRQUFRLEVBQUM7Q0FDdkIsQ0FBQyxNQUFNLE1BQU0sR0FBRyxRQUFRLENBQUMsWUFBVztDQUNwQyxDQUFDLE1BQU0sS0FBSyxHQUFHLEVBQUUsSUFBSSxFQUFFLEtBQUssRUFBRSxLQUFLLEVBQUUsQ0FBQyxFQUFFLGFBQWEsRUFBRSxJQUFJLEdBQUU7QUFDN0Q7Q0FDQSxDQUFDLE1BQU0sSUFBSSxHQUFHLFFBQVEsQ0FBQyxhQUFhLENBQUMsS0FBSyxFQUFDO0NBQzNDLENBQUMsSUFBSSxDQUFDLEVBQUUsR0FBRyxZQUFXO0NBQ3RCLENBQUMsSUFBSSxDQUFDLFNBQVMsR0FBRyxZQUFXO0NBQzdCLENBQUMsSUFBSSxDQUFDLFlBQVksQ0FBQyxNQUFNLEVBQUUsUUFBUSxFQUFDO0NBQ3BDLENBQUMsSUFBSSxDQUFDLFlBQVksQ0FBQyxZQUFZLEVBQUUsTUFBTSxFQUFDO0NBQ3hDLENBQUMsSUFBSSxDQUFDLFlBQVksQ0FBQyxpQkFBaUIsRUFBRSxpQkFBaUIsRUFBQztDQUN4RCxDQUFDLGNBQWMsQ0FBQyxJQUFJLEVBQUUsUUFBUSxDQUFDLFFBQVEsQ0FBQyxFQUFDO0FBQ3pDO0NBQ0EsQ0FBQyxNQUFNLFFBQVEsR0FBRyxRQUFRLENBQUMsYUFBYSxDQUFDLEtBQUssRUFBQztDQUMvQyxDQUFDLFFBQVEsQ0FBQyxTQUFTLEdBQUcscUJBQW9CO0NBQzFDLENBQUMsTUFBTSxTQUFTLEdBQUcsUUFBUSxDQUFDLGFBQWEsQ0FBQyxLQUFLLEVBQUM7Q0FDaEQsQ0FBQyxTQUFTLENBQUMsU0FBUyxHQUFHLHNCQUFxQjtDQUM1QyxDQUFDLFNBQVMsQ0FBQyxZQUFZLENBQUMsYUFBYSxFQUFFLE1BQU0sRUFBQztBQUM5QztDQUNBLENBQUMsTUFBTSxJQUFJLEdBQUcsUUFBUSxDQUFDLGFBQWEsQ0FBQyxLQUFLLEVBQUM7Q0FDM0MsQ0FBQyxJQUFJLENBQUMsU0FBUyxHQUFHLGlCQUFnQjtBQUNsQztDQUNBLENBQUMsTUFBTSxHQUFHLEdBQUcsUUFBUSxDQUFDLGFBQWEsQ0FBQyxLQUFLLEVBQUM7Q0FDMUMsQ0FBQyxHQUFHLENBQUMsU0FBUyxHQUFHLGdCQUFlO0NBQ2hDLENBQUMsTUFBTSxTQUFTLEdBQUcsUUFBUSxDQUFDLGFBQWEsQ0FBQyxNQUFNLEVBQUM7Q0FDakQsQ0FBQyxTQUFTLENBQUMsRUFBRSxHQUFHLHVCQUFzQjtDQUN0QyxDQUFDLFNBQVMsQ0FBQyxTQUFTLEdBQUcsdUJBQXNCO0NBQzdDLENBQUMsTUFBTSxJQUFJLEdBQUcsUUFBUSxDQUFDLGFBQWEsQ0FBQyxRQUFRLEVBQUM7Q0FDOUMsQ0FBQyxJQUFJLENBQUMsRUFBRSxHQUFHLGlCQUFnQjtDQUMzQixDQUFDLElBQUksQ0FBQyxTQUFTLEdBQUcsaUJBQWdCO0NBQ2xDLENBQUMsSUFBSSxDQUFDLElBQUksR0FBRyxTQUFRO0NBQ3JCLENBQUMsSUFBSSxDQUFDLFdBQVcsR0FBRyxDQUFDLENBQUMsYUFBYSxFQUFDO0NBQ3BDLENBQUMsSUFBSSxDQUFDLGdCQUFnQixDQUFDLE9BQU8sRUFBRSxNQUFNLEtBQUssQ0FBQyxJQUFJLENBQUMsRUFBQztDQUNsRCxDQUFDLEdBQUcsQ0FBQyxNQUFNLENBQUMsU0FBUyxFQUFFLElBQUksRUFBQztBQUM1QjtDQUNBLENBQUMsTUFBTSxJQUFJLEdBQUcsUUFBUSxDQUFDLGFBQWEsQ0FBQyxLQUFLLEVBQUM7Q0FDM0MsQ0FBQyxJQUFJLENBQUMsU0FBUyxHQUFHLGlCQUFnQjtDQUNsQyxDQUFDLE1BQU0sUUFBUSxHQUFHLFFBQVEsQ0FBQyxhQUFhLENBQUMsTUFBTSxFQUFDO0NBQ2hELENBQUMsUUFBUSxDQUFDLFNBQVMsR0FBRyxpQkFBZ0I7Q0FDdEMsQ0FBQyxRQUFRLENBQUMsWUFBWSxDQUFDLGFBQWEsRUFBRSxNQUFNLEVBQUM7Q0FDN0MsQ0FBQyxNQUFNLEtBQUssR0FBRyxRQUFRLENBQUMsYUFBYSxDQUFDLElBQUksRUFBQztDQUMzQyxDQUFDLEtBQUssQ0FBQyxFQUFFLEdBQUcsa0JBQWlCO0NBQzdCLENBQUMsS0FBSyxDQUFDLFNBQVMsR0FBRyxrQkFBaUI7Q0FDcEMsQ0FBQyxJQUFJLENBQUMsTUFBTSxDQUFDLFFBQVEsRUFBRSxLQUFLLEVBQUM7QUFDN0I7Q0FDQSxDQUFDLE1BQU0sSUFBSSxHQUFHLFFBQVEsQ0FBQyxhQUFhLENBQUMsR0FBRyxFQUFDO0NBQ3pDLENBQUMsSUFBSSxDQUFDLEVBQUUsR0FBRyxpQkFBZ0I7Q0FDM0IsQ0FBQyxJQUFJLENBQUMsU0FBUyxHQUFHLGlCQUFnQjtBQUNsQztDQUNBLENBQUMsTUFBTSxJQUFJLEdBQUcsUUFBUSxDQUFDLGFBQWEsQ0FBQyxLQUFLLEVBQUM7Q0FDM0MsQ0FBQyxJQUFJLENBQUMsU0FBUyxHQUFHLGlCQUFnQjtDQUNsQyxDQUFDLElBQUksQ0FBQyxZQUFZLENBQUMsTUFBTSxFQUFFLE9BQU8sRUFBQztDQUNuQyxDQUFDLElBQUksQ0FBQyxZQUFZLENBQUMsWUFBWSxFQUFFLENBQUMsQ0FBQyxhQUFhLENBQUMsRUFBQztDQUNsRCxDQUFDLE1BQU0sVUFBVSxHQUFHLFVBQVUsQ0FBQyxHQUFHLENBQUMsQ0FBQyxJQUFJLEVBQUUsS0FBSyxLQUFLO0NBQ3BELEVBQUUsTUFBTSxHQUFHLEdBQUcsUUFBUSxDQUFDLGFBQWEsQ0FBQyxRQUFRLEVBQUM7Q0FDOUMsRUFBRSxHQUFHLENBQUMsSUFBSSxHQUFHLFNBQVE7Q0FDckIsRUFBRSxHQUFHLENBQUMsU0FBUyxHQUFHLGdCQUFlO0NBQ2pDLEVBQUUsR0FBRyxDQUFDLFlBQVksQ0FBQyxZQUFZLEVBQUUsQ0FBQyxDQUFDLGlCQUFpQixFQUFFLEVBQUUsSUFBSSxFQUFFLEtBQUssR0FBRyxDQUFDLEVBQUUsQ0FBQyxFQUFDO0NBQzNFLEVBQUUsR0FBRyxDQUFDLGdCQUFnQixDQUFDLE9BQU8sRUFBRSxNQUFNLElBQUksQ0FBQyxLQUFLLENBQUMsRUFBQztDQUNsRCxFQUFFLElBQUksQ0FBQyxNQUFNLENBQUMsR0FBRyxFQUFDO0NBQ2xCLEVBQUUsT0FBTyxHQUFHO0NBQ1osRUFBRSxFQUFDO0FBQ0g7Q0FDQSxDQUFDLE1BQU0sTUFBTSxHQUFHLFFBQVEsQ0FBQyxhQUFhLENBQUMsS0FBSyxFQUFDO0NBQzdDLENBQUMsTUFBTSxDQUFDLFNBQVMsR0FBRyxtQkFBa0I7Q0FDdEMsQ0FBQyxNQUFNLElBQUksR0FBRyxRQUFRLENBQUMsYUFBYSxDQUFDLFFBQVEsRUFBQztDQUM5QyxDQUFDLElBQUksQ0FBQyxFQUFFLEdBQUcsaUJBQWdCO0NBQzNCLENBQUMsSUFBSSxDQUFDLFdBQVcsR0FBRyxDQUFDLENBQUMsYUFBYSxFQUFDO0NBQ3BDLENBQUMsZ0JBQWdCLENBQUMsSUFBSSxFQUFFLFlBQVksQ0FBQyxTQUFTLEVBQUM7Q0FDL0MsQ0FBQyxJQUFJLENBQUMsZ0JBQWdCLENBQUMsT0FBTyxFQUFFLE1BQU0sUUFBUSxFQUFFLEVBQUM7Q0FDakQsQ0FBQyxNQUFNLE9BQU8sR0FBRyxRQUFRLENBQUMsYUFBYSxDQUFDLE1BQU0sRUFBQztDQUMvQyxDQUFDLE9BQU8sQ0FBQyxFQUFFLEdBQUcsb0JBQW1CO0NBQ2pDLENBQUMsT0FBTyxDQUFDLFNBQVMsR0FBRyxvQkFBbUI7Q0FDeEMsQ0FBQyxNQUFNLElBQUksR0FBRyxRQUFRLENBQUMsYUFBYSxDQUFDLFFBQVEsRUFBQztDQUM5QyxDQUFDLElBQUksQ0FBQyxFQUFFLEdBQUcsaUJBQWdCO0NBQzNCLENBQUMsSUFBSSxDQUFDLFdBQVcsR0FBRyxDQUFDLENBQUMsYUFBYSxFQUFDO0NBQ3BDLENBQUMsZ0JBQWdCLENBQUMsSUFBSSxFQUFFLFlBQVksQ0FBQyxPQUFPLEVBQUM7Q0FDN0MsQ0FBQyxJQUFJLENBQUMsZ0JBQWdCLENBQUMsT0FBTyxFQUFFLE1BQU0sUUFBUSxFQUFFLEVBQUM7Q0FDakQsQ0FBQyxNQUFNLENBQUMsTUFBTSxDQUFDLElBQUksRUFBRSxPQUFPLEVBQUUsSUFBSSxFQUFDO0FBQ25DO0NBQ0EsQ0FBQyxJQUFJLENBQUMsTUFBTSxDQUFDLEdBQUcsRUFBRSxJQUFJLEVBQUUsSUFBSSxFQUFFLElBQUksRUFBRSxNQUFNLEVBQUM7Q0FDM0MsQ0FBQyxJQUFJLENBQUMsTUFBTSxDQUFDLFFBQVEsRUFBRSxTQUFTLEVBQUUsSUFBSSxFQUFDO0FBQ3ZDO0NBQ0EsQ0FBQyxTQUFTLFVBQVUsR0FBRztDQUN2QixFQUFFLEdBQUcsQ0FBQyxLQUFLLENBQUMsSUFBSSxFQUFFLE1BQU07Q0FDeEIsRUFBRSxNQUFNLElBQUksR0FBRyxVQUFVLENBQUMsS0FBSyxDQUFDLEtBQUssRUFBQztDQUN0QyxFQUFFLE1BQU0sTUFBTSxHQUFHLElBQUksQ0FBQyxNQUFNLEdBQUcsUUFBUSxDQUFDLGFBQWEsQ0FBQyxJQUFJLENBQUMsTUFBTSxDQUFDLEdBQUcsS0FBSTtDQUN6RSxFQUFFLE1BQU0sSUFBSSxHQUFHLE1BQU0sRUFBRSxxQkFBcUIsS0FBSTtDQUNoRCxFQUFFLE1BQU0sU0FBUyxHQUFHLE9BQU8sQ0FBQyxJQUFJLElBQUksSUFBSSxDQUFDLEtBQUssR0FBRyxDQUFDLElBQUksSUFBSSxDQUFDLE1BQU0sR0FBRyxDQUFDLEVBQUM7Q0FDdEUsRUFBRSxJQUFJLENBQUMsU0FBUyxDQUFDLE1BQU0sQ0FBQyxxQkFBcUIsRUFBRSxDQUFDLFNBQVMsRUFBQztDQUMxRCxFQUFFLEdBQUcsQ0FBQyxTQUFTLEVBQUU7Q0FDakIsR0FBRyxTQUFTLENBQUMsS0FBSyxDQUFDLE9BQU8sR0FBRyxPQUFNO0NBQ25DLEdBQUcsSUFBSSxDQUFDLEtBQUssQ0FBQyxJQUFJLEdBQUcsTUFBSztDQUMxQixHQUFHLElBQUksQ0FBQyxLQUFLLENBQUMsR0FBRyxHQUFHLE1BQUs7Q0FDekIsR0FBRyxJQUFJLENBQUMsS0FBSyxDQUFDLFNBQVMsR0FBRyx3QkFBdUI7Q0FDakQsR0FBRyxNQUFNO0NBQ1QsR0FBRztDQUNILEVBQUUsTUFBTSxPQUFPLEdBQUcsRUFBQztDQUNuQixFQUFFLFNBQVMsQ0FBQyxLQUFLLENBQUMsT0FBTyxHQUFHLFFBQU87Q0FDbkMsRUFBRSxTQUFTLENBQUMsS0FBSyxDQUFDLElBQUksR0FBRyxDQUFDLEVBQUUsSUFBSSxDQUFDLEdBQUcsQ0FBQyxDQUFDLEVBQUUsSUFBSSxDQUFDLElBQUksR0FBRyxPQUFPLENBQUMsQ0FBQyxFQUFFLEVBQUM7Q0FDaEUsRUFBRSxTQUFTLENBQUMsS0FBSyxDQUFDLEdBQUcsR0FBRyxDQUFDLEVBQUUsSUFBSSxDQUFDLEdBQUcsQ0FBQyxDQUFDLEVBQUUsSUFBSSxDQUFDLEdBQUcsR0FBRyxPQUFPLENBQUMsQ0FBQyxFQUFFLEVBQUM7Q0FDOUQsRUFBRSxTQUFTLENBQUMsS0FBSyxDQUFDLEtBQUssR0FBRyxDQUFDLEVBQUUsSUFBSSxDQUFDLEtBQUssR0FBRyxPQUFPLEdBQUcsQ0FBQyxDQUFDLEVBQUUsRUFBQztDQUN6RCxFQUFFLFNBQVMsQ0FBQyxLQUFLLENBQUMsTUFBTSxHQUFHLENBQUMsRUFBRSxJQUFJLENBQUMsTUFBTSxHQUFHLE9BQU8sR0FBRyxDQUFDLENBQUMsRUFBRSxFQUFDO0NBQzNELEVBQUUsTUFBTSxFQUFFLEdBQUcsTUFBTSxFQUFFLFVBQVUsSUFBSSxRQUFRLENBQUMsZUFBZSxFQUFFLFdBQVcsSUFBSSxLQUFJO0NBQ2hGLEVBQUUsTUFBTSxFQUFFLEdBQUcsTUFBTSxFQUFFLFdBQVcsSUFBSSxRQUFRLENBQUMsZUFBZSxFQUFFLFlBQVksSUFBSSxJQUFHO0NBQ2pGLEVBQUUsTUFBTSxTQUFTLEdBQUcsSUFBSSxDQUFDLFdBQVcsSUFBSSxJQUFHO0NBQzNDLEVBQUUsTUFBTSxVQUFVLEdBQUcsSUFBSSxDQUFDLFlBQVksSUFBSSxJQUFHO0NBQzdDLEVBQUUsTUFBTSxHQUFHLEdBQUcsR0FBRTtDQUNoQixFQUFFLE1BQU0sTUFBTSxHQUFHLEdBQUU7Q0FDbkIsRUFBRSxJQUFJLFNBQVE7Q0FDZCxFQUFFLElBQUksUUFBTztDQUNiLEVBQUUsR0FBRyxJQUFJLENBQUMsSUFBSSxHQUFHLEdBQUcsR0FBRyxTQUFTLElBQUksTUFBTSxFQUFFO0NBQzVDLEdBQUcsUUFBUSxHQUFHLElBQUksQ0FBQyxJQUFJLEdBQUcsR0FBRyxHQUFHLFVBQVM7Q0FDekMsR0FBRyxPQUFPLEdBQUcsSUFBSSxDQUFDLEdBQUcsR0FBRyxJQUFJLENBQUMsTUFBTSxHQUFHLENBQUMsR0FBRyxVQUFVLEdBQUcsRUFBQztDQUN4RCxHQUFHLE1BQU0sR0FBRyxJQUFJLENBQUMsS0FBSyxHQUFHLEdBQUcsR0FBRyxTQUFTLElBQUksRUFBRSxHQUFHLE1BQU0sRUFBRTtDQUN6RCxHQUFHLFFBQVEsR0FBRyxJQUFJLENBQUMsS0FBSyxHQUFHLElBQUc7Q0FDOUIsR0FBRyxPQUFPLEdBQUcsSUFBSSxDQUFDLEdBQUcsR0FBRyxJQUFJLENBQUMsTUFBTSxHQUFHLENBQUMsR0FBRyxVQUFVLEdBQUcsRUFBQztDQUN4RCxHQUFHLE1BQU0sR0FBRyxJQUFJLENBQUMsTUFBTSxHQUFHLEdBQUcsR0FBRyxVQUFVLElBQUksRUFBRSxHQUFHLE1BQU0sRUFBRTtDQUMzRCxHQUFHLE9BQU8sR0FBRyxJQUFJLENBQUMsTUFBTSxHQUFHLElBQUc7Q0FDOUIsR0FBRyxRQUFRLEdBQUcsSUFBSSxDQUFDLEtBQUssR0FBRyxVQUFTO0NBQ3BDLEdBQUcsTUFBTSxHQUFHLElBQUksQ0FBQyxHQUFHLEdBQUcsR0FBRyxHQUFHLFVBQVUsSUFBSSxNQUFNLEVBQUU7Q0FDbkQsR0FBRyxPQUFPLEdBQUcsSUFBSSxDQUFDLEdBQUcsR0FBRyxHQUFHLEdBQUcsV0FBVTtDQUN4QyxHQUFHLFFBQVEsR0FBRyxJQUFJLENBQUMsS0FBSyxHQUFHLFVBQVM7Q0FDcEMsR0FBRyxNQUFNO0NBQ1QsR0FBRyxPQUFPLEdBQUcsSUFBSSxDQUFDLEdBQUcsR0FBRyxJQUFJLENBQUMsTUFBTSxHQUFHLENBQUMsR0FBRyxVQUFVLEdBQUcsRUFBQztDQUN4RCxHQUFHLFFBQVEsR0FBRyxDQUFDLEVBQUUsR0FBRyxTQUFTLElBQUksRUFBQztDQUNsQyxHQUFHO0NBQ0gsRUFBRSxRQUFRLEdBQUcsSUFBSSxDQUFDLEdBQUcsQ0FBQyxNQUFNLEVBQUUsSUFBSSxDQUFDLEdBQUcsQ0FBQyxRQUFRLEVBQUUsRUFBRSxHQUFHLE1BQU0sR0FBRyxTQUFTLENBQUMsRUFBQztDQUMxRSxFQUFFLE9BQU8sR0FBRyxJQUFJLENBQUMsR0FBRyxDQUFDLE1BQU0sRUFBRSxJQUFJLENBQUMsR0FBRyxDQUFDLE9BQU8sRUFBRSxFQUFFLEdBQUcsTUFBTSxHQUFHLFVBQVUsQ0FBQyxFQUFDO0NBQ3pFLEVBQUUsSUFBSSxDQUFDLEtBQUssQ0FBQyxJQUFJLEdBQUcsQ0FBQyxFQUFFLFFBQVEsQ0FBQyxFQUFFLEVBQUM7Q0FDbkMsRUFBRSxJQUFJLENBQUMsS0FBSyxDQUFDLEdBQUcsR0FBRyxDQUFDLEVBQUUsT0FBTyxDQUFDLEVBQUUsRUFBQztDQUNqQyxFQUFFLElBQUksQ0FBQyxLQUFLLENBQUMsU0FBUyxHQUFHLE9BQU07Q0FDL0IsRUFBRTtBQUNGO0NBQ0EsQ0FBQyxTQUFTLElBQUksQ0FBQyxLQUFLLEVBQUU7Q0FDdEIsRUFBRSxLQUFLLENBQUMsS0FBSyxHQUFHLElBQUksQ0FBQyxHQUFHLENBQUMsQ0FBQyxFQUFFLElBQUksQ0FBQyxHQUFHLENBQUMsVUFBVSxDQUFDLE1BQU0sR0FBRyxDQUFDLEVBQUUsS0FBSyxDQUFDLEVBQUM7Q0FDbkUsRUFBRSxNQUFNLElBQUksR0FBRyxVQUFVLENBQUMsS0FBSyxDQUFDLEtBQUssRUFBQztDQUN0QyxFQUFFLFNBQVMsQ0FBQyxXQUFXLEdBQUcsQ0FBQyxDQUFDLGFBQWEsRUFBRSxFQUFFLE9BQU8sRUFBRSxLQUFLLENBQUMsS0FBSyxHQUFHLENBQUMsRUFBRSxLQUFLLEVBQUUsVUFBVSxDQUFDLE1BQU0sRUFBRSxFQUFDO0NBQ2xHLEVBQUUsS0FBSyxDQUFDLFdBQVcsR0FBRyxDQUFDLENBQUMsSUFBSSxDQUFDLFFBQVEsRUFBQztDQUN0QyxFQUFFLElBQUksQ0FBQyxXQUFXLEdBQUcsQ0FBQyxDQUFDLElBQUksQ0FBQyxPQUFPLEVBQUM7Q0FDcEMsRUFBRSxRQUFRLENBQUMsZUFBZSxDQUFDLFVBQVUsQ0FBQyxRQUFRLEVBQUUsSUFBSSxDQUFDLElBQUksQ0FBQyxFQUFDO0NBQzNELEVBQUUsVUFBVSxDQUFDLE9BQU8sQ0FBQyxDQUFDLEdBQUcsRUFBRSxRQUFRLEtBQUs7Q0FDeEMsR0FBRyxHQUFHLFFBQVEsS0FBSyxLQUFLLENBQUMsS0FBSyxFQUFFO0NBQ2hDLElBQUksR0FBRyxDQUFDLFlBQVksQ0FBQyxjQUFjLEVBQUUsTUFBTSxFQUFDO0NBQzVDLElBQUksTUFBTTtDQUNWLElBQUksR0FBRyxDQUFDLGVBQWUsQ0FBQyxjQUFjLEVBQUM7Q0FDdkMsSUFBSTtDQUNKLEdBQUcsRUFBQztDQUNKLEVBQUUsSUFBSSxDQUFDLFFBQVEsR0FBRyxLQUFLLENBQUMsS0FBSyxLQUFLLEVBQUM7Q0FDbkMsRUFBRSxJQUFJLENBQUMsV0FBVyxHQUFHLEtBQUssQ0FBQyxLQUFLLEtBQUssVUFBVSxDQUFDLE1BQU0sR0FBRyxDQUFDLEdBQUcsQ0FBQyxDQUFDLGVBQWUsQ0FBQyxHQUFHLENBQUMsQ0FBQyxhQUFhLEVBQUM7Q0FDbEcsRUFBRSxPQUFPLENBQUMsV0FBVyxHQUFHLENBQUMsRUFBRSxLQUFLLENBQUMsS0FBSyxHQUFHLENBQUMsQ0FBQyxHQUFHLEVBQUUsVUFBVSxDQUFDLE1BQU0sQ0FBQyxFQUFDO0NBQ25FLEVBQUUsVUFBVSxHQUFFO0NBQ2QsRUFBRSxJQUFJLENBQUMsS0FBSyxLQUFJO0NBQ2hCLEVBQUU7QUFDRjtDQUNBLENBQUMsU0FBUyxRQUFRLEdBQUc7Q0FDckIsRUFBRSxHQUFHLEtBQUssQ0FBQyxLQUFLLElBQUksVUFBVSxDQUFDLE1BQU0sR0FBRyxDQUFDLEVBQUU7Q0FDM0MsR0FBRyxLQUFLLENBQUMsSUFBSSxFQUFDO0NBQ2QsR0FBRyxNQUFNO0NBQ1QsR0FBRyxJQUFJLENBQUMsS0FBSyxDQUFDLEtBQUssR0FBRyxDQUFDLEVBQUM7Q0FDeEIsR0FBRztDQUNILEVBQUU7QUFDRjtDQUNBLENBQUMsU0FBUyxRQUFRLEdBQUc7Q0FDckIsRUFBRSxHQUFHLEtBQUssQ0FBQyxLQUFLLEdBQUcsQ0FBQyxFQUFFLElBQUksQ0FBQyxLQUFLLENBQUMsS0FBSyxHQUFHLENBQUMsRUFBQztDQUMzQyxFQUFFO0FBQ0Y7Q0FDQSxDQUFDLFNBQVMsU0FBUyxDQUFDLEtBQUssRUFBRTtDQUMzQixFQUFFLEdBQUcsQ0FBQyxLQUFLLENBQUMsSUFBSSxFQUFFLE1BQU07Q0FDeEIsRUFBRSxHQUFHLEtBQUssQ0FBQyxHQUFHLEtBQUssUUFBUSxFQUFFO0NBQzdCLEdBQUcsS0FBSyxDQUFDLGNBQWMsR0FBRTtDQUN6QixHQUFHLEtBQUssQ0FBQyxlQUFlLEdBQUU7Q0FDMUIsR0FBRyxLQUFLLENBQUMsSUFBSSxFQUFDO0NBQ2QsR0FBRyxNQUFNO0NBQ1QsR0FBRztDQUNILEVBQUUsR0FBRyxLQUFLLENBQUMsR0FBRyxLQUFLLFlBQVksRUFBRTtDQUNqQyxHQUFHLEtBQUssQ0FBQyxjQUFjLEdBQUU7Q0FDekIsR0FBRyxLQUFLLENBQUMsZUFBZSxHQUFFO0NBQzFCLEdBQUcsUUFBUSxHQUFFO0NBQ2IsR0FBRyxNQUFNO0NBQ1QsR0FBRztDQUNILEVBQUUsR0FBRyxLQUFLLENBQUMsR0FBRyxLQUFLLFdBQVcsRUFBRTtDQUNoQyxHQUFHLEtBQUssQ0FBQyxjQUFjLEdBQUU7Q0FDekIsR0FBRyxLQUFLLENBQUMsZUFBZSxHQUFFO0NBQzFCLEdBQUcsUUFBUSxHQUFFO0NBQ2IsR0FBRyxNQUFNO0NBQ1QsR0FBRztDQUNILEVBQUUsR0FBRyxLQUFLLENBQUMsR0FBRyxLQUFLLEtBQUssRUFBRTtDQUMxQixHQUFHLE1BQU0sVUFBVSxHQUFHLENBQUMsR0FBRyxJQUFJLENBQUMsZ0JBQWdCLENBQUMsd0JBQXdCLENBQUMsRUFBQztDQUMxRSxHQUFHLEdBQUcsVUFBVSxDQUFDLE1BQU0sS0FBSyxDQUFDLEVBQUUsTUFBTTtDQUNyQyxHQUFHLE1BQU0sS0FBSyxHQUFHLFVBQVUsQ0FBQyxDQUFDLEVBQUM7Q0FDOUIsR0FBRyxNQUFNLElBQUksR0FBRyxVQUFVLENBQUMsVUFBVSxDQUFDLE1BQU0sR0FBRyxDQUFDLEVBQUM7Q0FDakQsR0FBRyxNQUFNLE1BQU0sR0FBRyxRQUFRLENBQUMsY0FBYTtDQUN4QyxHQUFHLEdBQUcsS0FBSyxDQUFDLFFBQVEsS0FBSyxNQUFNLEtBQUssS0FBSyxJQUFJLENBQUMsSUFBSSxDQUFDLFFBQVEsQ0FBQyxNQUFNLENBQUMsQ0FBQyxFQUFFO0NBQ3RFLElBQUksS0FBSyxDQUFDLGNBQWMsR0FBRTtDQUMxQixJQUFJLElBQUksQ0FBQyxLQUFLLEdBQUU7Q0FDaEIsSUFBSSxNQUFNLEdBQUcsQ0FBQyxLQUFLLENBQUMsUUFBUSxLQUFLLE1BQU0sS0FBSyxJQUFJLElBQUksQ0FBQyxJQUFJLENBQUMsUUFBUSxDQUFDLE1BQU0sQ0FBQyxDQUFDLEVBQUU7Q0FDN0UsSUFBSSxLQUFLLENBQUMsY0FBYyxHQUFFO0NBQzFCLElBQUksS0FBSyxDQUFDLEtBQUssR0FBRTtDQUNqQixJQUFJO0NBQ0osR0FBRztDQUNILEVBQUU7QUFDRjtDQUNBLENBQUMsU0FBUyxJQUFJLENBQUMsVUFBVSxHQUFHLENBQUMsRUFBRTtDQUMvQixFQUFFLEdBQUcsS0FBSyxDQUFDLElBQUksRUFBRSxNQUFNO0NBQ3ZCLEVBQUUsS0FBSyxDQUFDLElBQUksR0FBRyxLQUFJO0NBQ25CLEVBQUUsS0FBSyxDQUFDLGFBQWEsR0FBRyxRQUFRLENBQUMsYUFBYSxJQUFJLEtBQUk7Q0FDdEQsRUFBRSxHQUFHLENBQUMsSUFBSSxDQUFDLFdBQVcsRUFBRSxRQUFRLENBQUMsSUFBSSxDQUFDLE1BQU0sQ0FBQyxJQUFJLEVBQUM7Q0FDbEQsRUFBRSxNQUFNLEVBQUUsZ0JBQWdCLEdBQUcsUUFBUSxFQUFFLFVBQVUsRUFBQztDQUNsRCxFQUFFLE1BQU0sRUFBRSxnQkFBZ0IsR0FBRyxRQUFRLEVBQUUsVUFBVSxFQUFFLElBQUksRUFBQztDQUN4RCxFQUFFLFFBQVEsQ0FBQyxnQkFBZ0IsQ0FBQyxTQUFTLEVBQUUsU0FBUyxFQUFFLElBQUksRUFBQztDQUN2RCxFQUFFLElBQUksQ0FBQyxVQUFVLEVBQUM7Q0FDbEIsRUFBRTtBQUNGO0NBQ0EsQ0FBQyxTQUFTLEtBQUssQ0FBQyxRQUFRLEdBQUcsSUFBSSxFQUFFO0NBQ2pDLEVBQUUsR0FBRyxDQUFDLEtBQUssQ0FBQyxJQUFJLElBQUksQ0FBQyxJQUFJLENBQUMsV0FBVyxFQUFFLE1BQU07Q0FDN0MsRUFBRSxLQUFLLENBQUMsSUFBSSxHQUFHLE1BQUs7Q0FDcEIsRUFBRSxHQUFHLFFBQVEsRUFBRSxZQUFZLENBQUMsTUFBTSxFQUFDO0NBQ25DLEVBQUUsSUFBSSxDQUFDLE1BQU0sR0FBRTtDQUNmLEVBQUUsTUFBTSxFQUFFLG1CQUFtQixHQUFHLFFBQVEsRUFBRSxVQUFVLEVBQUM7Q0FDckQsRUFBRSxNQUFNLEVBQUUsbUJBQW1CLEdBQUcsUUFBUSxFQUFFLFVBQVUsRUFBRSxJQUFJLEVBQUM7Q0FDM0QsRUFBRSxRQUFRLENBQUMsbUJBQW1CLENBQUMsU0FBUyxFQUFFLFNBQVMsRUFBRSxJQUFJLEVBQUM7Q0FDMUQsRUFBRSxNQUFNLFdBQVcsR0FBRyxLQUFLLENBQUMsY0FBYTtDQUN6QyxFQUFFLEtBQUssQ0FBQyxhQUFhLEdBQUcsS0FBSTtDQUM1QixFQUFFLEdBQUcsV0FBVyxJQUFJLE9BQU8sV0FBVyxDQUFDLEtBQUssS0FBSyxVQUFVLElBQUksUUFBUSxDQUFDLFFBQVEsQ0FBQyxXQUFXLENBQUMsRUFBRTtDQUMvRixHQUFHLFdBQVcsQ0FBQyxLQUFLLEdBQUU7Q0FDdEIsR0FBRztDQUNILEVBQUUsR0FBRyxPQUFPLE9BQU8sQ0FBQyxPQUFPLEtBQUssVUFBVSxFQUFFLE9BQU8sQ0FBQyxPQUFPLENBQUMsRUFBRSxRQUFRLEVBQUUsRUFBQztDQUN6RSxFQUFFO0FBQ0Y7Q0FDQSxDQUFDLE9BQU87Q0FDUixFQUFFLElBQUk7Q0FDTixFQUFFLElBQUk7Q0FDTixFQUFFLElBQUk7Q0FDTixFQUFFLEtBQUs7Q0FDUCxFQUFFLElBQUk7Q0FDTixFQUFFLElBQUksRUFBRSxRQUFRO0NBQ2hCLEVBQUUsSUFBSSxFQUFFLFFBQVE7Q0FDaEIsRUFBRSxNQUFNLEVBQUUsTUFBTSxLQUFLLENBQUMsSUFBSTtDQUMxQixFQUFFLFdBQVcsRUFBRSxNQUFNLEtBQUssQ0FBQyxLQUFLO0NBQ2hDLEVBQUUsS0FBSyxFQUFFLFVBQVU7Q0FDbkIsRUFBRTtDQUNGOztDQzdSQTtBQUNBO0FBVUE7Q0FDQSxNQUFNLGNBQWMsR0FBRyxnR0FBK0Y7QUFDdEg7Q0FDQTtDQUNBO0NBQ0E7Q0FDQTtDQUNBO0NBQ0E7Q0FDQTtDQUNBLFNBQVMsYUFBYSxDQUFDLE1BQU0sRUFBRTtDQUMvQixDQUFDLElBQUksQ0FBQyxNQUFNLEdBQUcsT0FBTTtDQUNyQixDQUFDLElBQUksQ0FBQyxVQUFVLEdBQUcsSUFBSSxjQUFjLENBQUMsTUFBTSxFQUFDO0NBQzdDLENBQUMsSUFBSSxDQUFDLE1BQU0sR0FBRyxLQUFJO0NBQ25CLENBQUMsSUFBSSxDQUFDLEdBQUcsR0FBRyxLQUFJO0NBQ2hCLENBQUMsSUFBSSxDQUFDLElBQUksR0FBRyxLQUFJO0NBQ2pCLENBQUMsSUFBSSxDQUFDLFFBQVEsR0FBRyxLQUFJO0NBQ3JCLENBQUMsSUFBSSxDQUFDLGlCQUFpQixHQUFHLEtBQUk7Q0FDOUIsQ0FBQyxJQUFJLENBQUMsVUFBVSxHQUFHLGtCQUFrQixDQUFDLE1BQU0sRUFBQztDQUM3QyxDQUFDLElBQUksQ0FBQyxRQUFRLEdBQUcsSUFBSSxRQUFRLEdBQUU7Q0FDL0IsQ0FBQyxJQUFJLENBQUMsVUFBVSxDQUFDLEVBQUUsQ0FBQyxPQUFPLEVBQUUsTUFBTSxJQUFJLElBQUksQ0FBQyxhQUFhLENBQUMsTUFBTSxDQUFDLEVBQUM7Q0FDbEUsQ0FBQyxJQUFJLENBQUMsVUFBVSxDQUFDLEVBQUUsQ0FBQyxPQUFPLEVBQUUsTUFBTSxJQUFJLENBQUMsYUFBYSxFQUFFLEVBQUM7Q0FDeEQsQ0FBQyxJQUFJLENBQUMsVUFBVSxDQUFDLEVBQUUsQ0FBQyxPQUFPLEVBQUUsS0FBSyxJQUFJO0NBQ3RDLEVBQUUsSUFBSSxDQUFDLFFBQVEsQ0FBQyxLQUFLLENBQUMsa0JBQWtCLEVBQUUsRUFBRSxPQUFPLEVBQUUsS0FBSyxFQUFFLE9BQU8sRUFBRSxLQUFLLEVBQUUsS0FBSyxFQUFFLEtBQUssRUFBRSxFQUFDO0NBQzNGLEVBQUUsT0FBTyxDQUFDLEtBQUssQ0FBQyxLQUFLLEVBQUM7Q0FDdEIsRUFBRSxFQUFDO0NBQ0gsQ0FBQyxJQUFJLENBQUMsVUFBVSxHQUFHLEtBQUssSUFBSSxJQUFJLENBQUMsY0FBYyxDQUFDLEtBQUssRUFBQztDQUN0RDtDQUNBLENBQUMsTUFBTSxDQUFDLFFBQVEsQ0FBQyxnQkFBZ0IsQ0FBQyxTQUFTLEVBQUUsSUFBSSxDQUFDLFVBQVUsRUFBRSxJQUFJLEVBQUM7Q0FDbkUsQ0FBQyxNQUFNLENBQUMsUUFBUSxDQUFDLGdCQUFnQixDQUFDLE9BQU8sRUFBRSxJQUFJLENBQUMsVUFBVSxFQUFFLElBQUksRUFBQztDQUNqRSxDQUFDLGtCQUFrQixDQUFDLE1BQU0sRUFBRTtDQUM1QixFQUFFLEdBQUcsRUFBRSxJQUFJLENBQUMsUUFBUTtDQUNwQixFQUFFLFNBQVMsRUFBRSxNQUFNLElBQUksQ0FBQyxNQUFNO0NBQzlCLEVBQUUsRUFBQztDQUNILENBQUMsTUFBTSxDQUFDLGFBQWEsR0FBRyxLQUFJO0NBQzVCLENBQUM7QUFDRDtDQUNBLGFBQWEsQ0FBQyxTQUFTLENBQUMsS0FBSyxHQUFHLFdBQVc7Q0FDM0MsQ0FBQyxJQUFJLENBQUMsVUFBVSxDQUFDLEtBQUssR0FBRTtDQUN4QixFQUFDO0FBQ0Q7Q0FDQTtDQUNBO0NBQ0E7Q0FDQSxhQUFhLENBQUMsU0FBUyxDQUFDLFNBQVMsR0FBRyxXQUFXO0NBQy9DLENBQUMsT0FBTyxJQUFJLENBQUMsUUFBUSxLQUFLLElBQUk7Q0FDOUIsRUFBQztBQUNEO0NBQ0EsYUFBYSxDQUFDLFNBQVMsQ0FBQyxhQUFhLEdBQUcsU0FBUyxNQUFNLEVBQUU7Q0FDekQsQ0FBQyxHQUFHLElBQUksQ0FBQyxHQUFHLEVBQUU7Q0FDZCxFQUFFLElBQUksQ0FBQyxRQUFRLENBQUMsSUFBSSxDQUFDLG9EQUFvRCxFQUFDO0NBQzFFLEVBQUUsSUFBSSxDQUFDLEdBQUcsQ0FBQyxNQUFNLEdBQUU7Q0FDbkIsRUFBRSxJQUFJLENBQUMsR0FBRyxHQUFHLEtBQUk7Q0FDakIsRUFBRTtDQUNGLENBQUMsSUFBSSxDQUFDLE1BQU0sR0FBRyxPQUFNO0NBQ3JCLENBQUMsSUFBSSxDQUFDLFFBQVEsQ0FBQyxJQUFJLENBQUMsZ0JBQWdCLEVBQUUsRUFBRSxHQUFHLEVBQUUsSUFBSSxDQUFDLE1BQU0sQ0FBQyxRQUFRLENBQUMsSUFBSSxFQUFFLEVBQUM7Q0FDekUsQ0FBQyxJQUFJLENBQUMsR0FBRyxHQUFHLElBQUksR0FBRyxDQUFDLElBQUksQ0FBQyxNQUFNLENBQUMsUUFBUSxFQUFFO0NBQzFDLEVBQUUsUUFBUSxFQUFFLE1BQU0sSUFBSSxDQUFDLE1BQU0sRUFBRTtDQUMvQixFQUFFLE1BQU0sRUFBRSxNQUFNLElBQUksQ0FBQyxRQUFRLEVBQUU7Q0FDL0IsRUFBRSxRQUFRLEVBQUUsSUFBSSxDQUFDLFFBQVE7Q0FDekIsRUFBRSxjQUFjLEVBQUUsTUFBTSxJQUFJLENBQUMsZ0JBQWdCLEVBQUU7Q0FDL0MsRUFBRSxVQUFVLEVBQUUsTUFBTSxjQUFjLENBQUMsSUFBSSxDQUFDLE1BQU0sQ0FBQztDQUMvQyxFQUFFLFVBQVUsRUFBRSxJQUFJLENBQUMsVUFBVTtDQUM3QixFQUFFLEVBQUM7Q0FDSCxDQUFDLElBQUksQ0FBQyxHQUFHLENBQUMsTUFBTSxHQUFFO0NBQ2xCLENBQUMsSUFBSSxDQUFDLGNBQWMsR0FBRTtDQUN0QixDQUFDLEdBQUcsY0FBYyxDQUFDLElBQUksQ0FBQyxNQUFNLENBQUMsRUFBRTtDQUNqQyxFQUFFLElBQUksQ0FBQyxRQUFRLEdBQUU7Q0FDakIsRUFBRTtDQUNGLEVBQUM7QUFDRDtDQUNBO0NBQ0E7Q0FDQTtDQUNBO0NBQ0E7Q0FDQSxhQUFhLENBQUMsU0FBUyxDQUFDLFFBQVEsR0FBRyxXQUFXO0NBQzlDLENBQUMsR0FBRyxJQUFJLENBQUMsSUFBSSxFQUFFLE1BQU0sSUFBSSxFQUFFLE9BQU8sSUFBSSxDQUFDLElBQUk7Q0FDM0MsQ0FBQyxNQUFNLElBQUksR0FBRyxVQUFVLENBQUMsSUFBSSxDQUFDLE1BQU0sQ0FBQyxRQUFRLEVBQUU7Q0FDL0MsRUFBRSxPQUFPLEVBQUUsTUFBTTtDQUNqQixHQUFHLEdBQUcsSUFBSSxDQUFDLElBQUksS0FBSyxJQUFJLEVBQUUsSUFBSSxDQUFDLElBQUksR0FBRyxLQUFJO0NBQzFDLEdBQUc7Q0FDSCxFQUFFLEVBQUM7Q0FDSCxDQUFDLElBQUksQ0FBQyxJQUFJLEdBQUcsS0FBSTtDQUNqQixDQUFDLElBQUksQ0FBQyxJQUFJLEdBQUU7Q0FDWixDQUFDLE9BQU8sSUFBSTtDQUNaLEVBQUM7QUFDRDtDQUNBLGFBQWEsQ0FBQyxTQUFTLENBQUMsYUFBYSxHQUFHLFdBQVc7Q0FDbkQsQ0FBQyxJQUFJLENBQUMsUUFBUSxDQUFDLElBQUksQ0FBQyxnQkFBZ0IsRUFBQztDQUNyQyxDQUFDLElBQUksQ0FBQyxJQUFJLEdBQUU7Q0FDWixDQUFDLElBQUksQ0FBQyxJQUFJLEVBQUUsS0FBSyxDQUFDLEtBQUssRUFBQztDQUN4QixDQUFDLElBQUksQ0FBQyxJQUFJLEdBQUcsS0FBSTtDQUNqQixDQUFDLEdBQUcsSUFBSSxDQUFDLEdBQUcsRUFBRTtDQUNkLEVBQUUsSUFBSSxDQUFDLEdBQUcsQ0FBQyxNQUFNLEdBQUU7Q0FDbkIsRUFBRTtDQUNGLENBQUMsSUFBSSxDQUFDLEdBQUcsR0FBRyxLQUFJO0NBQ2hCLENBQUMsSUFBSSxDQUFDLE1BQU0sR0FBRyxLQUFJO0NBQ25CLEVBQUM7QUFDRDtDQUNBLGFBQWEsQ0FBQyxTQUFTLENBQUMsTUFBTSxHQUFHLFdBQVc7Q0FDNUMsQ0FBQyxHQUFHLElBQUksQ0FBQyxTQUFTLEVBQUUsRUFBRTtDQUN0QixFQUFFLE9BQU8sQ0FBQyxLQUFLLENBQUMsMkNBQTJDLEVBQUM7Q0FDNUQsRUFBRSxJQUFJLENBQUMsUUFBUSxDQUFDLElBQUksQ0FBQyxxQkFBcUIsRUFBQztDQUMzQyxFQUFFLElBQUksQ0FBQyxJQUFJLEdBQUU7Q0FDYixFQUFFLE1BQU07Q0FDUixFQUFFLE9BQU8sQ0FBQyxLQUFLLENBQUMsNENBQTRDLEVBQUM7Q0FDN0QsRUFBRSxJQUFJLENBQUMsUUFBUSxDQUFDLElBQUksQ0FBQyxzQkFBc0IsRUFBQztDQUM1QyxFQUFFLElBQUksQ0FBQyxHQUFHLEdBQUU7Q0FDWixFQUFFO0NBQ0YsRUFBQztBQUNEO0NBQ0EsYUFBYSxDQUFDLFNBQVMsQ0FBQyxHQUFHLEdBQUcsV0FBVztDQUN6QyxDQUFDLE1BQU0sRUFBRSxHQUFHLEVBQUUsR0FBRyxLQUFJO0NBQ3JCLENBQUMsTUFBTSxRQUFRLEdBQUcsSUFBSSxjQUFjLENBQUMsSUFBSSxDQUFDLE1BQU0sRUFBQztDQUNqRCxDQUFDLElBQUksQ0FBQyxRQUFRLEdBQUcsU0FBUTtDQUN6QixDQUFDLFFBQVEsQ0FBQyxFQUFFLENBQUMsUUFBUSxFQUFFLElBQUksSUFBSTtDQUMvQixFQUFFLEdBQUcsQ0FBQyxTQUFTLENBQUMsSUFBSSxFQUFDO0NBQ3JCLEVBQUUsSUFBSSxDQUFDLFFBQVEsQ0FBQyxLQUFLLENBQUMsaUJBQWlCLEVBQUUsRUFBRSxJQUFJLEVBQUUsRUFBQztDQUNsRCxFQUFFLEVBQUM7Q0FDSCxDQUFDLFFBQVEsQ0FBQyxFQUFFLENBQUMsU0FBUyxFQUFFLE1BQU0sSUFBSTtDQUNsQyxFQUFFLEdBQUcsTUFBTSxDQUFDLElBQUksS0FBSyxTQUFTLEtBQUssTUFBTSxDQUFDLElBQUksS0FBSyxRQUFRLElBQUksTUFBTSxDQUFDLElBQUksS0FBSyxVQUFVLENBQUMsRUFBRTtDQUM1RixHQUFHLEdBQUcsQ0FBQyxXQUFXLENBQUMsRUFBRSxNQUFNLEVBQUUsUUFBUSxDQUFDLE9BQU8sQ0FBQyxRQUFRLENBQUMsTUFBTSxJQUFJLENBQUMsRUFBRSxRQUFRLEVBQUUsUUFBUSxDQUFDLE9BQU8sQ0FBQyxRQUFRLENBQUMsUUFBUSxJQUFJLENBQUMsRUFBRSxFQUFDO0NBQ3hILEdBQUc7Q0FDSCxFQUFFLEdBQUcsTUFBTSxDQUFDLElBQUksS0FBSyxPQUFPLEVBQUU7Q0FDOUIsR0FBRyxHQUFHLENBQUMsUUFBUSxDQUFDLE1BQU0sQ0FBQyxJQUFJLEVBQUM7Q0FDNUIsR0FBRztDQUNILEVBQUUsSUFBSSxDQUFDLFFBQVEsQ0FBQyxLQUFLLENBQUMsaUJBQWlCLEVBQUUsTUFBTSxFQUFDO0NBQ2hELEVBQUUsRUFBQztDQUNILENBQUMsR0FBRyxDQUFDLFdBQVcsQ0FBQyxFQUFFLE1BQU0sRUFBRSxDQUFDLEVBQUUsUUFBUSxFQUFFLENBQUMsRUFBRSxFQUFDO0NBQzVDLENBQUMsUUFBUSxDQUFDLEVBQUUsQ0FBQyxPQUFPLEVBQUUsTUFBTTtDQUM1QixFQUFFLEdBQUcsQ0FBQyxVQUFVLENBQUMsSUFBSSxFQUFDO0NBQ3RCLEVBQUUsSUFBSSxDQUFDLFFBQVEsQ0FBQyxJQUFJLENBQUMsa0JBQWtCLEVBQUM7Q0FDeEMsRUFBRSxFQUFDO0NBQ0gsQ0FBQyxRQUFRLENBQUMsRUFBRSxDQUFDLEtBQUssRUFBRSxNQUFNLElBQUk7Q0FDOUIsRUFBRSxHQUFHLENBQUMsVUFBVSxDQUFDLEtBQUssRUFBQztDQUN2QixFQUFFLElBQUksQ0FBQyxpQkFBaUIsR0FBRyxRQUFRLENBQUMsT0FBTyxDQUFDLE1BQUs7Q0FDakQsRUFBRSxJQUFJLENBQUMsUUFBUSxDQUFDLElBQUksQ0FBQyxnQkFBZ0IsRUFBRSxNQUFNLEVBQUM7Q0FDOUMsRUFBRSxHQUFHLElBQUksQ0FBQyxRQUFRLEtBQUssUUFBUSxFQUFFO0NBQ2pDLEdBQUcsSUFBSSxDQUFDLFFBQVEsR0FBRyxLQUFJO0NBQ3ZCLEdBQUc7Q0FDSCxFQUFFLEVBQUM7Q0FDSCxDQUFDLFFBQVEsQ0FBQyxHQUFHLEVBQUUsQ0FBQyxLQUFLLENBQUMsS0FBSyxJQUFJO0NBQy9CLEVBQUUsT0FBTyxDQUFDLEtBQUssQ0FBQyxLQUFLLEVBQUM7Q0FDdEIsRUFBRSxJQUFJLENBQUMsUUFBUSxDQUFDLEtBQUssQ0FBQyxrQkFBa0IsRUFBRSxFQUFFLE9BQU8sRUFBRSxLQUFLLEVBQUUsT0FBTyxFQUFFLEtBQUssRUFBRSxLQUFLLEVBQUUsS0FBSyxFQUFFLElBQUksRUFBRSxLQUFLLEVBQUUsSUFBSSxFQUFFLEVBQUM7Q0FDOUcsRUFBRSxHQUFHLENBQUMsU0FBUyxDQUFDLENBQUMsQ0FBQyxVQUFVLEVBQUUsRUFBRSxHQUFHLEVBQUUsY0FBYyxFQUFFLENBQUMsRUFBQztDQUN2RCxFQUFFLEVBQUM7Q0FDSCxFQUFDO0FBQ0Q7Q0FDQSxhQUFhLENBQUMsU0FBUyxDQUFDLElBQUksR0FBRyxXQUFXO0NBQzFDLENBQUMsR0FBRyxJQUFJLENBQUMsUUFBUSxFQUFFO0NBQ25CLEVBQUUsSUFBSSxDQUFDLEdBQUcsRUFBRSxTQUFTLENBQUMsQ0FBQyxDQUFDLGFBQWEsQ0FBQyxFQUFDO0NBQ3ZDLEVBQUUsSUFBSSxDQUFDLFFBQVEsQ0FBQyxJQUFJLEdBQUU7Q0FDdEIsRUFBRTtDQUNGLEVBQUM7QUFDRDtDQUNBLGFBQWEsQ0FBQyxTQUFTLENBQUMsY0FBYyxHQUFHLFdBQVc7Q0FDcEQsQ0FBQyxNQUFNLElBQUksR0FBRyxLQUFJO0NBQ2xCLENBQUMsSUFBSSxDQUFDLE1BQU0sQ0FBQyxVQUFVLEdBQUc7Q0FDMUIsRUFBRSxLQUFLLEVBQUUsTUFBTSxFQUFFLEdBQUcsQ0FBQyxJQUFJLENBQUMsU0FBUyxFQUFFLEVBQUUsSUFBSSxDQUFDLEdBQUcsR0FBRSxFQUFFO0NBQ25ELEVBQUUsSUFBSSxFQUFFLE1BQU0sSUFBSSxDQUFDLElBQUksRUFBRTtDQUN6QixFQUFFLE1BQU0sRUFBRSxNQUFNLElBQUksQ0FBQyxNQUFNLEVBQUU7Q0FDN0IsRUFBRSxTQUFTLEVBQUUsTUFBTSxJQUFJLENBQUMsU0FBUyxFQUFFO0NBQ25DLEVBQUUsUUFBUSxFQUFFLE9BQU87Q0FDbkIsR0FBRyxPQUFPLEVBQUUsSUFBSSxDQUFDLFNBQVMsRUFBRTtDQUM1QixHQUFHLEtBQUssRUFBRSxJQUFJLENBQUMsaUJBQWlCO0NBQ2hDLEdBQUcsTUFBTSxFQUFFLElBQUksQ0FBQyxHQUFHLEVBQUUsYUFBYSxFQUFFLFdBQVcsSUFBSSxJQUFJO0NBQ3ZELEdBQUcsUUFBUSxFQUFFLElBQUksQ0FBQyxHQUFHLEVBQUUsZUFBZSxFQUFFLFdBQVcsSUFBSSxJQUFJO0NBQzNELEdBQUcsTUFBTSxFQUFFLElBQUksQ0FBQyxRQUFRLEVBQUUsT0FBTyxFQUFFLFFBQVEsRUFBRSxNQUFNLElBQUksQ0FBQztDQUN4RCxHQUFHLFFBQVEsRUFBRSxJQUFJLENBQUMsUUFBUSxFQUFFLE9BQU8sRUFBRSxRQUFRLEVBQUUsUUFBUSxJQUFJLENBQUM7Q0FDNUQsR0FBRyxPQUFPLEVBQUUsSUFBSSxDQUFDLFFBQVEsRUFBRSxPQUFPLEVBQUUsUUFBUSxFQUFFLEtBQUssSUFBSSxDQUFDO0NBQ3hELEdBQUcsQ0FBQztDQUNKLEVBQUUsVUFBVSxFQUFFLENBQUMsU0FBUyxHQUFHLEtBQUssS0FBSyxJQUFJLE9BQU8sQ0FBQyxDQUFDLE9BQU8sRUFBRSxNQUFNLEtBQUs7Q0FDdEUsR0FBRyxNQUFNLEtBQUssR0FBRyxJQUFJLENBQUMsR0FBRyxHQUFFO0NBQzNCLEdBQUcsTUFBTSxJQUFJLEdBQUcsTUFBTTtDQUN0QixJQUFJLE1BQU0sS0FBSyxHQUFHLENBQUMsSUFBSSxDQUFDLFFBQVEsRUFBRSxVQUFVLElBQUksSUFBSSxFQUFFLEVBQUUsTUFBTSxDQUFDLENBQUMsSUFBSSxDQUFDLENBQUMsT0FBTyxLQUFLLGdCQUFnQixDQUFDLENBQUMsRUFBRSxDQUFDLENBQUMsQ0FBQyxFQUFDO0NBQzFHLElBQUksR0FBRyxLQUFLLEVBQUUsT0FBTyxPQUFPLENBQUMsS0FBSyxDQUFDLElBQUksSUFBSSxLQUFLLENBQUM7Q0FDakQsSUFBSSxHQUFHLElBQUksQ0FBQyxHQUFHLEVBQUUsR0FBRyxLQUFLLEdBQUcsU0FBUyxFQUFFLE9BQU8sTUFBTSxDQUFDLElBQUksS0FBSyxDQUFDLG9CQUFvQixDQUFDLENBQUM7Q0FDckYsSUFBSSxVQUFVLENBQUMsSUFBSSxFQUFFLEdBQUcsRUFBQztDQUN6QixLQUFJO0NBQ0osR0FBRyxJQUFJLEdBQUU7Q0FDVCxHQUFHLENBQUM7Q0FDSixFQUFFLGNBQWMsRUFBRSxNQUFNLElBQUksQ0FBQyxnQkFBZ0IsRUFBRTtDQUMvQyxFQUFFLFFBQVEsRUFBRSxNQUFNLGNBQWMsQ0FBQyxJQUFJLENBQUMsTUFBTSxDQUFDO0NBQzdDLEVBQUUsUUFBUSxFQUFFLE1BQU0sSUFBSSxDQUFDLFFBQVEsRUFBRTtDQUNqQyxFQUFFLFVBQVUsRUFBRSxNQUFNLE9BQU8sQ0FBQyxJQUFJLENBQUMsSUFBSSxFQUFFLE1BQU0sSUFBSSxDQUFDO0NBQ2xELEdBQUU7Q0FDRixFQUFDO0FBQ0Q7Q0FDQSxhQUFhLENBQUMsU0FBUyxDQUFDLGdCQUFnQixHQUFHLFdBQVc7Q0FDdEQsQ0FBQyxNQUFNLFFBQVEsR0FBRyxjQUFjLENBQUMsSUFBSSxDQUFDLE1BQU0sRUFBQztDQUM3QyxDQUFDLE1BQU0sS0FBSyxHQUFHO0NBQ2YsRUFBRSxzQ0FBc0M7Q0FDeEMsRUFBRSxDQUFDLEtBQUssRUFBRSxJQUFJLENBQUMsTUFBTSxDQUFDLFFBQVEsQ0FBQyxJQUFJLENBQUMsQ0FBQztDQUNyQyxFQUFFLENBQUMsV0FBVyxFQUFFLElBQUksQ0FBQyxNQUFNLENBQUMsU0FBUyxDQUFDLFNBQVMsQ0FBQyxDQUFDO0NBQ2pELEVBQUUsQ0FBQyxTQUFTLEVBQUUsSUFBSSxDQUFDLFNBQVMsRUFBRSxDQUFDLENBQUM7Q0FDaEMsRUFBRSxFQUFFO0NBQ0osRUFBRSxhQUFhO0NBQ2YsRUFBRSxJQUFJLENBQUMsU0FBUyxDQUFDLFFBQVEsRUFBRSxJQUFJLEVBQUUsQ0FBQyxDQUFDO0NBQ25DLEVBQUUsRUFBRTtDQUNKLEVBQUUsUUFBUTtDQUNWLEVBQUUsSUFBSSxDQUFDLFFBQVEsQ0FBQyxVQUFVLEVBQUU7Q0FDNUIsR0FBRTtDQUNGLENBQUMsT0FBTyxLQUFLLENBQUMsSUFBSSxDQUFDLElBQUksQ0FBQztDQUN4QixFQUFDO0FBQ0Q7Q0FDQTtDQUNBO0NBQ0E7Q0FDQSxhQUFhLENBQUMsU0FBUyxDQUFDLGNBQWMsR0FBRyxTQUFTLEtBQUssRUFBRTtDQUN6RCxDQUFDLEdBQUcsSUFBSSxDQUFDLFNBQVMsRUFBRSxJQUFJLElBQUksQ0FBQyxHQUFHLEVBQUU7Q0FDbEMsRUFBRSxPQUFPLENBQUMsR0FBRyxDQUFDLG9GQUFvRixFQUFDO0NBQ25HLEVBQUUsS0FBSyxDQUFDLHdCQUF3QixHQUFFO0NBQ2xDLEVBQUUsS0FBSyxDQUFDLGNBQWMsR0FBRTtDQUN4QixFQUFFLEtBQUssQ0FBQyxlQUFlLEdBQUU7Q0FDekIsRUFBRSxJQUFJLENBQUMsR0FBRyxDQUFDLFlBQVksR0FBRTtDQUN6QixFQUFFO0NBQ0Y7O0NDaE9BO0NBQ0E7Q0FDQTtDQUNBLE1BQU0sUUFBUSxHQUFHLENBQUMsYUFBYSxFQUFDO0FBQ2hDO0NBQ0E7Q0FDQTtDQUNBO0NBQ0E7Q0FDQSxTQUFTLGFBQWEsQ0FBQyxNQUFNLEVBQUU7Q0FDL0IsQ0FBQyxPQUFPLFFBQVEsQ0FBQyxHQUFHLENBQUMsT0FBTyxJQUFJO0NBQ2hDLEVBQUUsTUFBTSxPQUFPLEdBQUcsSUFBSSxPQUFPLENBQUMsTUFBTSxFQUFDO0NBQ3JDLEVBQUUsT0FBTyxDQUFDLEtBQUssR0FBRTtDQUNqQixFQUFFLE9BQU8sT0FBTztDQUNoQixFQUFFLENBQUM7Q0FDSDs7Q0NuQkE7Q0FDQTtDQUNBO0FBSUE7Q0FDQTtDQUNBO0NBQ0E7Q0FDQTtDQUNBLFNBQVMsSUFBSSxDQUFDLE1BQU0sRUFBRTtDQUN0QixDQUFDLE9BQU8sYUFBYSxDQUFDLE1BQU0sQ0FBQztDQUM3QixDQUFDO0FBQ0Q7Q0FDQTtDQUNBO0NBQ0E7Q0FDQSxHQUFHLE9BQU8sTUFBTSxLQUFLLFdBQVcsRUFBRTtDQUNsQyxDQUFDLElBQUksQ0FBQyxNQUFNLEVBQUM7Q0FDYjs7Ozs7Ozs7OzsifQ==
