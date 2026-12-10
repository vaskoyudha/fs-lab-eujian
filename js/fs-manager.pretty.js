window.FullscreenManager = (function () {
  let t = {
      durasiBlokir: 0,
      sesiId: null,
      pesertaId: null,
      forceStopUrl: null,
      trackUnfocusUrl: null,
      listSesiUrl: null,
      csrfToken: null,
      isUnfocusCounter: !1,
      isCaptureScreen: !1,
    },
    e = {
      initialized: !1,
      isFullscreen: !1,
      fullscreenCountdownTimer: null,
      fullscreenCountdownSwal: null,
      blockingCountdownTimer: null,
      blockingCountdownSwal: null,
      blockingActive: !1,
      blockingRemaining: 0,
      blockingSeq: 0,
      fullscreenExitActive: !1,
      fullscreenExitSeq: 0,
      wasUnfocused: !1,
      unfocusedTimestamp: null,
      isFilePickerOpen: !1,
      isEujianFileChooserOpen: !1,
      pendingBlockingAfterFullscreen: !1,
      pendingBlockingSeconds: 0,
      captureBurstTimers: [],
    };
  window.addEventListener("eujian-file-chooser", function (h) {
    e.isEujianFileChooserOpen = h.detail && h.detail.isOpen;
  });
  const i = 10,
    n = [800, 4500];
  function a() {
    const h = navigator.userAgent || "";
    return /iPad|iPhone|iPod/.test(h)
      ? !0
      : /Macintosh/.test(h) && navigator.maxTouchPoints > 1;
  }
  function s(h) {
    if (e.initialized) return;
    (t.durasiBlokir = h.durasiBlokir || 0),
      (t.sesiId = h.sesiId),
      (t.pesertaId = h.pesertaId),
      (t.forceStopUrl = h.forceStopUrl),
      (t.trackUnfocusUrl = h.trackUnfocusUrl),
      (t.listSesiUrl = h.listSesiUrl),
      (t.csrfToken =
        h.csrfToken ||
        document.querySelector('meta[name="csrf-token"]')?.content),
      (t.isUnfocusCounter = h.isUnfocusCounter || !1),
      (t.isCaptureScreen = h.isCaptureScreen || !1),
      t.durasiBlokir > 0 && a() && (t.durasiBlokir = 0),
      t.durasiBlokir <= 0 && k();
    const S = t.durasiBlokir > 0,
      I = t.isUnfocusCounter || t.isCaptureScreen;
    (!S && !I) || ((e.initialized = !0), (S || I) && o(), S && l());
  }
  function r() {
    return new Promise((h, S) => {
      if (!t.durasiBlokir || t.durasiBlokir <= 0) {
        h(!1);
        return;
      }
      if (!screenfull || !screenfull.isEnabled) {
        E(), h(!1);
        return;
      }
      Swal.fire({
        title: __t("exam.fs_title"),
        html: `
                    <div class="text-left text-gray-700">
                        <p class="mb-3">${__t("exam.fs_intro")}</p>
                        <div class="ui-alert ui-alert-warning block p-3 mb-3">
                            <p class="text-sm">
                                ${__t("exam.fs_warning", { seconds: t.durasiBlokir })}
                            </p>
                        </div>
                        <p class="text-sm text-gray-500">${__t("exam.fs_hint")}</p>
                    </div>
                `,
        icon: "info",
        showCancelButton: !1,
        confirmButtonText: __t("exam.fs_start"),
        allowOutsideClick: !1,
        allowEscapeKey: !1,
      }).then((I) => {
        I.isConfirmed
          ? screenfull
              .request()
              .then(() => {
                (e.isFullscreen = !0), E(), h(!0);
              })
              .catch((T) => {
                E(), h(!1);
              })
          : (E(), h(!1));
      });
    });
  }
  function o() {
    document.addEventListener("visibilitychange", u),
      window.addEventListener("blur", d),
      window.addEventListener("focus", f);
  }
  function l() {
    screenfull && screenfull.isEnabled && screenfull.on("change", v);
  }
  function u() {
    e.initialized &&
      (document.hidden ? c("tab_hidden") : document.hasFocus() && _());
  }
  function d() {
    e.initialized && (document.hidden || c("window_blur"));
  }
  function f() {
    e.initialized && (document.hidden || _());
  }
  function c(h) {
    e.isEujianFileChooserOpen ||
      e.isFilePickerOpen ||
      e.wasUnfocused ||
      ((e.wasUnfocused = !0), (e.unfocusedTimestamp = Date.now()), C(h), w(h));
  }
  function w(h) {
    t.isCaptureScreen &&
      (typeof ScreenCaptureManager > "u" ||
        e.captureBurstTimers.length > 0 ||
        (ScreenCaptureManager.markUnfocus(e.unfocusedTimestamp),
        n.forEach(function (S) {
          const I = setTimeout(function () {
            (e.captureBurstTimers = e.captureBurstTimers.filter(function (T) {
              return T !== I;
            })),
              ScreenCaptureManager.captureAndUpload(h).catch(function () {});
          }, S);
          e.captureBurstTimers.push(I);
        })));
  }
  function m() {
    e.captureBurstTimers.forEach(clearTimeout), (e.captureBurstTimers = []);
  }
  function _() {
    if (
      !(e.isEujianFileChooserOpen || e.isFilePickerOpen) &&
      e.wasUnfocused &&
      ((e.wasUnfocused = !1), m(), !(t.durasiBlokir <= 0))
    ) {
      if (e.fullscreenExitActive) {
        p(t.durasiBlokir);
        return;
      }
      e.pendingBlockingAfterFullscreen || R(t.durasiBlokir);
    }
  }
  function v() {
    if (e.initialized) {
      if (screenfull.isFullscreen)
        (e.isFullscreen = !0),
          L(),
          m(),
          e.pendingBlockingAfterFullscreen && setTimeout(j, 250);
      else if (e.isFullscreen) {
        if (
          ((e.isFullscreen = !1),
          e.isFilePickerOpen || e.isEujianFileChooserOpen)
        )
          return;
        if (e.blockingActive) {
          const h = e.blockingRemaining;
          A(), p(h);
        }
        C("fullscreen_exit"), N();
      }
    }
  }
  function j() {
    if (!e.pendingBlockingAfterFullscreen || e.fullscreenExitActive) return;
    const h = e.pendingBlockingSeconds || t.durasiBlokir;
    (e.pendingBlockingAfterFullscreen = !1),
      (e.pendingBlockingSeconds = 0),
      h > 0 && R(h);
  }
  function p(h) {
    (e.pendingBlockingAfterFullscreen = !0),
      (e.pendingBlockingSeconds = Math.max(e.pendingBlockingSeconds, h)),
      y(e.pendingBlockingSeconds);
  }
  function g() {
    return `exam_blokir_${t.sesiId}_${t.pesertaId}`;
  }
  function y(h) {
    try {
      localStorage.setItem(g(), String(h));
    } catch {}
  }
  function k() {
    try {
      localStorage.removeItem(g());
    } catch {}
  }
  function E() {
    let h = 0;
    try {
      h = parseInt(localStorage.getItem(g()), 10) || 0;
    } catch {
      return;
    }
    const S = Math.min(h, t.durasiBlokir);
    S > 0 ? R(S) : k();
  }
  function P() {
    e.isFilePickerOpen = !0;
  }
  function M() {
    (e.isFilePickerOpen = !1),
      t.durasiBlokir > 0 &&
        screenfull &&
        screenfull.isEnabled &&
        !screenfull.isFullscreen &&
        screenfull
          .request()
          .then(() => {
            e.isFullscreen = !0;
          })
          .catch((h) => {
            N();
          });
  }
  function C(h) {
    window.dispatchEvent(
      new CustomEvent("exam-unfocus", { detail: { triggerType: h } }),
    ),
      t.isUnfocusCounter &&
        t.trackUnfocusUrl &&
        fetch(t.trackUnfocusUrl, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-CSRF-TOKEN": t.csrfToken,
          },
          body: JSON.stringify({ trigger_type: h }),
        }).catch((S) => {});
  }
  function N() {
    let h = i;
    L(), (e.fullscreenExitActive = !0);
    const S = ++e.fullscreenExitSeq;
    e.fullscreenCountdownSwal = Swal.fire({
      title: __t("exam.fs_exit_title"),
      html: ce(h),
      icon: "warning",
      showCancelButton: !1,
      showConfirmButton: !0,
      confirmButtonText: __t("exam.fs_exit_confirm"),
      allowOutsideClick: !1,
      allowEscapeKey: !1,
      didOpen: () => {
        if (S !== e.fullscreenExitSeq || !e.fullscreenExitActive) return;
        const I = document.getElementById("fullscreen-countdown"),
          T = document.getElementById("fullscreen-pulse");
        e.fullscreenCountdownTimer = setInterval(() => {
          h--,
            I && (I.textContent = h),
            T &&
              h <= 5 &&
              (T.style.animationDuration = `${Math.max(0.3, h * 0.1)}s`),
            h <= 0 && (L(), Swal.close(), z());
        }, 1e3);
      },
      willClose: () => {
        L();
      },
    }).then((I) => {
      I.isConfirmed &&
        screenfull &&
        screenfull.isEnabled &&
        screenfull.request().catch((T) => {});
    });
  }
  function ce(h) {
    return `
            <div class="text-center">
                <div id="fullscreen-pulse" class="inline-flex items-center justify-center w-20 h-20 rounded-full bg-red-100 mb-4" style="animation: pulse 0.8s ease-in-out infinite;">
                    <span id="fullscreen-countdown" class="text-3xl font-bold text-red-600">${h}</span>
                </div>
                <p class="text-gray-700 mb-2">${__t("exam.fs_exit_line1")}</p>
                <p class="text-sm text-red-600 font-medium">${__t("exam.fs_exit_line2", { seconds: h })}</p>
            </div>
            <style>
                @keyframes pulse {
                    0%, 100% { transform: scale(1); opacity: 1; }
                    50% { transform: scale(1.1); opacity: 0.8; }
                }
            </style>
        `;
  }
  function L() {
    e.fullscreenCountdownTimer &&
      (clearInterval(e.fullscreenCountdownTimer),
      (e.fullscreenCountdownTimer = null)),
      (e.fullscreenExitActive = !1);
  }
  function R(h) {
    if (h <= 0) return;
    let S = h;
    A(), (e.blockingActive = !0), (e.blockingRemaining = S), y(S);
    const I = ++e.blockingSeq;
    e.blockingCountdownSwal = Swal.fire({
      title: __t("exam.fs_blocked_title"),
      html: de(S),
      icon: "warning",
      showConfirmButton: !1,
      allowOutsideClick: !1,
      allowEscapeKey: !1,
      didOpen: () => {
        if (I !== e.blockingSeq || !e.blockingActive) return;
        const T = document.getElementById("blocking-countdown"),
          X = document.getElementById("blocking-progress"),
          we = h;
        e.blockingCountdownTimer = setInterval(() => {
          if (
            (S--, (e.blockingRemaining = S), y(S), T && (T.textContent = S), X)
          ) {
            const _e = (S / we) * 100;
            X.style.width = _e + "%";
          }
          S <= 0 &&
            (A(),
            k(),
            T && T.isConnected && Swal.close(),
            window.dispatchEvent(new CustomEvent("exam-focus-restored")));
        }, 1e3);
      },
      willClose: () => {
        I === e.blockingSeq && A();
      },
    });
  }
  function de(h) {
    return `
            <div class="text-center">
                <p class="text-gray-700 mb-4">${__t("exam.fs_blocked_line1")}</p>
                <div class="inline-flex items-center justify-center w-20 h-20 rounded-full bg-orange-100 mb-4">
                    <span id="blocking-countdown" class="text-3xl font-bold text-orange-600">${h}</span>
                </div>
                <div class="ui-progress h-2 mb-4">
                    <div id="blocking-progress" class="ui-progress-bar ui-progress-warning" style="width: 100%"></div>
                </div>
                <p class="text-sm text-gray-500">${__t("exam.fs_blocked_line2")}</p>
            </div>
        `;
  }
  function A() {
    e.blockingCountdownTimer &&
      (clearInterval(e.blockingCountdownTimer),
      (e.blockingCountdownTimer = null)),
      (e.blockingActive = !1);
  }
  function z() {
    t.forceStopUrl &&
      Swal.fire({
        title: __t("exam.fs_stopped_title"),
        text: __t("exam.fs_stopped_text"),
        icon: "error",
        confirmButtonText: __t("exam.back_to_list"),
        allowOutsideClick: !1,
        allowEscapeKey: !1,
      }).then(() => {
        fetch(t.forceStopUrl, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-CSRF-TOKEN": t.csrfToken,
          },
          body: JSON.stringify({}),
        }).finally(() => {
          t.listSesiUrl && (window.location.href = t.listSesiUrl);
        });
      });
  }
  function he() {
    z();
  }
  function fe() {
    return t.durasiBlokir > 0;
  }
  function me() {
    return screenfull && screenfull.isFullscreen;
  }
  function pe() {
    document.removeEventListener("visibilitychange", u),
      screenfull && screenfull.isEnabled && screenfull.off("change", v),
      L(),
      A(),
      m(),
      (e.initialized = !1);
  }
  return {
    init: s,
    requestFullscreenConsent: r,
    triggerForceStop: he,
    isFullscreenRequired: fe,
    isInFullscreen: me,
    notifyFilePickerOpen: P,
    notifyFilePickerClose: M,
    destroy: pe,
  };
})();
