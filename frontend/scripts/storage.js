/**
 * SyncFocus Storage & Local Domain Helpers
 * Shared across Service Worker, Popup, Dashboard, and Extension Pages.
 */

export const DEFAULT_API_BASE_URL = 'http://localhost:5001/api';

export const STORAGE_KEYS = {
  API_BASE_URL: 'sf_apiBaseUrl',
  AUTH_TOKEN: 'sf_authToken',
  AUTH_USER: 'sf_authUser',
  AUTH_EXPIRED: 'sf_authExpired',
  TRACKING_STATE: 'sf_trackingState',
  PENDING_ACTIVITIES: 'sf_pendingActivities',
  PENDING_SESSIONS: 'sf_pendingSessions',
  LOCAL_DAILY_STATS: 'sf_localDailyStats',
  TIMER_STATE: 'sf_timerState',
  BLOCKER_STATE: 'sf_blockerState',
  CATEGORIES_CACHE: 'sf_categoriesCache',
  LIMITS_CACHE: 'sf_limitsCache',
  LIMIT_NOTIFIED_DATE: 'sf_limitNotified',
  SETTINGS_CACHE: 'sf_settingsCache',
  LAST_SYNC_AT: 'sf_lastSyncAt',
  LAST_SYNC_ERROR: 'sf_lastSyncError'
};

export const DEFAULT_CATEGORIES = {
  'github.com': 'productive',
  'gitlab.com': 'productive',
  'bitbucket.org': 'productive',
  'leetcode.com': 'productive',
  'geeksforgeeks.org': 'productive',
  'hackerrank.com': 'productive',
  'codeforces.com': 'productive',
  'stackoverflow.com': 'productive',
  'developer.mozilla.org': 'productive',
  'docs.python.org': 'productive',
  'nodejs.org': 'productive',
  'react.dev': 'productive',
  'coursera.org': 'productive',
  'udemy.com': 'productive',
  'khanacademy.org': 'productive',
  'notion.so': 'productive',
  'figma.com': 'productive',
  'docs.google.com': 'productive',
  'scholar.google.com': 'productive',
  'w3schools.com': 'productive',
  'freecodecamp.org': 'productive',

  'instagram.com': 'distracting',
  'tiktok.com': 'distracting',
  'facebook.com': 'distracting',
  'twitter.com': 'distracting',
  'x.com': 'distracting',
  'threads.net': 'distracting',
  'netflix.com': 'distracting',
  'twitch.tv': 'distracting',
  '9gag.com': 'distracting',
  'pinterest.com': 'distracting',

  'youtube.com': 'neutral',
  'reddit.com': 'neutral',
  'google.com': 'neutral',
  'wikipedia.org': 'neutral',
  'linkedin.com': 'neutral'
};

export function getLocalDateString(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function normalizeDomain(rawInput) {
  if (!rawInput || typeof rawInput !== 'string') return '';
  let domain = rawInput.trim().toLowerCase();
  domain = domain.replace(/^https?:\/\//, '');
  domain = domain.split('/')[0].split('?')[0].split('#')[0].split(':')[0];
  domain = domain.replace(/^www\./, '');
  return domain;
}

export function extractTrackableDomain(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    const domain = normalizeDomain(parsed.hostname);
    return domain || null;
  } catch {
    return null;
  }
}

export function resolveLocalCategory(domain, customCategoriesMap = {}) {
  const clean = normalizeDomain(domain);
  if (!clean) return 'neutral';
  if (customCategoriesMap[clean]) return customCategoriesMap[clean];

  const parts = clean.split('.');
  for (let i = 1; i < parts.length - 1; i += 1) {
    const parent = parts.slice(i).join('.');
    if (customCategoriesMap[parent]) return customCategoriesMap[parent];
    if (DEFAULT_CATEGORIES[parent]) return DEFAULT_CATEGORIES[parent];
  }

  if (DEFAULT_CATEGORIES[clean]) return DEFAULT_CATEGORIES[clean];
  if (clean.endsWith('.edu') || clean.endsWith('.ac.uk') || clean.startsWith('docs.')) {
    return 'productive';
  }
  return 'neutral';
}

export function generateId(prefix = 'sf') {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export async function getStorage(keys) {
  return chrome.storage.local.get(keys);
}

export async function setStorage(items) {
  return chrome.storage.local.set(items);
}

export async function removeStorage(keys) {
  return chrome.storage.local.remove(keys);
}

export function formatDuration(totalSeconds) {
  const secs = Math.max(0, Math.round(Number(totalSeconds) || 0));
  const hours = Math.floor(secs / 3600);
  const mins = Math.floor((secs % 3600) / 60);
  const remSecs = secs % 60;
  if (hours > 0) return `${hours}h ${mins}m`;
  if (mins > 0) return `${mins}m`;
  return `${remSecs}s`;
}

export function getAnimalAssetPath(animal, activity = null) {
  const map = {
    panda: 'panda-studying.svg',
    rabbit: 'rabbit-reading.svg',
    fox: 'fox-laptop.svg',
    bear: 'bear-sleeping.svg',
    cat: 'cat-celebrating.svg',
    penguin: 'penguin-exercising.svg',
    owl: 'owl-analysing.svg',
    deer: 'deer-gardening.svg'
  };
  const key = activity || animal || 'panda';
  const file = map[key] || 'panda-studying.svg';
  return chrome.runtime.getURL(`assets/animals/${file}`);
}
