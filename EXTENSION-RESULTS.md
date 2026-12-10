# FS Lab extension — build and local verification

Date: 2026-12-10
Harness: extracted `FullscreenManager` from `exam-1zJU3n5I.js` (unmodified), real `screenfull`, stubbed Swal/fetch.
Scope: local page only. No requests were sent to `app.e-ujian.com` during these tests.

## Artifact

`extension/` — MV3, service worker + popup switch, MAIN-world content script at `document_start`, all frames, `<all_urls>`.

- `manifest.json`
- `background.js` — registers/unregisters the injected script from the toggle.
- `inject.js` — fullscreen fake, visibility/focus block, mouse-leave/pointercapture guard, hidden-tab redirect guard, rAF fallback, CSS `:fullscreen` + `@media (display-mode: fullscreen)`, size/rect/visualViewport and `outerWidth`/`screenX` spoof, pointer-lock fake, cross-frame/popup registry sharing, `toString` masking, near-silent audio anti-throttle.
- `popup.html` / `popup.js` — on/off switch, state, per-tab active check.
- `README.md` — techniques, install, limits.

## Results (`poc/verify-extension-results.json`)

### Control — no extension

| Probe | Result |
|---|---|
| Tab hidden then returned | 1 `track-unfocus` POST |
| Blocking modal | `exam.fs_blocked_title` shown |
| Block countdown key | `exam_blokir_111_222 = "2"` |
| Force-stops | 0 |

This confirms the extracted manager's visibility/unfocus path is active in the harness.

### Injection path — same `inject.js`, `document_start` MAIN world

| Probe | Result |
|---|---|
| `window.__fsLab` marker | true |
| `document.hidden` / `visibilityState` | `false` / `"visible"` |
| `document.hasFocus()` | true |
| `document.fullscreenEnabled` | true |
| Consent prompt | resolves `true` without real fullscreen |
| `FullscreenManager.isInFullscreen()` | true |
| `document.fullscreenElement` | `document.documentElement` (fake) |
| `:fullscreen` computed position | `fixed` |
| `element.matches(':fullscreen')` | true |
| `innerWidth x innerHeight` | 1600x900 (forced from spoofed `screen`) |
| Tab hidden then returned | 0 `track-unfocus`, no modal, no block key |
| Explicit `document.exitFullscreen()` | fake element kept, still "in fullscreen", no force-stop |
| Synthetic `fullscreenchange` after fake | no countdown, no force-stop |
| `hasFocus.toString()` | `function hasFocus() { [native code] }` |
| `addEventListener.toString()` | `[native code]` |

### Packaged load — persistent Chromium, `--load-extension`

| Probe | Result |
|---|---|
| Extension loaded (fresh profile) | true |
| `window.__fsLab` marker | true |
| `document.hidden` / `visibilityState` | `false` / `"visible"` |
| `document.hasFocus()` | true |
| `document.fullscreenEnabled` | true |
| `hasFocus.toString()` | `[native code]` |

Browser: Playwright's Chromium 1255 (`chrome-linux64/chrome`), headless. The injection path used system Chrome 152.

### Toggle — packaged extension (`poc/verify-toggle-results.json`)

| Probe | Result |
|---|---|
| Default state | enabled, 1 dynamic registration, marker present |
| Popup on open | switch checked, "On — injects on allowed sites" |
| Switch off | `chrome.storage.local.enabled = false`, 0 registrations |
| Reload page after off | `window.__fsLab` undefined |
| Switch on | `enabled = true`, 1 registration |
| Reload page after on | `window.__fsLab` present |
| Reopen popup | switch still On |
| This site off (all-sites mode) | `hosts = []`, 0 registrations, marker gone after reload |
| This site on | `hosts = ["127.0.0.1"]`, 1 registration (`*://127.0.0.1/*`), marker back after reload |

Toggling changes new page loads only; an already-loaded page keeps its patches until reload.

Per-site mode: `hosts: null` means all sites. A non-null array is an explicit allowlist (exact host or `*.example.com` wildcard). The popup's This site switch derives the caller tab itself (ignoring its own `chrome-extension://` page) and toggles that host; the background re-registers with the matching `*://host/*` patterns. Turning This site off from all-sites mode switches to an empty allowlist (nothing injects) — legacy all-sites behavior is only restored by reinstall/reset, not by flipping This site back on (which then only allows that one host).

## Second-pass coverage — patterns beyond e-ujian (`poc/verify-coverage-results.json`)

Same `inject.js`, loaded at `document_start` into a synthetic page, screen spoofed to 1600x900, then fake `requestFullscreen()`. This pass probed signals the e-ujian player does not use, on the theory that another exam site might.

| Probe | Baseline (before this pass) | Final |
|---|---|---|
| `about:blank` / `srcdoc` / `blob:` iframes | no marker, clean realm | marker true, `hidden=false`, `hasFocus=true` |
| sandboxed iframe (`allow-scripts allow-same-origin`) | not tested | marker true, `hidden=false`, `hasFocus=true` |
| popup via `window.open('')` | first probe leaked source through the popup realm | marker true; cross-realm `toString` returns `[native code]` |
| cross-frame `toString.call(top.document.hasFocus)` | source leaked (`function hasFocus() { return true; }`) | `[native code]` |
| JS `matchMedia('(display-mode: fullscreen)')` | false; browser true | true; browser false |
| CSS `@media (display-mode: fullscreen)` | none (native media does not match) | block; matching same-origin rules copied into `style[data-fslab="fullscreen-media"]` |
| `outerWidth` x `outerHeight` | 900 x 650 (windowed) | 1600 x 900 |
| `screenX` / `screenY` | 10 / 10 | 0 / 0 |
| `documentElement.clientWidth` / rect / visualViewport | 900 | 1600 |
| `document.pointerLockElement` | null | documentElement |
| `document.body.clientWidth` | 884 | 884 — **not patched** |

Fixes made in this pass:

- Dynamic registration now uses `allFrames` + `matchOriginAsFallback`, which covers blank/srcdoc/blob/sandboxed frames and `window.open` popups.
- Patched-function registry (`marked`) is shared with `window.top` and `window.opener`, so a clean sibling/popup realm cannot unmask the patch through native `toString`.
- `matchMedia` reports `(display-mode: fullscreen)` while faked; `outerWidth`/`outerHeight`/`screenX`/`screenY` match the spoofed screen; `documentElement` rect and `visualViewport` match.
- `pointerLockElement` reports the document element while faked.
- Same-origin `@media (display-mode: fullscreen)` rules are mirrored into an unconditional style sheet when fake fullscreen starts, and re-scanned when a `<style>`/`<link>` is added. Cross-origin style sheets cannot be read, so they are skipped.

## Third pass — Always Active Window patterns (`upstream/always-active`, v0.4.8)

Cloned `brian-girko/always-active` at tag `v0.4.8` (commit `5eb1f15`) and compared its inject/worker against ours. Ours already had stronger fullscreen faking, CSS/display-mode, cross-realm `toString`, and geometry spoofs. Four upstream patterns were ported natively (rewritten for our MAIN-world design, not copied verbatim):

| Pattern | Result | Notes |
|---|---|---|
| rAF fallback while hidden | code added; visible-tab probe passes | `requestAnimationFrame`/`cancelAnimationFrame` report native `toString`; visible callbacks still fire via the real rAF. Not exercised on a truly hidden tab in headless Chrome. |
| Mouse leave / pointer capture | blocked in probe | `mouseleave` (window/document target), `mouseout` (html/body target), and `lostpointercapture` never reached page listeners; element-level UI handlers are untouched. |
| `onbeforeunload` | killed | `window.onbeforeunload` reads `null` and assignments are ignored. |
| `beforeunload` listener / Navigation reload | partial | `beforeunload` still reaches a page-registered listener while the tab is *visible* — that is intentional (our blocker only acts when the native hidden getter reports hidden). The `navigation` `navigate` (reload) preventDefault and the hidden-only `beforeunload` blocker are wired the same way. |
| Per-site hosts toggle | done | Popup This site switch + background allowlist registration (see Toggle section). |

Bug found and fixed in this pass: the first version of the hidden-tab helpers re-read `Document.prototype.hidden` after our own patch, so they always saw the fake `false` and would never have triggered. The native getter is now captured before any patch (`nativeHiddenGet`).

## What the extension actually achieved

- The exam player believed fullscreen was entered, while the browser was never in real fullscreen.
- The player's `visibilitychange`, `blur` and `focus` listeners were never registered, and capture-phase blockers stopped the events anyway.
- The unfocus tracker received zero requests; the blocking countdown never started; no block key was written.
- An explicit exit call from the page was acknowledged but ignored, so the 10-second force-stop path never fired.

## Limits, honestly

- F11 is browser-reserved. Page JS cannot prevent the physical window from changing; the extension only masks the player's view of it.
- Body-layout reads are not patched: `document.body.clientWidth` (884 vs 1600) and `getBoundingClientRect()` on arbitrary elements still reflect the windowed layout. A site that measures content boxes rather than the viewport can detect the difference.
- CSS `@media (display-mode: fullscreen)` is only mirrored for same-origin/inline style sheets. Cross-origin CSS (common on CDNs) is unreadable and stays unmatchable; a site can hide a probe in a cross-origin sheet.
- These overrides are detectable by stronger probes (native `toString`, `Illegal invocation` receiver checks, `isTrusted`, cross-checking `outerWidth`/`screenX`, devtools).
- A server-side check (not present in the extracted client bundle) would defeat this class entirely.
- Native lockdown browsers (Safe Exam Browser, Respondus LockDown Browser, exam.net's client) and OS-level proctoring are a different class; this extension does not touch them.
- The rAF fallback and hidden-only redirect guard could not be exercised end-to-end (headless Chrome tab stayed visible). Their triggers read the captured native hidden getter, which the initial probe verified passes through normally while visible.
- Patched `addEventListener` runs on every site; it can break focus-dependent UI. Disable after testing.
- The live authenticated exam page was not modified or tested; results are for the extracted client logic on a local page.
- `getScreenDetails()` / multi-display enumeration is permission-gated and not faked; a site that asks for it can see the real display set.

## Reproduce

```bash
cd ~/Documents/eujian-audit-2026-12-10
node poc/verify-extension.js
node poc/verify-toggle.js
node poc/verify-coverage.js
```

Output: `poc/verify-extension-results.json`, `poc/verify-toggle-results.json`, `poc/verify-coverage-results.json`.
