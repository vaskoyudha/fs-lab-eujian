# FS Lab (experimental browser extension)

MV3 extension that implements the fullscreen/visibility evasion set collected in `prior-art-extensions.md`. Built for local testing of client-side anti-cheat (the e-ujian harness in `poc/`), not for live exams.

## Files

- `manifest.json` — MV3, `scripting` + `storage` + `activeTab`, all-sites host permission, service worker.
- `background.js` — registers/unregisters `inject.js` as a MAIN-world content script at `document_start` based on the global toggle and per-site allowlist; state persists in `chrome.storage.local`.
- `inject.js` — all overrides (fullscreen, visibility, focus, mouse/pointercapture, hidden-tab redirect/rAF fallback, events, CSS, size, toString masking, anti-throttle).
- `popup.html` / `popup.js` — global on/off switch, This site switch, state text, and a per-tab "active on this tab" check.

## What it does

1. **Fullscreen faking**
   - `Element.prototype.requestFullscreen` (+ webkit/moz/ms variants) resolves success without entering fullscreen, sets a fake element, and dispatches `fullscreenchange`.
   - `Document.prototype.exitFullscreen` (+ variants) acknowledges the call but keeps the fake fullscreen state, so the site never observes an exit.
   - `document.fullscreenElement` / `webkitFullscreenElement` / `mozFullScreenElement` / `msFullscreenElement` return the fake element.
   - `document.fullscreenEnabled` and variants report `true`.
   - `document.fullscreen` reports `true` while faked.

2. **Visibility and focus**
   - `document.hidden` → `false`, `visibilityState` → `'visible'`, webkit aliases included.
   - `document.hasFocus()` → `true`.
   - `addEventListener` drops `visibilitychange`, `webkitvisibilitychange`, `blur`, `focus`, `focusin`, `focusout`, `pagehide`, `pageshow`, `freeze`, `resume`.
   - Capture-phase `stopImmediatePropagation` on those events at `window` and `document`.
   - `document.onvisibilitychange`, `window.onblur/onfocus`, etc. neutralized.
   - Window/document-level `mouseleave`, html/body-level `mouseout`, and `lostpointercapture` are swallowed at capture phase; element-level handlers still work.
   - `window.onbeforeunload` reads `null` and ignores assignments; a capture-phase `beforeunload` blocker and a Navigation API reload guard act only when the captured native `hidden` getter reports the tab really hidden (the fake getter would otherwise always read visible).

3. **Fullscreen side checks**
   - `getComputedStyle(el, ':fullscreen')` returns fixed/full-screen values for the fake element.
   - `Element.matches(':fullscreen')` returns `true` for the fake element.
   - `window.innerWidth/innerHeight` are forced to `screen.width/height` while faked, with a `resize` event; restored on exit.
   - `outerWidth`/`outerHeight`, `screenX`/`screenY`, `documentElement.clientWidth`, its bounding rect, and `visualViewport` width/height match the spoofed screen.
   - `matchMedia('(display-mode: fullscreen)')` reports a match while faked; `(display-mode: browser)` does not.
   - Same-origin `@media (display-mode: fullscreen)` rules are copied into an unconditional style sheet at fake start, and rescanned when a `<style>`/`<link>` appears.
   - `document.pointerLockElement` reports the document element while faked.

4. **Tamper masking**
   - All patched functions report `[native code]` from `Function.prototype.toString`.
   - Property getters/methods are installed with `Object.defineProperty` and marked.
   - The marked-function registry is shared with `window.top` and `window.opener`, so iframes and popups cannot unmask a patched cross-realm function with their own native `toString`.
   - Injects into all frames, including blank/srcdoc/blob/sandboxed frames and `window.open` popups (`allFrames` + `matchOriginAsFallback`).

5. **Anti-throttle**
   - Near-silent 20 Hz AudioContext oscillator with gain `0.0001` to reduce background timer/rAF throttling; resumed on first pointer/key event.
   - `requestAnimationFrame` falls back to a ~16 ms `setTimeout` scheduler (with matching `cancelAnimationFrame`) only while the native hidden getter reports the tab really hidden; while visible it delegates to the real rAF.

## Install (local lab)

1. `chrome://extensions` → enable Developer mode.
2. Load unpacked → select this `extension/` folder.
3. Click the FS Lab icon and flip the switch on; use **This site** to allowlist only the current host if you prefer; reload open tabs.

The switches register/unregister the injected script. Turning them on or off affects **new page loads**; reload a tab to apply. Disabling does not undo patches already applied to a loaded page. `hosts: null` (fresh install) means all sites; once This site is used, an explicit allowlist applies (exact host or `*.example.com`).

## Testing

- `poc/verify-extension.js` injects this exact `inject.js` with `page.addInitScript` (equivalent to `document_start` MAIN world) and runs the e-ujian `FullscreenManager` harness.
- It also tries to load the packaged extension in a persistent Chrome context and checks `window.__fsLab`.
- `poc/verify-toggle.js` loads the packaged extension, flips the popup global and This site switches off/on, and verifies storage, dynamic registration, and page injection both ways.
- `poc/verify-coverage.js` probes iframes, popups, cross-realm `toString`, display-mode (JS and CSS), outer-window geometry, visualViewport, pointer lock, rAF masking, mouse/pointercapture blocking, and `onbeforeunload`.

## Limitations

- F11 is browser-reserved; page JS cannot reliably block it. The extension masks the resulting `fullscreenchange` via the fake `fullscreenElement`, but the physical window still changes.
- Body-layout reads are not patched: `document.body.clientWidth` and `getBoundingClientRect()` on arbitrary elements still show the windowed layout. Only the viewport/documentElement metrics are spoofed.
- CSS `@media (display-mode: fullscreen)` is only mirrored for same-origin/inline style sheets; cross-origin CSS (common on CDNs) cannot be read.
- MAIN-world overrides are detectable with the same probes these repos ship (native `toString`, `Illegal invocation` stacks, `isTrusted`, timing consistency).
- Native lockdown browsers (Safe Exam Browser, Respondus LockDown Browser, exam.net's client) and OS-level proctoring are a different class and are not affected.
- The rAF fallback and hidden-only redirect guard were not exercised on a truly hidden tab (headless Chrome stayed visible); their trigger reads the native hidden getter captured before patching.
- `getScreenDetails()` / multi-display enumeration is permission-gated and not faked.
- Chrome's page lifecycle can freeze a background tab entirely; no page script runs then.
- Patching `innerWidth/innerHeight` can break layouts; it is active only while fake fullscreen is set.
- This is a lab artifact, not a hardened product. Do not use it on a real exam.
- When enabled it runs on every site (`<all_urls>`) and suppresses focus/blur events there, which can break normal UI (search boxes, modals, dropdowns). Toggle it off when you are done testing.
