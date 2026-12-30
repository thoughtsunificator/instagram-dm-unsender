#!/usr/bin/env node
/**
 * Render the userscript UI on a synthetic DM page and save screenshots.
 * No network and no real account are needed. With --gif it also records a
 * short animated preview (tour, menu and a scripted unsend using the real
 * IDMU workflow) and encodes it with ffmpeg.
 *
 * Usage: node test/e2e/preview-ui.mjs [--out-dir test/e2e/artifacts/preview] [--theme dark|light] [--gif preview.gif]
 */
import { spawn } from "node:child_process"
import fs from "node:fs/promises"
import http from "node:http"
import path from "node:path"
import process from "node:process"
import { fileURLToPath } from "node:url"
import { connectCdp } from "./cdp.mjs"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(__dirname, "../..")

function arg(name, fallback = null) {
	const index = process.argv.indexOf(name)
	return index >= 0 ? process.argv[index + 1] ?? fallback : fallback
}

function pageHtml(theme) {
	const dark = theme !== "light"
	return `<!doctype html>
<html lang="en"${dark ? " class=\"__fb-dark-mode\"" : ""}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Direct • Instagram</title>
<style>
	:root { color-scheme: ${dark ? "dark" : "light"}; }
	* { box-sizing: border-box; }
	body { margin: 0; height: 100vh; overflow: hidden; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; background: ${dark ? "#000" : "#fff"}; color: ${dark ? "#f5f5f5" : "#262626"}; }
	.shell { display: grid; grid-template-columns: 72px 330px minmax(0, 1fr); height: 100vh; }
	.rail { border-right: 1px solid ${dark ? "#262626" : "#dbdbdb"}; display: flex; flex-direction: column; align-items: center; gap: 26px; padding: 22px 0; }
	.rail .mark { width: 34px; height: 34px; border-radius: 12px; background: linear-gradient(135deg,#f58529,#dd2a7b,#8134af); }
	.rail .dot { width: 24px; height: 24px; border-radius: 8px; border: 1.5px solid ${dark ? "#555" : "#aaa"}; }
	.sidebar { border-right: 1px solid ${dark ? "#262626" : "#dbdbdb"}; padding: 20px 12px; }
	.sidebar h1 { font-size: 18px; margin: 2px 10px 18px; letter-spacing: -0.01em; }
	.chat { display: flex; align-items: center; gap: 12px; padding: 10px; border-radius: 12px; }
	.chat.active { background: ${dark ? "#1c1c1e" : "#f2f2f2"}; }
	.avatar { width: 44px; height: 44px; border-radius: 50%; flex: 0 0 auto; background: linear-gradient(135deg, ${dark ? "#3a3a3c" : "#d9d9d9"}, ${dark ? "#222" : "#efefef"}); }
	.chat .name { font-size: 13px; font-weight: 600; }
	.chat .preview { font-size: 12px; color: ${dark ? "#8e8e8e" : "#737373"}; margin-top: 3px; }
	.thread { display: flex; flex-direction: column; min-width: 0; background: ${dark ? "#000" : "#fff"}; }
	.thread-head { height: 70px; border-bottom: 1px solid ${dark ? "#262626" : "#dbdbdb"}; display: flex; align-items: center; gap: 12px; padding: 0 24px; }
	.thread-head .name { font-weight: 600; font-size: 14px; }
	.thread-head .sub { color: ${dark ? "#8e8e8e" : "#737373"}; font-size: 12px; margin-top: 2px; }
	.messages { flex: 1; min-height: 0; overflow-y: auto; padding: 28px 24px; display: flex; flex-direction: column; gap: 10px; }
	.bubble { max-width: min(520px, 72%); padding: 11px 15px; border-radius: 20px; font-size: 14px; line-height: 1.4; }
	.bubble.in { background: ${dark ? "#262626" : "#efefef"}; border-bottom-left-radius: 6px; }
	.bubble.out { background: linear-gradient(135deg, #1877f2, #0095f6); color: #fff; border-bottom-right-radius: 6px; }
	.msg-row { display: flex; }
	.msg-row > [role="none"] { display: flex; width: 100%; align-items: center; gap: 8px; }
	.more { width: 26px; height: 26px; flex: 0 0 auto; border: 0; border-radius: 50%; background: ${dark ? "#262626" : "#efefef"}; color: ${dark ? "#c7c7c7" : "#555"}; cursor: pointer; font-size: 16px; line-height: 1; }
	.ig-menu, .ig-dialog { position: fixed; z-index: 9998; border-radius: 14px; background: ${dark ? "#1c1c1e" : "#fff"}; color: ${dark ? "#f5f5f5" : "#262626"}; border: 1px solid ${dark ? "#333" : "#dbdbdb"}; box-shadow: 0 14px 40px rgba(0,0,0,${dark ? "0.55" : "0.2"}); }
	.ig-menu { padding: 6px; min-width: 170px; }
	.ig-menu-item { display: block; width: 100%; border: 0; border-radius: 9px; background: transparent; color: inherit; text-align: left; padding: 10px 12px; font: inherit; font-size: 13px; cursor: pointer; }
	.ig-menu-item:hover { background: ${dark ? "#2a2a2d" : "#f2f2f2"}; }
	.ig-menu-item.danger { color: #ed4956; font-weight: 600; }
	.ig-dialog { width: 310px; padding: 18px; }
	.ig-dialog h3 { margin: 0 0 8px; font-size: 16px; }
	.ig-dialog p { margin: 0 0 18px; font-size: 13px; color: ${dark ? "#b7b7b7" : "#555"}; }
	.ig-dialog-actions { display: flex; justify-content: flex-end; gap: 8px; }
	.ig-dialog button { border: 0; border-radius: 10px; padding: 9px 13px; font: inherit; font-size: 13px; cursor: pointer; }
	.ig-dialog .cancel { background: ${dark ? "#2a2a2d" : "#efefef"}; color: inherit; }
	.ig-dialog .confirm { background: #ed4956; color: #fff; font-weight: 600; }
	.composer { margin: 16px 24px 24px; border: 1px solid ${dark ? "#262626" : "#dbdbdb"}; border-radius: 999px; padding: 13px 18px; color: ${dark ? "#8e8e8e" : "#737373"}; font-size: 14px; }
	[data-pagelet="IGDMessagesList"] .bubble { flex: 0 0 auto; }
	#messageWrapper { display: flex; flex-direction: column; gap: 10px; }
</style>
</head>
<body>
<div class="shell">
	<div class="rail"><div class="mark"></div><div class="dot"></div><div class="dot"></div><div class="dot"></div></div>
	<aside class="sidebar">
		<h1>Messages</h1>
		<div class="chat active"><div class="avatar"></div><div><div class="name">Test Thread</div><div class="preview">Tap to chat</div></div></div>
		<div class="chat"><div class="avatar"></div><div><div class="name">Another chat</div><div class="preview">…</div></div></div>
		<div class="chat"><div class="avatar"></div><div><div class="name">Third chat</div><div class="preview">…</div></div></div>
	</aside>
	<main class="thread">
		<div class="thread-head"><div class="avatar" style="width:40px;height:40px"></div><div><div class="name">Test Thread</div><div class="sub">Instagram</div></div></div>
		<div class="messages" data-pagelet="IGDMessagesList">
			<div style="height:640px;overflow-y:auto">
				<div id="messageWrapper" style="min-height:1000px">
					<div class="msg-row" role="row"><div role="none" style="justify-content:flex-start"><div role="presentation" class="bubble in">Hey, did you see the update?</div></div></div>
					<div class="msg-row" role="row"><div role="none" style="justify-content:flex-end"><button class="more" type="button" role="button" aria-haspopup="menu" aria-label="See more options for message from you" title="More options">···</button><div role="presentation" class="bubble out">Yes, it looks great.</div></div></div>
					<div class="msg-row" role="row"><div role="none" style="justify-content:flex-start"><div role="presentation" class="bubble in">Send me the link when you can.</div></div></div>
					<div class="msg-row" role="row"><div role="none" style="justify-content:flex-end"><button class="more" type="button" role="button" aria-haspopup="menu" aria-label="See more options for message from you" title="More options">···</button><div role="presentation" class="bubble out">Will do!</div></div></div>
					<div class="msg-row" role="row"><div role="none" style="justify-content:flex-start"><div role="presentation" class="bubble in">Thanks, talk soon.</div></div></div>
					<div class="msg-row" role="row"><div role="none" style="justify-content:flex-end"><button class="more" type="button" role="button" aria-haspopup="menu" aria-label="See more options for message from you" title="More options">···</button><div role="presentation" class="bubble out">I'll send it tonight.</div></div></div>
					<div class="msg-row" role="row"><div role="none" style="justify-content:flex-end"><button class="more" type="button" role="button" aria-haspopup="menu" aria-label="See more options for message from you" title="More options">···</button><div role="presentation" class="bubble out">Thanks for the reminder!</div></div></div>
				</div>
			</div>
		</div>
		<div class="composer">Message...</div>
	</main>
</div>
<script>
(() => {
	const doc = document
	function removeOverlays() {
		doc.querySelectorAll(".ig-menu, .ig-dialog").forEach(element => element.remove())
	}
	function openMenu(row, anchor) {
		removeOverlays()
		const menu = doc.createElement("div")
		menu.className = "ig-menu"
		menu.setAttribute("role", "menu")
		for(const label of ["Reply", "Forward", "Unsend"]) {
			const item = doc.createElement("button")
			item.type = "button"
			item.className = "ig-menu-item" + (label === "Unsend" ? " danger" : "")
			item.setAttribute("role", "menuitem")
			item.textContent = label
			if(label === "Unsend") {
				item.addEventListener("click", () => {
					menu.remove()
					openDialog(row)
				})
			}
			menu.append(item)
		}
		const rect = anchor.getBoundingClientRect()
		menu.style.left = Math.max(8, Math.min(window.innerWidth - 190, rect.left - 150)) + "px"
		menu.style.top = Math.max(8, Math.min(window.innerHeight - 150, rect.bottom + 8)) + "px"
		doc.body.append(menu)
	}
	function openDialog(row) {
		removeOverlays()
		const dialog = doc.createElement("div")
		dialog.className = "ig-dialog"
		dialog.setAttribute("role", "dialog")
		dialog.setAttribute("aria-modal", "true")
		dialog.innerHTML = '<h3>Unsend message?</h3><p>This message will be removed for everyone in the chat.</p><div class="ig-dialog-actions"><button type="button" class="cancel">Cancel</button><button type="button" class="confirm">Unsend</button></div>'
		dialog.querySelector(".cancel").addEventListener("click", () => dialog.remove())
		dialog.querySelector(".confirm").addEventListener("click", () => {
			dialog.remove()
			row.remove()
		})
		doc.body.append(dialog)
	}
	doc.querySelectorAll(".msg-row .more").forEach(button => {
		const row = button.closest(".msg-row")
		button.addEventListener("click", () => openMenu(row, button))
	})
})()
</script>
</body>
</html>`
}

async function waitFor(check, timeoutMs, label) {
	const deadline = Date.now() + timeoutMs
	while(Date.now() < deadline) {
		if(await check()) return
		await new Promise(resolve => setTimeout(resolve, 100))
	}
	throw new Error(`Timed out waiting for ${label}`)
}

function sleep(ms) {
	return new Promise(resolve => setTimeout(resolve, ms))
}

function runCommand(command, args) {
	return new Promise((resolve, reject) => {
		const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"] })
		let stderr = ""
		child.stderr.on("data", chunk => { stderr += chunk })
		child.on("error", reject)
		child.on("exit", code => {
			if(code === 0) resolve()
			else reject(new Error(`${command} exited with ${code}: ${stderr.trim().slice(-1000)}`))
		})
	})
}

async function encodeGif(framesDir, frames, gifPath, width) {
	const concatPath = path.join(framesDir, "frames.txt")
	const lines = []
	for(const frame of frames) {
		const escaped = frame.file.replace(/'/g, "'\\''")
		lines.push(`file '${escaped}'`, `duration ${(frame.holdMs / 1000).toFixed(3)}`)
	}
	const last = frames.at(-1).file.replace(/'/g, "'\\''")
	lines.push(`file '${last}'`, "duration 0.1")
	await fs.writeFile(concatPath, `${lines.join("\n")}\n`)
	const filter = `fps=15,scale=${width}:-2:flags=lanczos,split[s0][s1];[s0]palettegen=max_colors=128:stats_mode=diff[p];[s1][p]paletteuse=dither=bayer:bayer_scale=3`
	await runCommand(process.env.FFMPEG_BIN || "ffmpeg", [
		"-y",
		"-f", "concat",
		"-safe", "0",
		"-i", concatPath,
		"-vf", filter,
		"-loop", "0",
		gifPath,
	])
}

async function main() {
	const theme = arg("--theme", "dark")
	const outDir = path.resolve(arg("--out-dir", path.join(repoRoot, "test/e2e/artifacts/preview")))
	const userscriptPath = path.resolve(arg("--userscript", path.join(repoRoot, "dist/idmu.user.js")))
	const gifArg = arg("--gif")
	const gifPath = gifArg ? path.resolve(gifArg) : null
	const gifWidth = arg("--gif-width", "1000")
	const userscript = await fs.readFile(userscriptPath, "utf8")
	await fs.mkdir(outDir, { recursive: true })
	let framesDir = null
	const frames = []
	if(gifPath) {
		framesDir = await fs.mkdtemp(path.join(outDir, ".preview-frames-"))
		await fs.mkdir(path.dirname(gifPath), { recursive: true })
	}
	const html = pageHtml(theme)
	const server = http.createServer((req, res) => {
		const url = new URL(req.url, "http://127.0.0.1")
		if(url.pathname.startsWith("/direct/t/")) {
			res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" })
			res.end(html)
			return
		}
		res.writeHead(404, { "content-type": "text/plain" })
		res.end("not found")
	})
	await new Promise(resolve => server.listen(0, "127.0.0.1", resolve))
	const baseUrl = `http://127.0.0.1:${server.address().port}`
	const debugPort = 9300 + Math.floor(Math.random() * 500)
	const chromeBin = process.env.CHROME_BIN || "chromium"
	const chromeArgs = [
		`--remote-debugging-port=${debugPort}`,
		"--headless=new",
		"--disable-gpu",
		"--no-first-run",
		"--no-default-browser-check",
		"--disable-background-networking",
		"--disable-component-update",
		"--hide-scrollbars",
		"--window-size=1400,900",
		"about:blank",
	]
	if(process.getuid?.() === 0) chromeArgs.push("--no-sandbox")
	const chrome = spawn(chromeBin, chromeArgs, { stdio: "ignore" })
	let chromeClosed = false
	chrome.on("exit", () => { chromeClosed = true })
	let cdp = null
	const takeScreenshot = async () => {
		const shot = await cdp.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false })
		return Buffer.from(shot.data, "base64")
	}
	const saveNamed = async name => {
		const file = path.join(outDir, name)
		await fs.writeFile(file, await takeScreenshot())
		return file
	}
	const addFrame = async (label, holdMs, file = null) => {
		if(!gifPath) return
		const framePath = file || path.join(framesDir, `frame-${String(frames.length).padStart(3, "0")}-${label}.png`)
		if(!file) await fs.writeFile(framePath, await takeScreenshot())
		frames.push({ file: framePath, holdMs })
	}
	const recordUnsend = async () => {
		await cdp.evaluate("document.getElementById('idmu-action-button').click()")
		const captures = []
		let signature = null
		let lastCaptureAt = 0
		await waitFor(async () => {
			const state = await cdp.evaluate(`(() => {
				const current = window.__idmuTest?.getState?.() || {}
				return JSON.stringify({
					...current,
					remaining: document.querySelectorAll("#messageWrapper .msg-row").length,
					overlay: document.getElementById("idmu-overlay")?.getAttribute("aria-hidden") || null,
					ended: (window.__idmuDebug?.getEntries?.() || []).some(entry => entry.message === "Workflow ended"),
				})
			})()`)
			const parsed = JSON.parse(state)
			const nextSignature = JSON.stringify({
				status: parsed.status,
				progress: parsed.progress,
				state: parsed.state,
				running: parsed.running,
				remaining: parsed.remaining,
				overlay: parsed.overlay,
				ended: parsed.ended,
			})
			if(nextSignature !== signature) {
				signature = nextSignature
				const now = Date.now()
				if(now - lastCaptureAt > 100 || captures.length === 0) {
					const shot = await takeScreenshot()
					const framePath = path.join(framesDir, `frame-${String(frames.length).padStart(3, "0")}-unsend.png`)
					await fs.writeFile(framePath, shot)
					captures.push({ file: framePath, at: now })
					frames.push({ file: framePath, holdMs: 600 })
					lastCaptureAt = now
				}
			}
			return parsed.ended === true && parsed.running === false
		}, 45000, "unsend demo end")
		for(let index = 0; index < captures.length; index++) {
			const current = captures[index]
			const next = captures[index + 1]
			const duration = next ? next.at - current.at : 2200
			const frame = frames.find(item => item.file === current.file)
			if(frame) frame.holdMs = Math.max(250, Math.min(2500, duration))
		}
		const finalFile = await saveNamed("idmu-unsent.png")
		await addFrame("done", 2200, finalFile)
	}
	try {
		cdp = await connectCdp(debugPort)
		await cdp.send("Page.enable")
		await cdp.send("Runtime.enable")
		await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1400, height: 900, deviceScaleFactor: 1, mobile: false })
		await cdp.send("Page.navigate", { url: `${baseUrl}/direct/t/1234567890/` })
		await waitFor(async () => await cdp.evaluate("location.pathname.startsWith('/direct/t/') && (document.readyState === 'complete' || document.readyState === 'interactive')"), 15000, "page load")
		const code = userscript.replace(/^\/\/ ==UserScript==[\s\S]*?\/\/ ==\/UserScript==\n?/, "")
		await cdp.evaluate(code)
		try {
			await waitFor(async () => await cdp.evaluate("Boolean(document.getElementById('idmu-menu'))"), 15000, "menu")
		} catch(error) {
			const diag = await cdp.evaluate("JSON.stringify({ href: location.href, ready: document.readyState, pagelet: Boolean(document.querySelector(\"[data-pagelet='IGDMessagesList']\")), feature: Boolean(window.__idmuFeature), debug: Boolean(window.__idmuDebug), entries: window.__idmuDebug?.getEntries?.() || [] })")
			throw new Error(`${error.message}: ${diag}`)
		}
		await waitFor(async () => await cdp.evaluate("Boolean(document.getElementById('idmu-tour'))"), 5000, "tour")
		await addFrame("tour-step-1", 1400)
		await cdp.evaluate("document.getElementById('idmu-tour-next').click()")
		await sleep(350)
		const tourPath = await saveNamed("idmu-tour.png")
		await addFrame("tour-step-2", 2200, tourPath)
		if(gifPath) {
			await cdp.evaluate("document.getElementById('idmu-tour-next').click()")
			await sleep(350)
			await addFrame("tour-step-3", 1600)
		}
		await cdp.evaluate("document.getElementById('idmu-tour-skip')?.click()")
		await sleep(150)
		const menuPath = await saveNamed("idmu-menu.png")
		await addFrame("menu", 2400, menuPath)
		if(gifPath) await recordUnsend()
		if(gifPath) {
			await encodeGif(framesDir, frames, gifPath, gifWidth)
			console.log(`[preview] gif: ${gifPath}`)
		}
		console.log(`[preview] tour: ${tourPath}`)
		console.log(`[preview] menu: ${menuPath}`)
	} finally {
		if(cdp) await cdp.close().catch(() => {})
		if(!chromeClosed) chrome.kill("SIGTERM")
		await new Promise(resolve => server.close(resolve))
		if(framesDir) await fs.rm(framesDir, { recursive: true, force: true }).catch(() => {})
	}
}

main().catch(error => {
	console.error(error?.stack || error)
	process.exitCode = 1
})
