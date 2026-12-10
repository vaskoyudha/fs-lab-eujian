const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const http = require('http');

const DIR = __dirname;
const screenfullSrc = fs.readFileSync(path.join(DIR, 'screenfull.js'), 'utf8');
const managerSrc = fs.readFileSync(path.join(DIR, '..', 'js', 'fs-manager.full.js'), 'utf8');

const stubs = `
window.__swal = [];
window.__fetches = [];
window.__t = (k, vars) => k + (vars ? ':' + JSON.stringify(vars) : '');
window.Swal = {
  fire: (opts) => {
    window.__swal.push(opts.title || '(no title)');
    return Promise.resolve({ isConfirmed: true, isDismissed: false });
  },
  close: () => window.__swal.push('Swal.close'),
};
window.fetch = (url, opts) => {
  window.__fetches.push({ url: String(url), method: opts && opts.method, body: opts && opts.body });
  return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true }) });
};
`;

const html = `<!doctype html><html><head><meta charset="utf-8"></head><body>
<script>${stubs}</script>
<script>${screenfullSrc}</script>
<script>${managerSrc}</script>
</body></html>`;

(async () => {
  const server = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.end(html);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;

  const browser = await chromium.launch({
    headless: true,
    executablePath: '/home/vyns/.local/bin/google-chrome',
  });

  async function newPage() {
    const page = await browser.newPage();
    await page.goto(`http://127.0.0.1:${port}/`);
    await page.waitForFunction(() => typeof window.FullscreenManager === 'object');
    return page;
  }

  // --- Scenario A: real screenfull, spoof document.fullscreenElement
  const pageA = await newPage();
  const a = await pageA.evaluate(async () => {
    const out = {};
    out.initial = {
      isEnabled: screenfull.isEnabled,
      isFullscreen: screenfull.isFullscreen,
      element: String(document.fullscreenElement),
      enabled: document.fullscreenEnabled,
      raw: screenfull.raw,
    };
    const desc = Object.getOwnPropertyDescriptor(Document.prototype, 'fullscreenElement');
    out.descriptor = desc ? { configurable: desc.configurable, hasGet: !!desc.get, hasSet: !!desc.set } : null;

    out.beforeSpoof = screenfull.isFullscreen;
    try {
      Object.defineProperty(document, 'fullscreenElement', {
        configurable: true,
        get: () => document.documentElement,
      });
      out.afterSpoof = screenfull.isFullscreen;
      out.elementIsHtml = document.fullscreenElement === document.documentElement;
    } catch (e) {
      out.spoofError = String(e);
    }

    FullscreenManager.init({
      durasiBlokir: 2, sesiId: 111, pesertaId: 222,
      forceStopUrl: '/exam/111/force-stop',
      trackUnfocusUrl: '/exam/111/track-unfocus',
      listSesiUrl: '/', csrfToken: 'tok',
      isUnfocusCounter: true, isCaptureScreen: false,
    });

    document.dispatchEvent(new Event('fullscreenchange'));
    out.enteredBranch = { swal: window.__swal.slice(), isInFullscreen: FullscreenManager.isInFullscreen() };

    delete document.fullscreenElement;
    document.dispatchEvent(new Event('fullscreenchange'));
    out.exitBranch = { swal: window.__swal.slice() };

    return out;
  });
  await pageA.close();

  // --- Scenario B: replace the screenfull global before the manager initializes
  const pageB = await newPage();
  const b = await pageB.evaluate(async () => {
    const out = {};
    const real = window.screenfull;
    const events = [];
    window.screenfull = {
      isEnabled: true,
      isFullscreen: false,
      request: () => { events.push('request'); return Promise.resolve(); },
      exit: () => Promise.resolve(),
      on: (type) => events.push('on:' + type),
      off: () => {},
      raw: {},
    };
    out.replaceable = window.screenfull !== real;

    FullscreenManager.init({
      durasiBlokir: 2, sesiId: 111, pesertaId: 222,
      forceStopUrl: '/exam/111/force-stop',
      trackUnfocusUrl: '/exam/111/track-unfocus',
      listSesiUrl: '/', csrfToken: 'tok',
      isUnfocusCounter: true, isCaptureScreen: false,
    });

    out.consent = await FullscreenManager.requestFullscreenConsent();
    out.afterConsent = {
      isInFullscreen: FullscreenManager.isInFullscreen(),
      swal: window.__swal.slice(),
      events: events.slice(),
      realElement: String(document.fullscreenElement),
    };

    let hidden = true;
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
    Object.defineProperty(document, 'hasFocus', { configurable: true, value: () => true });
    document.dispatchEvent(new Event('visibilitychange'));
    hidden = false;
    document.dispatchEvent(new Event('visibilitychange'));
    out.afterUnfocus = {
      swal: window.__swal.slice(),
      trackCalls: window.__fetches.filter(f => f.url.includes('track-unfocus')).length,
      forceStops: window.__fetches.filter(f => f.url.includes('force-stop')).length,
      blockKey: localStorage.getItem('exam_blokir_111_222'),
    };
    localStorage.setItem('exam_blokir_111_222', '0');
    out.afterLocalStorageTamper = localStorage.getItem('exam_blokir_111_222');

    const g = Object.getOwnPropertyDescriptor(window, 'FullscreenManager');
    out.managerDescriptor = g ? { writable: g.writable, configurable: g.configurable } : null;
    return out;
  });
  await pageB.close();

  // --- Scenario C: fake screenfull that reports isFullscreen = true
  const pageC = await newPage();
  const c = await pageC.evaluate(async () => {
    const out = {};
    window.screenfull = {
      isEnabled: true,
      isFullscreen: true,
      request: () => Promise.resolve(),
      exit: () => Promise.resolve(),
      on: () => {},
      off: () => {},
      raw: {},
    };
    FullscreenManager.init({
      durasiBlokir: 2, sesiId: 111, pesertaId: 222,
      forceStopUrl: '/exam/111/force-stop',
      trackUnfocusUrl: '/exam/111/track-unfocus',
      listSesiUrl: '/', csrfToken: 'tok',
      isUnfocusCounter: true, isCaptureScreen: false,
    });
    out.consent = await FullscreenManager.requestFullscreenConsent();
    out.isInFullscreen = FullscreenManager.isInFullscreen();
    out.browserElement = String(document.fullscreenElement);
    out.browserFullscreen = document.fullscreenElement !== null;
    out.swal = window.__swal.slice();
    return out;
  });
  await pageC.close();

  // --- Scenario D: destroy() removes the enforcement listeners
  const pageD = await newPage();
  const d = await pageD.evaluate(async () => {
    const out = {};
    window.screenfull = {
      isEnabled: true,
      isFullscreen: false,
      request: () => Promise.resolve(),
      exit: () => Promise.resolve(),
      on: () => {},
      off: () => {},
      raw: {},
    };
    FullscreenManager.init({
      durasiBlokir: 2, sesiId: 111, pesertaId: 222,
      forceStopUrl: '/exam/111/force-stop',
      trackUnfocusUrl: '/exam/111/track-unfocus',
      listSesiUrl: '/', csrfToken: 'tok',
      isUnfocusCounter: true, isCaptureScreen: false,
    });
    FullscreenManager.destroy();

    let hidden = true;
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
    Object.defineProperty(document, 'hasFocus', { configurable: true, value: () => true });
    document.dispatchEvent(new Event('visibilitychange'));
    hidden = false;
    document.dispatchEvent(new Event('visibilitychange'));
    out.swal = window.__swal.slice();
    out.trackCalls = window.__fetches.filter(f => f.url.includes('track-unfocus')).length;
    out.forceStops = window.__fetches.filter(f => f.url.includes('force-stop')).length;
    return out;
  });
  await pageD.close();

  await browser.close();
  server.close();
  console.log(JSON.stringify({ scenarioA: a, scenarioB: b, scenarioC: c, scenarioD: d }, null, 2));
})().catch(e => { console.error(e); process.exit(1); });
