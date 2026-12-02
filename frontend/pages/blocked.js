import { getAnimalAssetPath } from '../scripts/storage.js';

document.addEventListener('DOMContentLoaded', async () => {
  const params = new URLSearchParams(window.location.search);
  const domain = params.get('domain') || 'this website';
  const reason = params.get('reason') || 'blocklist';

  document.getElementById('blockedDomain').textContent = domain;

  const badgeEl = document.getElementById('reasonBadge');
  const titleEl = document.getElementById('blockedTitle');
  const msgEl = document.getElementById('blockedMessage');
  const imgEl = document.getElementById('blockedAnimal');

  if (reason === 'focus') {
    badgeEl.textContent = 'Focus Session Shield';
    badgeEl.className = 'badge badge-productive';
    titleEl.textContent = 'Deep Work in Progress';
    msgEl.textContent = `${domain} is paused while your SyncFocus session is running. Stay with your study or work flow!`;
    imgEl.src = getAnimalAssetPath('fox');
  } else if (reason === 'limit') {
    badgeEl.textContent = 'Daily Limit Reached';
    badgeEl.className = 'badge badge-distracting';
    titleEl.textContent = 'Today’s Time Limit Complete';
    msgEl.textContent = `You have reached your configured daily time limit for ${domain}. It will unlock automatically tomorrow.`;
    imgEl.src = getAnimalAssetPath('bear');
  } else {
    badgeEl.textContent = 'Website Blocker';
    badgeEl.className = 'badge badge-lavender';
    titleEl.textContent = 'Website Blocked by SyncFocus';
    msgEl.textContent = `${domain} is on your active SyncFocus blocklist. You can manage your blocklist in Dashboard or Settings.`;
    imgEl.src = getAnimalAssetPath('deer');
  }

  try {
    const status = await chrome.runtime.sendMessage({ type: 'GET_STATUS' });
    if (status?.ok && status.timer?.status === 'running') {
      const box = document.getElementById('timerStatusBox');
      const rem = status.timer.remainingSeconds || 0;
      const m = String(Math.floor(rem / 60)).padStart(2, '0');
      const s = String(rem % 60).padStart(2, '0');
      document.getElementById('timerRemaining').textContent = `${m}:${s}`;
      box.classList.remove('hidden');
    }
  } catch {
    // Ignore if unavailable
  }

  document.getElementById('goBackBtn').addEventListener('click', () => {
    if (window.history.length > 1) {
      window.history.back();
    } else {
      window.close();
    }
  });

  document.getElementById('openDashboardBtn').addEventListener('click', () => {
    window.location.href = chrome.runtime.getURL('dashboard/dashboard.html');
  });
});
