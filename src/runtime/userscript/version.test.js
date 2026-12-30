import { test } from "../../../test/setup.js"
import { VERSION_STORAGE_KEY, checkVersionUpdate } from "./version.js"

test("checkVersionUpdate records the first version without showing an update", t => {
	const window = t.context.window
	t.is(checkVersionUpdate(window, "0.7.3"), null)
	t.is(window.localStorage.getItem(VERSION_STORAGE_KEY), "0.7.3")
})

test("checkVersionUpdate stays quiet when the version did not change", t => {
	const window = t.context.window
	checkVersionUpdate(window, "0.7.3")
	t.is(checkVersionUpdate(window, "0.7.3"), null)
})

test("checkVersionUpdate reports a changed version and stores the new one", t => {
	const window = t.context.window
	checkVersionUpdate(window, "0.7.3")
	t.deepEqual(checkVersionUpdate(window, "0.8.0"), { previous: "0.7.3", current: "0.8.0" })
	t.is(window.localStorage.getItem(VERSION_STORAGE_KEY), "0.8.0")
	t.is(checkVersionUpdate(window, "0.8.0"), null)
})

test("checkVersionUpdate ignores an empty version and unavailable storage", t => {
	t.is(checkVersionUpdate(t.context.window, ""), null)
	const brokenWindow = { get localStorage() { throw new Error("blocked") } }
	t.is(checkVersionUpdate(brokenWindow, "0.7.3"), null)
})
