# E2E workflow

Two layers of real-browser testing:

1. **Snapshot replay** - fast, deterministic tests against a saved Instagram DOM snapshot in headless Chromium, without hitting live Instagram.
2. **Live two-account pair** - a small smoke test against live Instagram with two persistent browser profiles (sender and receiver).

## 1. Snapshot replay

### Why

Live Instagram testing is slow, flaky, rate-limited, and requires auth. Snapshot replay avoids that:

1. **Capture a snapshot manually** while logged into Instagram in a normal browser session.
2. **Replay the snapshot locally** with a cached replay server.
3. **Run the userscript in a real Chromium** via the DevTools protocol (CDP) and assert behavior.

### Capture a snapshot

A snapshot is a directory with `meta.json`, `page.html`, and `resources/`.

Any browser archive folder can be imported and auto-named from the current date (`snapshot-YYYY-MM-DD-HH-MM-SS`) unless `--name` is given:

```sh
node test/e2e/capture-snapshot.mjs --from /path/to/archive-dir --name dm-thread-sample
```

You can create the archive dir manually, or copy an existing archive. Snapshots must live inside the repository. Only commit sanitized/synthetic snapshots; never commit personal DMs or private data.

### Run e2e against a snapshot

```sh
npm run build
node test/e2e/run-snapshot.mjs --snapshot test/fixtures/instagram-snapshots/<name> --userscript dist/idmu.user.js
```

Options / env:
- `--scenario unsend` - run the unsend scenario assertions
- `--artifacts-dir <dir>` - where failure artifacts are saved (default: `test/e2e/artifacts/`)
- `CHROME_BIN` - Chromium binary (default: `chromium`)

On failure, the runner saves `meta.json`, `debug-log.txt`, `state.json`, `dom.html`, and `screenshot.png` to the artifacts dir.

## UI preview screenshots and GIF

Render the userscript UI on a synthetic DM page without a network or an account:

```sh
npm run build
npm run preview:ui -- --out-dir test/e2e/artifacts/preview --theme dark
```

It saves `idmu-tour.png` and `idmu-menu.png`. Use `--theme light` for the light theme.

Add `--gif <path>` to record a short animated preview: the tour, the menu and a scripted unsend using the real IDMU workflow against fake Instagram menu/dialog controls. It also saves `idmu-unsent.png` and encodes the GIF with `ffmpeg` (palettegen/paletteuse).

Regenerate the repository preview with one command:

```sh
npm run preview:gif
```

This rebuilds the userscript and writes `preview.gif` at the repository root (light theme, 1000 px wide). It needs Chromium and ffmpeg on `PATH`; override them with `CHROME_BIN` and `FFMPEG_BIN`. The synthetic page and scripted unsend need no Instagram account.

## 2. Live two-account pair

This runner opens two persistent Chromium profiles, logs both in, opens the same DM thread in both, injects the built userscript into the sender only, runs the unsend workflow, and checks on the receiver that the tagged messages are gone.

It needs only Node and a Chromium binary. It does not need any helper service.

### Prepare once

1. Build the userscript: `npm run build`.
2. Create two throwaway test accounts: one sender, one receiver. Do not use your main account: automated unsending can hit Instagram rate limits or account checks.
3. The sender sends one or more messages containing a unique tag (for example `idmu-e2e-20261230-a1b2`) to the receiver in a dedicated test thread.
4. Log both profiles in once:

```sh
node test/e2e/live-pair.mjs --thread-url 'https://www.instagram.com/direct/t/<thread-id>/' --tag '<tag>' --login
```

Two browser windows open. Log in by hand in each window (handle captcha/2FA yourself). The profiles are saved under `test/e2e/.profiles/` (ignored by git), so later runs reuse the sessions without any prompt.

### Run the live test

```sh
npm run test:e2e:live -- --thread-url 'https://www.instagram.com/direct/t/<thread-id>/' --tag '<tag>'
```

Options:
- `--userscript <path>` - built userscript (default: `dist/idmu.user.js`)
- `--profile-dir <dir>` - persistent profiles (default: `test/e2e/.profiles`)
- `--artifacts-dir <dir>` - failure artifacts (default: `test/e2e/artifacts`)
- `--timeout <ms>` - workflow wait timeout (default: 180000)
- `--login-timeout <ms>` - login wait timeout (default: 300000)
- `--tag-wait <ms>` - wait for the tagged message before starting (default: 30000)
- `--browser <path>` - Chromium binary (default: `CHROME_BIN` or common names)
- `--login` - open the login page when a profile has no session
- `--headless` - headless mode (Instagram may block it)
- `--keep-open` - leave both browsers open at the end

Optional automatic login: set `IDMU_SENDER_USER` / `IDMU_SENDER_PASS` and `IDMU_RECEIVER_USER` / `IDMU_RECEIVER_PASS`. When the profile has no session, the runner fills the login form and waits for the session cookie. A captcha or login challenge still needs one manual `--login` run.

### Tips for live testing

1. **Keep the test small.** One to three tagged messages per run. Stop after failures instead of retrying in a loop.
2. **Use a dedicated test thread and throwaway accounts.** The workflow unsends every own message it finds; a busy thread can remove real history.
3. **Keep one stable network address per account.** A new address or fresh profile often triggers a login check or captcha.
4. **Do not log in on every run.** Persistent profiles start logged in; refresh only when the session expires.
5. **Trust the receiver, not the click.** The sender status is not proof; the receiver DOM must lose the message.
6. **Tag messages uniquely.** The runner counts the tag text on both sides, so it cannot confuse the test message with other messages.
7. **Save artifacts on failure.** The runner writes screenshots, DOM, debug log, console log and state for both sides under `test/e2e/artifacts/`. Never commit artifacts: they contain personal data.
8. **Replay failures offline.** Use the saved DOM to build or extend a snapshot fixture, then fix with the fast snapshot test.
9. **Treat rate limits and challenges as results, not flakiness.** Report them clearly and wait before another live run.
10. **Use `--keep-open` when debugging a failed run.** Inspect both browser windows, then close them by hand.

## Files

- `capture-snapshot.mjs` - copies an archive into fixtures.
- `replay-server.mjs` - local cached replay server (rewrites resource URLs to local snapshot files).
- `cdp.mjs` - minimal DevTools protocol client.
- `run-snapshot.mjs` - launches Chromium, injects userscript, runs snapshot checks.
- `scenario-unsend.js` - injected script that mocks the unsend UI for the snapshot scenario.
- `live-pair.mjs` - live two-profile sender/receiver test.
- `preview-ui.mjs` - synthetic DM page screenshots (menu and tour) and optional animated preview GIF with a scripted unsend.
