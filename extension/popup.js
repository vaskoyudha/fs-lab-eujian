const toggle = document.getElementById('toggle');
const siteToggle = document.getElementById('site-toggle');
const siteText = document.getElementById('site-text');
const stateText = document.getElementById('state-text');
const tabState = document.getElementById('tab-state');
const version = document.getElementById('version');

version.textContent = 'v' + chrome.runtime.getManifest().version;

let currentTab = null;
let currentState = { enabled: true, hosts: null };

function hostMatches(hostname, entry) {
  if (!hostname || !entry) return false;
  const host = String(hostname).toLowerCase();
  const pattern = String(entry).toLowerCase();
  if (pattern === '*') return true;
  if (pattern === host) return true;
  if (pattern.startsWith('*.')) {
    const domain = pattern.slice(2);
    return host === domain || host.endsWith('.' + domain);
  }
  return false;
}

function hostnameOf(url) {
  try {
    return new URL(url).hostname || '';
  } catch {
    return '';
  }
}

function siteAllowed(hostname, state) {
  if (!hostname) return false;
  if (state.hosts === null) return true;
  return (state.hosts || []).some((entry) => hostMatches(hostname, entry));
}

function paint(enabled) {
  toggle.checked = enabled;
  stateText.textContent = enabled ? 'On — injects on allowed sites' : 'Off — not injecting';
  if (!enabled) {
    tabState.className = 'status off';
    tabState.textContent = 'Disabled. Reload tabs to restore normal behavior.';
  }
}

function paintSite() {
  const hostname = currentTab ? hostnameOf(currentTab.url) : '';
  const allowed = !!currentState.enabled && siteAllowed(hostname, currentState);
  siteToggle.checked = allowed;
  siteToggle.disabled = !hostname || !currentState.enabled;
  if (!hostname) {
    siteText.textContent = 'No site on this tab';
  } else if (!currentState.enabled) {
    siteText.textContent = hostname + ' — extension off';
  } else if (currentState.hosts === null) {
    siteText.textContent = hostname + ' — allowed (all sites)';
  } else {
    siteText.textContent = hostname + (allowed ? ' — allowed' : ' — not allowed');
  }
}

async function getCallerTab() {
  const [tab] = await chrome.tabs.query({ currentWindow: true, active: true });
  if (tab && tab.url && !tab.url.startsWith('chrome-extension://')) return tab;
  const tabs = await chrome.tabs.query({ currentWindow: true });
  const httpTab = tabs.find((t) => t.url && /^https?:\/\//.test(t.url));
  if (httpTab) return httpTab;
  return tab || null;
}

async function hostnamesForTab(tab) {
  if (!tab || tab.id == null) return [];
  const results = await chrome.scripting
    .executeScript({
      target: { tabId: tab.id, allFrames: true },
      world: 'ISOLATED',
      func: () => location.hostname,
      injectImmediately: true,
    })
    .catch(() => []);
  const fromFrames = (results || []).map((r) => r.result).filter(Boolean);
  const fromUrl = hostnameOf(tab.url);
  const seen = [...new Set([...fromFrames, fromUrl].filter(Boolean))];
  const topEntry = (results || []).find((r) => r.frameId === 0);
  const top = (topEntry && topEntry.result) || fromUrl || seen[0] || '';
  return { hostnames: seen, top };
}

async function checkCurrentTab() {
  if (!currentState.enabled) return;
  try {
    const tab = await getCallerTab();
    currentTab = tab || null;
    if (!tab || tab.id == null) throw new Error('no active tab');
    paintSite();
    const [result] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      world: 'MAIN',
      func: () => !!window.__fsLab,
    });
    const active = !!(result && result.result);
    tabState.className = active ? 'status' : 'status warn';
    const hostname = hostnameOf(tab.url);
    const allowed = siteAllowed(hostname, currentState);
    tabState.textContent = active
      ? 'Active on this tab.'
      : allowed
        ? 'Not active on this tab — reload it to inject.'
        : 'Site not allowed — turn on "This site" and reload.';
  } catch (error) {
    tabState.className = 'status warn';
    tabState.textContent = "Can't check this page (browser pages are off-limits).";
  }
  paintSite();
}

async function refresh() {
  const state = await chrome.runtime.sendMessage({ type: 'getState' });
  currentState = { enabled: !!state.enabled, hosts: state.hosts ?? null };
  paint(currentState.enabled);
  paintSite();
  if (currentState.enabled) {
    await checkCurrentTab();
  }
  return state;
}

async function init() {
  try {
    currentTab = await getCallerTab();
    await refresh();
  } catch (error) {
    stateText.textContent = 'Error reading state';
    tabState.className = 'status off';
    tabState.textContent = String(error);
  }
}

toggle.addEventListener('change', async () => {
  const wanted = toggle.checked;
  stateText.textContent = 'saving…';
  try {
    const state = await chrome.runtime.sendMessage({ type: 'setEnabled', enabled: wanted });
    currentState = { enabled: !!state.enabled, hosts: state.hosts ?? currentState.hosts };
    paint(currentState.enabled);
    paintSite();
    if (currentState.enabled) {
      await checkCurrentTab();
    } else {
      paintSite();
    }
  } catch (error) {
    stateText.textContent = 'Error saving state';
    toggle.checked = !wanted;
  }
});

siteToggle.addEventListener('change', async () => {
  try {
    const tab = await getCallerTab();
    if (!tab || tab.id == null) return;
    currentTab = tab;
    siteText.textContent = 'saving…';
    const state = await chrome.runtime.sendMessage({ type: 'toggleHost', tabId: tab.id });
    if (state.error) throw new Error(state.error);
    currentState = {
      enabled: state.enabled !== undefined ? !!state.enabled : currentState.enabled,
      hosts: state.hosts ?? null,
    };
    if (state.allowedNow !== undefined) {
      siteToggle.checked = !!state.allowedNow;
    }
    paintSite();
    await checkCurrentTab();
  } catch (error) {
    siteText.textContent = 'Error saving site: ' + String(error);
    paintSite();
  }
});

init();
