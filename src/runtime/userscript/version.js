/**
 * @module version Current userscript version and local update notice tracking.
 *
 * The VERSION string is replaced at build time from package.json (see rollup.userscript.config.js).
 * Tests see the empty string and pass an explicit version to checkVersionUpdate.
 */

export { VERSION, VERSION_STORAGE_KEY, checkVersionUpdate }

const VERSION = ""
const VERSION_STORAGE_KEY = "idmu_version_seen_v1"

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
		const storage = window?.localStorage
		if(!storage) {
			return null
		}
		const previous = storage.getItem(VERSION_STORAGE_KEY)
		if(previous === currentVersion) {
			return null
		}
		storage.setItem(VERSION_STORAGE_KEY, currentVersion)
		return previous ? { previous, current: currentVersion } : null
	} catch {
		return null
	}
}
