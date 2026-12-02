import {
  refreshTrackingContext,
  flushTrackingSegment,
  handleIdleStateChange,
  getLocalDailyStats
} from './tracking.js';
import { syncAll, pullRemoteConfigCaches, flushPendingQueue } from './sync.js';
import {
  getTimerState,
  startFocusTimer,
  pauseFocusTimer,
  resumeFocusTimer,
  stopFocusTimer,
  resetFocusTimer,
  completeFocusTimer,
  restoreTimerOnStartup,
  handleTimerTick,
  ALARM_TIMER_END,
  ALARM_TIMER_TICK
} from './timer.js';
import {
  getBlockerState,
  saveBlockerState,
  addBlockedDomain,
  removeBlockedDomain,
  applyDynamicBlockRules
} from './blocker.js';
import { STORAGE_KEYS, getStorage } from './storage.js';

const ALARM_TRACKING_CHECKPOINT = 'sf_tracking_checkpoint';
const ALARM_SYNC_QUEUE = 'sf_sync_queue';

async function ensurePeriodicAlarms() {
  await chrome.alarms.create(ALARM_TRACKING_CHECKPOINT, { periodInMinutes: 0.5 });
  await chrome.alarms.create(ALARM_SYNC_QUEUE, { periodInMinutes: 1 });
}

// Synchronous top-level event registrations (MV3 Service Worker rule)
chrome.runtime.onInstalled.addListener(async () => {
  await ensurePeriodicAlarms();
  await restoreTimerOnStartup();
  await refreshTrackingContext();
  await pullRemoteConfigCaches();
  await applyDynamicBlockRules();
});

chrome.runtime.onStartup.addListener(async () => {
  await ensurePeriodicAlarms();
  await restoreTimerOnStartup();
  await refreshTrackingContext();
  await syncAll();
  await applyDynamicBlockRules();
});

chrome.tabs.onActivated.addListener(async () => {
  await refreshTrackingContext();
});

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (tab.active && (changeInfo.url || changeInfo.status === 'complete')) {
    await refreshTrackingContext();
  }
});

chrome.windows.onFocusChanged.addListener(async () => {
  await refreshTrackingContext();
});

chrome.idle.onStateChanged.addListener(async (newState) => {
  await handleIdleStateChange(newState);
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === ALARM_TIMER_END) {
    await completeFocusTimer();
  } else if (alarm.name === ALARM_TIMER_TICK) {
    await handleTimerTick();
  } else if (alarm.name === ALARM_TRACKING_CHECKPOINT) {
    await refreshTrackingContext();
  } else if (alarm.name === ALARM_SYNC_QUEUE) {
    await flushTrackingSegment();
    await syncAll();
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  (async () => {
    try {
      switch (message?.type) {
        case 'GET_STATUS': {
          await flushTrackingSegment();
          const [timer, blocker, dailyStats, trackingData] = await Promise.all([
            getTimerState(),
            getBlockerState(),
            getLocalDailyStats(),
            getStorage([
              STORAGE_KEYS.TRACKING_STATE,
              STORAGE_KEYS.PENDING_ACTIVITIES,
              STORAGE_KEYS.LAST_SYNC_AT,
              STORAGE_KEYS.LAST_SYNC_ERROR
            ])
          ]);
          sendResponse({
            ok: true,
            timer,
            blocker,
            dailyStats,
            activeDomain: trackingData[STORAGE_KEYS.TRACKING_STATE]?.activeDomain || null,
            pendingCount: (trackingData[STORAGE_KEYS.PENDING_ACTIVITIES] || []).length,
            lastSyncAt: trackingData[STORAGE_KEYS.LAST_SYNC_AT] || null,
            lastSyncError: trackingData[STORAGE_KEYS.LAST_SYNC_ERROR] || null
          });
          break;
        }

        case 'TIMER_START': {
          const timer = await startFocusTimer(message.payload || {});
          sendResponse({ ok: true, timer });
          break;
        }
        case 'TIMER_PAUSE': {
          const timer = await pauseFocusTimer();
          sendResponse({ ok: true, timer });
          break;
        }
        case 'TIMER_RESUME': {
          const timer = await resumeFocusTimer();
          sendResponse({ ok: true, timer });
          break;
        }
        case 'TIMER_STOP': {
          const timer = await stopFocusTimer();
          sendResponse({ ok: true, timer });
          break;
        }
        case 'TIMER_RESET': {
          const timer = await resetFocusTimer(message.payload?.minutes);
          sendResponse({ ok: true, timer });
          break;
        }

        case 'BLOCKER_TOGGLE': {
          const blocker = await saveBlockerState({ enabled: Boolean(message.payload?.enabled) });
          sendResponse({ ok: true, blocker });
          break;
        }
        case 'BLOCKER_ADD': {
          const blocker = await addBlockedDomain(
            message.payload?.domain,
            { duringFocusOnly: Boolean(message.payload?.duringFocusOnly) }
          );
          sendResponse({ ok: true, blocker });
          break;
        }
        case 'BLOCKER_REMOVE': {
          const blocker = await removeBlockedDomain(message.payload?.domain);
          sendResponse({ ok: true, blocker });
          break;
        }
        case 'REFRESH_BLOCKER': {
          await pullRemoteConfigCaches();
          const rules = await applyDynamicBlockRules();
          sendResponse({ ok: true, rules });
          break;
        }

        case 'SYNC_NOW': {
          await flushTrackingSegment();
          const result = await syncAll();
          sendResponse({ ok: true, result });
          break;
        }

        case 'AUTH_CHANGED': {
          await ensurePeriodicAlarms();
          if (message.authenticated) {
            await syncAll();
          } else {
            await flushPendingQueue();
          }
          sendResponse({ ok: true });
          break;
        }

        default:
          sendResponse({ ok: false, error: 'Unknown message type' });
      }
    } catch (err) {
      sendResponse({ ok: false, error: err.message });
    }
  })();

  return true; // Keep message channel open for async response
});
