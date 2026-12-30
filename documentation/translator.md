# Translator manual

idmu is translated in two places, and both must work in every language:

1. **IDMU's own strings** (button, status line, progress messages): one catalog per language in [`src/i18n/locales/`](../src/i18n/locales/). English ([`en.js`](../src/i18n/locales/en.js)) is the source of truth.
2. **Instagram's menu labels** (Unsend, Cancel, More options): Instagram shows its menus in the language of the account, so idmu has to recognise these labels in that language. Each catalog carries them as `instagram.unsend`, `instagram.cancel` and `instagram.moreOptions`; the matcher in [`src/instagram/messages.js`](../src/instagram/messages.js) also keeps the built-in fallback list.

## How the language is chosen

idmu looks at `<html lang>` of the page, then at the browser languages, and takes the first one it has a catalog for, trying the regional tag then its base language (`fr-CA` → `fr`). When nothing matches it uses English. A key missing from a catalog also falls back to English, so a partial translation is always safe to ship.

## Translate with CrowdTranslate

The project uses [CrowdTranslate](https://www.crowdtranslate.net/) so users can propose translations and upvote existing ones. It needs only a JSON file, and the free plan covers up to 200 strings. The public translation page is [IDMU - Instagram DM Unsender](https://www.crowdtranslate.net/contribute/cmyad9mb40003hglg8a79gjwl/).

### Maintainer: publish the source strings

1. Run `npm run i18n:export`. It writes flat JSON files to `translations/` (`en.json` is the source, other languages are existing catalogs).
2. The project is published on CrowdTranslate. To update it, upload `translations/en.json` as a newer localization file version; CrowdTranslate carries existing translations over. If you start a new project, create it, upload `translations/en.json`, publish it and update the public link here and in `README.md`.
3. When contributors have translated a language, export its JSON from CrowdTranslate and save it in `translations/<code>.json` (for example `translations/de.json`).
4. Run `npm run i18n:import`. It rewrites `src/i18n/locales/<code>.js` and regenerates `src/i18n/locales/index.js` so the new language is registered automatically.
5. Run `npm test` and `npm run build`.

After changing a string in `src/i18n/locales/en.js`, run `npm run i18n:export` and upload the new `translations/en.json` version to CrowdTranslate so existing translations carry over.

### Contributor: add or fix a translation

Open the [public CrowdTranslate page](https://www.crowdtranslate.net/contribute/cmyad9mb40003hglg8a79gjwl/), choose your language, then translate missing strings or upvote a better existing translation. Keep keys and `{placeholders}` unchanged. For `instagram.*` keys, use the exact text Instagram shows in the same language for the Unsend menu item, the Cancel button and the "more options" button; check it on a real account before removing any `(unverified)` note in the built-in list.

## Editing catalogs directly

1. Copy `src/i18n/locales/en.js` to `src/i18n/locales/<code>.js` (`<code>` is the language tag, e.g. `de`, `pt-br`, `zh-hant`) and translate the values.
2. Plural messages are objects keyed by CLDR category (`one`, `few`, `many`, `other`, ...). Translate each category your language needs; the category is picked with `Intl.PluralRules`.
3. Run `npm run i18n:import` or update `src/i18n/locales/index.js` so the catalog is registered.
4. Run `npx ava src/i18n/i18n.test.js`. It checks that your catalog does not define keys English does not have.

## Adding an Instagram label by hand

Add the exact text of the menu item (lowercase, with its accents) to `UNSEND_TEXT_VARIANTS` in [`src/instagram/messages.js`](../src/instagram/messages.js). The match is exact after normalisation, so a wrong label can only make the item not found, never click another entry.

## Verifying

Set the browser or the `<html lang>` to your language, open a conversation with a few of your messages and check the status line and the menu item. The unit tests only cover the strings and the matching, not the live page.
