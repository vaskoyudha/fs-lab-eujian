const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const http = require('http');

const DIR = __dirname;
const EXT = path.join(DIR, '..', 'extension');
const profile = path.join(DIR, 'coverage-profile');
const CHROMIUM = '/home/vyns/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome';
const sleep = ms => new Promise(r => setTimeout(r, ms));

const pageScript = `
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const out = {};
  let screenSpoof = false;
  try {
    Object.defineProperty(screen, 'width', { configurable: true, get: () => 1600 });
    Object.defineProperty(screen, 'height', { configurable: true, get: () => 900 });
    screenSpoof = true;
  } catch {}
  await sleep(50);

  out.marker = !!window.__fsLab;
  out.before = {
    fullscreenElement: document.fullscreenElement === document.documentElement,
    innerWidth,
    outerWidth,
    screenX,
    clientWidth: document.documentElement.clientWidth,
    rectWidth: document.documentElement.getBoundingClientRect().width,
    visualWidth: window.visualViewport ? window.visualViewport.width : null,
    displayFullscreen: matchMedia('(display-mode: fullscreen)').matches,
    displayBrowser: matchMedia('(display-mode: browser)').matches,
    pointerLocked: !!document.pointerLockElement,
    hidden: document.hidden,
    hasFocus: document.hasFocus(),
  };

  try { await document.documentElement.requestFullscreen(); } catch (e) { out.requestError = String(e); }
  await sleep(150);

  const frames = {};
  const addFrame = (name, setup) => {
    const frame = document.createElement('iframe');
    setup(frame);
    document.body.appendChild(frame);
    frames[name] = frame;
  };
  addFrame('blank', () => {});
  addFrame('srcdoc', (f) => { f.srcdoc = '<!doctype html><body>srcdoc</body>'; });
  const blobUrl = URL.createObjectURL(new Blob(['<!doctype html><body>blob</body>'], { type: 'text/html' }));
  addFrame('blob', (f) => { f.src = blobUrl; });
  addFrame('sandboxed', (f) => {
    f.sandbox = 'allow-scripts allow-same-origin';
    f.srcdoc = '<!doctype html><body>sandboxed</body>';
  });
  await sleep(400);

  const style = document.createElement('style');
  style.textContent = '#css-probe{display:none}@media (display-mode: fullscreen){#css-probe{display:block}}';
  document.head.appendChild(style);
  const cssProbe = document.createElement('div');
  cssProbe.id = 'css-probe';
  document.body.appendChild(cssProbe);

  let popup = null;
  try {
    popup = window.open('', 'fslab-probe', 'width=200,height=150');
  } catch (e) {
    out.popupError = String(e);
  }
  await sleep(400);

  out.frames = {};
  for (const [name, frame] of Object.entries(frames)) {
    try {
      out.frames[name] = {
        marker: !!frame.contentWindow.__fsLab,
        hidden: frame.contentWindow.document.hidden,
        hasFocus: frame.contentWindow.document.hasFocus(),
      };
    } catch (e) {
      out.frames[name] = { error: String(e) };
    }
  }

  out.popup = popup ? {
    marker: !!popup.__fsLab,
    crossToString: (() => {
      try { return popup.Function.prototype.toString.call(document.hasFocus); }
      catch (e) { return 'ERR ' + e; }
    })(),
  } : { blocked: true };
  try { if (popup) popup.close(); } catch {}

  out.cssDisplayMode = getComputedStyle(cssProbe).display;
  const injectedMedia = document.querySelector('style[data-fslab="fullscreen-media"]');
  out.mediaStyle = injectedMedia ? injectedMedia.textContent : null;
  out.sheetCount = document.styleSheets.length;

  try {
    const ts = frames.blank.contentWindow.Function.prototype.toString;
    out.crossToString = ts.call(document.hasFocus);
  } catch (e) { out.crossToString = 'ERR ' + e; }

  const hits = [];
  try {
    const nativeAdd = frames.blank.contentWindow.EventTarget.prototype.addEventListener;
    nativeAdd.call(document, 'visibilitychange', () => hits.push('document'), true);
    nativeAdd.call(window, 'visibilitychange', () => hits.push('window'), true);
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('visibilitychange'));
  } catch (e) { out.crossEventError = String(e); }
  await sleep(80);
  out.crossEvents = hits;

  try { await document.documentElement.requestPointerLock(); } catch (e) { out.pointerError = String(e); }
  await sleep(100);

  // rAF fallback / mouse / pointer-capture / beforeunload probes
  out.rAF = {
    toString: String(window.requestAnimationFrame),
    cancelToString: String(window.cancelAnimationFrame),
    visibleFires: await new Promise((resolve) => {
      let done = false;
      const id = window.requestAnimationFrame(() => { if (!done) { done = true; resolve(true); } });
      setTimeout(() => { if (!done) { done = true; try { window.cancelAnimationFrame(id); } catch {} resolve(false); } }, 300);
    }),
  };

  const probeHits = [];
  try {
    const nativeAdd = frames.blank.contentWindow.EventTarget.prototype.addEventListener;
    nativeAdd.call(window, 'mouseleave', () => probeHits.push('mouseleave-window'), true);
    nativeAdd.call(document, 'mouseleave', () => probeHits.push('mouseleave-document'), true);
    nativeAdd.call(window, 'mouseout', () => probeHits.push('mouseout-window'), true);
    nativeAdd.call(document, 'mouseout', () => probeHits.push('mouseout-document'), true);
    nativeAdd.call(window, 'lostpointercapture', () => probeHits.push('lostpointercapture'), true);
    nativeAdd.call(window, 'beforeunload', () => probeHits.push('beforeunload'), true);
    window.dispatchEvent(new MouseEvent('mouseleave', { bubbles: true }));
    document.dispatchEvent(new MouseEvent('mouseleave', { bubbles: true }));
    document.documentElement.dispatchEvent(new MouseEvent('mouseout', { bubbles: true }));
    document.body.dispatchEvent(new MouseEvent('mouseout', { bubbles: true }));
    window.dispatchEvent(new Event('lostpointercapture'));
    window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
  } catch (e) { out.probeError = String(e); }
  await sleep(80);
  out.probeHits = probeHits;
  out.onbeforeunloadIsNull = window.onbeforeunload === null;
  try {
    window.onbeforeunload = () => { probeHits.push('onbeforeunload-handler'); };
    out.onbeforeunloadAfterSet = window.onbeforeunload;
  } catch (e) { out.onbeforeunloadSetError = String(e); }

  out.after = {
    fullscreenElement: document.fullscreenElement === document.documentElement,
    innerWidth,
    outerWidth,
    outerHeight,
    screenX,
    screenY,
    clientWidth: document.documentElement.clientWidth,
    clientHeight: document.documentElement.clientHeight,
    bodyClientWidth: document.body.clientWidth,
    rectWidth: document.documentElement.getBoundingClientRect().width,
    rectHeight: document.documentElement.getBoundingClientRect().height,
    visualWidth: window.visualViewport ? window.visualViewport.width : null,
    displayFullscreen: matchMedia('(display-mode: fullscreen)').matches,
    displayBrowser: matchMedia('(display-mode: browser)').matches,
    cssPosition: getComputedStyle(document.documentElement, ':fullscreen').position,
    matchesFs: document.documentElement.matches(':fullscreen'),
    pointerLocked: document.pointerLockElement === document.documentElement,
    hidden: document.hidden,
    hasFocus: document.hasFocus(),
    screenSpoof,
  };

  window.__coverage = { done: true, out };
})().catch((e) => { window.__coverage = { done: true, error: String(e) }; });
`;

const html = `<!doctype html><html><head><meta charset="utf-8"></head><body>
<h1>coverage</h1>
<script>${pageScript}</script>
</body></html>`;

(async () => {
  const server = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.end(html);
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}/`;

  fs.rmSync(profile, { recursive: true, force: true });
  const ctx = await chromium.launchPersistentContext(profile, {
    headless: true,
    executablePath: CHROMIUM,
    viewport: { width: 900, height: 650 },
    args: [
      `--disable-extensions-except=${EXT}`,
      `--load-extension=${EXT}`,
      '--no-first-run',
    ],
  });

  let [sw] = ctx.serviceWorkers();
  if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 10000 });
  for (let i = 0; i < 60; i++) {
    const regs = await sw.evaluate(async () => {
      try {
        return await chrome.scripting.getRegisteredContentScripts({ ids: ['fs-lab-main'] });
      } catch {
        return [];
      }
    });
    if (regs.length) break;
    await sleep(100);
  }

  const page = await ctx.newPage();
  await page.goto(url);
  await page.waitForFunction(() => window.__coverage && window.__coverage.done, { timeout: 10000 });
  const result = await page.evaluate(() => window.__coverage);

  await ctx.close();
  server.close();
  console.log(JSON.stringify(result, null, 2));
})().catch(e => { console.error(e); process.exit(1); });
