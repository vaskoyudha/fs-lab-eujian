# E-Ujian fullscreen / anti-cheat audit — public client code

Date: 2026-12-10
Target: https://app.e-ujian.com (PT Doovera Teknologi Indonesia)
Scope: passive analysis of publicly served exam-player JavaScript. No login, no registration, no writes, no intrusive probing.

## Evidence

| File | Bytes | SHA-256 |
|---|---|---|
| exam-1zJU3n5I.js (exam player) | 121,568 | b92a7223ef4a0d33e76dfaa2eaef137c85a54fdf6739cad4c5d1beaf271ff6fe |
| exam-session-DofRdhZS.js (admin session editor) | 11,841 | 1282a91e5a38dd79dbb5314e9ba9675b8d61b92bbe385e838a532248a422fb00 |
| manifest.json (public Vite manifest) | 2,909 | 19725559ceb50be3bd558fd832297859cde69b4bea9c2d7881e6d855eae0a2c8 |
| fs-manager.pretty.js (extracted) | 12,582 | 0466fe4237990e5d85158afabad1446050d4d841142c879f140d54d505eb50c1 |

Asset host: https://d2dro6vj45qr65.cloudfront.net/assets/build/
Key URLs:
- https://d2dro6vj45qr65.cloudfront.net/assets/build/manifest.json
- https://d2dro6vj45qr65.cloudfront.net/assets/build/assets/exam-1zJU3n5I.js
- https://d2dro6vj45qr65.cloudfront.net/assets/build/assets/exam-session-DofRdhZS.js

The manifest maps `resources/js/exam.js` to the player bundle, which is not auth-gated on the CDN.

## Stack facts

- Laravel backend (`e-ujian-v4-session`, `XSRF-TOKEN`, CSRF meta tag, `/exam/{id}/...` routes).
- Cloudflare in front of app, static assets on CloudFront.
- Vite build with a public manifest.
- Fullscreen is implemented with `screenfull` (Sindre Sorhus cross-browser Fullscreen API wrapper), inlined into the player bundle.
- Player is Vue; `window.FullscreenManager` is a global IIFE (`window.FullscreenManager = (function(){ ... })()`).

## Feature gate

The fullscreen system is only active when the institution sets **Durasi Blokir Layar > 0** on the exam session (`sesi.durasi_blokir_layar`). If it is 0, no fullscreen request and no block happen; only SEB / E-Ujian Browser can then enforce kiosk mode.

Call site (`initSecurityFeatures`):

```js
e = (parseInt(this.sesi.durasi_blokir_layar) || 0) > 0,
i = this.unfocusCounterEnabled || this.captureScreenEnabled;
...
if ((e || i) && this.setupFullscreenManager(),
    e && typeof FullscreenManager < "u")
  try { await FullscreenManager.requestFullscreenConsent() } catch {}
```

`setupFullscreenManager()` passes:

```js
FullscreenManager.init({
  durasiBlokir: t,                       // sesi.durasi_blokir_layar
  sesiId: this.sesiId,
  pesertaId: this.pesertaId,
  forceStopUrl: `/exam/${this.sesiId}/force-stop`,
  trackUnfocusUrl: `/exam/${this.sesiId}/track-unfocus`,
  listSesiUrl: window.examConfig.routes.examIndex,
  csrfToken: document.querySelector('meta[name="csrf-token"]')?.content,
  isUnfocusCounter: this.unfocusCounterEnabled,
  isCaptureScreen: this.captureScreenEnabled,
});
```

The return value of `requestFullscreenConsent()` is awaited but never checked, so a failed/denied fullscreen request does not block the exam.

## Methods used

### 1. Fullscreen request with consent modal

```js
function r() {
  return new Promise((h, S) => {
    if (!t.durasiBlokir || t.durasiBlokir <= 0) { h(false); return; }
    if (!screenfull || !screenfull.isEnabled) { E(), h(false); return; }
    Swal.fire({
      title: __t("exam.fs_title"),
      html: `... ${__t("exam.fs_warning", { seconds: t.durasiBlokir })} ...`,
      icon: "info",
      showCancelButton: false,
      confirmButtonText: __t("exam.fs_start"),
      allowOutsideClick: false,
      allowEscapeKey: false,
    }).then((I) => {
      I.isConfirmed
        ? screenfull.request()
            .then(() => { e.isFullscreen = true; E(); h(true); })
            .catch((T) => { E(); h(false); })
        : (E(), h(false));
    });
  });
}
```

The Swal confirm click is the user gesture that satisfies the browser's fullscreen requirement. If `screenfull.request()` throws or fullscreen is unavailable, it falls through to `E()` (restore a stored block) and resolves `false`.

### 2. Exit / unfocus detection

```js
function o() {
  document.addEventListener("visibilitychange", u);
  window.addEventListener("blur", d);
  window.addEventListener("focus", f);
}
function l() {
  screenfull && screenfull.isEnabled && screenfull.on("change", v);
}
function u() { e.initialized && (document.hidden ? c("tab_hidden") : document.hasFocus() && _()); }
function d() { e.initialized && (document.hidden || c("window_blur")); }
function f() { e.initialized && (document.hidden || _()); }
```

Triggers recorded: `tab_hidden`, `window_blur`, `fullscreen_exit`.

On the first unfocus it dispatches a DOM event and, if enabled, posts to the server:

```js
function C(h) {
  window.dispatchEvent(new CustomEvent("exam-unfocus", { detail: { triggerType: h } }));
  t.isUnfocusCounter && t.trackUnfocusUrl &&
    fetch(t.trackUnfocusUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-CSRF-TOKEN": t.csrfToken },
      body: JSON.stringify({ trigger_type: h }),
    }).catch(() => {});
}
```

Repeated focus/blur is suppressed by `wasUnfocused`, so one leave = one event until return.

### 3. Blocking overlay on return ("blokir layar")

When the participant comes back: `_()` clears pending captures and, if `durasiBlokir > 0`, calls `R(t.durasiBlokir)` — a SweetAlert countdown with no confirm button, no outside click, no Escape. It persists the remaining seconds in localStorage under `exam_blokir_<sesiId>_<pesertaId>` every tick, so a reload restores the remaining block via `E()`. This is the documented "Durasi Blokir Layar": participant cannot answer or navigate while it runs. The exam timer keeps running.

```js
function R(h) {
  if (h <= 0) return;
  let S = h;
  A(); e.blockingActive = true; e.blockingRemaining = S; y(S);
  Swal.fire({
    title: __t("exam.fs_blocked_title"),
    html: de(S),
    icon: "warning",
    showConfirmButton: false,
    allowOutsideClick: false,
    allowEscapeKey: false,
    ...
  });
}
```

When the block expires it dispatches `exam-focus-restored`.

### 4. Leaving fullscreen: 10-second countdown, then force-stop

`v()` (screenfull `change` handler) detects an exit from fullscreen. It shows a 10-second countdown (`i = 10`), and if it hits zero it calls `z()`, which posts to `/exam/{sesiId}/force-stop` and redirects to the exam list. The attempt to return is the only button.

```js
function N() {
  let h = i;                       // i = 10
  L(); e.fullscreenExitActive = true;
  ...
  e.fullscreenCountdownTimer = setInterval(() => {
    h--;
    ...
    h <= 0 && (L(), Swal.close(), z());
  }, 1e3);
}

function z() {
  t.forceStopUrl &&
    Swal.fire({ title: __t("exam.fs_stopped_title"), icon: "error", ... })
      .then(() => {
        fetch(t.forceStopUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-CSRF-TOKEN": t.csrfToken },
          body: JSON.stringify({}),
        }).finally(() => {
          t.listSesiUrl && (window.location.href = t.listSesiUrl);
        });
      });
}
```

If a blocking countdown was already running when fullscreen is exited, its remaining time is preserved and re-shown after returning.

### 5. iOS exemption

```js
function a() {
  const h = navigator.userAgent || "";
  return /iPad|iPhone|iPod/.test(h)
    ? true
    : /Macintosh/.test(h) && navigator.maxTouchPoints > 1;
}
...
t.durasiBlokir > 0 && a() && (t.durasiBlokir = 0);
```

On iPhone/iPad (and Macs with touch points, i.e. iPadOS desktop UA) the block duration is forced to 0, so no fullscreen request and no block happen; the unfocus counter/capture can still be initialized if separately enabled.

### 6. File-picker exemption

Opening the answer file picker would otherwise look like leaving the page, so the player suppresses the event and re-requests fullscreen when the picker closes:

```js
if (window.FullscreenManager) {
  window.FullscreenManager.notifyFilePickerOpen();
  const f = () => {
    setTimeout(() => window.FullscreenManager.notifyFilePickerClose(), 300);
    window.removeEventListener("focus", f);
  };
  window.addEventListener("focus", f);
}
```

`notifyFilePickerClose()` calls `screenfull.request()` again if not in fullscreen.

### 7. Screen capture burst (adjacent feature)

When `captureScreenEnabled` is on, `initScreenCaptureManager()` calls `ScreenCaptureManager.init({ ..., uploadUrl: "/exam/{sesiId}/screen-capture", maxCaptures: 15 })` and `requestPermission()` (getDisplayMedia screen share). On unfocus it captures at 800 ms and 4500 ms after the event (`n = [800, 4500]`) and uploads each shot:

```js
ScreenCaptureManager.markUnfocus(e.unfocusedTimestamp);
[800, 4500].forEach((S) => {
  const I = setTimeout(() => { ... ScreenCaptureManager.captureAndUpload(h).catch(() => {}) }, S);
  e.captureBurstTimers.push(I);
});
```

Mobile/tablet is excluded (`isScreenCaptureUnsupported()` matches Android|iPhone|iPad|Mobile|Tablet). If permission is denied or the stream ends, the player sets `showScreenCaptureBlockingModal = true` (a retry modal).

### 8. Mobile soft-keyboard suppression (adjacent)

`window.EujianKeyboard` (when set by the server-rendered page) adds `inputmode="none"` to text inputs on `touchstart`/`focusin`, suppressing the OS virtual keyboard for touch devices.

## Behavior summary

1. Institution sets Durasi Blokir Layar > 0. Exam start shows a consent modal; confirm = `screenfull.request()`.
2. Fullscreen change, tab hide, window blur are all monitored. Leaving the page is counted once per departure (`track-unfocus`) and triggers the screen-capture burst if enabled.
3. Returning from a tab/app switch triggers a blocking overlay for the configured duration; the exam timer keeps running; remaining block survives a reload via localStorage.
4. Exiting fullscreen triggers a 10-second countdown; failure to return posts `/exam/{sesiId}/force-stop` and sends the participant back to the exam list.
5. iPhone/iPad are exempt from the block; the feature does nothing when Durasi Blokir Layar = 0.

## Audit notes (effectiveness)

- Enforcement is client-side only. Fullscreen state is never sent to the server; `force-stop` and `track-unfocus` are called by page JS. Anyone with devtools can `FullscreenManager.destroy()`, replace `screenfull.request`, cancel the Swal, delete the localStorage key, or stop the listeners, and the server has no independent way to know.
- The start consent is optional in practice: the return value of `requestFullscreenConsent()` is ignored, and a denied/failed request proceeds to the exam (subject only to any previously stored block).
- The blocking overlay is a SweetAlert dialog in the same page; `Swal.close()` or removing the node ends it. The 10-second exit countdown is likewise just a timer; re-entering fullscreen programmatically cancels it.
- Durasi Blokir Layar = 0 disables the whole mechanism, and automatic iOS/Mac-touch exemption removes it entirely on those devices.
- Screen capture depends on the participant granting a getDisplayMedia prompt and can be ended at any time from the browser's sharing bar; capture is 2 frames per unfocus, max 15.
- These are expected limits of browser-based proctoring; the docs themselves say the block "menggunakan metode sederhana" and recommend Safe Exam Browser / E-Ujian Browser for strict exams.

## Verification (local harness, 2026-12-10)

Test method: the extracted `FullscreenManager` was loaded unmodified in headless Chrome 152 (Playwright) on a local HTTP origin, together with screenfull 5.2.0 (the library version embedded in the production bundle uses the same API). `Swal`, `fetch`, and `__t` were stubbed to record calls. No e-ujian account, no live exam, and no production endpoint was used.

Result file: `poc/verify-results.json` (SHA-256 `e70a8c7817ff97d296c2e600a6c4966bdb0efc6f40cf432d451ae8c68cdfaee5`), harness `poc/verify.js` (`a55396aeba0c1da811a863b3144ff1584b00f127f88d2ca75f232b43121955ee`), library `poc/screenfull.js` (`1faf23ac2b6759ddbb54c96e4e298421afb7eb52a4cda1a0af819054ab6bdcba`).

Scenario A — spoof `document.fullscreenElement` with an own getter on the real screenfull object:
- `Document.prototype.fullscreenElement` descriptor: `configurable: true`, getter and setter present.
- Before spoof: `screenfull.isFullscreen === false`, element `null`.
- After `Object.defineProperty(document, 'fullscreenElement', {get: () => document.documentElement})`: `screenfull.isFullscreen === true`, element `=== document.documentElement`, while the browser is not in fullscreen.
- With the spoof active, a `fullscreenchange` event is accepted as the "entered" branch (no modal). Removing the spoof and dispatching `fullscreenchange` triggers `exam.fs_exit_title` (the 10-second countdown).

Scenario B — replace `window.screenfull` with a fake before the manager initializes:
- `window.screenfull` is replaceable (`true`).
- `FullscreenManager.requestFullscreenConsent()` resolved `true`; only `exam.fs_title` was shown; `document.fullscreenElement === null`; request happened on the fake.
- No real `fullscreenchange` listener existed (the manager's `screenfull.on('change')` went to the fake no-op), so no exit countdown and no `force-stop`.
- Simulated tab hide/return still produced `exam.fs_blocked_title`, 1 `track-unfocus` POST, block key `exam_blokir_111_222 = "2"`, and 0 force-stops.
- The stored block was then set to `"0"` from the page, demonstrating client control of the remaining-block value.

Scenario C — fake `screenfull` reporting `isFullscreen: true`:
- `requestFullscreenConsent()` resolved `true`, `FullscreenManager.isInFullscreen() === true`, `document.fullscreenElement === null`, and only `exam.fs_title` was shown. The manager reports fullscreen while the browser is not in fullscreen.

Scenario D — call the public `FullscreenManager.destroy()`:
- After `destroy()`, a simulated tab hide/return produced no block, no `track-unfocus`, and no `force-stop` (all arrays empty / zero). `destroy()` removes the visibility listener; the blur/focus handlers become inert because `initialized` is false.

Interpretation:
- The fullscreen state check is only as trustworthy as the page's own JavaScript. Both the state source (`screenfull.isFullscreen` / `document.fullscreenElement`) and the library object (`window.screenfull`) can be shadowed or replaced, and the public `FullscreenManager` global is writable/configurable.
- The 10-second exit countdown and `force-stop` require a real `fullscreenchange` event. If the manager is given a fake fullscreen implementation (or the student never enters real fullscreen and the request fails), that event never fires, so the force-stop path is not reached.
- The tab-hide blocking and `track-unfocus` are independent of fullscreen and still fire; `destroy()` disables them too.
- The remaining-block value in localStorage is readable and writable by the participant.
- Correction to the earlier chat wording: the start modal has no Cancel button (`showCancelButton: false`), so "refuse" in the UI is not an option. The practical skip paths are a failed/denied fullscreen request (the return value is ignored), the iOS/Mac-touch exemption, or dismissing the modal through browser tooling.

## Not tested

- Authenticated exam UI (login required), server-side checks, translations/strings behind `__t("exam.fs_*")`, and whether a server-side "fullscreen state" signal exists beyond the unfocus/force-stop endpoints.
- SEB and the Android E-Ujian Browser, which sit outside this web code and may add OS-level kiosk enforcement.
- No intrusive testing was performed (no login attempts, no injection, no brute force, no writes).
