/*
 * FS Lab - MAIN-world content script.
 * Lab build for testing client-side fullscreen/visibility checks.
 * Runs at document_start before page scripts.
 */
(() => {
  if (Object.prototype.hasOwnProperty.call(window, '__fsLab')) return;

  const state = { fakeEl: null, lockEl: null, installedAt: Date.now() };

  // Capture the native hidden getter before any patch so the hidden-tab
  // helpers below can still see the real state behind our fake.
  let nativeHiddenGet = null;
  try {
    const desc = Object.getOwnPropertyDescriptor(Document.prototype, 'hidden');
    if (desc && typeof desc.get === 'function') nativeHiddenGet = desc.get;
  } catch {}
  const isReallyHidden = () => {
    try {
      return nativeHiddenGet ? nativeHiddenGet.call(document) === true : false;
    } catch {
      return false;
    }
  };

  // ---------- native-looking patches ----------
  const origToString = Function.prototype.toString;

  let sharedMarked = null;
  const markedSources = [];
  try {
    if (window.top && window.top !== window) markedSources.push(window.top);
  } catch {}
  try {
    if (window.opener && window.opener !== window) markedSources.push(window.opener);
  } catch {}
  for (const source of markedSources) {
    try {
      if (source.__fsLab && source.__fsLab.marked) {
        sharedMarked = source.__fsLab.marked;
        break;
      }
    } catch {}
  }
  const marked =
    sharedMarked && typeof sharedMarked.has === 'function' && typeof sharedMarked.add === 'function'
      ? sharedMarked
      : new WeakSet();

  const mark = (fn) => {
    try { marked.add(fn); } catch {}
    return fn;
  };
  const patchedToString = mark(function toString() {
    if (marked.has(this)) {
      const name = this.name || '';
      return 'function ' + name + '() { [native code] }';
    }
    return origToString.call(this);
  });
  try {
    Object.defineProperty(Function.prototype, 'toString', {
      configurable: true,
      writable: true,
      value: patchedToString,
    });
  } catch {}

  const defineGetter = (proto, name, getter) => {
    let desc;
    try { desc = Object.getOwnPropertyDescriptor(proto, name); } catch { return; }
    if (!desc) return;
    try {
      Object.defineProperty(proto, name, {
        configurable: true,
        enumerable: desc.enumerable,
        get: mark(getter),
        set: desc.set,
      });
    } catch {}
  };

  const defineMethod = (proto, name, fn) => {
    let desc;
    try { desc = Object.getOwnPropertyDescriptor(proto, name); } catch { return; }
    if (!desc) return;
    try {
      Object.defineProperty(proto, name, {
        configurable: true,
        enumerable: desc.enumerable,
        writable: true,
        value: mark(fn),
      });
    } catch {}
  };

  // ---------- window size / position spoof while fake fullscreen ----------
  let sizeApplied = false;

  const defineWindowValue = (name, getValue) => {
    const getter = function () { return getValue(); };
    try { Object.defineProperty(getter, 'name', { configurable: true, value: name }); } catch {}
    try {
      Object.defineProperty(window, name, {
        configurable: true,
        get: mark(getter),
      });
    } catch {}
  };

  const applySize = () => {
    if (sizeApplied) return;
    sizeApplied = true;
    defineWindowValue('innerWidth', () => screen.width);
    defineWindowValue('innerHeight', () => screen.height);
    defineWindowValue('outerWidth', () => screen.width);
    defineWindowValue('outerHeight', () => screen.height);
    defineWindowValue('screenX', () => 0);
    defineWindowValue('screenY', () => 0);
    defineWindowValue('screenLeft', () => 0);
    defineWindowValue('screenTop', () => 0);
    try { window.dispatchEvent(new Event('resize')); } catch {}
  };

  // ---------- fullscreen faking ----------
  const FS_EVENTS = [
    'fullscreenchange',
    'webkitfullscreenchange',
    'mozfullscreenchange',
    'MSFullscreenChange',
  ];

  const emitFullscreen = () => {
    for (const type of FS_EVENTS) {
      try {
        document.dispatchEvent(new Event(type, { bubbles: true }));
      } catch {}
    }
  };

  const applyFullscreenMediaCss = () => {
    const chunks = [];
    const walk = (rules) => {
      for (const rule of Array.from(rules)) {
        try {
          if (rule.type === 4) {
            const condition = rule.conditionText || (rule.media && rule.media.mediaText) || '';
            if (/display-mode\s*:\s*fullscreen/i.test(condition)) {
              for (const inner of Array.from(rule.cssRules)) chunks.push(inner.cssText);
            }
          } else if (rule.type === 12 && rule.cssRules) {
            walk(rule.cssRules);
          }
        } catch {}
      }
    };
    for (const sheet of Array.from(document.styleSheets || [])) {
      try {
        if (sheet.cssRules) walk(sheet.cssRules);
      } catch {}
    }
    if (!chunks.length) return;
    try {
      const stale = document.querySelector('style[data-fslab="fullscreen-media"]');
      if (stale) stale.remove();
      const style = document.createElement('style');
      style.setAttribute('data-fslab', 'fullscreen-media');
      style.textContent = chunks.join('\n');
      (document.head || document.documentElement).appendChild(style);
    } catch {}
  };

  const fakeRequest = function requestFullscreen() {
    state.fakeEl = this || document.documentElement;
    applySize();
    applyFullscreenMediaCss();
    queueMicrotask(emitFullscreen);
    return Promise.resolve();
  };

  const mediaObserver = new MutationObserver((mutations) => {
    if (!state.fakeEl) return;
    for (const mutation of mutations) {
      if (mutation.type === 'characterData') {
        const parent = mutation.target && mutation.target.parentElement;
        if (parent && parent.tagName === 'STYLE') {
          applyFullscreenMediaCss();
          return;
        }
        continue;
      }
      for (const node of mutation.addedNodes || []) {
        if (!node || node.nodeType !== 1) continue;
        if (node.hasAttribute && node.hasAttribute('data-fslab')) continue;
        if (node.tagName === 'STYLE' || node.tagName === 'LINK') {
          applyFullscreenMediaCss();
          return;
        }
      }
    }
  });
  try {
    mediaObserver.observe(document.documentElement || document, {
      childList: true,
      subtree: true,
      characterData: true,
    });
  } catch {}

  const fakeExit = function exitFullscreen() {
    // Acknowledge the exit request but keep the fake fullscreen state.
    queueMicrotask(emitFullscreen);
    return Promise.resolve();
  };

  defineMethod(Element.prototype, 'requestFullscreen', fakeRequest);
  defineMethod(Element.prototype, 'webkitRequestFullscreen', fakeRequest);
  defineMethod(Element.prototype, 'webkitRequestFullScreen', fakeRequest);
  defineMethod(Element.prototype, 'mozRequestFullScreen', fakeRequest);
  defineMethod(Element.prototype, 'msRequestFullscreen', fakeRequest);

  defineMethod(Document.prototype, 'exitFullscreen', fakeExit);
  defineMethod(Document.prototype, 'webkitExitFullscreen', fakeExit);
  defineMethod(Document.prototype, 'webkitCancelFullScreen', fakeExit);
  defineMethod(Document.prototype, 'mozCancelFullScreen', fakeExit);
  defineMethod(Document.prototype, 'msExitFullscreen', fakeExit);

  const fakeElement = function fullscreenElement() { return state.fakeEl; };
  for (const name of [
    'fullscreenElement',
    'webkitFullscreenElement',
    'webkitCurrentFullScreenElement',
    'mozFullScreenElement',
    'msFullscreenElement',
  ]) defineGetter(Document.prototype, name, fakeElement);
  defineGetter(Document.prototype, 'fullscreen', function fullscreen() {
    return !!state.fakeEl;
  });

  const alwaysEnabled = function fullscreenEnabled() { return true; };
  for (const name of [
    'fullscreenEnabled',
    'webkitFullscreenEnabled',
    'mozFullScreenEnabled',
    'msFullscreenEnabled',
  ]) defineGetter(Document.prototype, name, alwaysEnabled);

  // ---------- visibility / focus faking ----------
  defineGetter(Document.prototype, 'hidden', function hidden() { return false; });
  defineGetter(Document.prototype, 'visibilityState', function visibilityState() {
    return 'visible';
  });
  defineGetter(Document.prototype, 'webkitHidden', function webkitHidden() { return false; });
  defineGetter(Document.prototype, 'webkitVisibilityState', function webkitVisibilityState() {
    return 'visible';
  });
  defineMethod(Document.prototype, 'hasFocus', function hasFocus() { return true; });

  const BLOCKED = new Set([
    'visibilitychange',
    'webkitvisibilitychange',
    'blur',
    'focus',
    'focusin',
    'focusout',
    'pagehide',
    'pageshow',
    'freeze',
    'resume',
  ]);

  const origAdd = EventTarget.prototype.addEventListener;
  const origRemove = EventTarget.prototype.removeEventListener;

  try {
    Object.defineProperty(EventTarget.prototype, 'addEventListener', {
      configurable: true,
      writable: true,
      value: mark(function addEventListener(type, listener, options) {
        if (BLOCKED.has(String(type).toLowerCase())) return;
        return origAdd.call(this, type, listener, options);
      }),
    });
  } catch {}

  try {
    Object.defineProperty(EventTarget.prototype, 'removeEventListener', {
      configurable: true,
      writable: true,
      value: mark(function removeEventListener(type, listener, options) {
        return origRemove.call(this, type, listener, options);
      }),
    });
  } catch {}

  const swallow = mark(function (event) {
    try { event.stopImmediatePropagation(); } catch {}
  });
  for (const type of BLOCKED) {
    try { origAdd.call(window, type, swallow, true); } catch {}
    try { origAdd.call(document, type, swallow, true); } catch {}
  }

  const killHandlerProp = (obj, name) => {
    try {
      Object.defineProperty(obj, name, {
        configurable: true,
        get() { return null; },
        set() {},
      });
    } catch {}
  };
  for (const name of ['onvisibilitychange', 'onwebkitvisibilitychange', 'onfreeze', 'onresume']) {
    killHandlerProp(document, name);
  }
  for (const name of ['onblur', 'onfocus', 'onpagehide', 'onpageshow']) {
    killHandlerProp(window, name);
  }
  killHandlerProp(window, 'onbeforeunload');

  // ---------- mouse leave / pointer capture (upstream pattern) ----------
  // Block only the window-/document-level leave signals, so element-level
  // mouseout/mouseleave handling in the UI still works.
  try {
    const onMouseLeave = mark(function (event) {
      if (event.target === document || event.target === window) {
        try { event.stopImmediatePropagation(); } catch {}
      }
    });
    origAdd.call(window, 'mouseleave', onMouseLeave, true);
    origAdd.call(document, 'mouseleave', onMouseLeave, true);
  } catch {}
  try {
    const onMouseOut = mark(function (event) {
      if (event.target === document.documentElement || event.target === document.body) {
        try { event.stopImmediatePropagation(); } catch {}
      }
    });
    origAdd.call(window, 'mouseout', onMouseOut, true);
    origAdd.call(document, 'mouseout', onMouseOut, true);
  } catch {}
  try {
    const onLostPointerCapture = mark(function (event) {
      try { event.stopImmediatePropagation(); } catch {}
    });
    origAdd.call(window, 'lostpointercapture', onLostPointerCapture, true);
  } catch {}

  // ---------- CSS :fullscreen / matches ----------
  const origGCS = window.getComputedStyle;
  const patchedGCS = mark(function getComputedStyle(element, pseudo) {
    const cs = origGCS.call(window, element, pseudo);
    if (pseudo === ':fullscreen' && state.fakeEl && element === state.fakeEl) {
      return new Proxy(cs, {
        get(target, prop) {
          switch (prop) {
            case 'position': return 'fixed';
            case 'width': return screen.width + 'px';
            case 'height': return screen.height + 'px';
            case 'top': return '0px';
            case 'left': return '0px';
            case 'display': return 'block';
            default: return target[prop];
          }
        },
      });
    }
    return cs;
  });
  try {
    Object.defineProperty(window, 'getComputedStyle', {
      configurable: true,
      writable: true,
      value: patchedGCS,
    });
  } catch {}

  const origMatches = Element.prototype.matches;
  if (typeof origMatches === 'function') {
    defineMethod(Element.prototype, 'matches', function matches(selector) {
      if (
        state.fakeEl === this &&
        (selector === ':fullscreen' || selector === ':-webkit-full-screen')
      ) {
        return true;
      }
      return origMatches.call(this, selector);
    });
  }

  // ---------- layout size reads for the fullscreen root ----------
  const patchClientSize = (name, value) => {
    let desc;
    try { desc = Object.getOwnPropertyDescriptor(Element.prototype, name); } catch { return; }
    if (!desc || typeof desc.get !== 'function') return;
    try {
      Object.defineProperty(Element.prototype, name, {
        configurable: true,
        enumerable: desc.enumerable,
        get: mark(function () {
          if (state.fakeEl && this === document.documentElement) return value();
          return desc.get.call(this);
        }),
      });
    } catch {}
  };
  patchClientSize('clientWidth', () => screen.width);
  patchClientSize('clientHeight', () => screen.height);

  const origGBCR = Element.prototype.getBoundingClientRect;
  if (typeof origGBCR === 'function') {
    defineMethod(Element.prototype, 'getBoundingClientRect', function getBoundingClientRect() {
      if (state.fakeEl && this === document.documentElement) {
        try {
          return new DOMRect(0, 0, screen.width, screen.height);
        } catch {}
      }
      return origGBCR.call(this);
    });
  }

  if (window.VisualViewport) {
    const patchVisualViewport = (name, value) => {
      let desc;
      try { desc = Object.getOwnPropertyDescriptor(VisualViewport.prototype, name); } catch { return; }
      if (!desc || typeof desc.get !== 'function') return;
      try {
        Object.defineProperty(VisualViewport.prototype, name, {
          configurable: true,
          enumerable: desc.enumerable,
          get: mark(function () {
            return state.fakeEl ? value() : desc.get.call(this);
          }),
        });
      } catch {}
    };
    patchVisualViewport('width', () => screen.width);
    patchVisualViewport('height', () => screen.height);
  }

  // ---------- display-mode media queries ----------
  const origMatchMedia = window.matchMedia;
  if (typeof origMatchMedia === 'function') {
    const patchedMatchMedia = mark(function matchMedia(query) {
      const mql = origMatchMedia.call(window, query);
      const text = String(query);
      if (state.fakeEl && /display-mode/i.test(text)) {
        const isFullscreen = /fullscreen/i.test(text);
        return new Proxy(mql, {
          get(target, prop) {
            if (prop === 'matches') return isFullscreen;
            if (prop === 'media') return text;
            if (
              prop === 'addEventListener' ||
              prop === 'addListener' ||
              prop === 'removeEventListener' ||
              prop === 'removeListener'
            ) {
              return mark(function () {});
            }
            const value = target[prop];
            return typeof value === 'function' ? value.bind(target) : value;
          },
        });
      }
      return mql;
    });
    try {
      Object.defineProperty(window, 'matchMedia', {
        configurable: true,
        writable: true,
        value: patchedMatchMedia,
      });
    } catch {}
  }

  // ---------- pointer lock faking ----------
  const fakeLockRequest = function requestPointerLock() {
    state.lockEl = this || document.documentElement;
    queueMicrotask(() => {
      try { document.dispatchEvent(new Event('pointerlockchange')); } catch {}
    });
    return Promise.resolve();
  };
  defineMethod(Element.prototype, 'requestPointerLock', fakeLockRequest);
  defineMethod(Element.prototype, 'webkitRequestPointerLock', fakeLockRequest);

  defineMethod(Document.prototype, 'exitPointerLock', function exitPointerLock() {
    state.lockEl = null;
    queueMicrotask(() => {
      try { document.dispatchEvent(new Event('pointerlockchange')); } catch {}
    });
    return Promise.resolve();
  });

  const fakeLockElement = function pointerLockElement() { return state.lockEl; };
  for (const name of [
    'pointerLockElement',
    'webkitPointerLockElement',
    'mozPointerLockElement',
  ]) defineGetter(Document.prototype, name, fakeLockElement);

  // ---------- hidden-tab redirect guard (Navigation API + beforeunload) ----------
  const redirectBlocker = mark(function (event) {
    if (!isReallyHidden()) return;
    try { event.preventDefault(); } catch {}
    try { event.returnValue = 'no'; } catch {}
    try { event.stopImmediatePropagation(); } catch {}
  });
  try {
    if (window.top === window && typeof navigation !== 'undefined' && navigation && typeof navigation.addEventListener === 'function') {
      navigation.addEventListener('navigate', (event) => {
        if (event && event.navigationType === 'reload' && isReallyHidden()) {
          try { event.preventDefault(); } catch {}
        }
      });
    }
  } catch {}
  try { origAdd.call(window, 'beforeunload', redirectBlocker, true); } catch {}

  // ---------- requestAnimationFrame fallback when really hidden ----------
  const origRAF = window.requestAnimationFrame;
  const origCAF = window.cancelAnimationFrame;
  if (typeof origRAF === 'function' && typeof origCAF === 'function') {
    let rafNextId = 0;
    let rafLastTime = 0;
    const rafTimers = new Map();
    const patchedRAF = mark(function requestAnimationFrame(callback) {
      if (isReallyHidden()) {
        const id = ++rafNextId;
        const now = Date.now();
        const delay = Math.max(0, 16 - (now - rafLastTime));
        rafLastTime = now + delay;
        const timer = setTimeout(() => {
          rafTimers.delete(id);
          try { callback(performance.now()); } catch {}
        }, delay);
        rafTimers.set(id, timer);
        return id;
      }
      return origRAF.call(window, callback);
    });
    const patchedCAF = mark(function cancelAnimationFrame(id) {
      const timer = rafTimers.get(id);
      if (timer !== undefined) {
        clearTimeout(timer);
        rafTimers.delete(id);
        return;
      }
      return origCAF.call(window, id);
    });
    try {
      Object.defineProperty(window, 'requestAnimationFrame', {
        configurable: true,
        writable: true,
        value: patchedRAF,
      });
    } catch {}
    try {
      Object.defineProperty(window, 'cancelAnimationFrame', {
        configurable: true,
        writable: true,
        value: patchedCAF,
      });
    } catch {}
  }

  // ---------- anti-throttle: near-silent audio ----------
  try {
    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (AudioCtor) {
      const ctx = new AudioCtor();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = 20;
      gain.gain.value = 0.0001;
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      const resume = () => {
        if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      };
      origAdd.call(window, 'pointerdown', resume, true);
      origAdd.call(window, 'keydown', resume, true);
    }
  } catch {}

  // ---------- test marker ----------
  try {
    Object.defineProperty(window, '__fsLab', {
      value: { version: '0.4.0', state, marked },
      configurable: false,
      enumerable: false,
      writable: false,
    });
  } catch {}
})();
