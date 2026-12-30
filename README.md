# instagram-dm-unsender (idmu)

Userscript that allows you to mass unsend all your DMs on Instagram. 

In sum, it is a privacy tool that aim to empower Instagram users by giving them more control over their data.

> ⚠️ While unsending completely prevents the other party from reading your messages it does not always necessarily mean Instagram itself has **really** deleted your data (on their side) so make sure to **also** send a data removal request according to the laws of the country you live in if you do not wish them to keep it.

## Why

As of 2023 [instagram.com](https://www.instagram.com) would not allow its users to batch unsend their messages which is why this project came to be.

The userscript allows a user to batch unsend DMs in a thread on the web version of [instagram.com](https://www.instagram.com) 

## State of Affairs

idmu shows its own messages in the language of the page (or of your browser), and falls back to English for any text without a translation. Languages are added by translation files, see the [translator manual](./documentation/translator.md). Help translate missing strings or improve existing ones on [CrowdTranslate](https://www.crowdtranslate.net/contribute/cmyad9mb40003hglg8a79gjwl/). If your language is missing or the "Unsend" menu item is not found, please [report it](./.github/ISSUE_TEMPLATE/bug_report.md) or [contribute](./.github/CONTRIBUTING.md).

## Use cases

Individuals seeking to transition to something like Fediverse and want to "remove" their messages from Meta's database.

> If you see a useful use cases that's not here then by all means feel free to edit this file to add it

## What's the difference between deleting and unsending?

Deleting a thread will only delete messages on your end but the other party will still be able to read your messages.

On the other hand, unsending of a thread will result in the deletion of messages on both ends, rendering the other party unable to read your messages.

## How does it work 

What is described below is the default unsend strategy/workflow as implemented by our default ui. 

This script is meant to be run on the page that lists the message threads.  

⚠️ **The UI will only appear once you select a message thread**

![UI Preview](preview.gif)

> The animated preview is generated from the current UI on a synthetic thread page (no Instagram account is needed). It shows the interactive tour, the menu and a scripted unsend using the real workflow. Regenerate it with `npm run preview:gif`.

Click [here](./src/workflow/README.md) to read about the default unsend strategy/workflow, or read the [end-to-end design](./documentation/design.md).

⚠️ Instagram has rate limits. After a certain number of messages, you might get temporarily blocked from unsending another message for a period of time. You can confirm this by manually unsending a message, if it fails then you might have been temporarily blocked.

> Still not working? Read the [bug report](#-bug-report) section.

## How can I use it?

Read the [user manual].

## Development

Read the [developer manual] and the [end-to-end design](./documentation/design.md).

## 🧒 Contributions

Contributions [are always welcome](./.github/CONTRIBUTING.md).

## 🔗 Links

- [GitHub profile](https://github.com/thoughtsunificator)
- [Project repository](https://github.com/thoughtsunificator/instagram-dm-unsender)
- [Donate via GitHub Sponsors](https://github.com/sponsors/thoughtsunificator)

## 👾 Bug report 

❗The issue will not be considered unless you provide ALL the required information as per the template. 

Use the **Debug** panel in IDMU and include the copied debug report (it contains DOM snapshot + log). For DOM selector issues, also include `__idmuDebug.snapshotThread()` output from the browser console.

To report a bug please use [this link](https://github.com/thoughtsunificator/instagram-dm-unsender/issues/new?template=bug_report.md) while following the template.

## 💡 Feature request 

❗Make sure your suggestion is not already on the [TODO.md](TODO.md) and hasn't [already been requested](https://github.com/thoughtsunificator/instagram-dm-unsender/labels/enhancement).

To suggest an idea please use [this link](https://github.com/thoughtsunificator/instagram-dm-unsender/issues/new?template=feature_request.md).

[testing documentation]: ./test/README.md
[user manual]: ./documentation/user.md
[developer manual]: ./documentation/developer.md
