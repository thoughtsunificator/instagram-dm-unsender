/**
 * Bundle our main script into a valid userscript.
 *
 * Userscript that can be fed to most if not all userscript managers.
 *
 * What does it do?
 *
 * 1. Reads the userscript metadata in data/meta.json
 *	1.1 Build the userscript metadata section
 * 2. Load node_modules using rollup's own plugin (node-resolve)
 * 3. Bundled by rollup
 *
 * Note: When developing (env.BUILD != production) the userscript
 * will be served via an HTTP server under process.env.PORT || 3000
 */

import fs from "fs"
import nodeResolve from "@rollup/plugin-node-resolve"
import serve from "rollup-plugin-serve"
import { parseChangelog } from "./src/changelog/parse-changelog.js"

const CHANGELOG_MODULE = "src/runtime/userscript/changelog.js"
const VERSION_MODULE = "src/runtime/userscript/version.js"

const isProduction = process.env.BUILD === "production"
const isDevelopment = !isProduction

export default {
	input: "./src/runtime/userscript/main.js",
	output: {
		file: "./dist/idmu.user.js",
		format: "iife",
		sourcemap: "inline"
	},
	plugins: [
		{
			buildStart(){
				this.addWatchFile("./data/meta.json")
			},
			banner: () => {
				const metadata = JSON.parse(fs.readFileSync("./data/meta.json"))
				metadata.version = JSON.parse(fs.readFileSync("./package.json")).version
				let str = "// ==UserScript==\n"
				for(const property in metadata) {
					str += `\n// @${property}\t\t\t\t${metadata[property]}`
				}
				str += "\n\n// ==/UserScript==\n\n"
				return str
			}
		},
		{
			/** Fills the CHANGELOG constant of changelog.js with the entries of CHANGELOG.md */
			name: "idmu-changelog",
			transform(code, id) {
				if(!id.replace(/\\/g, "/").endsWith(CHANGELOG_MODULE)) {
					return null
				}
				this.addWatchFile("./CHANGELOG.md")
				const entries = parseChangelog(fs.readFileSync("./CHANGELOG.md", "utf8"))
				return code.replace("const CHANGELOG = []", `const CHANGELOG = ${JSON.stringify(entries)}`)
			}
		},
		{
			/** Fills the VERSION constant of version.js from package.json */
			name: "idmu-version",
			transform(code, id) {
				if(!id.replace(/\\/g, "/").endsWith(VERSION_MODULE)) {
					return null
				}
				this.addWatchFile("./package.json")
				const version = JSON.parse(fs.readFileSync("./package.json", "utf8")).version
				return code.replace("const VERSION = \"\"", `const VERSION = ${JSON.stringify(version)}`)
			}
		},
		nodeResolve(),
		isDevelopment && serve({
			contentBase: "dist",
			port: process.env.PORT || 3000
		}),
	]
}
