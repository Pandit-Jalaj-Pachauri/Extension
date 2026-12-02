import {
  STORAGE_KEYS,
  getLocalDateString,
  extractTrackableDomain,
  resolveLocalCategory,
  generateId,
  getStorage,
  setStorage
} from './storage.js';
import { markDomainLimitBlocked } from './blocker.js';

const MAX_SEGMENT_SECONDS = 120;

function createEmptyDailyStats(dateStr) {
  return {
    date: dateStr,
    totalSeconds: 0,
    productiveSeconds: 0,
    distractingSeconds: 0,
    neutralSeconds: 0,
    domains: {}, // domain -> { seconds, visits, category }
    hourly: {}   // hour -> { productiveSeconds, distractingSeconds, neutralSeconds }
  };
}

export async function getLocalDailyStats(dateStr = getLocalDateString()) {
  const { [STORAGE_KEYS.LOCAL_DAILY_STATS]: stats } = await getStorage(STORAGE_KEYS.LOCAL_DAILY_STATS);
  if (!stats || stats.date !== dateStr) {
    const fresh = createEmptyDailyStats(dateStr);
    await setStorage({ [STORAGE_KEYS.LOCAL_DAILY_STATS]: fresh });
    return fresh;
  }
  return stats;
}

async function getCustomCategoriesMap() {
  const { [STORAGE_KEYS.CATEGORIES_CACHE]: cached } = await getStorage(STORAGE_KEYS.CATEGORIES_CACHE);
  const map = {};
  if (Array.isArray(cached?.all)) {
    for (const item of cached.all) {
      if (item?.domain && item?.category) {
        map[item.domain] = item.category;
      }
    }
  }
  return map;
}

async function evaluateLimitsForDomain(domain, totalDomainSecondsToday, today) {
  const data = await getStorage([
    STORAGE_KEYS.LIMITS_CACHE,
    STORAGE_KEYS.LIMIT_NOTIFIED_DATE,
    STORAGE_KEYS.SETTINGS_CACHE
  ]);
  const limits = data[STORAGE_KEYS.LIMITS_CACHE];
  if (!Array.isArray(limits) || limits.length === 0) return;

  const limit = limits.find((l) => l.domain === domain && l.isActive !== false);
  if (!limit) return;

  const limitSeconds = (Number(limit.dailyLimitMinutes) || 0) * 60;
  if (limitSeconds <= 0) return;

  const warnPercent = Number(limit.warnAtPercent) || 80;
  const settings = data[STORAGE_KEYS.SETTINGS_CACHE] || {};
  const notifications = settings.notifications || {};

  let notified = data[STORAGE_KEYS.LIMIT_NOTIFIED_DATE] || { date: today, warned: {}, exceeded: {} };
  if (notified.date !== today) {
    notified = { date: today, warned: {}, exceeded: {} };
  }

  const pct = (totalDomainSecondsToday / limitSeconds) * 100;

  if (totalDomainSecondsToday >= limitSeconds) {
    if (!notified.exceeded[domain]) {
      notified.exceeded[domain] = true;
      await setStorage({ [STORAGE_KEYS.LIMIT_NOTIFIED_DATE]: notified });
      if (notifications.limitReached !== false) {
        try {
          await chrome.notifications.create(`sf_limit_exceeded_${domain}`, {
            type: 'basic',
            iconUrl: chrome.runtime.getURL('assets/icons/icon-128.png'),
            title: 'SyncFocus Daily Limit Reached',
            message: `You reached your ${limit.dailyLimitMinutes}m daily limit on ${domain}.`
          });
        } catch {
          // Ignore notification permission edge cases
        }
      }
    }
    if (limit.blockOnExceed) {
      await markDomainLimitBlocked(domain);
    }
  } else if (pct >= warnPercent && !notified.warned[domain]) {
    notified.warned[domain] = true;
    await setStorage({ [STORAGE_KEYS.LIMIT_NOTIFIED_DATE]: notified });
    if (notifications.limitWarning !== false) {
      const remMin = Math.max(1, Math.ceil((limitSeconds - totalDomainSecondsToday) / 60));
      try {
        await chrome.notifications.create(`sf_limit_warn_${domain}`, {
          type: 'basic',
          iconUrl: chrome.runtime.getURL('assets/icons/icon-128.png'),
          title: 'SyncFocus Limit Heads-Up',
          message: `Only ~${remMin}m remaining on ${domain} today.`
        });
      } catch {
        // Ignore
      }
    }
  }
}

/**
 * Flushes elapsed active browsing time from persisted trackingState.
 * Never trusts global variables — reads and writes chrome.storage.local atomically per event.
 */
export async function flushTrackingSegment() {
  const now = Date.now();
  const data = await getStorage([
    STORAGE_KEYS.TRACKING_STATE,
    STORAGE_KEYS.PENDING_ACTIVITIES
  ]);
  const state = data[STORAGE_KEYS.TRACKING_STATE];

  if (!state || !state.activeDomain || !state.lastTickAt) {
    return null;
  }

  if (!state.isWindowFocused || state.isIdle) {
    await setStorage({
      [STORAGE_KEYS.TRACKING_STATE]: { ...state, lastTickAt: now }
    });
    return null;
  }

  const rawElapsedSec = Math.floor((now - state.lastTickAt) / 1000);
  if (rawElapsedSec < 1) {
    return null;
  }

  // Cap single tick interval to avoid counting machine sleep as active browsing
  const elapsedSeconds = Math.min(MAX_SEGMENT_SECONDS, rawElapsedSec);
  const nowDateObj = new Date(now);
  const today = getLocalDateString(nowDateObj);
  const hour = nowDateObj.getHours();

  const customMap = await getCustomCategoriesMap();
  const category = resolveLocalCategory(state.activeDomain, customMap);
  const visitCount = state.pendingVisit ? 1 : 0;

  const event = {
    eventId: generateId('act'),
    domain: state.activeDomain,
    category,
    durationSeconds: elapsedSeconds,
    visitCount,
    date: today,
    hour,
    startedAt: new Date(now - elapsedSeconds * 1000).toISOString(),
    endedAt: nowDateObj.toISOString(),
    source: 'extension'
  };

  // Update local daily stats
  const daily = await getLocalDailyStats(today);
  daily.totalSeconds += elapsedSeconds;
  if (category === 'productive') daily.productiveSeconds += elapsedSeconds;
  else if (category === 'distracting') daily.distractingSeconds += elapsedSeconds;
  else daily.neutralSeconds += elapsedSeconds;

  const domEntry = daily.domains[event.domain] || { seconds: 0, visits: 0, category };
  domEntry.seconds += elapsedSeconds;
  domEntry.visits += visitCount;
  domEntry.category = category;
  daily.domains[event.domain] = domEntry;

  const hrKey = String(hour);
  const hrEntry = daily.hourly[hrKey] || { productiveSeconds: 0, distractingSeconds: 0, neutralSeconds: 0 };
  if (category === 'productive') hrEntry.productiveSeconds += elapsedSeconds;
  else if (category === 'distracting') hrEntry.distractingSeconds += elapsedSeconds;
  else hrEntry.neutralSeconds += elapsedSeconds;
  daily.hourly[hrKey] = hrEntry;

  const pending = Array.isArray(data[STORAGE_KEYS.PENDING_ACTIVITIES])
    ? data[STORAGE_KEYS.PENDING_ACTIVITIES]
    : [];
  pending.push(event);

  // Keep local queue bounded cleanly
  const trimmedQueue = pending.length > 2000 ? pending.slice(-2000) : pending;

  await setStorage({
    [STORAGE_KEYS.LOCAL_DAILY_STATS]: daily,
    [STORAGE_KEYS.PENDING_ACTIVITIES]: trimmedQueue,
    [STORAGE_KEYS.TRACKING_STATE]: {
      ...state,
      lastTickAt: now,
      pendingVisit: false
    }
  });

  await evaluateLimitsForDomain(event.domain, domEntry.seconds, today);
  return event;
}

/**
 * Inspects actual Chrome window focus, idle state, and active tab URL,
 * flushing the previous segment first and transitioning cleanly.
 */
export async function refreshTrackingContext() {
  await flushTrackingSegment();

  const { [STORAGE_KEYS.SETTINGS_CACHE]: settings, [STORAGE_KEYS.TRACKING_STATE]: prevState } =
    await getStorage([STORAGE_KEYS.SETTINGS_CACHE, STORAGE_KEYS.TRACKING_STATE]);

  const idleThreshold = Math.min(600, Math.max(15, Number(settings?.idleThresholdSeconds) || 60));

  let idleState = 'active';
  try {
    idleState = await chrome.idle.queryState(idleThreshold);
  } catch {
    idleState = 'active';
  }
  const isIdle = idleState !== 'active';

  let focusedWindow = null;
  try {
    focusedWindow = await chrome.windows.getLastFocused({ populate: true });
  } catch {
    focusedWindow = null;
  }

  const isWindowFocused = Boolean(
    focusedWindow &&
      focusedWindow.focused &&
      focusedWindow.state !== 'minimized'
  );

  let activeDomain = null;
  let activeTabId = null;

  if (isWindowFocused && Array.isArray(focusedWindow.tabs)) {
    const activeTab = focusedWindow.tabs.find((t) => t.active);
    if (activeTab) {
      activeTabId = activeTab.id;
      activeDomain = extractTrackableDomain(activeTab.url);
    }
  }

  const domainChanged = Boolean(activeDomain && activeDomain !== prevState?.activeDomain);
  const tabChanged = Boolean(activeTabId && activeTabId !== prevState?.tabId);
  const shouldCountVisit = Boolean(activeDomain && isWindowFocused && !isIdle && (domainChanged || tabChanged));

  await setStorage({
    [STORAGE_KEYS.TRACKING_STATE]: {
      activeDomain,
      tabId: activeTabId,
      windowId: focusedWindow?.id || null,
      isWindowFocused,
      isIdle,
      lastTickAt: Date.now(),
      pendingVisit: shouldCountVisit
    }
  });

  return { activeDomain, isWindowFocused, isIdle };
}

export async function handleIdleStateChange(newState) {
  await flushTrackingSegment();
  const { [STORAGE_KEYS.TRACKING_STATE]: state } = await getStorage(STORAGE_KEYS.TRACKING_STATE);
  if (!state) return;
  await setStorage({
    [STORAGE_KEYS.TRACKING_STATE]: {
      ...state,
      isIdle: newState !== 'active',
      lastTickAt: Date.now()
    }
  });
}
