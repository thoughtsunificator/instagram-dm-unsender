# User manual

The script is expected to run on the page that contain the relevant messages; where you usually type in your messages.

## Prerequisites

1. Install a userscript manager
2. [Install the userscript](#install-the-userscript)

### Install a userscript manager

> Don't know what a userscript is? Check out the following introduction: https://github.com/OpenUserJs/OpenUserJS.org/wiki/Userscript-beginners-HOWTO

Install a Userscript manager for your browser :

- [Firefox](https://addons.mozilla.org/en-US/firefox/addon/violentmonkey/)
- [Chrome](https://chrome.google.com/webstore/detail/violentmonkey/jinjaccalgkegednnccohejagnlnfdag?hl=en)

### Install the userscript 

[Install latest stable release](https://github.com/thoughtsunificator/instagram-dm-unsender/releases/latest/download/idmu.user.js)

[Install development (master) version](https://github.com/thoughtsunificator/instagram-dm-unsender/raw/userscript/idmu.user.js)

[Older releases](https://github.com/thoughtsunificator/instagram-dm-unsender/releases)

## How to use

1. Go to your messages on instagram.com (usually https://www.instagram.com/direct/inbox/) and select a chat.
2. You should see a menu with a button titled "Unsend all DMs":
![UI Preview](../preview.gif)
3. Click the button and the workflow will start unsending your messages.

### Interactive tour

On first run, a short tour highlights the menu controls and explains how each step works. Use **Next** and **Back** to move through the steps, click a dot to jump, or press **Skip tour** (or **Esc**) to close it.

The **Tour** button in the menu opens the tour again at any time. **What's new** shows recent changes, and **Debug** opens the log and the button to copy a debug report.

After IDMU updates to a new version, the menu shows a short **Updated to v…** notice with a **What's new** button and a close button. IDMU remembers the last seen version in the browser, so the notice appears once per update.

![Interactive tour](images/idmu-tour.png)

![IDMU menu](images/idmu-menu.png)

## Troubleshooting

- If unsending stops with failures, open the **Debug** panel in the IDMU menu and click **Copy debug report**. Include that report in bug reports.
- For DOM selector issues, open the browser DevTools console on instagram.com and use:

```js
__idmuDebug.help()
__idmuDebug.snapshotThread()
__idmuDebug.probeSelectors()
__idmuDebug.highlightActionButtons()
__idmuDebug.probeUnsendMenu()
```

- If no messages are found, make sure a conversation is open and visible. Instagram DOM changes can break selectors; the debug report shows what IDMU saw.
- Rate limits: if Instagram temporarily blocks unsending, IDMU backs off and may stop after repeated failures. Wait and retry later.
- Very old messages: Instagram's web client can refuse to unsend some messages (often messages sent before 2022), even when done by hand in the same browser. When the message stays visible, IDMU treats the unsend as failed and backs off; this is an Instagram web limitation, not a selector issue.
