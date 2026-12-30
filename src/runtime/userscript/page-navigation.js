import { Observable } from "../../event/observable.js"
import { discoverThread } from "./content/thread.js"

export { PageNavigation }

/**
 * Watches the page and emits "enter" (thread), "leave" (thread) and "error" (Error) events.
 *
 * @param {Window}   window
 * @param {function(Window): Thread|null} [discover=discoverThread]
 */
function PageNavigation(window, discover = discoverThread) {
	Observable.call(this)
	this.window = window
	this.discover = discover
	this.current = null
	this.errored = false
	this.currentPath = null
	this.observer = new MutationObserver(() => this.check())
	this.onPopState = () => this.check()
}
PageNavigation.prototype = Object.create(Observable.prototype)
PageNavigation.prototype.constructor = PageNavigation

PageNavigation.prototype.start = function() {
	this.observer.observe(this.window.document.body, { childList: true, subtree: true })
	this.window.addEventListener("popstate", this.onPopState)
	this.window.addEventListener("hashchange", this.onPopState)
	this.currentPath = this.window.location.pathname
	this.check()
}

PageNavigation.prototype.stop = function() {
	this.observer.disconnect()
	this.window.removeEventListener("popstate", this.onPopState)
	this.window.removeEventListener("hashchange", this.onPopState)
	if(this.current) {
		const previous = this.current
		this.current = null
		this.currentPath = null
		this.emit("leave", previous)
	}
}

/**
 * Compares the page with the last known state and emits what changed
 */
PageNavigation.prototype.check = function() {
	let thread
	try {
		thread = this.discover(this.window)
		this.errored = false
	} catch(error) {
		if(!this.errored) {
			this.errored = true
			this.emit("error", error)
		}
		return
	}
	// A thread switch can reuse the same container for another conversation, so the path is part of the identity.
	const path = this.window.location.pathname
	const unchanged = (this.current === null && thread === null) || (this.current && thread && this.current.root === thread.root && this.currentPath === path)
	if(unchanged) {
		return
	}
	if(this.current) {
		const previous = this.current
		this.current = null
		this.currentPath = null
		this.emit("leave", previous)
	}
	if(thread) {
		this.current = thread
		this.currentPath = path
		this.emit("enter", thread)
	}
}
