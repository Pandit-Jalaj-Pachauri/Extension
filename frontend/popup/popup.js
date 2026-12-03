import { api } from '../scripts/api.js';
import { getAuthState } from '../scripts/auth.js';
import {
  STORAGE_KEYS,
  formatDuration,
  getLocalDateString,
  getAnimalAssetPath,
  getStorage
} from '../scripts/storage.js';

let selectedMinutes = 25;
let countdownInterval = null;
let currentTimerState = null;

function formatClock(totalSeconds) {
  const secs = Math.max(0, Math.floor(totalSeconds));
  const m = String(Math.floor(secs / 60)).padStart(2, '0');
  const s = String(secs % 60).padStart(2, '0');
  return `${m}:${s}`;
}

function renderTimerUI(timer, favoriteAnimal = 'panda') {
  currentTimerState = timer;
  const display = document.getElementById('timerDisplay');
  const badge = document.getElementById('timerStatusBadge');
  const startBtn = document.getElementById('startTimerBtn');
  const pauseBtn = document.getElementById('pauseTimerBtn');
  const resumeBtn = document.getElementById('resumeTimerBtn');
  const stopBtn = document.getElementById('stopTimerBtn');
  const animalImg = document.getElementById('popupAnimal');

  let remaining = timer.remainingSeconds ?? selectedMinutes * 60;
  if (timer.status === 'running' && timer.endTimeMs) {
    remaining = Math.max(0, Math.ceil((timer.endTimeMs - Date.now()) / 1000));
  } else if (timer.status === 'idle') {
    remaining = selectedMinutes * 60;
  }

  display.textContent = formatClock(remaining);

  if (timer.status === 'running') {
    badge.textContent = 'Focusing';
    badge.className = 'badge badge-productive';
    startBtn.classList.add('hidden');
    pauseBtn.classList.remove('hidden');
    resumeBtn.classList.add('hidden');
    stopBtn.classList.remove('hidden');
    animalImg.src = getAnimalAssetPath(favoriteAnimal, 'fox');
  } else if (timer.status === 'paused') {
    badge.textContent = 'Paused';
    badge.className = 'badge badge-yellow';
    startBtn.classList.add('hidden');
    pauseBtn.classList.add('hidden');
    resumeBtn.classList.remove('hidden');
    stopBtn.classList.remove('hidden');
    animalImg.src = getAnimalAssetPath(favoriteAnimal, 'bear');
  } else {
    badge.textContent = 'Idle';
    badge.className = 'badge badge-neutral';
    startBtn.classList.remove('hidden');
    pauseBtn.classList.add('hidden');
    resumeBtn.classList.add('hidden');
    stopBtn.classList.add('hidden');
    animalImg.src = getAnimalAssetPath(favoriteAnimal);
  }
}

function renderLocalSummary(dailyStats) {
  if (!dailyStats) return;
  document.getElementById('totalTimeText').textContent = `${formatDuration(dailyStats.totalSeconds)} total`;
  document.getElementById('prodTimeText').textContent = formatDuration(dailyStats.productiveSeconds);
  document.getElementById('distTimeText').textContent = formatDuration(dailyStats.distractingSeconds);
  document.getElementById('neutTimeText').textContent = formatDuration(dailyStats.neutralSeconds);
}

function renderLimits(limitsCache, dailyStats) {
  const container = document.getElementById('popupLimitsList');
  if (!Array.isArray(limitsCache) || limitsCache.length === 0) {
    container.innerHTML = '<span class="mini-subtext">No daily limits set yet.</span>';
    return;
  }

  container.innerHTML = '';
  for (const lim of limitsCache.slice(0, 3)) {
    const localSecs = dailyStats?.domains?.[lim.domain]?.seconds || 0;
    const consumedSecs = Math.max(localSecs, lim.consumedSeconds || 0);
    const limitSecs = (lim.dailyLimitMinutes || 1) * 60;
    const pct = Math.min(100, Math.round((consumedSecs / limitSecs) * 100));
    const remMins = Math.max(0, Math.round((limitSecs - consumedSecs) / 60));

    const item = document.createElement('div');
    item.className = 'limit-mini-item';
    item.innerHTML = `
      <div class="limit-mini-top">
        <strong>${lim.domain}</strong>
        <span>${Math.round(consumedSecs / 60)}m / ${lim.dailyLimitMinutes}m (${remMins}m left)</span>
      </div>
      <div class="progress-track">
        <div class="progress-fill ${pct >= (lim.warnAtPercent || 80) ? 'warn' : ''}" style="width:${pct}%"></div>
      </div>
    `;
    container.appendChild(item);
  }
}

async function refreshPopup() {
  const [statusRes, auth, storageData] = await Promise.all([
    chrome.runtime.sendMessage({ type: 'GET_STATUS' }),
    getAuthState(),
    getStorage([STORAGE_KEYS.LIMITS_CACHE, STORAGE_KEYS.SETTINGS_CACHE])
  ]);

  const settings = storageData[STORAGE_KEYS.SETTINGS_CACHE] || {};
  if (settings.theme) {
    document.documentElement.setAttribute('data-theme', settings.theme);
  }
  const favoriteAnimal = settings.favoriteAnimal || auth.user?.avatarAnimal || 'panda';

  if (statusRes?.ok) {
    document.getElementById('activeDomainPill').textContent = statusRes.activeDomain || 'Chrome Tab';
    if (statusRes.timer.status !== 'idle') {
      selectedMinutes = statusRes.timer.plannedMinutes || 25;
    } else if (settings.preferredFocusMinutes) {
      selectedMinutes = settings.preferredFocusMinutes;
    }

    renderTimerUI(statusRes.timer, favoriteAnimal);
    renderLocalSummary(statusRes.dailyStats);

    const blocker = statusRes.blocker || {};
    const totalRules =
      (blocker.blockedDomains?.length || 0) +
      (blocker.focusBlockedDomains?.length || 0) +
      (blocker.limitBlockedDomains?.length || 0);

    document.getElementById('blockerToggle').checked = blocker.enabled !== false;
    document.getElementById('blockerToggleLabel').textContent = blocker.enabled !== false ? 'On' : 'Off';
    document.getElementById('blockerToggleLabel').className =
      blocker.enabled !== false ? 'badge badge-productive' : 'badge badge-neutral';
    document.getElementById('blockerStatusText').textContent =
      totalRules > 0 ? `${totalRules} domain rule(s) active` : 'No blocked sites configured';

    document.getElementById('syncStatusText').textContent =
      statusRes.pendingCount > 0 ? `${statusRes.pendingCount} queued` : 'Synced';

    renderLimits(storageData[STORAGE_KEYS.LIMITS_CACHE], statusRes.dailyStats);
  }

  const authNotice = document.getElementById('authNotice');
  if (!auth.isAuthenticated) {
    authNotice.classList.remove('hidden');
    document.getElementById('authNoticeText').textContent = auth.expired
      ? 'Session expired. Sign in again.'
      : 'Sign in to sync analytics & score.';
    document.getElementById('scoreValue').textContent = '--';
    document.getElementById('scoreTag').textContent = 'Local Mode';
    document.getElementById('scoreSubtext').textContent = 'Local activity tracking is active';
  } else {
    authNotice.classList.add('hidden');
    try {
      const today = getLocalDateString();
      const [scoreData, todayAnalytics] = await Promise.all([
        api.getTodayScore(today),
        api.getTodayAnalytics(today)
      ]);

      if (scoreData.insufficientData) {
        document.getElementById('scoreValue').textContent = '--';
        document.getElementById('scoreTag').textContent = 'Warming Up';
        document.getElementById('scoreSubtext').textContent =
          'Need 5+ min activity or 1 focus session';
      } else {
        document.getElementById('scoreValue').textContent = String(scoreData.score);
        document.getElementById('scoreTag').textContent =
          scoreData.score >= 75 ? 'Great Flow' : scoreData.score >= 50 ? 'Steady' : 'Needs Focus';
        document.getElementById('scoreTag').className =
          scoreData.score >= 75 ? 'badge badge-productive' : scoreData.score >= 50 ? 'badge badge-lavender' : 'badge badge-distracting';
        document.getElementById('scoreSubtext').textContent =
          scoreData.suggestions?.[0] || 'Keep up your mindful momentum!';
      }

      if (todayAnalytics?.totals) {
        const localTotal = statusRes?.dailyStats?.totalSeconds || 0;
        if (todayAnalytics.totals.totalSeconds >= localTotal) {
          renderLocalSummary(todayAnalytics.totals);
        }
      }
    } catch (err) {
      document.getElementById('scoreTag').textContent = err.isNetworkError ? 'Offline' : 'Auth Issue';
      document.getElementById('scoreSubtext').textContent = err.message;
    }
  }
}

document.addEventListener('DOMContentLoaded', async () => {
  await refreshPopup();

  countdownInterval = setInterval(() => {
    if (currentTimerState?.status === 'running' && currentTimerState.endTimeMs) {
      const rem = Math.max(0, Math.ceil((currentTimerState.endTimeMs - Date.now()) / 1000));
      document.getElementById('timerDisplay').textContent = formatClock(rem);
      if (rem === 0) {
        refreshPopup();
      }
    }
  }, 1000);

  document.querySelectorAll('.preset-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.preset-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      selectedMinutes = Number(btn.getAttribute('data-mins')) || 25;
      document.getElementById('customMins').value = '';
      if (currentTimerState?.status === 'idle') {
        document.getElementById('timerDisplay').textContent = formatClock(selectedMinutes * 60);
      }
    });
  });

  document.getElementById('customMins').addEventListener('input', (e) => {
    const val = Number(e.target.value);
    if (val >= 1 && val <= 240) {
      document.querySelectorAll('.preset-btn').forEach((b) => b.classList.remove('active'));
      selectedMinutes = val;
      if (currentTimerState?.status === 'idle') {
        document.getElementById('timerDisplay').textContent = formatClock(selectedMinutes * 60);
      }
    }
  });

  document.getElementById('startTimerBtn').addEventListener('click', async () => {
    const res = await chrome.runtime.sendMessage({
      type: 'TIMER_START',
      payload: { minutes: selectedMinutes, mode: 'focus' }
    });
    if (res?.ok) renderTimerUI(res.timer);
  });

  document.getElementById('pauseTimerBtn').addEventListener('click', async () => {
    const res = await chrome.runtime.sendMessage({ type: 'TIMER_PAUSE' });
    if (res?.ok) renderTimerUI(res.timer);
  });

  document.getElementById('resumeTimerBtn').addEventListener('click', async () => {
    const res = await chrome.runtime.sendMessage({ type: 'TIMER_RESUME' });
    if (res?.ok) renderTimerUI(res.timer);
  });

  document.getElementById('stopTimerBtn').addEventListener('click', async () => {
    const res = await chrome.runtime.sendMessage({ type: 'TIMER_STOP' });
    if (res?.ok) {
      renderTimerUI(res.timer);
      await refreshPopup();
    }
  });

  document.getElementById('resetTimerBtn').addEventListener('click', async () => {
    const res = await chrome.runtime.sendMessage({
      type: 'TIMER_RESET',
      payload: { minutes: selectedMinutes }
    });
    if (res?.ok) renderTimerUI(res.timer);
  });

  document.getElementById('blockerToggle').addEventListener('change', async (e) => {
    await chrome.runtime.sendMessage({
      type: 'BLOCKER_TOGGLE',
      payload: { enabled: e.target.checked }
    });
    await refreshPopup();
  });

  document.getElementById('openDashboardBtn').addEventListener('click', () => {
    chrome.tabs.create({ url: chrome.runtime.getURL('dashboard/dashboard.html') });
  });

  document.getElementById('openSettingsBtn').addEventListener('click', () => {
    chrome.tabs.create({ url: chrome.runtime.getURL('pages/settings.html') });
  });

  document.getElementById('signInBtn').addEventListener('click', () => {
    chrome.tabs.create({ url: chrome.runtime.getURL('pages/login.html') });
  });
});

window.addEventListener('unload', () => {
  if (countdownInterval) clearInterval(countdownInterval);
});
