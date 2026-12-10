const SCRIPT_ID = 'fs-lab-main';

const BASE = {
  id: SCRIPT_ID,
  js: ['inject.js'],
  runAt: 'document_start',
  allFrames: true,
  world: 'MAIN',
  persistAcrossSessions: true,
  matchOriginAsFallback: true,
};

async function getSettings() {
  const stored = await chrome.storage.local.get({ enabled: true, hosts: null });
  return {
    enabled: stored.enabled !== false,
    // null = all sites (legacy default). Array = explicit allowlist.
    hosts: Array.isArray(stored.hosts) ? stored.hosts : null,
  };
}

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

function hostAllowed(hostname, hosts) {
  if (hosts === null) return true;
  return hosts.some((entry) => hostMatches(hostname, entry));
}

function matchesFor(hosts) {
  if (hosts === null) return ['<all_urls>'];
  if (!hosts.length) return [];
  const out = [];
  for (const entry of hosts) {
    const pattern = String(entry).trim().toLowerCase();
    if (!pattern) continue;
    if (pattern === '*') return ['*://*/*'];
    if (pattern.startsWith('*.')) out.push('*://' + pattern.slice(1) + '/*');
    else out.push('*://' + pattern + '/*');
  }
  return out;
}

async function getRegistered() {
  try {
    return await chrome.scripting.getRegisteredContentScripts({ ids: [SCRIPT_ID] });
  } catch {
    return [];
  }
}

async function sync() {
  const { enabled, hosts } = await getSettings();
  const matches = enabled ? matchesFor(hosts) : [];
  const registered = await getRegistered();
  const current = registered.length ? registered[0].matches || [] : null;

  const sameMatches =
    current !== null &&
    current.length === matches.length &&
    current.every((value, index) => value === matches[index]);

  if (!matches.length) {
    if (registered.length) {
      await chrome.scripting.unregisterContentScripts({ ids: [SCRIPT_ID] }).catch(() => {});
    }
    return { enabled, hosts, registered: 0 };
  }

  if (registered.length && sameMatches) {
    return { enabled, hosts, registered: 1 };
  }

  if (registered.length) {
    await chrome.scripting.unregisterContentScripts({ ids: [SCRIPT_ID] }).catch(() => {});
  }

  try {
    await chrome.scripting.registerContentScripts([{ ...BASE, matches }]);
  } catch (error) {
    const text = String(error);
    if (!text.includes('already exists') && !text.includes('Duplicate')) throw error;
  }
  return { enabled, hosts, registered: 1 };
}

async function setEnabled(enabled) {
  const value = !!enabled;
  await chrome.storage.local.set({ enabled: value });
  return sync();
}

async function setHosts(hosts) {
  const value = hosts === null ? null : hosts.map((h) => String(h).trim().toLowerCase()).filter(Boolean);
  await chrome.storage.local.set({ hosts: value });
  return sync();
}

async function getCallerTab(sender) {
  if (sender && sender.tab && sender.tab.id != null) return sender.tab;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab || null;
}

async function toggleHostForTab(tabId, fallbackHostname) {
  const results = await chrome.scripting
    .executeScript({
      target: { tabId, allFrames: true },
      world: 'ISOLATED',
      func: () => location.hostname,
      injectImmediately: true,
    })
    .catch(() => []);
  const hostnames = [...new Set((results || []).map((r) => r.result).filter(Boolean))];
  const topEntry = (results || []).find((r) => r.frameId === 0);
  const top = (topEntry && topEntry.result) || hostnames[0] || fallbackHostname || '';

  const { hosts } = await getSettings();
  const list = hosts === null ? [] : hosts.slice();

  if (!hostnames.length) {
    return { error: 'no-hostname', hosts, top };
  }

  const covered = list.some((entry) => hostMatches(top, entry));
  let next;
  if (covered || hosts === null) {
    if (hosts === null) {
      next = [];
    } else {
      next = list.slice();
      for (const hostname of hostnames) {
        for (let i = next.length - 1; i >= 0; i--) {
          if (hostMatches(hostname, next[i])) next.splice(i, 1);
        }
      }
    }
  } else {
    next = list.slice();
    for (const hostname of hostnames) {
      if (!next.some((entry) => hostMatches(hostname, entry))) next.push(hostname);
    }
  }
  await setHosts(next);
  return { hosts: next, top, hostnames, allowedNow: hostAllowed(top, next) };
}

async function ensureSynced() {
  try {
    await sync();
  } catch (error) {
    console.error('FS Lab sync failed', error);
  }
}

chrome.runtime.onInstalled.addListener(ensureSynced);
chrome.runtime.onStartup.addListener(ensureSynced);
chrome.storage.onChanged.addListener((changes) => {
  if (changes.enabled || changes.hosts) ensureSynced();
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  (async () => {
    try {
      if (message && message.type === 'getState') {
        const state = await sync();
        sendResponse({ ...state, registered: state.registered > 0 });
      } else if (message && message.type === 'setEnabled') {
        const state = await setEnabled(message.enabled);
        sendResponse({ ...state, registered: state.registered > 0 });
      } else if (message && message.type === 'setHosts') {
        const state = await setHosts(message.hosts);
        sendResponse({ ...state, registered: state.registered > 0 });
      } else if (message && message.type === 'toggleHost') {
        const tab = await getCallerTab(sender);
        const tabId = message.tabId != null ? message.tabId : tab && tab.id;
        if (tabId == null) throw new Error('no tabId');
        const fallbackHostname = tab && tab.url ? new URL(tab.url).hostname : '';
        const result = await toggleHostForTab(tabId, fallbackHostname);
        const state = await sync();
        sendResponse({ ...result, ...state, registered: state.registered > 0 });
      } else {
        sendResponse({ error: 'unknown message' });
      }
    } catch (error) {
      sendResponse({ error: String(error) });
    }
  })();
  return true;
});

ensureSynced();
