import { STORAGE_KEYS, getStorage, setStorage, normalizeDomain, getLocalDateString } from './storage.js';

const DEFAULT_BLOCKER_STATE = {
  enabled: true,
  blockedDomains: [],       // Always blocked when blocker enabled
  focusBlockedDomains: [],  // Blocked during active focus sessions
  limitBlockedDomains: [],  // Blocked because daily limit was exceeded today
  limitBlockedDate: null
};

export async function getBlockerState() {
  const { [STORAGE_KEYS.BLOCKER_STATE]: state } = await getStorage(STORAGE_KEYS.BLOCKER_STATE);
  const today = getLocalDateString();
  const merged = { ...DEFAULT_BLOCKER_STATE, ...(state || {}) };
  if (merged.limitBlockedDate && merged.limitBlockedDate !== today) {
    merged.limitBlockedDomains = [];
    merged.limitBlockedDate = today;
    await setStorage({ [STORAGE_KEYS.BLOCKER_STATE]: merged });
  }
  return merged;
}

export async function saveBlockerState(partial) {
  const current = await getBlockerState();
  const next = { ...current, ...partial };
  await setStorage({ [STORAGE_KEYS.BLOCKER_STATE]: next });
  await applyDynamicBlockRules();
  return next;
}

export async function addBlockedDomain(rawDomain, { duringFocusOnly = false } = {}) {
  const domain = normalizeDomain(rawDomain);
  if (!domain || !domain.includes('.')) {
    throw new Error('Please enter a valid domain name (e.g. instagram.com).');
  }
  const state = await getBlockerState();
  if (duringFocusOnly) {
    if (!state.focusBlockedDomains.includes(domain)) {
      state.focusBlockedDomains.push(domain);
    }
  } else if (!state.blockedDomains.includes(domain)) {
    state.blockedDomains.push(domain);
  }
  await setStorage({ [STORAGE_KEYS.BLOCKER_STATE]: state });
  await applyDynamicBlockRules();
  return state;
}

export async function removeBlockedDomain(rawDomain) {
  const domain = normalizeDomain(rawDomain);
  const state = await getBlockerState();
  state.blockedDomains = state.blockedDomains.filter((d) => d !== domain);
  state.focusBlockedDomains = state.focusBlockedDomains.filter((d) => d !== domain);
  await setStorage({ [STORAGE_KEYS.BLOCKER_STATE]: state });
  await applyDynamicBlockRules();
  return state;
}

export async function syncBlockerFromCategories(categoryAllList = []) {
  const state = await getBlockerState();
  const alwaysBlocked = [];
  const focusBlocked = [];

  for (const item of categoryAllList) {
    if (!item?.domain) continue;
    const domain = normalizeDomain(item.domain);
    if (item.isBlocked) alwaysBlocked.push(domain);
    if (item.blockDuringFocus) focusBlocked.push(domain);
  }

  state.blockedDomains = Array.from(new Set(alwaysBlocked));
  state.focusBlockedDomains = Array.from(new Set(focusBlocked));
  await setStorage({ [STORAGE_KEYS.BLOCKER_STATE]: state });
  await applyDynamicBlockRules();
  return state;
}

export async function markDomainLimitBlocked(rawDomain) {
  const domain = normalizeDomain(rawDomain);
  if (!domain) return;
  const today = getLocalDateString();
  const state = await getBlockerState();
  state.limitBlockedDate = today;
  if (!state.limitBlockedDomains.includes(domain)) {
    state.limitBlockedDomains.push(domain);
    await setStorage({ [STORAGE_KEYS.BLOCKER_STATE]: state });
    await applyDynamicBlockRules();
  }
}

export async function applyDynamicBlockRules() {
  const [blockerState, timerData, settingsData] = await Promise.all([
    getBlockerState(),
    getStorage(STORAGE_KEYS.TIMER_STATE),
    getStorage(STORAGE_KEYS.SETTINGS_CACHE)
  ]);

  const timerState = timerData[STORAGE_KEYS.TIMER_STATE] || {};
  const settings = settingsData[STORAGE_KEYS.SETTINGS_CACHE] || {};

  const isFocusRunning = timerState.status === 'running';
  const autoBlockDuringFocus = settings.autoBlockDuringFocus !== false;
  const blockerEnabled = blockerState.enabled !== false && settings.blockerEnabled !== false;

  // Map domain -> highest priority reason
  const activeDomainReasons = new Map();

  if (blockerEnabled) {
    for (const d of blockerState.blockedDomains || []) {
      const clean = normalizeDomain(d);
      if (clean) activeDomainReasons.set(clean, 'blocklist');
    }
  }

  if (isFocusRunning && autoBlockDuringFocus) {
    for (const d of blockerState.focusBlockedDomains || []) {
      const clean = normalizeDomain(d);
      if (clean && !activeDomainReasons.has(clean)) {
        activeDomainReasons.set(clean, 'focus');
      }
    }
    for (const d of timerState.blockedDomains || []) {
      const clean = normalizeDomain(d);
      if (clean && !activeDomainReasons.has(clean)) {
        activeDomainReasons.set(clean, 'focus');
      }
    }
  }

  for (const d of blockerState.limitBlockedDomains || []) {
    const clean = normalizeDomain(d);
    if (clean) activeDomainReasons.set(clean, 'limit');
  }

  const existingRules = await chrome.declarativeNetRequest.getDynamicRules();
  const removeRuleIds = existingRules.map((r) => r.id);

  const addRules = [];
  let ruleId = 1001;
  for (const [domain, reason] of activeDomainReasons.entries()) {
    const redirectPath = `/pages/blocked.html?domain=${encodeURIComponent(domain)}&reason=${encodeURIComponent(reason)}`;
    addRules.push({
      id: ruleId,
      priority: reason === 'limit' ? 2 : 1,
      action: {
        type: 'redirect',
        redirect: { extensionPath: redirectPath }
      },
      condition: {
        urlFilter: `||${domain}^`,
        resourceTypes: ['main_frame']
      }
    });
    ruleId += 1;
  }

  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds,
    addRules
  });

  return {
    activeCount: addRules.length,
    domains: Array.from(activeDomainReasons.entries()).map(([domain, reason]) => ({ domain, reason }))
  };
}
