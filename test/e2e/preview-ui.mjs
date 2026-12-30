#!/usr/bin/env node
/**
 * Render the userscript UI on a synthetic DM page and save screenshots.
 * No network and no real account are needed.
 *
 * Usage: node test/e2e/preview-ui.mjs [--out-dir test/e2e/artifacts/preview] [--theme dark|light]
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
	.bubble.in { align-self: flex-start; background: ${dark ? "#262626" : "#efefef"}; border-bottom-left-radius: 6px; }
	.bubble.out { align-self: flex-end; background: linear-gradient(135deg, #1877f2, #0095f6); color: #fff; border-bottom-right-radius: 6px; }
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
				<div id="messageWrapper" style="min-height:1200px">
					<div class="bubble in" role="row"><div role="presentation">Hey, did you see the update?</div></div>
					<div class="bubble out" role="row"><div role="none" style="justify-content:flex-end"><div role="presentation">Yes, it looks great.</div></div></div>
					<div class="bubble in" role="row"><div role="presentation">Send me the link when you can.</div></div>
					<div class="bubble out" role="row"><div role="none" style="justify-content:flex-end"><div role="presentation">Will do!</div></div></div>
				</div>
			</div>
		</div>
		<div class="composer">Message...</div>
	</main>
</div>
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

async function main() {
	const theme = arg("--theme", "dark")
	const outDir = path.resolve(arg("--out-dir", path.join(repoRoot, "test/e2e/artifacts/preview")))
	const userscriptPath = path.resolve(arg("--userscript", path.join(repoRoot, "dist/idmu.user.js")))
	const userscript = await fs.readFile(userscriptPath, "utf8")
	await fs.mkdir(outDir, { recursive: true })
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
		await cdp.evaluate("document.getElementById('idmu-tour-next').click()")
		await new Promise(resolve => setTimeout(resolve, 350))
		const tourPath = path.join(outDir, "idmu-tour.png")
		const tourShot = await cdp.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false })
		await fs.writeFile(tourPath, Buffer.from(tourShot.data, "base64"))
		await cdp.evaluate("document.getElementById('idmu-tour-skip')?.click()")
		await new Promise(resolve => setTimeout(resolve, 150))
		const menuPath = path.join(outDir, "idmu-menu.png")
		const menuShot = await cdp.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false })
		await fs.writeFile(menuPath, Buffer.from(menuShot.data, "base64"))
		console.log(`[preview] tour: ${tourPath}`)
		console.log(`[preview] menu: ${menuPath}`)
	} finally {
		if(cdp) await cdp.close().catch(() => {})
		if(!chromeClosed) chrome.kill("SIGTERM")
		await new Promise(resolve => server.close(resolve))
	}
}

main().catch(error => {
	console.error(error?.stack || error)
	process.exitCode = 1
})
