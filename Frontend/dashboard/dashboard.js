import { api } from '../scripts/api.js';
import { getAuthState } from '../scripts/auth.js';
import {
  STORAGE_KEYS,
  formatDuration,
  getLocalDateString,
  getAnimalAssetPath,
  getStorage,
  setStorage
} from '../scripts/storage.js';

const VIEW_TITLES = {
  overview: ['Overview', 'Real-time productivity intelligence from your browsing & focus sessions'],
  analytics: ['Productivity Analytics', 'Domain breakdown, category distribution, and peak distraction hours'],
  adaptive: ['Adaptive Focus System', 'Transparent rule-based focus recommendations tailored from your history'],
  weekly: ['Weekly Behaviour Report', '7-day trends, scores, and week-over-week comparisons'],
  blocker: ['Website Blocker & Daily Limits', 'Manage distraction shields and daily domain allowances'],
  animals: ['Animal Productivity World', 'Your animal companion cast and earned productivity achievements']
};

const ANIMAL_CAST = [
  { key: 'panda', name: 'Panda', role: 'Studying & Deep Focus' },
  { key: 'rabbit', name: 'Rabbit', role: 'Reading & Documentation' },
  { key: 'fox', name: 'Fox', role: 'Working on Laptop' },
  { key: 'bear', name: 'Bear', role: 'Restful Break Sleeper' },
  { key: 'cat', name: 'Cat', role: 'Celebrates Completed Tasks' },
  { key: 'penguin', name: 'Penguin', role: 'Exercising & Energy' },
  { key: 'owl', name: 'Owl', role: 'Analysing Productivity' },
  { key: 'deer', name: 'Deer', role: 'Gardening & Mindful Calm' }
];

const charts = {};
let dashSelectedMinutes = 25;
let dashTimerState = null;
let dashClockInterval = null;
let currentWeekOffset = 0;
let latestRecommendations = null;

function formatClock(totalSeconds) {
  const secs = Math.max(0, Math.floor(totalSeconds));
  const m = String(Math.floor(secs / 60)).padStart(2, '0');
  const s = String(secs % 60).padStart(2, '0');
  return `${m}:${s}`;
}

function upsertChart(id, config) {
  if (typeof Chart === 'undefined') return;
  const canvas = document.getElementById(id);
  if (!canvas) return;
  if (charts[id]) {
    charts[id].destroy();
  }
  charts[id] = new Chart(canvas.getContext('2d'), config);
}

function switchView(viewName) {
  document.querySelectorAll('.nav-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.getAttribute('data-view') === viewName);
  });
  document.querySelectorAll('.view-section').forEach((sec) => {
    sec.classList.toggle('hidden', sec.id !== `view-${viewName}`);
  });
  const [title, sub] = VIEW_TITLES[viewName] || VIEW_TITLES.overview;
  document.getElementById('pageTitle').textContent = title;
  document.getElementById('pageSubtitle').textContent = sub;

  if (viewName === 'analytics') loadAnalyticsView();
  if (viewName === 'adaptive') loadAdaptiveView();
  if (viewName === 'weekly') loadWeeklyView();
  if (viewName === 'blocker') loadBlockerView();
  if (viewName === 'animals') loadAnimalsView();
}

function renderDashTimer(timer) {
  dashTimerState = timer;
  const clock = document.getElementById('dashTimerClock');
  const badge = document.getElementById('dashTimerBadge');
  const startBtn = document.getElementById('dashStartBtn');
  const pauseBtn = document.getElementById('dashPauseBtn');
  const resumeBtn = document.getElementById('dashResumeBtn');
  const stopBtn = document.getElementById('dashStopBtn');

  let rem = timer.remainingSeconds ?? dashSelectedMinutes * 60;
  if (timer.status === 'running' && timer.endTimeMs) {
    rem = Math.max(0, Math.ceil((timer.endTimeMs - Date.now()) / 1000));
  } else if (timer.status === 'idle') {
    rem = dashSelectedMinutes * 60;
  }
  clock.textContent = formatClock(rem);

  if (timer.status === 'running') {
    badge.textContent = 'Running';
    badge.className = 'badge badge-productive';
    startBtn.classList.add('hidden');
    pauseBtn.classList.remove('hidden');
    resumeBtn.classList.add('hidden');
    stopBtn.classList.remove('hidden');
  } else if (timer.status === 'paused') {
    badge.textContent = 'Paused';
    badge.className = 'badge badge-yellow';
    startBtn.classList.add('hidden');
    pauseBtn.classList.add('hidden');
    resumeBtn.classList.remove('hidden');
    stopBtn.classList.remove('hidden');
  } else {
    badge.textContent = 'Idle';
    badge.className = 'badge badge-neutral';
    startBtn.classList.remove('hidden');
    pauseBtn.classList.add('hidden');
    resumeBtn.classList.add('hidden');
    stopBtn.classList.add('hidden');
  }
}

function showAlert(msg, showLogin = false) {
  const el = document.getElementById('globalAlert');
  document.getElementById('globalAlertText').textContent = msg;
  document.getElementById('globalAlertAction').classList.toggle('hidden', !showLogin);
  el.classList.remove('hidden');
}

function hideAlert() {
  document.getElementById('globalAlert').classList.add('hidden');
}

async function loadOverviewView() {
  const today = getLocalDateString();
  const [statusRes, auth, storageData] = await Promise.all([
    chrome.runtime.sendMessage({ type: 'GET_STATUS' }),
    getAuthState(),
    getStorage([STORAGE_KEYS.SETTINGS_CACHE])
  ]);

  const settings = storageData[STORAGE_KEYS.SETTINGS_CACHE] || {};
  if (settings.theme) {
    document.documentElement.setAttribute('data-theme', settings.theme);
  }

  if (statusRes?.ok) {
    if (statusRes.timer.status !== 'idle') {
      dashSelectedMinutes = statusRes.timer.plannedMinutes || 25;
    }
    renderDashTimer(statusRes.timer);

    const qBadge = document.getElementById('pendingQueueBadge');
    if (statusRes.pendingCount > 0) {
      qBadge.textContent = `${statusRes.pendingCount} queued`;
      qBadge.classList.remove('hidden');
    } else {
      qBadge.classList.add('hidden');
    }
  }

  const animal = settings.favoriteAnimal || auth.user?.avatarAnimal || 'panda';
  document.getElementById('welcomeAnimalImg').src = getAnimalAssetPath(animal);
  document.getElementById('sidebarAnimal').src = getAnimalAssetPath(animal);

  if (!auth.isAuthenticated) {
    document.getElementById('sidebarUserName').textContent = 'Guest Mode';
    document.getElementById('sidebarStage').textContent = 'Local tracking active';
    document.getElementById('sidebarAuthBtn').classList.remove('hidden');
    document.getElementById('syncBadge').textContent = 'Local Only';
    showAlert(
      auth.expired
        ? 'Your session expired. Please sign in again to sync analytics and scores.'
        : 'Sign in to unlock MongoDB-backed analytics, adaptive focus insights, and weekly reports.',
      true
    );

    const local = statusRes?.dailyStats;
    if (local) {
      renderSplitChart(local.productiveSeconds, local.distractingSeconds, local.neutralSeconds);
    }
    return;
  }

  hideAlert();
  document.getElementById('sidebarUserName').textContent = auth.user?.name || 'SyncFocus User';
  document.getElementById('sidebarAuthBtn').classList.add('hidden');

  try {
    const [scoreData, todayAnalytics, weeklyData, recData, achData, userSettings] = await Promise.all([
      api.getTodayScore(today),
      api.getTodayAnalytics(today),
      api.getWeeklySummary(0, today),
      api.getFocusRecommendations(today),
      api.getAchievements(),
      api.getSettings()
    ]);

    if (userSettings?.settings) {
      await setStorage({ [STORAGE_KEYS.SETTINGS_CACHE]: userSettings.settings });
      document.documentElement.setAttribute('data-theme', userSettings.settings.theme || 'cream-pastel');
    }

    document.getElementById('syncBadge').textContent = 'Connected & Synced';
    document.getElementById('syncBadge').className = 'badge badge-productive';

    // Companion & Gamification
    const gam = achData.gamification || auth.user?.gamification || {};
    document.getElementById('welcomeHeading').textContent = `Welcome back, ${auth.user?.name || 'Friend'}!`;
    document.getElementById('welcomeStageBadge').textContent = `${gam.companionStage || 'Seedling'} • Level ${gam.level || 1}`;
    document.getElementById('sidebarStage').textContent = `${gam.companionStage || 'Seedling'} • ★ ${gam.stars || 0}`;
    document.getElementById('starsPill').textContent = `★ ${gam.stars || 0} Stars`;
    document.getElementById('pointsPill').textContent = `${gam.points || 0} Points`;
    document.getElementById('streakPill').textContent = `${gam.currentStreak || 0}-day Streak`;

    // Score card
    document.getElementById('overviewScoreNum').textContent = scoreData.insufficientData ? '--' : String(scoreData.score);
    const comp = scoreData.comparison || {};
    const compBadge = document.getElementById('scoreComparisonBadge');
    if (comp.hasYesterdayData && comp.delta !== null) {
      const sign = comp.delta > 0 ? '+' : '';
      compBadge.textContent = `${sign}${comp.delta} vs yesterday`;
      compBadge.className = comp.delta >= 0 ? 'badge badge-productive' : 'badge badge-distracting';
    } else {
      compBadge.textContent = scoreData.insufficientData ? 'Warming Up' : 'Today';
      compBadge.className = 'badge badge-lavender';
    }

    const bd = scoreData.breakdown || {};
    document.getElementById('scoreBreakdownMini').innerHTML = `
      <div class="breakdown-row"><span>Productive Ratio</span><strong>${bd.productiveRatioScore ?? 0} / 35</strong></div>
      <div class="breakdown-row"><span>Distraction Control</span><strong>${bd.distractionControlScore ?? 0} / 20</strong></div>
      <div class="breakdown-row"><span>Focus Completion</span><strong>${bd.focusCompletionScore ?? 0} / 20</strong></div>
      <div class="breakdown-row"><span>Daily Goal</span><strong>${bd.dailyGoalScore ?? 0} / 15</strong></div>
      <div class="breakdown-row"><span>Consistency</span><strong>${bd.consistencyScore ?? 0} / 10</strong></div>
    `;
    document.getElementById('scoreMainSuggestion').textContent = scoreData.suggestions?.[0] || '';

    // Focus Goal Progress
    const goalMins = userSettings?.settings?.dailyFocusGoalMinutes || 90;
    document.getElementById('todayFocusGoalText').textContent =
      `${todayAnalytics.totals.focusMinutes} / ${goalMins} min daily goal (${todayAnalytics.totals.completedFocusSessions} sessions)`;

    // Productive vs Distracting Split
    renderSplitChart(
      todayAnalytics.totals.productiveSeconds,
      todayAnalytics.totals.distractingSeconds,
      todayAnalytics.totals.neutralSeconds
    );
    document.getElementById('todayProdPctBadge').textContent = `${todayAnalytics.totals.productivityPercentage}% productive`;
    document.getElementById('todayTotalsRow').innerHTML = `
      <span>Prod: <strong>${formatDuration(todayAnalytics.totals.productiveSeconds)}</strong></span>
      <span>Dist: <strong>${formatDuration(todayAnalytics.totals.distractingSeconds)}</strong></span>
      <span>Neut: <strong>${formatDuration(todayAnalytics.totals.neutralSeconds)}</strong></span>
    `;

    // Adaptive Recs Preview
    latestRecommendations = recData;
    document.getElementById('overviewRecSummary').textContent =
      recData.explanations?.[0]?.reason || 'Collect more activity to unlock adaptive insights.';
    document.getElementById('overviewRecDetails').innerHTML = `
      <div class="clean-row"><span>Suggested Focus</span><strong>${recData.recommendedFocusMinutes} min</strong></div>
      <div class="clean-row"><span>Best Window</span><strong>${recData.recommendedStartTime}</strong></div>
    `;

    // Weekly Mini Chart
    upsertChart('overviewWeeklyChart', {
      type: 'bar',
      data: {
        labels: weeklyData.days.map((d) => d.dayName),
        datasets: [
          {
            label: 'Productive (min)',
            data: weeklyData.days.map((d) => d.productiveMinutes),
            backgroundColor: '#7CCFB3',
            borderRadius: 6
          },
          {
            label: 'Distracting (min)',
            data: weeklyData.days.map((d) => d.distractingMinutes),
            backgroundColor: '#F4978E',
            borderRadius: 6
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { position: 'bottom' } },
        scales: { y: { beginAtZero: true } }
      }
    });

    // Today's Top Sites & Achievements
    document.getElementById('todayVisitsCount').textContent = `${todayAnalytics.totals.totalVisits} visits`;
    const topSitesEl = document.getElementById('overviewTopSites');
    if (todayAnalytics.websites.length === 0) {
      topSitesEl.innerHTML = '<p class="subtitle">No websites tracked yet today.</p>';
    } else {
      topSitesEl.innerHTML = todayAnalytics.websites
        .slice(0, 4)
        .map(
          (w) => `
          <div class="clean-row">
            <span><strong>${w.domain}</strong> <span class="badge badge-${w.category}">${w.category}</span></span>
            <span>${formatDuration(w.totalSeconds)}</span>
          </div>`
        )
        .join('');
    }

    const achEl = document.getElementById('overviewAchievements');
    const unlocked = achData.achievements || [];
    achEl.innerHTML = unlocked.length
      ? unlocked.slice(0, 4).map((a) => `<span class="badge badge-yellow">★ ${a.title}</span>`).join('')
      : '<span class="subtitle">Complete your first focus session to unlock a badge!</span>';
  } catch (err) {
    document.getElementById('syncBadge').textContent = err.isNetworkError ? 'Backend Offline' : 'Sync Issue';
    document.getElementById('syncBadge').className = 'badge badge-peach';
    showAlert(err.message, err.isAuthError);
  }
}

function renderSplitChart(prodSec, distSec, neutSec) {
  const total = prodSec + distSec + neutSec;
  upsertChart('overviewSplitChart', {
    type: 'doughnut',
    data: {
      labels: ['Productive', 'Distracting', 'Neutral'],
      datasets: [
        {
          data: total > 0 ? [Math.round(prodSec / 60), Math.round(distSec / 60), Math.round(neutSec / 60)] : [1, 0, 0],
          backgroundColor: total > 0 ? ['#7CCFB3', '#F4978E', '#8ECAE6'] : ['#ECE6D9', '#ECE6D9', '#ECE6D9'],
          borderWidth: 0
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      cutout: '66%',
      plugins: { legend: { position: 'bottom' } }
    }
  });
}

async function loadAnalyticsView() {
  const rangeVal = document.getElementById('analyticsRangeSelect').value;
  const today = getLocalDateString();

  try {
    let summary;
    let trends;
    let websites;

    if (rangeVal === 'today') {
      const todayData = await api.getTodayAnalytics(today);
      summary = todayData.totals;
      websites = {
        mostVisited: todayData.mostVisited,
        mostProductive: todayData.mostProductive,
        mostDistracting: todayData.mostDistracting
      };
      trends = await api.getTrendsAnalytics(7, today);
      document.getElementById('analyticsPeriodBadge').textContent = `Today (${today})`;
    } else {
      const days = Number(rangeVal) || 7;
      const [overview, webData, trendData] = await Promise.all([
        api.getOverviewAnalytics(days, today),
        api.getWebsiteAnalytics(days, today),
        api.getTrendsAnalytics(days, today)
      ]);
      summary = overview.totals;
      websites = webData;
      trends = trendData;
      document.getElementById('analyticsPeriodBadge').textContent = `Last ${days} Days`;
    }

    document.getElementById('anaTotalTime').textContent = formatDuration(summary.totalSeconds);
    document.getElementById('anaProdTime').textContent = formatDuration(summary.productiveSeconds);
    document.getElementById('anaDistTime').textContent = formatDuration(summary.distractingSeconds);
    document.getElementById('anaNeutTime').textContent = formatDuration(summary.neutralSeconds);

    upsertChart('analyticsDailyChart', {
      type: 'bar',
      data: {
        labels: trends.dailyTrends.map((d) => d.date.slice(5)),
        datasets: [
          { label: 'Productive (m)', data: trends.dailyTrends.map((d) => d.productiveMinutes), backgroundColor: '#7CCFB3' },
          { label: 'Distracting (m)', data: trends.dailyTrends.map((d) => d.distractingMinutes), backgroundColor: '#F4978E' },
          { label: 'Neutral (m)', data: trends.dailyTrends.map((d) => d.neutralMinutes), backgroundColor: '#8ECAE6' }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        scales: { x: { stacked: true }, y: { stacked: true, beginAtZero: true } }
      }
    });

    const peakHour = trends.peakDistractionHours?.[0];
    document.getElementById('peakDistractionBadge').textContent = peakHour
      ? `Peak distraction: ${peakHour.label}`
      : 'No distraction spike';

    upsertChart('analyticsHourlyChart', {
      type: 'bar',
      data: {
        labels: trends.hourlyDistribution.map((h) => h.label),
        datasets: [
          {
            label: 'Productive (m)',
            data: trends.hourlyDistribution.map((h) => Math.round(h.productiveSeconds / 60)),
            backgroundColor: '#7CCFB3'
          },
          {
            label: 'Distracting (m)',
            data: trends.hourlyDistribution.map((h) => Math.round(h.distractingSeconds / 60)),
            backgroundColor: '#F4978E'
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        scales: { y: { beginAtZero: true } }
      }
    });

    const renderSiteList = (elId, list, emptyMsg) => {
      const el = document.getElementById(elId);
      if (!list || list.length === 0) {
        el.innerHTML = `<p class="subtitle">${emptyMsg}</p>`;
        return;
      }
      el.innerHTML = list
        .slice(0, 7)
        .map(
          (w) => `
          <div class="clean-row">
            <div>
              <strong>${w.domain}</strong>
              <div class="subtitle" style="font-size:11.5px;">${w.visitCount} visits • ${w.sharePercent}%</div>
            </div>
            <div style="display:flex; align-items:center; gap:6px;">
              <span>${formatDuration(w.totalSeconds)}</span>
              <select class="select cat-quick-select" data-domain="${w.domain}" style="width:auto; padding:3px 6px; font-size:11.5px;">
                <option value="productive" ${w.category === 'productive' ? 'selected' : ''}>Productive</option>
                <option value="neutral" ${w.category === 'neutral' ? 'selected' : ''}>Neutral</option>
                <option value="distracting" ${w.category === 'distracting' ? 'selected' : ''}>Distracting</option>
              </select>
            </div>
          </div>`
        )
        .join('');

      el.querySelectorAll('.cat-quick-select').forEach((sel) => {
        sel.addEventListener('change', async () => {
          await api.upsertCategory({
            domain: sel.getAttribute('data-domain'),
            category: sel.value,
            date: today
          });
          await chrome.runtime.sendMessage({ type: 'REFRESH_BLOCKER' });
          await loadAnalyticsView();
        });
      });
    };

    renderSiteList('mostVisitedList', websites.mostVisited, 'No visits recorded yet.');
    renderSiteList('mostProductiveList', websites.mostProductive, 'No productive sites recorded yet.');
    renderSiteList('mostDistractingList', websites.mostDistracting, 'No distracting sites recorded yet.');
  } catch (err) {
    showAlert(err.message, err.isAuthError);
  }
}

async function loadAdaptiveView() {
  const today = getLocalDateString();
  try {
    const rec = await api.getFocusRecommendations(today);
    latestRecommendations = rec;

    document.getElementById('adaptiveEngineBadge').textContent = rec.isOnboarding
      ? 'Onboarding Plan (Rule-Based)'
      : `Personalized (${rec.dataDaysCount} days analyzed)`;
    document.getElementById('adaptiveHeadline').textContent = rec.isOnboarding
      ? 'Starter Focus Recommendation'
      : `Best Focus Window: ${rec.recommendedStartTime}`;
    document.getElementById('recFocusMins').textContent = `${rec.recommendedFocusMinutes} min`;
    document.getElementById('recBreakMins').textContent = `${rec.recommendedBreakMinutes} min`;
    document.getElementById('recStartTime').textContent = rec.recommendedStartTime;
    document.getElementById('recBlockCount').textContent = `${rec.recommendedBlockDomains.length} site(s)`;

    document.getElementById('customRecFocus').value = rec.recommendedFocusMinutes;
    document.getElementById('customRecBreak').value = rec.recommendedBreakMinutes;
    document.getElementById('customRecDomains').value = rec.recommendedBlockDomains.join(', ');

    document.getElementById('recExplanationsList').innerHTML = (rec.explanations || [])
      .map(
        (ex) => `
        <div class="clean-row" style="flex-direction:column; align-items:flex-start;">
          <strong>${ex.topic}</strong>
          <span class="subtitle">${ex.reason}</span>
        </div>`
      )
      .join('');
  } catch (err) {
    showAlert(err.message, err.isAuthError);
  }
}

async function loadWeeklyView() {
  const today = getLocalDateString();
  try {
    const data = await api.getWeeklySummary(currentWeekOffset, today);
    document.getElementById('weeklyPeriodLabel').textContent = `${data.period.startDate} → ${data.period.endDate}`;
    document.getElementById('weeklyAvailabilityBadge').textContent = `${data.period.availableDaysCount} / 7 days recorded`;
    document.getElementById('prevWeekBtn').disabled = !data.navigation.canGoOlder;
    document.getElementById('nextWeekBtn').disabled = !data.navigation.canGoNewer;

    document.getElementById('wkScore').textContent =
      data.summary.weeklyScore !== null ? `${data.summary.weeklyScore}/100` : '--';
    document.getElementById('wkFocusTime').textContent = `${data.summary.totalFocusMinutes}m`;
    document.getElementById('wkSessions').textContent = String(data.summary.totalCompletedSessions);

    if (data.comparison.hasPreviousWeekData && data.comparison.scoreDelta !== null) {
      const sign = data.comparison.scoreDelta > 0 ? '+' : '';
      document.getElementById('wkComparison').textContent = `${sign}${data.comparison.scoreDelta} pts`;
    } else {
      document.getElementById('wkComparison').textContent = 'No prior week';
    }

    document.getElementById('wkBestDay').textContent = data.summary.mostProductiveDay
      ? `Most productive: ${data.summary.mostProductiveDay.dayName} (${data.summary.mostProductiveDay.date}) — Score ${data.summary.mostProductiveDay.productivityScore}`
      : 'Most productive: Insufficient data';

    document.getElementById('wkWorstDay').textContent = data.summary.leastProductiveDay
      ? `Least productive: ${data.summary.leastProductiveDay.dayName} (${data.summary.leastProductiveDay.date}) — Score ${data.summary.leastProductiveDay.productivityScore}`
      : 'Least productive: Need at least 2 scored days';

    document.getElementById('wkInsightsList').innerHTML = (data.insights || [])
      .map((ins) => `<div class="clean-row"><span>${ins}</span></div>`)
      .join('');

    const labels = data.days.map((d) => `${d.dayName} ${d.date.slice(5)}`);

    upsertChart('weeklyBarsChart', {
      type: 'bar',
      data: {
        labels,
        datasets: [
          { label: 'Productive (m)', data: data.days.map((d) => d.productiveMinutes), backgroundColor: '#7CCFB3' },
          { label: 'Neutral (m)', data: data.days.map((d) => d.neutralMinutes), backgroundColor: '#8ECAE6' },
          { label: 'Distracting (m)', data: data.days.map((d) => d.distractingMinutes), backgroundColor: '#F4978E' }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        scales: { x: { stacked: true }, y: { stacked: true, beginAtZero: true } }
      }
    });

    upsertChart('weeklyScoreTrendChart', {
      type: 'line',
      data: {
        labels,
        datasets: [
          {
            label: 'Productivity Score',
            data: data.days.map((d) => d.productivityScore),
            borderColor: '#8C7AE6',
            backgroundColor: 'rgba(140, 122, 230, 0.16)',
            fill: true,
            spanGaps: true,
            tension: 0.3
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        scales: { y: { min: 0, max: 100 } }
      }
    });

    upsertChart('weeklyProdDistChart', {
      type: 'bar',
      data: {
        labels,
        datasets: [
          { label: 'Productive (m)', data: data.days.map((d) => d.productiveMinutes), backgroundColor: '#7CCFB3', borderRadius: 6 },
          { label: 'Distracting (m)', data: data.days.map((d) => d.distractingMinutes), backgroundColor: '#F4978E', borderRadius: 6 }
        ]
      },
      options: { responsive: true, maintainAspectRatio: false, scales: { y: { beginAtZero: true } } }
    });

    upsertChart('weeklySessionsChart', {
      type: 'bar',
      data: {
        labels,
        datasets: [
          {
            label: 'Completed Sessions',
            data: data.days.map((d) => d.completedSessions),
            backgroundColor: '#A992E2',
            borderRadius: 6
          }
        ]
      },
      options: { responsive: true, maintainAspectRatio: false, scales: { y: { beginAtZero: true, ticks: { stepSize: 1 } } } }
    });
  } catch (err) {
    showAlert(err.message, err.isAuthError);
  }
}

async function loadBlockerView() {
  const today = getLocalDateString();
  try {
    const [statusRes, catData, limitsData] = await Promise.all([
      chrome.runtime.sendMessage({ type: 'GET_STATUS' }),
      api.getCategories(),
      api.getLimits(today)
    ]);

    document.getElementById('dashBlockerToggle').checked = statusRes?.blocker?.enabled !== false;

    const blockedRules = (catData.overrides || []).filter((c) => c.isBlocked || c.blockDuringFocus);
    const blockListEl = document.getElementById('dashBlockList');
    if (blockedRules.length === 0) {
      blockListEl.innerHTML = '<p class="subtitle">No websites added to your blocklist yet.</p>';
    } else {
      blockListEl.innerHTML = blockedRules
        .map(
          (r) => `
          <div class="clean-row">
            <div>
              <strong>${r.domain}</strong>
              <span class="badge ${r.isBlocked ? 'badge-distracting' : 'badge-lavender'}">
                ${r.isBlocked ? 'Always Blocked' : 'Focus Only'}
              </span>
            </div>
            <button type="button" class="btn btn-ghost btn-sm" data-unblock-id="${r.id}">Remove</button>
          </div>`
        )
        .join('');

      blockListEl.querySelectorAll('[data-unblock-id]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          await api.updateCategory(btn.getAttribute('data-unblock-id'), {
            isBlocked: false,
            blockDuringFocus: false
          });
          await chrome.runtime.sendMessage({ type: 'REFRESH_BLOCKER' });
          await loadBlockerView();
        });
      });
    }

    const limits = limitsData.limits || [];
    const limitsEl = document.getElementById('dashLimitsList');
    if (limits.length === 0) {
      limitsEl.innerHTML = '<p class="subtitle">No daily limits configured yet.</p>';
    } else {
      limitsEl.innerHTML = limits
        .map(
          (lim) => `
          <div class="clean-row" style="flex-direction:column; align-items:stretch;">
            <div style="display:flex; justify-content:space-between; align-items:center;">
              <strong>${lim.domain}</strong>
              <div style="display:flex; gap:8px; align-items:center;">
                <span class="subtitle">${lim.consumedMinutes}m / ${lim.dailyLimitMinutes}m (${lim.remainingMinutes}m left)</span>
                <button type="button" class="btn btn-ghost btn-sm" data-del-limit="${lim.id}">Delete</button>
              </div>
            </div>
            <div class="progress-track">
              <div class="progress-fill ${lim.isWarning || lim.isExceeded ? 'warn' : ''}" style="width:${lim.percentUsed}%"></div>
            </div>
          </div>`
        )
        .join('');

      limitsEl.querySelectorAll('[data-del-limit]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          await api.deleteLimit(btn.getAttribute('data-del-limit'));
          await chrome.runtime.sendMessage({ type: 'REFRESH_BLOCKER' });
          await loadBlockerView();
        });
      });
    }
  } catch (err) {
    showAlert(err.message, err.isAuthError);
  }
}

async function loadAnimalsView() {
  const castGrid = document.getElementById('animalCastGrid');
  castGrid.innerHTML = ANIMAL_CAST.map(
    (a) => `
    <div class="card animal-cast-card">
      <img src="${getAnimalAssetPath(a.key)}" alt="${a.name}">
      <strong>${a.name}</strong>
      <p class="subtitle" style="font-size:12px;">${a.role}</p>
    </div>`
  ).join('');

  try {
    const data = await api.getAchievements();
    const gam = data.gamification || {};
    document.getElementById('worldStageBadge').textContent = `${gam.companionStage || 'Seedling'} • Level ${gam.level || 1}`;
    document.getElementById('worldStarsBadge').textContent = `★ ${gam.stars || 0} Stars`;
    document.getElementById('worldPointsBadge').textContent = `${gam.points || 0} Points`;

    document.getElementById('achievementsGrid').innerHTML = (data.catalog || [])
      .map(
        (ach) => `
        <div class="card achievement-card ${ach.unlocked ? 'card-pastel-yellow' : 'locked'}">
          <img src="${getAnimalAssetPath(ach.animal)}" alt="${ach.animal}">
          <div>
            <span class="badge ${ach.unlocked ? 'badge-productive' : 'badge-neutral'}">
              ${ach.unlocked ? 'Unlocked' : 'Locked'} • ★${ach.starsAwarded}
            </span>
            <h4 style="margin:6px 0 3px;">${ach.title}</h4>
            <p class="subtitle" style="font-size:12px;">${ach.description}</p>
          </div>
        </div>`
      )
      .join('');
  } catch (err) {
    showAlert(err.message, err.isAuthError);
  }
}

document.addEventListener('DOMContentLoaded', async () => {
  // Navigation
  document.querySelectorAll('.nav-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchView(btn.getAttribute('data-view')));
  });

  document.getElementById('goToAdaptiveBtn').addEventListener('click', () => switchView('adaptive'));
  document.getElementById('goToWeeklyBtn').addEventListener('click', () => switchView('weekly'));

  // Timer controls
  document.querySelectorAll('.dash-preset').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.dash-preset').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      dashSelectedMinutes = Number(btn.getAttribute('data-mins')) || 25;
      document.getElementById('dashCustomMins').value = '';
      if (dashTimerState?.status === 'idle') {
        document.getElementById('dashTimerClock').textContent = formatClock(dashSelectedMinutes * 60);
      }
    });
  });

  document.getElementById('dashCustomMins').addEventListener('input', (e) => {
    const val = Number(e.target.value);
    if (val >= 1 && val <= 240) {
      document.querySelectorAll('.dash-preset').forEach((b) => b.classList.remove('active'));
      dashSelectedMinutes = val;
      if (dashTimerState?.status === 'idle') {
        document.getElementById('dashTimerClock').textContent = formatClock(dashSelectedMinutes * 60);
      }
    }
  });

  document.getElementById('dashStartBtn').addEventListener('click', async () => {
    const res = await chrome.runtime.sendMessage({
      type: 'TIMER_START',
      payload: { minutes: dashSelectedMinutes, mode: 'focus' }
    });
    if (res?.ok) renderDashTimer(res.timer);
  });

  document.getElementById('dashPauseBtn').addEventListener('click', async () => {
    const res = await chrome.runtime.sendMessage({ type: 'TIMER_PAUSE' });
    if (res?.ok) renderDashTimer(res.timer);
  });

  document.getElementById('dashResumeBtn').addEventListener('click', async () => {
    const res = await chrome.runtime.sendMessage({ type: 'TIMER_RESUME' });
    if (res?.ok) renderDashTimer(res.timer);
  });

  document.getElementById('dashStopBtn').addEventListener('click', async () => {
    const res = await chrome.runtime.sendMessage({ type: 'TIMER_STOP' });
    if (res?.ok) {
      renderDashTimer(res.timer);
      await loadOverviewView();
    }
  });

  document.getElementById('dashResetBtn').addEventListener('click', async () => {
    const res = await chrome.runtime.sendMessage({
      type: 'TIMER_RESET',
      payload: { minutes: dashSelectedMinutes }
    });
    if (res?.ok) renderDashTimer(res.timer);
  });

  // Analytics range change
  document.getElementById('analyticsRangeSelect').addEventListener('change', loadAnalyticsView);

  // Weekly navigation
  document.getElementById('prevWeekBtn').addEventListener('click', () => {
    currentWeekOffset += 1;
    loadWeeklyView();
  });
  document.getElementById('nextWeekBtn').addEventListener('click', () => {
    if (currentWeekOffset > 0) {
      currentWeekOffset -= 1;
      loadWeeklyView();
    }
  });

  // Adaptive Focus actions
  document.getElementById('startRecommendedBtn').addEventListener('click', async () => {
    const mins = latestRecommendations?.recommendedFocusMinutes || 25;
    const domains = latestRecommendations?.recommendedBlockDomains || [];
    const res = await chrome.runtime.sendMessage({
      type: 'TIMER_START',
      payload: { minutes: mins, mode: 'recommended', blockedDomains: domains }
    });
    if (res?.ok) {
      renderDashTimer(res.timer);
      switchView('overview');
    }
  });

  document.getElementById('applyBlockingBtn').addEventListener('click', async () => {
    try {
      await api.applyFocusRecommendations({
        blockDomains: latestRecommendations?.recommendedBlockDomains || [],
        focusMinutes: latestRecommendations?.recommendedFocusMinutes,
        breakMinutes: latestRecommendations?.recommendedBreakMinutes
      });
      await chrome.runtime.sendMessage({ type: 'REFRESH_BLOCKER' });
      alert('Recommended focus blocking applied!');
    } catch (err) {
      showAlert(err.message, err.isAuthError);
    }
  });

  document.getElementById('customizeRecForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const focusMinutes = Number(document.getElementById('customRecFocus').value);
      const breakMinutes = Number(document.getElementById('customRecBreak').value);
      const blockDomains = document
        .getElementById('customRecDomains')
        .value.split(',')
        .map((s) => s.trim())
        .filter(Boolean);

      await api.applyFocusRecommendations({ focusMinutes, breakMinutes, blockDomains });
      await chrome.runtime.sendMessage({ type: 'REFRESH_BLOCKER' });
      await loadAdaptiveView();
      alert('Custom focus plan saved and applied!');
    } catch (err) {
      showAlert(err.message, err.isAuthError);
    }
  });

  // Blocker & Limits forms
  document.getElementById('dashBlockerToggle').addEventListener('change', async (e) => {
    await chrome.runtime.sendMessage({
      type: 'BLOCKER_TOGGLE',
      payload: { enabled: e.target.checked }
    });
  });

  document.getElementById('dashAddBlockForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const domain = document.getElementById('dashBlockDomain').value.trim();
    const mode = document.getElementById('dashBlockMode').value;
    await api.upsertCategory({
      domain,
      category: 'distracting',
      isBlocked: mode === 'always',
      blockDuringFocus: mode === 'focus',
      date: getLocalDateString()
    });
    document.getElementById('dashBlockDomain').value = '';
    await chrome.runtime.sendMessage({ type: 'REFRESH_BLOCKER' });
    await loadBlockerView();
  });

  document.getElementById('dashAddLimitForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const domain = document.getElementById('dashLimitDomain').value.trim();
    const dailyLimitMinutes = Number(document.getElementById('dashLimitMinutes').value);
    await api.upsertLimit({ domain, dailyLimitMinutes, blockOnExceed: true });
    document.getElementById('dashLimitDomain').value = '';
    await chrome.runtime.sendMessage({ type: 'REFRESH_BLOCKER' });
    await loadBlockerView();
  });

  // Sync button
  document.getElementById('syncAllBtn').addEventListener('click', async () => {
    await chrome.runtime.sendMessage({ type: 'SYNC_NOW' });
    await loadOverviewView();
  });

  // Live timer clock tick
  dashClockInterval = setInterval(() => {
    if (dashTimerState?.status === 'running' && dashTimerState.endTimeMs) {
      const rem = Math.max(0, Math.ceil((dashTimerState.endTimeMs - Date.now()) / 1000));
      document.getElementById('dashTimerClock').textContent = formatClock(rem);
      if (rem === 0) loadOverviewView();
    }
  }, 1000);

  await loadOverviewView();
});

window.addEventListener('unload', () => {
  if (dashClockInterval) clearInterval(dashClockInterval);
});
