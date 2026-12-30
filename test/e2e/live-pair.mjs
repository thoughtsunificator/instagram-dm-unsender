#!/usr/bin/env node
/**
 * Live two-account test: two Chromium profiles, one thread, sender + receiver.
 *
 * The profiles are persistent, so after a one-time manual (or env-driven) login
 * later runs start already logged in without any prompt.
 *
 * Requirements:
 * - A message containing --tag is already sent in the thread by the sender account.
 * - The thread URL is shared by both accounts (/direct/t/<id>/).
 *
 * No external browser automation service is used: the script talks to two local
 * Chromium instances over the DevTools protocol (see cdp.mjs).
 */
import { spawn, spawnSync } from "node:child_process"
import { existsSync } from "node:fs"
import fs from "node:fs/promises"
import path from "node:path"
import process from "node:process"
import { fileURLToPath } from "node:url"
import { connectCdp } from "./cdp.mjs"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(__dirname, "../..")
const LOGIN_URL = "https://www.instagram.com/accounts/login/"

function arg(name, fallback = null) {
	const i = process.argv.indexOf(name)
	return i >= 0 ? process.argv[i + 1] ?? fallback : fallback
}
function flag(name) {
	return process.argv.includes(name)
}
function usage() {
	console.log(`Usage: node test/e2e/live-pair.mjs --thread-url <url> --tag <text> [options]

Opens two persistent browser profiles (sender and receiver), injects the built
userscript into the sender, starts the unsend workflow, and checks on the
receiver that the tagged messages are gone.

Required:
  --thread-url <url>        Instagram DM thread URL (/direct/t/<id>/)
  --tag <text>              Unique text present in the test message(s) to unsend

Options:
  --userscript <path>       Built userscript (default: dist/idmu.user.js)
  --profile-dir <dir>       Where persistent profiles live (default: test/e2e/.profiles)
  --artifacts-dir <dir>     Failure artifacts (default: test/e2e/artifacts)
  --timeout <ms>            Workflow wait timeout (default: 180000)
  --login-timeout <ms>      Login wait timeout (default: 300000)
  --tag-wait <ms>           Wait for the tagged message before starting (default: 30000)
  --browser <path>          Chromium binary (default: CHROME_BIN or common names)
  --login                   Open login page if a profile is not logged in (manual login)
  --headless                Launch headless (may be blocked by Instagram)
  --keep-open               Leave both browsers open at the end (debugging)
  --help                    Show this help

Optional automatic login (use throwaway test accounts only):
  IDMU_SENDER_USER, IDMU_SENDER_PASS
  IDMU_RECEIVER_USER, IDMU_RECEIVER_PASS
If the profile has no session cookie and these variables are set, the runner
fills the login form. A captcha or challenge still needs a manual --login run.
`)
}

async function main() {
	if(flag("--help") || flag("-h")) {
		usage()
		return
	}
	const threadUrl = arg("--thread-url")
	const tag = arg("--tag")
	if(!threadUrl || !tag) {
		usage()
		process.exitCode = 2
		return
	}
	let parsed
	try {
		parsed = new URL(threadUrl)
	} catch {
		throw new Error(`Invalid --thread-url: ${threadUrl}`)
	}
	if(!/(^|\.)instagram\.com$/.test(parsed.hostname) || !/^\/direct\/t\//.test(parsed.pathname)) {
		throw new Error(`--thread-url must be an Instagram DM thread URL (/direct/t/<id>/), got: ${threadUrl}`)
	}

	const userscriptPath = path.resolve(arg("--userscript", path.join(repoRoot, "dist/idmu.user.js")))
	const profileRoot = path.resolve(arg("--profile-dir", path.join(repoRoot, "test/e2e/.profiles")))
	const artifactsDir = path.resolve(arg("--artifacts-dir", path.join(repoRoot, "test/e2e/artifacts")))
	const timeoutMs = Number(arg("--timeout", "180000"))
	const loginTimeoutMs = Number(arg("--login-timeout", "300000"))
	const tagWaitMs = Number(arg("--tag-wait", "30000"))
	const loginMode = flag("--login")
	const headless = flag("--headless")
	const keepOpen = flag("--keep-open")
	const browserBin = resolveBrowser(arg("--browser", process.env.CHROME_BIN))

	let userscript
	try {
		userscript = (await fs.readFile(userscriptPath, "utf8")).replace(/^\/\/ ==UserScript==[\s\S]*?\/\/ ==\/UserScript==\n?/, "")
	} catch {
		throw new Error(`Userscript not found: ${userscriptPath}. Run "npm run build" first.`)
	}

	const accounts = {
		sender: {
			label: "sender",
			url: threadUrl,
			user: process.env.IDMU_SENDER_USER || "",
			pass: process.env.IDMU_SENDER_PASS || "",
		},
		receiver: {
			label: "receiver",
			url: threadUrl,
			user: process.env.IDMU_RECEIVER_USER || "",
			pass: process.env.IDMU_RECEIVER_PASS || "",
		},
	}

	await fs.mkdir(profileRoot, { recursive: true })
	const senderDir = path.join(profileRoot, "sender")
	const receiverDir = path.join(profileRoot, "receiver")
	await fs.mkdir(senderDir, { recursive: true })
	await fs.mkdir(receiverDir, { recursive: true })

	const launched = []
	let senderCdp = null
	let receiverCdp = null
	let artifacts = null

	try {
		const senderPort = await freePort(9300)
		const receiverPort = await freePort(senderPort + 1)
		const sender = await launchBrowser(browserBin, senderPort, senderDir, headless)
		launched.push(sender)
		const receiver = await launchBrowser(browserBin, receiverPort, receiverDir, headless)
		launched.push(receiver)

		senderCdp = await prepareCdp(senderPort)
		receiverCdp = await prepareCdp(receiverPort)

		await ensureLoggedIn(senderCdp, "sender", accounts.sender, { loginMode, loginTimeoutMs })
		await ensureLoggedIn(receiverCdp, "receiver", accounts.receiver, { loginMode, loginTimeoutMs })

		await navigate(senderCdp, threadUrl)
		await navigate(receiverCdp, threadUrl)
		await waitFor(async () => await currentPath(senderCdp).then(p => p.startsWith("/direct/t/")), 30000)
		await waitFor(async () => await currentPath(receiverCdp).then(p => p.startsWith("/direct/t/")), 30000)

		// Give the thread time to render the tagged test message(s) on both sides
		await waitForTag(receiverCdp, tag, tagWaitMs, "receiver")
		await waitForTag(senderCdp, tag, tagWaitMs, "sender")

		// Hide the first-run onboarding modal before injecting the userscript
		await senderCdp.evaluate("try { localStorage.setItem('idmu_onboarding_seen_v1', '1') } catch {}")
		await senderCdp.evaluate(userscript)
		await waitFor(async () => await senderCdp.evaluate("Boolean(window.__idmuDebug)"), 15000)
		await waitFor(async () => await senderCdp.evaluate("Boolean(document.getElementById('idmu-menu'))"), 30000)

		const checks = []
		const ok = (name, cond) => {
			checks.push({ name, ok: Boolean(cond) })
			console.log(`${cond ? "PASS" : "FAIL"} ${name}`)
		}

		ok("sender menu rendered", await senderCdp.evaluate("Boolean(document.getElementById('idmu-menu'))"))
		const before = {
			senderTag: await countTag(senderCdp, tag),
			receiverTag: await countTag(receiverCdp, tag),
		}
		console.log(`[live] tagged messages before: sender=${before.senderTag} receiver=${before.receiverTag}`)
		ok("test message visible on receiver before run", before.receiverTag > 0)
		ok("test message visible on sender before run", before.senderTag > 0)

		const beforeEnded = await endedEntries(senderCdp)
		await senderCdp.evaluate(`(() => {
			if(window.__idmuFeature) window.__idmuFeature.run()
			else if(window.__idmuTest) window.__idmuTest.start()
			else document.querySelector('#idmu-menu button')?.click()
		})()`)
		console.log("[live] unsend workflow started on sender")

		await waitFor(async () => (await endedEntries(senderCdp)) > beforeEnded, timeoutMs)
		const result = await senderCdp.evaluate(`(() => {
			const entries = window.__idmuDebug?.getEntries?.() || []
			const ended = [...entries].reverse().find(e => e.message === 'Workflow ended')
			return { ended: ended?.data || null, state: window.__idmuTest?.getState?.() || null }
		})()`)
		console.log(`[live] sender state: ${JSON.stringify(result)}`)

		const outcome = result.ended?.outcome ?? null
		ok("workflow finished without error", outcome === "done")
		ok("at least one message unsent", Number(result.ended?.unsent ?? 0) >= 1)

		// Wait for the receiver DOM to drop the tagged message(s)
		let receiverAfter = -1
		try {
			await waitFor(async () => {
				receiverAfter = await countTag(receiverCdp, tag)
				return receiverAfter === 0
			}, Math.min(timeoutMs, 30000))
		} catch {
			receiverAfter = await countTag(receiverCdp, tag)
		}
		const senderAfter = await countTag(senderCdp, tag)
		ok("tagged message gone on receiver", receiverAfter === 0)
		ok("tagged message gone on sender", senderAfter === 0)

		const failed = checks.filter(c => !c.ok)
		if(failed.length > 0) {
			artifacts = await dumpArtifacts(artifactsDir, {
				sender: senderCdp,
				receiver: receiverCdp,
			}, {
				reason: "checks-failed",
				threadUrl,
				tag,
				before,
				receiverAfter,
				senderAfter,
				checks,
				result,
			})
			console.error(`[live] ${failed.length} check(s) failed`)
			process.exitCode = 1
		} else {
			console.log(`[live] ${checks.length} checks passed`)
		}
	} catch(error) {
		console.error(`[live] ${error?.stack || error}`)
		if(senderCdp || receiverCdp) {
			artifacts = await dumpArtifacts(artifactsDir, {
				sender: senderCdp,
				receiver: receiverCdp,
			}, {
				reason: "exception",
				threadUrl,
				tag,
				error: String(error?.stack || error),
			}).catch(() => null)
		}
		process.exitCode = 1
	} finally {
		if(artifacts) console.error(`[live] artifacts saved: ${artifacts}`)
		if(!keepOpen) {
			if(senderCdp) await senderCdp.close().catch(() => {})
			if(receiverCdp) await receiverCdp.close().catch(() => {})
			for(const proc of launched) {
				if(!proc.killed) proc.kill("SIGTERM")
			}
		}
	}
}

function resolveBrowser(explicit) {
	const candidates = explicit ? [explicit] : ["chromium", "chromium-browser", "google-chrome", "google-chrome-stable", "chrome"]
	for(const candidate of candidates) {
		if(candidate.includes("/") || candidate.includes("\\")) {
			if(existsSync(candidate)) return candidate
			continue
		}
		const which = spawnSync("which", [candidate], { encoding: "utf8" })
		if(which.status === 0 && which.stdout.trim()) return which.stdout.trim()
	}
	throw new Error("No Chromium binary found. Set CHROME_BIN or pass --browser <path>.")
}

async function freePort(start) {
	for(let port = start; port < start + 500; port++) {
		try {
			const res = await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(150) })
			if(res.ok) continue
		} catch {
			return port
		}
	}
	throw new Error("No free debugging port found")
}

function launchBrowser(bin, port, userDataDir, headless) {
	const args = [
		`--remote-debugging-port=${port}`,
		`--user-data-dir=${userDataDir}`,
		"--no-first-run",
		"--no-default-browser-check",
		"--window-size=1400,900",
	]
	if(headless) args.push("--headless=new", "--disable-gpu")
	if(process.getuid?.() === 0) args.push("--no-sandbox")
	args.push("about:blank")
	return spawn(bin, args, { stdio: "ignore" })
}

async function prepareCdp(port) {
	const cdp = await connectCdp(port, 20000)
	cdp.consoleLogs = []
	await cdp.send("Runtime.enable").catch(() => {})
	await cdp.send("Log.enable").catch(() => {})
	await cdp.send("Network.enable").catch(() => {})
	await cdp.send("Page.enable").catch(() => {})
	cdp.on("Runtime.consoleAPICalled", payload => {
		const msg = (payload.args || []).map(a => a.value ?? a.description ?? a.type).join(" ")
		cdp.consoleLogs.push({ type: payload.type, msg, ts: Date.now() })
	})
	cdp.on("Log.entryAdded", payload => cdp.consoleLogs.push({ type: payload.entry?.level || "log", msg: payload.entry?.text || "", ts: Date.now() }))
	return cdp
}

async function hasSession(cdp) {
	try {
		const { cookies } = await cdp.send("Network.getCookies", { urls: ["https://www.instagram.com/"] })
		return (cookies || []).some(cookie => cookie.name === "sessionid" && cookie.value && cookie.value !== "0")
	} catch {
		return false
	}
}

async function ensureLoggedIn(cdp, label, account, { loginMode, loginTimeoutMs }) {
	if(await hasSession(cdp)) {
		console.log(`[live] ${label}: existing login session reused`)
		return
	}
	const canAuto = Boolean(account.user && account.pass)
	if(!loginMode && !canAuto) {
		throw new Error(`${label}: not logged in. Run once with --login to log in by hand in the opened window (profile is kept), or set IDMU_${label.toUpperCase()}_USER and IDMU_${label.toUpperCase()}_PASS.`)
	}
	console.log(`[live] ${label}: opening login page${canAuto ? " (automatic login)" : " (waiting for manual login)"}`)
	await navigate(cdp, LOGIN_URL)
	if(canAuto) {
		await waitFor(async () => await cdp.evaluate("Boolean(document.querySelector('input[name=username]') && document.querySelector('input[name=password]'))"), 30000)
		await fillLogin(cdp, account.user, account.pass)
		console.log(`[live] ${label}: credentials submitted`)
	}
	try {
		await waitFor(async () => await hasSession(cdp), loginTimeoutMs)
	} catch {
		throw new Error(`${label}: login did not complete within ${loginTimeoutMs}ms (captcha/2FA/challenge?). Run with --login and finish the login by hand in the open window.`)
	}
	console.log(`[live] ${label}: login session stored in profile`)
}

async function fillLogin(cdp, username, password) {
	const expression = `(() => {
		const user = document.querySelector('input[name=username]')
		const pass = document.querySelector('input[name=password]')
		if(!user || !pass) return false
		const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
		setter.call(user, ${JSON.stringify(username)})
		user.dispatchEvent(new Event('input', { bubbles: true }))
		setter.call(pass, ${JSON.stringify(password)})
		pass.dispatchEvent(new Event('input', { bubbles: true }))
		const form = pass.closest('form')
		const submit = form?.querySelector('button[type=submit]') || document.querySelector('button[type=submit]')
		if(submit) submit.click()
		else form?.requestSubmit?.()
		return true
	})()`
	const filled = await cdp.evaluate(expression)
	if(!filled) throw new Error("Could not find the username/password fields on the login page")
}

async function navigate(cdp, url) {
	await cdp.send("Page.navigate", { url })
	await waitFor(async () => {
		const state = await cdp.evaluate("document.readyState")
		return state === "complete" || state === "interactive"
	}, 30000)
}

async function currentPath(cdp) {
	return await cdp.evaluate("location.pathname")
}

async function countTag(cdp, tag) {
	const expression = `(() => {
		const text = document.body?.innerText || ""
		if(!text) return 0
		return text.split(${JSON.stringify(tag)}).length - 1
	})()`
	return Number(await cdp.evaluate(expression)) || 0
}

async function waitForTag(cdp, tag, timeoutMs, label) {
	try {
		await waitFor(async () => (await countTag(cdp, tag)) > 0, timeoutMs)
	} catch {
		throw new Error(`${label}: no tagged message found in the thread. Send a message containing "${tag}" from the sender account to the receiver first, open the same thread in both profiles, then rerun.`)
	}
}

async function endedEntries(cdp) {
	return Number(await cdp.evaluate("(window.__idmuDebug?.getEntries?.() || []).filter(e => e.message === 'Workflow ended').length")) || 0
}

async function dumpArtifacts(artifactsDir, sides, meta) {
	const stamp = new Date().toISOString().replace(/[:.]/g, "-")
	const dir = path.join(artifactsDir, stamp)
	await fs.mkdir(dir, { recursive: true })
	await fs.writeFile(path.join(dir, "meta.json"), JSON.stringify({ ...meta, tag: meta.tag ? "[redacted]" : undefined }, null, 2))
	for(const [sideName, cdp] of Object.entries(sides)) {
		if(!cdp) continue
		const sideDir = path.join(dir, sideName)
		await fs.mkdir(sideDir, { recursive: true })
		const write = (name, value) => fs.writeFile(path.join(sideDir, name), typeof value === "string" ? value : JSON.stringify(value, null, 2))
		try { await write("console.json", cdp.consoleLogs || []) } catch {}
		try { await write("debug-log.txt", await cdp.evaluate("window.__idmuDebug?.formatText?.() || ''")) } catch {}
		try {
			await write("state.json", await cdp.evaluate(`(() => ({
				url: location.href,
				title: document.title,
				testApi: typeof window.__idmuTest?.getState === "function" ? window.__idmuTest.getState() : null,
				status: document.getElementById('idmu-status')?.textContent ?? null,
				progress: document.getElementById('idmu-progress')?.textContent ?? null,
				stateAttr: document.getElementById('idmu-root')?.dataset?.idmuState ?? null,
			}))()`))
		} catch {}
		try { await write("dom.html", await cdp.evaluate("document.documentElement.outerHTML")) } catch {}
		try {
			const shot = await cdp.send("Page.captureScreenshot", { format: "png" })
			if(shot?.data) await fs.writeFile(path.join(sideDir, "screenshot.png"), Buffer.from(shot.data, "base64"))
		} catch {}
	}
	return dir
}

async function waitFor(fn, timeoutMs) {
	const deadline = Date.now() + timeoutMs
	let lastErr
	while(Date.now() < deadline) {
		try {
			if(await fn()) return
		} catch(error) {
			lastErr = error
		}
		await new Promise(resolve => setTimeout(resolve, 250))
	}
	throw lastErr || new Error(`timeout after ${timeoutMs}ms`)
}

main().catch(error => {
	console.error(error?.stack || error)
	process.exit(1)
})
