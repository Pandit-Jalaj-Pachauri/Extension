import { STORAGE_KEYS, getStorage, setStorage, getLocalDateString, generateId } from './storage.js';
import { applyDynamicBlockRules } from './blocker.js';
import { flushPendingQueue } from './sync.js';

export const ALARM_TIMER_END = 'sf_focus_timer_end';
export const ALARM_TIMER_TICK = 'sf_focus_timer_tick';

const DEFAULT_TIMER_STATE = {
  status: 'idle', // 'idle' | 'running' | 'paused'
  mode: 'focus',  // 'focus' | 'recommended' | 'custom'
  plannedMinutes: 25,
  totalSeconds: 1500,
  remainingSeconds: 1500,
  startedAtMs: null,
  endTimeMs: null,
  sessionStartedAtIso: null,
  clientSessionId: null,
  blockedDomains: []
};

export async function getTimerState() {
  const { [STORAGE_KEYS.TIMER_STATE]: state } = await getStorage(STORAGE_KEYS.TIMER_STATE);
  const merged = { ...DEFAULT_TIMER_STATE, ...(state || {}) };

  if (merged.status === 'running' && merged.endTimeMs) {
    const rem = Math.max(0, Math.ceil((merged.endTimeMs - Date.now()) / 1000));
    merged.remainingSeconds = rem;
  }
  return merged;
}

async function updateBadgeForTimer(state) {
  try {
    if (state.status === 'running') {
      const mins = Math.max(1, Math.ceil(state.remainingSeconds / 60));
      await chrome.action.setBadgeText({ text: `${mins}m` });
      await chrome.action.setBadgeBackgroundColor({ color: '#7CCFB3' });
    } else if (state.status === 'paused') {
      await chrome.action.setBadgeText({ text: 'II' });
      await chrome.action.setBadgeBackgroundColor({ color: '#F9B872' });
    } else {
      await chrome.action.setBadgeText({ text: '' });
    }
  } catch {
    // Ignore badge errors
  }
}

async function recordCompletedOrStoppedSession(state, status) {
  const actualSeconds =
    status === 'completed'
      ? state.totalSeconds
      : Math.max(0, state.totalSeconds - state.remainingSeconds);

  if (status !== 'completed' && actualSeconds < 60) {
    return null;
  }

  const endedAt = new Date();
  const payload = {
    clientSessionId: state.clientSessionId || generateId('sess'),
    date: getLocalDateString(endedAt),
    plannedMinutes: state.plannedMinutes,
    actualSeconds,
    actualMinutes: Math.max(1, Math.round(actualSeconds / 60)),
    status,
    mode: state.mode || 'focus',
    blockedDomains: state.blockedDomains || [],
    startedAt: state.sessionStartedAtIso || new Date(endedAt.getTime() - actualSeconds * 1000).toISOString(),
    endedAt: endedAt.toISOString()
  };

  const { [STORAGE_KEYS.PENDING_SESSIONS]: existing = [] } = await getStorage(STORAGE_KEYS.PENDING_SESSIONS);
  existing.push(payload);
  await setStorage({ [STORAGE_KEYS.PENDING_SESSIONS]: existing });
  await flushPendingQueue();
  return payload;
}

export async function startFocusTimer({ minutes = 25, mode = 'focus', blockedDomains = [] } = {}) {
  const safeMins = Math.min(240, Math.max(1, Math.round(Number(minutes) || 25)));
  const totalSeconds = safeMins * 60;
  const now = Date.now();
  const endTimeMs = now + totalSeconds * 1000;

  const nextState = {
    status: 'running',
    mode,
    plannedMinutes: safeMins,
    totalSeconds,
    remainingSeconds: totalSeconds,
    startedAtMs: now,
    endTimeMs,
    sessionStartedAtIso: new Date(now).toISOString(),
    clientSessionId: generateId('sess'),
    blockedDomains: Array.isArray(blockedDomains) ? blockedDomains : []
  };

  await setStorage({ [STORAGE_KEYS.TIMER_STATE]: nextState });
  await chrome.alarms.clear(ALARM_TIMER_END);
  await chrome.alarms.create(ALARM_TIMER_END, { when: endTimeMs });
  await chrome.alarms.create(ALARM_TIMER_TICK, { periodInMinutes: 0.5 });

  await updateBadgeForTimer(nextState);
  await applyDynamicBlockRules();
  return nextState;
}

export async function pauseFocusTimer() {
  const current = await getTimerState();
  if (current.status !== 'running') return current;

  const remainingSeconds = Math.max(1, Math.ceil((current.endTimeMs - Date.now()) / 1000));
  const nextState = {
    ...current,
    status: 'paused',
    remainingSeconds,
    endTimeMs: null
  };

  await setStorage({ [STORAGE_KEYS.TIMER_STATE]: nextState });
  await chrome.alarms.clear(ALARM_TIMER_END);
  await updateBadgeForTimer(nextState);
  await applyDynamicBlockRules();
  return nextState;
}

export async function resumeFocusTimer() {
  const current = await getTimerState();
  if (current.status !== 'paused') return current;

  const now = Date.now();
  const endTimeMs = now + current.remainingSeconds * 1000;
  const nextState = {
    ...current,
    status: 'running',
    endTimeMs
  };

  await setStorage({ [STORAGE_KEYS.TIMER_STATE]: nextState });
  await chrome.alarms.create(ALARM_TIMER_END, { when: endTimeMs });
  await updateBadgeForTimer(nextState);
  await applyDynamicBlockRules();
  return nextState;
}

export async function stopFocusTimer() {
  const current = await getTimerState();
  if (current.status === 'idle') return current;

  await chrome.alarms.clear(ALARM_TIMER_END);
  await chrome.alarms.clear(ALARM_TIMER_TICK);
  await recordCompletedOrStoppedSession(current, 'interrupted');

  const resetState = {
    ...DEFAULT_TIMER_STATE,
    plannedMinutes: current.plannedMinutes,
    totalSeconds: current.plannedMinutes * 60,
    remainingSeconds: current.plannedMinutes * 60
  };
  await setStorage({ [STORAGE_KEYS.TIMER_STATE]: resetState });
  await updateBadgeForTimer(resetState);
  await applyDynamicBlockRules();
  return resetState;
}

export async function resetFocusTimer(minutes) {
  await chrome.alarms.clear(ALARM_TIMER_END);
  await chrome.alarms.clear(ALARM_TIMER_TICK);
  const current = await getTimerState();
  const safeMins = Math.min(240, Math.max(1, Math.round(Number(minutes) || current.plannedMinutes || 25)));
  const resetState = {
    ...DEFAULT_TIMER_STATE,
    plannedMinutes: safeMins,
    totalSeconds: safeMins * 60,
    remainingSeconds: safeMins * 60
  };
  await setStorage({ [STORAGE_KEYS.TIMER_STATE]: resetState });
  await updateBadgeForTimer(resetState);
  await applyDynamicBlockRules();
  return resetState;
}

export async function completeFocusTimer() {
  const current = await getTimerState();
  if (current.status !== 'running') return current;

  await chrome.alarms.clear(ALARM_TIMER_END);
  await chrome.alarms.clear(ALARM_TIMER_TICK);

  await recordCompletedOrStoppedSession(current, 'completed');

  const { [STORAGE_KEYS.SETTINGS_CACHE]: settings } = await getStorage(STORAGE_KEYS.SETTINGS_CACHE);
  if (settings?.notifications?.focusComplete !== false) {
    try {
      await chrome.notifications.create(`sf_focus_done_${Date.now()}`, {
        type: 'basic',
        iconUrl: chrome.runtime.getURL('assets/icons/icon-128.png'),
        title: 'Focus Session Complete!',
        message: `Great job! You completed your ${current.plannedMinutes}-minute focus session.`
      });
    } catch {
      // Ignore
    }
  }

  const resetState = {
    ...DEFAULT_TIMER_STATE,
    plannedMinutes: current.plannedMinutes,
    totalSeconds: current.plannedMinutes * 60,
    remainingSeconds: current.plannedMinutes * 60
  };
  await setStorage({ [STORAGE_KEYS.TIMER_STATE]: resetState });
  await updateBadgeForTimer(resetState);
  await applyDynamicBlockRules();
  return resetState;
}

export async function restoreTimerOnStartup() {
  const current = await getTimerState();
  if (current.status === 'running') {
    if (!current.endTimeMs || Date.now() >= current.endTimeMs) {
      await completeFocusTimer();
    } else {
      await chrome.alarms.create(ALARM_TIMER_END, { when: current.endTimeMs });
      await chrome.alarms.create(ALARM_TIMER_TICK, { periodInMinutes: 0.5 });
      await updateBadgeForTimer(current);
      await applyDynamicBlockRules();
    }
  } else {
    await updateBadgeForTimer(current);
  }
}

export async function handleTimerTick() {
  const current = await getTimerState();
  if (current.status !== 'running') return;
  if (current.endTimeMs && Date.now() >= current.endTimeMs) {
    await completeFocusTimer();
  } else {
    await updateBadgeForTimer(current);
  }
}
