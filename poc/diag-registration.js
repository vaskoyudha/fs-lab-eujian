const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const http = require('http');

const DIR = __dirname;
const EXT = path.join(DIR, '..', 'extension');
const profile = path.join(DIR, 'diag-profile');
const CHROMIUM = '/home/vyns/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome';
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const server = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.end('<!doctype html><html><body>diag</body></html>');
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}/`;

  fs.rmSync(profile, { recursive: true, force: true });
  const ctx = await chromium.launchPersistentContext(profile, {
    headless: true,
    executablePath: CHROMIUM,
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-first-run'],
  });

  const logs = [];
  let [sw] = ctx.serviceWorkers();
  if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 10000 });
  sw.on('console', msg => logs.push('SW console: ' + msg.text()));

  await sleep(800);
  const registered = await sw.evaluate(async () => {
    try {
      return await chrome.scripting.getRegisteredContentScripts();
    } catch (e) {
      return { error: String(e) };
    }
  });

  const page = await ctx.newPage();
  page.on('console', msg => logs.push('page console: ' + msg.text()));
  page.on('pageerror', err => logs.push('page error: ' + String(err)));
  await page.goto(url);
  await sleep(800);
  const probe = await page.evaluate(() => ({
    marker: !!window.__fsLab,
    hasFocus: document.hasFocus(),
    fsEnabled: document.fullscreenEnabled,
  }));

  const experiments = await sw.evaluate(async () => {
    const out = {};
    try {
      await chrome.scripting.unregisterContentScripts({ ids: ['fs-lab-main'] });
      out.unregistered = true;
    } catch (e) { out.unregisterError = String(e); }

    const base = {
      id: 'fs-lab-main',
      js: ['inject.js'],
      matches: ['<all_urls>'],
      runAt: 'document_start',
      allFrames: true,
      matchAboutBlank: true,
      world: 'MAIN',
      persistAcrossSessions: true,
    };
    try {
      await chrome.scripting.registerContentScripts([{ ...base, matchOriginAsFallback: true }]);
      out.withFallback = 'ok';
    } catch (e) { out.withFallback = String(e); }
    try {
      await chrome.scripting.unregisterContentScripts({ ids: ['fs-lab-main'] });
      await chrome.scripting.registerContentScripts([base]);
      out.withoutFallback = 'ok';
    } catch (e) { out.withoutFallback = String(e); }

    try {
      out.registeredAfter = await chrome.scripting.getRegisteredContentScripts({ ids: ['fs-lab-main'] });
    } catch (e) { out.registeredAfterError = String(e); }
    return out;
  });

  const page2 = await ctx.newPage();
  await page2.goto(url);
  await sleep(800);
  const probe2 = await page2.evaluate(() => ({ marker: !!window.__fsLab }));

  await ctx.close();
  server.close();
  console.log(JSON.stringify({ registered, experiments, probe, probe2, logs }, null, 2));
})().catch(e => { console.error(e); process.exit(1); });
