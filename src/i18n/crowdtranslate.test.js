import { test } from "../../test/setup.js"
import { flattenCatalog, unflattenCatalog, localeIdentifier, generateIndexModule } from "../../scripts/i18n-crowdtranslate.mjs"
import { catalogs } from "./locales/index.js"

test("CrowdTranslate export flattens strings and plurals, import rebuilds them", t => {
	const flat = flattenCatalog({
		"ui.ready": "Ready",
		"summary.done": { one: "Done. {count} message unsent.", other: "Done. {count} messages unsent." },
	})
	t.is(flat["ui.ready"], "Ready")
	t.is(flat["summary.done.one"], "Done. {count} message unsent.")
	const catalog = unflattenCatalog(flat)
	t.is(catalog["ui.ready"], "Ready")
	t.deepEqual(catalog["summary.done"], {
		one: "Done. {count} message unsent.",
		other: "Done. {count} messages unsent.",
	})
})

test("CrowdTranslate locale codes become valid identifiers and index entries", t => {
	t.is(localeIdentifier("fr"), "fr")
	t.is(localeIdentifier("pt-br"), "ptBr")
	t.is(localeIdentifier("zh-Hant"), "zhHant")
	const index = generateIndexModule(["fr", "en", "pt-br"])
	t.true(index.includes('import { en } from "./en.js"'))
	t.true(index.includes('"pt-br": ptBr'))
})

test("every catalog can be flattened for CrowdTranslate", t => {
	for(const [code, catalog] of Object.entries(catalogs)) {
		const flat = flattenCatalog(catalog)
		t.true(Object.keys(flat).length > 0, `${code} has strings`)
		t.is(flat["instagram.unsend"], catalog["instagram.unsend"])
		t.is(flat["instagram.cancel"], catalog["instagram.cancel"])
	}
})
