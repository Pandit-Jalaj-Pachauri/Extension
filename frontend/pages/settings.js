import { api, getApiBaseUrl, setApiBaseUrl } from '../scripts/api.js';
import { getAuthState, logoutUser } from '../scripts/auth.js';
import {
  STORAGE_KEYS,
  getLocalDateString,
  getAnimalAssetPath,
  removeStorage,
  setStorage
} from '../scripts/storage.js';

function showBanner(message, type = 'success') {
  const banner = document.getElementById('statusBanner');
  banner.textContent = message;
  banner.className = `banner banner-${type}`;
  banner.classList.remove('hidden');
  setTimeout(() => banner.classList.add('hidden'), 4500);
}

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme || 'cream-pastel');
}

async function loadCategoriesUI() {
  const listEl = document.getElementById('categoryList');
  try {
    const data = await api.getCategories();
    await setStorage({ [STORAGE_KEYS.CATEGORIES_CACHE]: data });

    const items = data.overrides || [];
    if (items.length === 0) {
      listEl.innerHTML = '<p class="subtitle">No custom overrides yet. Default smart categories are active.</p>';
      return;
    }

    listEl.innerHTML = '';
    for (const item of items) {
      const row = document.createElement('div');
      row.className = 'list-row';
      row.innerHTML = `
        <div>
          <strong>${item.domain}</strong>
          <div class="subtitle" style="font-size:12px;">
            ${item.isBlocked ? 'Always blocked' : item.blockDuringFocus ? 'Blocked during focus' : 'Tracked only'}
          </div>
        </div>
        <div class="list-row-actions">
          <span class="badge badge-${item.category}">${item.category}</span>
          <button type="button" class="btn btn-ghost btn-sm" data-delete-cat="${item.id}">Remove</button>
        </div>
      `;
      listEl.appendChild(row);
    }

    listEl.querySelectorAll('[data-delete-cat]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          await api.deleteCategory(btn.getAttribute('data-delete-cat'), getLocalDateString());
          await chrome.runtime.sendMessage({ type: 'REFRESH_BLOCKER' });
          await loadCategoriesUI();
          showBanner('Website rule removed.');
        } catch (err) {
          showBanner(err.message, 'error');
        }
      });
    });
  } catch (err) {
    listEl.innerHTML = `<p class="subtitle">${err.message}</p>`;
  }
}

async function loadLimitsUI() {
  const listEl = document.getElementById('limitsList');
  try {
    const data = await api.getLimits(getLocalDateString());
    const limits = data.limits || [];
    await setStorage({ [STORAGE_KEYS.LIMITS_CACHE]: limits });

    if (limits.length === 0) {
      listEl.innerHTML = '<p class="subtitle">No daily website limits set yet.</p>';
      return;
    }

    listEl.innerHTML = '';
    for (const lim of limits) {
      const row = document.createElement('div');
      row.className = 'list-row';
      row.innerHTML = `
        <div style="flex:1;">
          <strong>${lim.domain}</strong>
          <div class="subtitle" style="font-size:12px;">
            ${lim.consumedMinutes}m used / ${lim.dailyLimitMinutes}m limit (${lim.remainingMinutes}m left)
          </div>
        </div>
        <div class="list-row-actions">
          <span class="badge ${lim.isExceeded ? 'badge-distracting' : 'badge-neutral'}">${lim.percentUsed}%</span>
          <button type="button" class="btn btn-ghost btn-sm" data-delete-limit="${lim.id}">Delete</button>
        </div>
      `;
      listEl.appendChild(row);
    }

    listEl.querySelectorAll('[data-delete-limit]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          await api.deleteLimit(btn.getAttribute('data-delete-limit'));
          await chrome.runtime.sendMessage({ type: 'REFRESH_BLOCKER' });
          await loadLimitsUI();
          showBanner('Daily limit deleted.');
        } catch (err) {
          showBanner(err.message, 'error');
        }
      });
    });
  } catch (err) {
    listEl.innerHTML = `<p class="subtitle">${err.message}</p>`;
  }
}

document.addEventListener('DOMContentLoaded', async () => {
  document.getElementById('apiBaseUrlInput').value = await getApiBaseUrl();

  const auth = await getAuthState();
  const summaryEl = document.getElementById('accountSummary');
  const loginLink = document.getElementById('loginLink');
  const registerLink = document.getElementById('registerLink');
  const logoutBtn = document.getElementById('logoutBtn');

  if (!auth.isAuthenticated) {
    summaryEl.textContent = auth.expired
      ? 'Your session expired. Please sign in again to manage synced settings.'
      : 'Not signed in. Sign in or create an account to save settings to MongoDB.';
    loginLink.classList.remove('hidden');
    registerLink.classList.remove('hidden');
  } else {
    summaryEl.textContent = `Signed in as ${auth.user?.name || 'User'} (${auth.user?.email || ''})`;
    logoutBtn.classList.remove('hidden');

    try {
      const { settings } = await api.getSettings();
      if (settings) {
        await setStorage({ [STORAGE_KEYS.SETTINGS_CACHE]: settings });
        applyTheme(settings.theme);
        document.getElementById('headerAnimal').src = getAnimalAssetPath(settings.favoriteAnimal);
        document.getElementById('dailyFocusGoalMinutes').value = settings.dailyFocusGoalMinutes ?? 90;
        document.getElementById('preferredFocusMinutes').value = settings.preferredFocusMinutes ?? 25;
        document.getElementById('preferredBreakMinutes').value = settings.preferredBreakMinutes ?? 5;
        document.getElementById('idleThresholdSeconds').value = settings.idleThresholdSeconds ?? 60;
        document.getElementById('themeSelect').value = settings.theme || 'cream-pastel';
        document.getElementById('animalSelect').value = settings.favoriteAnimal || 'panda';
        document.getElementById('blockerEnabled').checked = settings.blockerEnabled !== false;
        document.getElementById('autoBlockDuringFocus').checked = settings.autoBlockDuringFocus !== false;
        document.getElementById('gamificationEnabled').checked = settings.gamificationEnabled !== false;
        document.getElementById('notifFocusComplete').checked = settings.notifications?.focusComplete !== false;
        document.getElementById('notifLimitWarning').checked = settings.notifications?.limitWarning !== false;
        document.getElementById('notifLimitReached').checked = settings.notifications?.limitReached !== false;
        document.getElementById('notifDailySummary').checked = Boolean(settings.notifications?.dailySummary);
      }
      await Promise.all([loadCategoriesUI(), loadLimitsUI()]);
    } catch (err) {
      showBanner(err.message, 'warning');
    }
  }

  document.getElementById('preferencesForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const payload = {
        dailyFocusGoalMinutes: Number(document.getElementById('dailyFocusGoalMinutes').value),
        preferredFocusMinutes: Number(document.getElementById('preferredFocusMinutes').value),
        preferredBreakMinutes: Number(document.getElementById('preferredBreakMinutes').value),
        idleThresholdSeconds: Number(document.getElementById('idleThresholdSeconds').value),
        theme: document.getElementById('themeSelect').value,
        favoriteAnimal: document.getElementById('animalSelect').value
      };
      const { settings } = await api.updateSettings(payload);
      await setStorage({ [STORAGE_KEYS.SETTINGS_CACHE]: settings });
      applyTheme(settings.theme);
      document.getElementById('headerAnimal').src = getAnimalAssetPath(settings.favoriteAnimal);
      showBanner('Preferences saved!');
    } catch (err) {
      showBanner(err.message, 'error');
    }
  });

  document.getElementById('saveTogglesBtn').addEventListener('click', async () => {
    try {
      const payload = {
        blockerEnabled: document.getElementById('blockerEnabled').checked,
        autoBlockDuringFocus: document.getElementById('autoBlockDuringFocus').checked,
        gamificationEnabled: document.getElementById('gamificationEnabled').checked,
        notifications: {
          focusComplete: document.getElementById('notifFocusComplete').checked,
          limitWarning: document.getElementById('notifLimitWarning').checked,
          limitReached: document.getElementById('notifLimitReached').checked,
          dailySummary: document.getElementById('notifDailySummary').checked
        }
      };
      const { settings } = await api.updateSettings(payload);
      await setStorage({ [STORAGE_KEYS.SETTINGS_CACHE]: settings });
      await chrome.runtime.sendMessage({
        type: 'BLOCKER_TOGGLE',
        payload: { enabled: settings.blockerEnabled }
      });
      showBanner('Notification and blocker settings saved!');
    } catch (err) {
      showBanner(err.message, 'error');
    }
  });

  document.getElementById('categoryForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api.upsertCategory({
        domain: document.getElementById('catDomain').value.trim(),
        category: document.getElementById('catType').value,
        isBlocked: document.getElementById('catAlwaysBlock').checked,
        blockDuringFocus: document.getElementById('catFocusBlock').checked,
        date: getLocalDateString()
      });
      document.getElementById('catDomain').value = '';
      await chrome.runtime.sendMessage({ type: 'REFRESH_BLOCKER' });
      await loadCategoriesUI();
      showBanner('Website category & blocking rule saved!');
    } catch (err) {
      showBanner(err.message, 'error');
    }
  });

  document.getElementById('limitForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api.upsertLimit({
        domain: document.getElementById('limitDomain').value.trim(),
        dailyLimitMinutes: Number(document.getElementById('limitMinutes').value),
        blockOnExceed: document.getElementById('limitBlockOnExceed').checked
      });
      document.getElementById('limitDomain').value = '';
      await chrome.runtime.sendMessage({ type: 'REFRESH_BLOCKER' });
      await loadLimitsUI();
      showBanner('Daily website limit saved!');
    } catch (err) {
      showBanner(err.message, 'error');
    }
  });

  document.getElementById('saveApiUrlBtn').addEventListener('click', async () => {
    const saved = await setApiBaseUrl(document.getElementById('apiBaseUrlInput').value);
    showBanner(`Backend API URL updated to ${saved}`);
  });

  document.getElementById('syncNowBtn').addEventListener('click', async () => {
    const res = await chrome.runtime.sendMessage({ type: 'SYNC_NOW' });
    if (res?.ok) showBanner('Local activity & settings synchronized!');
    else showBanner(res?.error || 'Sync failed.', 'error');
  });

  logoutBtn.addEventListener('click', async () => {
    await logoutUser();
    window.location.href = chrome.runtime.getURL('pages/login.html');
  });

  document.getElementById('exportDataBtn').addEventListener('click', async () => {
    try {
      const exported = await api.exportData();
      const blob = new Blob([JSON.stringify(exported, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `syncfocus-export-${getLocalDateString()}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showBanner('Your data export has been downloaded.');
    } catch (err) {
      showBanner(err.message, 'error');
    }
  });

  document.getElementById('deleteAccountBtn').addEventListener('click', async () => {
    const confirmed = window.confirm(
      'Are you sure you want to permanently delete your SyncFocus account and ALL recorded productivity data? This cannot be undone.'
    );
    if (!confirmed) return;

    try {
      await api.deleteAccount();
      await removeStorage([
        STORAGE_KEYS.AUTH_TOKEN,
        STORAGE_KEYS.AUTH_USER,
        STORAGE_KEYS.PENDING_ACTIVITIES,
        STORAGE_KEYS.PENDING_SESSIONS,
        STORAGE_KEYS.LOCAL_DAILY_STATS,
        STORAGE_KEYS.CATEGORIES_CACHE,
        STORAGE_KEYS.LIMITS_CACHE,
        STORAGE_KEYS.SETTINGS_CACHE
      ]);
      window.location.href = chrome.runtime.getURL('pages/register.html');
    } catch (err) {
      showBanner(err.message, 'error');
    }
  });
});
