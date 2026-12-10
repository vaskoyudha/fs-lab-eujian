const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const http = require('http');

const DIR = __dirname;
const EXT = path.join(DIR, '..', 'extension');
const screenfullSrc = fs.readFileSync(path.join(DIR, 'screenfull.js'), 'utf8');
const managerSrc = fs.readFileSync(path.join(DIR, '..', 'js', 'fs-manager.full.js'), 'utf8');
const injectPath = path.join(EXT, 'inject.js');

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

const initOpts = `
FullscreenManager.init({
  durasiBlokir: 2, sesiId: 111, pesertaId: 222,
  forceStopUrl: '/exam/111/force-stop',
  trackUnfocusUrl: '/exam/111/track-unfocus',
  listSesiUrl: '/', csrfToken: 'tok',
  isUnfocusCounter: true, isCaptureScreen: false,
});
`;

(async () => {
  const server = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.end(html);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const url = `http://127.0.0.1:${port}/`;

  // --- CONTROL: no extension ---
  const controlBrowser = await chromium.launch({
    headless: true,
    executablePath: '/home/vyns/.local/bin/google-chrome',
  });
  const controlPage = await controlBrowser.newPage({ viewport: { width: 1000, height: 700 } });
  await controlPage.goto(url);
  await controlPage.waitForFunction(() => typeof window.FullscreenManager === 'object');
  const control = await controlPage.evaluate(async (opts) => {
    eval(opts);
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
    await new Promise(r => setTimeout(r, 100));
    delete document.hidden;
    delete document.visibilityState;
    window.dispatchEvent(new Event('focus'));
    await new Promise(r => setTimeout(r, 200));
    return {
      swal: window.__swal.slice(),
      trackCalls: window.__fetches.filter(f => f.url.includes('track-unfocus')).length,
      forceStops: window.__fetches.filter(f => f.url.includes('force-stop')).length,
      blockKey: localStorage.getItem('exam_blokir_111_222'),
    };
  }, initOpts);
  await controlBrowser.close();

  // --- A: injection path (same code, document_start, MAIN world) ---
  const browser = await chromium.launch({
    headless: true,
    executablePath: '/home/vyns/.local/bin/google-chrome',
  });
  const page = await browser.newPage({ viewport: { width: 1000, height: 700 } });
  await page.addInitScript({ path: injectPath });
  await page.goto(url);
  await page.waitForFunction(() => typeof window.FullscreenManager === 'object');

  const a = await page.evaluate(async (opts) => {
    const out = {};
    out.initial = {
      marker: !!window.__fsLab,
      hidden: document.hidden,
      visibilityState: document.visibilityState,
      hasFocus: document.hasFocus(),
      fsEnabled: document.fullscreenEnabled,
      nativeHasFocus: document.hasFocus.toString().includes('[native code]'),
      nativeAddEvent: EventTarget.prototype.addEventListener.toString().includes('[native code]'),
    };

    let screenSpoof = false;
    try {
      Object.defineProperty(screen, 'width', { configurable: true, get: () => 1600 });
      Object.defineProperty(screen, 'height', { configurable: true, get: () => 900 });
      screenSpoof = true;
    } catch {}

    eval(opts);
    out.consent = await FullscreenManager.requestFullscreenConsent();
    out.afterConsent = {
      isInFullscreen: FullscreenManager.isInFullscreen(),
      elementIsHtml: document.fullscreenElement === document.documentElement,
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
      screenSpoof,
      cssPosition: getComputedStyle(document.documentElement, ':fullscreen').position,
      matchesFs: document.documentElement.matches(':fullscreen'),
      swal: window.__swal.slice(),
    };

    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    window.dispatchEvent(new Event('blur'));
    document.dispatchEvent(new Event('visibilitychange'));
    await new Promise(r => setTimeout(r, 80));
    delete document.hidden;
    delete document.visibilityState;
    window.dispatchEvent(new Event('focus'));
    document.dispatchEvent(new Event('visibilitychange'));
    await new Promise(r => setTimeout(r, 150));
    out.afterSwitch = {
      swal: window.__swal.slice(),
      trackCalls: window.__fetches.filter(f => f.url.includes('track-unfocus')).length,
      forceStops: window.__fetches.filter(f => f.url.includes('force-stop')).length,
      blockKey: localStorage.getItem('exam_blokir_111_222'),
    };

    await document.exitFullscreen();
    await new Promise(r => setTimeout(r, 100));
    out.afterExplicitExit = {
      elementStillHtml: document.fullscreenElement === document.documentElement,
      isInFullscreen: FullscreenManager.isInFullscreen(),
      swal: window.__swal.slice(),
      forceStops: window.__fetches.filter(f => f.url.includes('force-stop')).length,
    };

    document.dispatchEvent(new Event('fullscreenchange'));
    await new Promise(r => setTimeout(r, 100));
    out.afterRealChange = {
      swal: window.__swal.slice(),
      forceStops: window.__fetches.filter(f => f.url.includes('force-stop')).length,
    };

    out.toStringProbe = {
      hasFocus: document.hasFocus.toString(),
      getComputedStyle: window.getComputedStyle.toString(),
    };
    return out;
  }, initOpts);
  await browser.close();

  // --- B: packaged extension in a persistent Chromium context ---
  const profile = path.join(DIR, 'chrome-profile');
  fs.rmSync(profile, { recursive: true, force: true });
  let b = { loaded: false };
  try {
    const ctx = await chromium.launchPersistentContext(profile, {
      headless: true,
      executablePath: '/home/vyns/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome',
      args: [
        `--disable-extensions-except=${EXT}`,
        `--load-extension=${EXT}`,
        '--no-first-run',
      ],
    });
    let [sw] = ctx.serviceWorkers();
    if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 10000 }).catch(() => null);
    if (sw) {
      for (let i = 0; i < 60; i++) {
        const regs = await sw.evaluate(async () => {
          try {
            return await chrome.scripting.getRegisteredContentScripts({ ids: ['fs-lab-main'] });
          } catch {
            return [];
          }
        });
        if (regs.length) break;
        await new Promise(r => setTimeout(r, 100));
      }
    }
    const p2 = await ctx.newPage();
    await p2.goto(url);
    await p2.waitForTimeout(700);
    b = await p2.evaluate(() => ({
      loaded: true,
      marker: !!window.__fsLab,
      hidden: document.hidden,
      visibilityState: document.visibilityState,
      hasFocus: document.hasFocus(),
      fsEnabled: document.fullscreenEnabled,
      nativeHasFocus: document.hasFocus.toString().includes('[native code]'),
    }));
    await ctx.close();
  } catch (e) {
    b = { loaded: false, error: String(e).split('\n')[0] };
  }

  server.close();
  console.log(JSON.stringify({ control, injection: a, packaged: b }, null, 2));
})().catch(e => { console.error(e); process.exit(1); });
