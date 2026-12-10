# Prior art: extensions that block fullscreen + tab/focus detection

Research date: 2026-12-10. All links and counts checked live today. These are evasion tools; the point for the audit is that the e-ujian client-side control is a commodity bypass category, not an edge case.

## Closest match to the e-ujian control

**lanzeweie/no-tab-switch** — https://github.com/lanzeweie/no-tab-switch
13★, created 2026-05-14, no license shown on the repo page, Chrome extension (Chinese README + README_EN.md).

It explicitly implements the full set that defeats e-ujian's `FullscreenManager`:

- Rewrites `EventTarget.prototype.addEventListener` to swallow `visibilitychange`, `blur`, `focus`, `focusin`, `focusout`, `pagehide`, `pageshow`.
- Capture-phase `preventDefault` + `stopPropagation` + `stopImmediatePropagation` for visibility/focus events.
- Overrides `document.hidden` → `false`, `document.visibilityState` → `'visible'`, `document.hasFocus()` → `true`.
- **Intercepts all prefixed `requestFullscreen` / `exitFullscreen` calls: does not enter fullscreen, returns a resolved promise, and manually fires `fullscreenchange` so the page believes fullscreen succeeded. Also fakes `document.fullscreenElement` / `document.fullscreen`.**
- Blocks `MutationObserver.observe` on `document` / `documentElement` to stop DOM-based visibility inference.
- Handles `getComputedStyle(el, ':fullscreen')` and `window.innerWidth/innerHeight === screen.width/height` checks.
- Its own test page includes API-tamper detection (native `toString`, `Illegal invocation` stack checks, 2s/3s consistency probes), showing the counter-counter-measure arms race.

That fullscreen-faking block is exactly the behavior my local harness proved e-ujian accepts: fake `request` resolution + fake `fullscreenchange` + fake `fullscreenElement`, and the 10-second force-stop never fires.

## Fullscreen blockers (no detection spoof)

**i2oz/fullscreen-blocker-pro** — https://github.com/i2oz/fullscreen-blocker-pro
3★, MIT, created 2025-06-29; Chrome Web Store listing at `chromewebstore.google.com/detail/fullscreen-blocker-pro/febipmhaonfflclkijaehmhnacjilggf`.
Blocks API fullscreen, F11, programmatic fullscreen, pointer lock; whitelist; 9 languages. It blocks rather than fakes, so a site that ignores the failed request still proceeds; it does not spoof visibility/tab state.

**richjddavis/safari-fullscreen-noescape** — 14★, MIT, 2018; only stops Safari from leaving fullscreen on Esc, not relevant to Chrome.

## Visibility / focus spoofers (tab-switch detection)

**Abhinav-ranish/Focus-Spoofer** — https://github.com/Abhinav-ranish/Focus-Spoofer
Apache-2.0, created 2026-02-11, 70 commits; Chrome Web Store + site `focus.oddworks.us`.
Patches `Document.prototype` getters, `hasFocus`, blocks `visibilitychange`/`pagehide`/window blur/focus/mouseleave, keeps rAF/timers at near-normal cadence when hidden, and makes patched functions report `[native code]` to `toString()`. Per-tab or always-on; includes a live detection test page.

**ThomasNHoang/disable-page-visibility** — https://github.com/ThomasNHoang/disable-page-visibility
12★, AGPL-3.0; Chrome Web Store listing "Disable Page Visibility" has **20,000 users, 3.9/47 ratings, v1.2.0 updated 2025-08-11** (verified listing today).
Blocks `visibilitychange`, `webkitvisibilitychange`, `blur`, `focus` via capture-phase `stopImmediatePropagation`; per-site toggle.

**Transwarp8/PageVisibilityBlocker** — https://github.com/Transwarp8/PageVisibilityBlocker
Created 2025-12-19; MV3 `document_start` MAIN-world blocker. Overrides `Document.prototype.hidden` / `visibilityState` (and webkit aliases), blocks visibility listeners and `document.onvisibilitychange`, overrides `hasFocus`, blocks window blur/focus. README openly states any MAIN-world override can be detected and that timing/Page Lifecycle side channels remain.

**aaditaggarwal26/TabRevive** — https://github.com/aaditaggarwal26/TabRevive
1★, proprietary, 5,900+ downloads; main-world shim spoofs visibility/focus, offscreen worker drives unthrottled timers that CSP cannot block. README's own limits say **"Leaving fullscreen by switching tabs still fires fullscreenchange"** — i.e. it does not spoof fullscreen, only visibility/focus.

**Hanish-tompala/Luna-V12-Iron-Dome** — https://github.com/Hanish-tompala/Luna-V12-Iron-Dome
2★, MIT; uses `chrome.debugger` + CDP `Emulation.setFocusEmulationEnabled` and `setCPUThrottlingRate`, plus main-world overrides and mouse-leave suppression. Stronger than pure JS because it uses the debugger, but Chrome shows the "Started debugging this browser" banner.

**TemaTys/unicorn-spy-detector** — https://github.com/TemaTys/unicorn-spy-detector
2★, MIT; masks `Function.prototype.toString` as `[native code]`, filters on `e.isTrusted`, silent-audio anti-throttling, clipboard guard, idle simulation. Its test dashboard explicitly probes for tamper detection.

**Devrill/Bypass-Tab-Switch-Detection** — https://github.com/Devrill/Bypass-Tab-Switch-Detection
1★, no license shown; Tampermonkey script only; overrides `document.hidden` and `visibilityState`.

**NewJon27/FocusCamou** — https://github.com/NewJon27/FocusCamou
1★, created 2026-06-01; Chrome/Edge/Firefox extension for tab-switch/focus spoofing.

**yyyutakaaa/Visibility-Spoofer** — https://github.com/yyyutakaaa/Visibility-Spoofer
2★, MIT; simple "always visible" extension.

## Exam-specific bypass extensions

**souvik082003/neobypass** — https://github.com/souvik082003/neobypass
31★, MIT, created 2026-02-19; Chrome extension specifically for "NeoExamShield" (Examly) restrictions: tab-switch bypass, fullscreen enforcement, paste restrictions, hidden toggle button. Direct proof that exam-specific bypass extensions are already a public category.

## What this means for the audit

- The e-ujian checks are the same client-side primitives these extensions override. The strongest match (`no-tab-switch`) already fakes exactly the chain e-ujian uses: request result, `fullscreenchange`, `fullscreenElement`, visibility, focus.
- Even the weaker visibility-only extensions defeat the tab-hide block; `no-tab-switch` also defeats the fullscreen-exit force-stop.
- The extensions are not undetectable: several ship their own tamper detectors (native `toString`, `Illegal invocation` stack, synthetic-event `isTrusted`, timing consistency). A proctoring site can add the same checks, but that is another client-side arms race.
- The only non-bypassable layer is outside the page: a native kiosk/OS lockdown (SEB, E-Ujian Browser, OpenLock/LXEB on Linux) plus server-side session validation. Browser extensions and page JS cannot provide that guarantee.
- Chrome Web Store policy risk: several of these are dev-mode-only; the store ones are marketed as privacy tools. Installing an extension that hides tab switches on a live exam is still exam cheating, regardless of how the repo frames it.

## Sources checked

- GitHub repo pages fetched 2026-12-10 (stars/dates as shown on each page).
- Chrome Web Store listing for "Disable Page Visibility" (20,000 users, 3.9/47, v1.2.0, updated 2025-08-11).
- GitHub repository search API for the category terms (fullscreen blocker, page visibility spoof, tab switch detection bypass, proctor bypass, etc.).
