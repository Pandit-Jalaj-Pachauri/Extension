import { api } from './api.js';
import { STORAGE_KEYS, getStorage, setStorage, getLocalDateString } from './storage.js';
import { syncBlockerFromCategories, applyDynamicBlockRules } from './blocker.js';

const BATCH_SIZE = 100;

export async function flushPendingQueue() {
  const data = await getStorage([
    STORAGE_KEYS.AUTH_TOKEN,
    STORAGE_KEYS.PENDING_ACTIVITIES,
    STORAGE_KEYS.PENDING_SESSIONS
  ]);

  if (!data[STORAGE_KEYS.AUTH_TOKEN]) {
    return { skipped: true, reason: 'not_authenticated' };
  }

  let activities = Array.isArray(data[STORAGE_KEYS.PENDING_ACTIVITIES])
    ? data[STORAGE_KEYS.PENDING_ACTIVITIES]
    : [];
  let sessions = Array.isArray(data[STORAGE_KEYS.PENDING_SESSIONS])
    ? data[STORAGE_KEYS.PENDING_SESSIONS]
    : [];

  let syncedActivities = 0;
  let syncedSessions = 0;

  try {
    // Sync activities in batches using idempotent eventId
    while (activities.length > 0) {
      const batch = activities.slice(0, BATCH_SIZE);
      const res = await api.recordBulkActivities(batch);
      const ackSet = new Set(res.acknowledgedEventIds || batch.map((b) => b.eventId));
      activities = activities.filter((ev) => !ackSet.has(ev.eventId));
      syncedActivities += batch.length;
      await setStorage({ [STORAGE_KEYS.PENDING_ACTIVITIES]: activities });
    }

    // Sync pending focus sessions
    const remainingSessions = [];
    for (const sess of sessions) {
      try {
        await api.createSession(sess);
        syncedSessions += 1;
      } catch (err) {
        if (err.isNetworkError) {
          remainingSessions.push(sess);
          throw err;
        }
        // Drop malformed non-recoverable record rather than blocking queue forever
      }
    }
    await setStorage({ [STORAGE_KEYS.PENDING_SESSIONS]: remainingSessions });

    await setStorage({
      [STORAGE_KEYS.LAST_SYNC_AT]: new Date().toISOString(),
      [STORAGE_KEYS.LAST_SYNC_ERROR]: null
    });

    return { syncedActivities, syncedSessions };
  } catch (err) {
    await setStorage({ [STORAGE_KEYS.LAST_SYNC_ERROR]: err.message });
    return {
      syncedActivities,
      syncedSessions,
      error: err.message
    };
  }
}

export async function pullRemoteConfigCaches() {
  const { [STORAGE_KEYS.AUTH_TOKEN]: token } = await getStorage(STORAGE_KEYS.AUTH_TOKEN);
  if (!token) return null;

  const today = getLocalDateString();
  try {
    const [categories, limitsData, settingsData] = await Promise.all([
      api.getCategories(),
      api.getLimits(today),
      api.getSettings()
    ]);

    await setStorage({
      [STORAGE_KEYS.CATEGORIES_CACHE]: categories,
      [STORAGE_KEYS.LIMITS_CACHE]: limitsData?.limits || [],
      [STORAGE_KEYS.SETTINGS_CACHE]: settingsData?.settings || {}
    });

    if (categories?.all) {
      await syncBlockerFromCategories(categories.all);
    } else {
      await applyDynamicBlockRules();
    }

    return { categories, limits: limitsData?.limits || [], settings: settingsData?.settings || {} };
  } catch {
    return null;
  }
}

export async function syncAll() {
  const pushResult = await flushPendingQueue();
  const pullResult = await pullRemoteConfigCaches();
  return { pushResult, pullResult };
}
