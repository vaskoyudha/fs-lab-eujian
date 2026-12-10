const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const http = require('http');

const DIR = __dirname;
const EXT = path.join(DIR, '..', 'extension');
const profile = path.join(DIR, 'toggle-profile');
const CHROMIUM = '/home/vyns/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome';

const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const server = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.end('<!doctype html><html><body><h1>toggle test</h1></body></html>');
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}/`;

  fs.rmSync(profile, { recursive: true, force: true });

  const ctx = await chromium.launchPersistentContext(profile, {
    headless: true,
    executablePath: CHROMIUM,
    args: [
      `--disable-extensions-except=${EXT}`,
      `--load-extension=${EXT}`,
      '--no-first-run',
    ],
  });

  let [sw] = ctx.serviceWorkers();
  if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 10000 });
  const extId = new URL(sw.url()).host;

  let registered = [];
  for (let i = 0; i < 60; i++) {
    registered = await sw.evaluate(async () => {
      try {
        return await chrome.scripting.getRegisteredContentScripts({ ids: ['fs-lab-main'] });
      } catch {
        return [];
      }
    });
    if (registered.length) break;
    await sleep(100);
  }

  const page = await ctx.newPage();
  await page.goto(url);
  await sleep(300);
  const initialMarker = await page.evaluate(() => !!window.__fsLab);

  const popup = await ctx.newPage();
  await popup.goto(`chrome-extension://${extId}/popup.html`);
  await popup.waitForFunction(
    () => document.getElementById('toggle') && document.getElementById('state-text').textContent !== 'checking…',
    { timeout: 5000 }
  );
  // popup tab may become the active tab; bring the test page forward again so
  // the caller-tab lookup in the popup sees the http(s) page, not the popup.
  await page.bringToFront();
  await popup.waitForTimeout(200);
  const popupInitial = await popup.evaluate(() => ({
    checked: document.getElementById('toggle').checked,
    state: document.getElementById('state-text').textContent,
    siteChecked: document.getElementById('site-toggle') ? document.getElementById('site-toggle').checked : null,
    siteText: document.getElementById('site-text') ? document.getElementById('site-text').textContent : null,
    tabState: document.getElementById('tab-state').textContent,
  }));

  // per-site toggle: popup is its own page, so the caller tab is the http(s)
  // tab in the window; the popup must never toggle its own chrome-extension host.
  const siteBefore = await sw.evaluate(async () => {
    const storage = await chrome.storage.local.get(['enabled', 'hosts']);
    const registered = await chrome.scripting.getRegisteredContentScripts({ ids: ['fs-lab-main'] });
    return { storage, registered };
  });

  await popup.locator('.switch').last().click();
  await popup.waitForFunction(
    () => document.getElementById('site-text') && document.getElementById('site-text').textContent.includes('not allowed'),
    { timeout: 5000 }
  );
  const siteOff = await sw.evaluate(async () => {
    const storage = await chrome.storage.local.get(['enabled', 'hosts']);
    const registered = await chrome.scripting.getRegisteredContentScripts({ ids: ['fs-lab-main'] });
    return { storage, registered };
  });

  await page.reload();
  await sleep(300);
  const markerAfterSiteOff = await page.evaluate(() => !!window.__fsLab);

  await popup.locator('.switch').last().click();
  await popup.waitForFunction(
    () => document.getElementById('site-text') && document.getElementById('site-text').textContent.includes('allowed'),
    { timeout: 5000 }
  );
  const siteOn = await sw.evaluate(async () => {
    const storage = await chrome.storage.local.get(['enabled', 'hosts']);
    const registered = await chrome.scripting.getRegisteredContentScripts({ ids: ['fs-lab-main'] });
    return { storage, registered };
  });

  await page.reload();
  await sleep(300);
  const markerAfterSiteOn = await page.evaluate(() => !!window.__fsLab);

  await popup.locator('.switch').first().click();
  await popup.waitForFunction(
    () => document.getElementById('state-text').textContent.includes('Off'),
    { timeout: 5000 }
  );
  const offState = await sw.evaluate(async () => ({
    storage: await chrome.storage.local.get('enabled'),
    registered: (await chrome.scripting.getRegisteredContentScripts({ ids: ['fs-lab-main'] })).length,
  }));

  await page.reload();
  await sleep(300);
  const markerAfterOff = await page.evaluate(() => !!window.__fsLab);

  await popup.locator('.switch').first().click();
  await popup.waitForFunction(
    () => document.getElementById('state-text').textContent.includes('On'),
    { timeout: 5000 }
  );
  const onState = await sw.evaluate(async () => ({
    storage: await chrome.storage.local.get('enabled'),
    registered: (await chrome.scripting.getRegisteredContentScripts({ ids: ['fs-lab-main'] })).length,
  }));

  await page.reload();
  await sleep(300);
  const markerAfterOn = await page.evaluate(() => !!window.__fsLab);

  await popup.close();
  const popup2 = await ctx.newPage();
  await popup2.goto(`chrome-extension://${extId}/popup.html`);
  await popup2.waitForFunction(
    () => document.getElementById('toggle') && document.getElementById('state-text').textContent !== 'checking…',
    { timeout: 5000 }
  );
  const reopened = await popup2.evaluate(() => ({
    checked: document.getElementById('toggle').checked,
    state: document.getElementById('state-text').textContent,
  }));

  const manifest = JSON.parse(fs.readFileSync(path.join(EXT, 'manifest.json'), 'utf8'));

  await ctx.close();
  server.close();

  console.log(JSON.stringify({
    extensionId: extId,
    manifestVersion: manifest.version,
    registeredAtStart: registered.length,
    initialMarker,
    popupInitial,
    siteBefore,
    siteOff,
    markerAfterSiteOff,
    siteOn,
    markerAfterSiteOn,
    offState,
    markerAfterOff,
    onState,
    markerAfterOn,
    reopened,
  }, null, 2));
})().catch(e => { console.error(e); process.exit(1); });
