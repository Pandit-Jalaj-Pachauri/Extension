const Activity = require('../models/Activity');
const FocusSession = require('../models/FocusSession');
const UserSettings = require('../models/UserSettings');
const WebsiteCategory = require('../models/WebsiteCategory');
const categoryService = require('./categoryService');
const { getTodayDateString, getDateRange } = require('../utils/dateUtils');

function formatHourWindow(startHour, span = 2) {
  const formatH = (h) => {
    const normalized = ((h % 24) + 24) % 24;
    const period = normalized >= 12 ? 'PM' : 'AM';
    const hr12 = normalized % 12 === 0 ? 12 : normalized % 12;
    return `${hr12}:00 ${period}`;
  };
  return `${formatH(startHour)} - ${formatH(startHour + span)}`;
}

/**
 * Transparent, rule-based Adaptive Focus Recommendation Engine.
 * Analyses actual historical browsing and focus session logs over the last 14 days.
 * Returns onboarding guidance when insufficient historical data exists.
 */
async function generateRecommendations(userId, endDateInput) {
  const endDate = getTodayDateString(endDateInput);
  const dates = getDateRange(endDate, 14);
  const startDate = dates[0];

  const [activities, sessions, settings, userMap] = await Promise.all([
    Activity.find({ userId, date: { $gte: startDate, $lte: endDate } }).lean(),
    FocusSession.find({ userId, date: { $gte: startDate, $lte: endDate } }).lean(),
    UserSettings.findOne({ userId }).lean(),
    categoryService.getUserCategoryMap(userId)
  ]);

  const activeDays = new Set([
    ...activities.map((a) => a.date),
    ...sessions.map((s) => s.date)
  ]);
  const totalTrackedSeconds = activities.reduce((acc, a) => acc + (Number(a.durationSeconds) || 0), 0);

  // Insufficient historical data guard (< 20 min total tracked AND < 2 focus sessions)
  if (totalTrackedSeconds < 1200 && sessions.length < 2) {
    const defaultDuration = settings?.preferredFocusMinutes || 25;
    const defaultBreak = settings?.preferredBreakMinutes || 5;

    return {
      isOnboarding: true,
      engineType: 'rule-based',
      dataDaysCount: activeDays.size,
      analyzedSessionsCount: sessions.length,
      analyzedMinutes: Math.round(totalTrackedSeconds / 60),
      recommendedStartTime: '09:00 AM',
      recommendedStartHour: 9,
      recommendedFocusMinutes: defaultDuration,
      recommendedBreakMinutes: defaultBreak,
      recommendedBlockDomains: ['instagram.com', 'tiktok.com', 'x.com'],
      productivePeriods: [],
      distractedPeriods: [],
      explanations: [
        {
          topic: 'Onboarding Focus Plan',
          reason: `SyncFocus needs at least 20 minutes of browsing history or 2 focus sessions to personalize timing. Starting with a gentle ${defaultDuration}-minute focus / ${defaultBreak}-minute break rhythm.`
        },
        {
          topic: 'Starter Distraction Shield',
          reason: 'Common social feeds are suggested for optional focus blocking until your personal top distractions are measured.'
        }
      ]
    };
  }

  // 1. Hourly Productive & Distracting Aggregation
  const hourly = Array.from({ length: 24 }, (_, hour) => ({
    hour,
    productiveSeconds: 0,
    distractingSeconds: 0,
    neutralSeconds: 0
  }));

  const distractionByDomain = new Map();

  for (const act of activities) {
    const h = Math.min(23, Math.max(0, Number(act.hour) || 0));
    const cat = categoryService.resolveCategoryWithMap(act.domain, userMap);
    const secs = Number(act.durationSeconds) || 0;

    if (cat === 'productive') hourly[h].productiveSeconds += secs;
    else if (cat === 'distracting') {
      hourly[h].distractingSeconds += secs;
      distractionByDomain.set(act.domain, (distractionByDomain.get(act.domain) || 0) + secs);
    } else {
      hourly[h].neutralSeconds += secs;
    }
  }

  // Find best 2-hour productive window
  let bestProdWindow = { startHour: 9, netScore: -Infinity, productiveSeconds: 0 };
  let worstDistWindow = { startHour: 20, distractingSeconds: 0 };

  for (let h = 0; h < 23; h += 1) {
    const prod = hourly[h].productiveSeconds + hourly[h + 1].productiveSeconds;
    const dist = hourly[h].distractingSeconds + hourly[h + 1].distractingSeconds;
    const net = prod - dist * 0.5;
    if (prod > 0 && net > bestProdWindow.netScore) {
      bestProdWindow = { startHour: h, netScore: net, productiveSeconds: prod };
    }
    if (dist > worstDistWindow.distractingSeconds) {
      worstDistWindow = { startHour: h, distractingSeconds: dist };
    }
  }

  const productivePeriods = hourly
    .filter((h) => h.productiveSeconds >= 300)
    .sort((a, b) => b.productiveSeconds - a.productiveSeconds)
    .slice(0, 3)
    .map((h) => ({
      hour: h.hour,
      label: formatHourWindow(h.hour, 1),
      productiveMinutes: Math.round(h.productiveSeconds / 60)
    }));

  const distractedPeriods = hourly
    .filter((h) => h.distractingSeconds >= 180)
    .sort((a, b) => b.distractingSeconds - a.distractingSeconds)
    .slice(0, 3)
    .map((h) => ({
      hour: h.hour,
      label: formatHourWindow(h.hour, 1),
      distractingMinutes: Math.round(h.distractingSeconds / 60)
    }));

  // 2. Analyze Focus Session Completion & Duration
  const completed = sessions.filter((s) => s.status === 'completed');
  const interrupted = sessions.filter((s) => s.status === 'interrupted');
  const totalFinished = completed.length + interrupted.length;
  const completionRate = totalFinished > 0 ? completed.length / totalFinished : 1;

  const avgCompletedMinutes = completed.length
    ? completed.reduce((acc, s) => acc + (s.actualMinutes || s.plannedMinutes), 0) / completed.length
    : settings?.preferredFocusMinutes || 25;

  let recommendedFocusMinutes = 25;
  let durationReason = '';

  if (completed.length >= 2) {
    if (completionRate >= 0.8 && avgCompletedMinutes >= 35) {
      recommendedFocusMinutes = 45;
      durationReason = `You completed ${Math.round(completionRate * 100)}% of recent sessions with an average length of ${Math.round(avgCompletedMinutes)}m, showing strong stamina for 45-minute deep work blocks.`;
    } else if (completionRate >= 0.8 && avgCompletedMinutes >= 22) {
      recommendedFocusMinutes = 30;
      durationReason = `Your ${Math.round(completionRate * 100)}% completion rate on ~${Math.round(avgCompletedMinutes)}m sessions indicates you can step up smoothly to 30-minute focus blocks.`;
    } else if (completionRate < 0.55) {
      recommendedFocusMinutes = 15;
      durationReason = `${Math.round((1 - completionRate) * 100)}% of recent sessions ended early. Starting with 15-minute sprints helps rebuild uninterrupted momentum.`;
    } else {
      recommendedFocusMinutes = 25;
      durationReason = `A 25-minute Pomodoro block aligns well with your ${Math.round(avgCompletedMinutes)}m average completed focus duration.`;
    }
  } else {
    recommendedFocusMinutes = settings?.preferredFocusMinutes || 25;
    durationReason = `Based on your saved preference (${recommendedFocusMinutes}m) while more focus session history builds up.`;
  }

  const recommendedBreakMinutes = recommendedFocusMinutes >= 45 ? 10 : recommendedFocusMinutes >= 30 ? 7 : 5;

  // 3. Top Distraction Domains to Block
  const topDistracting = Array.from(distractionByDomain.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([domain, seconds]) => ({
      domain,
      minutes: Math.round(seconds / 60)
    }));

  const recommendedBlockDomains = topDistracting.map((d) => d.domain);

  const recommendedStartHour = bestProdWindow.productiveSeconds > 0 ? bestProdWindow.startHour : 9;
  const recommendedStartWindow = formatHourWindow(recommendedStartHour, 2);

  const explanations = [
    {
      topic: 'Best Time to Start Focus',
      reason:
        bestProdWindow.productiveSeconds > 0
          ? `You recorded ${Math.round(bestProdWindow.productiveSeconds / 60)} productive minutes during ${recommendedStartWindow} over the last ${activeDays.size} active day(s).`
          : `Default morning start (${recommendedStartWindow}) suggested until more hourly productive patterns emerge.`
    },
    {
      topic: 'Suggested Focus & Break Duration',
      reason: `${durationReason} Pair it with a ${recommendedBreakMinutes}-minute recovery break.`
    }
  ];

  if (topDistracting.length > 0) {
    const topSite = topDistracting[0];
    explanations.push({
      topic: 'Websites Recommended for Blocking',
      reason: `${topSite.domain} accounts for ${topSite.minutes} minutes of distracting browsing recently. Blocking your top ${topDistracting.length} distracting site(s) during focus protects concentration.`
    });
  }

  if (worstDistWindow.distractingSeconds > 300) {
    explanations.push({
      topic: 'Peak Distraction Alert',
      reason: `Distractions spike around ${formatHourWindow(worstDistWindow.startHour, 2)} (${Math.round(worstDistWindow.distractingSeconds / 60)}m). Enable Focus Blocker proactively before this window.`
    });
  }

  return {
    isOnboarding: false,
    engineType: 'rule-based',
    dataDaysCount: activeDays.size,
    analyzedSessionsCount: sessions.length,
    analyzedMinutes: Math.round(totalTrackedSeconds / 60),
    recommendedStartHour,
    recommendedStartTime: recommendedStartWindow,
    recommendedFocusMinutes,
    recommendedBreakMinutes,
    recommendedBlockDomains,
    topDistractingWebsites: topDistracting,
    productivePeriods,
    distractedPeriods,
    explanations
  };
}

async function applyRecommendation(userId, payload = {}) {
  const currentRec = await generateRecommendations(userId);
  const domainsToBlock = Array.isArray(payload.blockDomains) && payload.blockDomains.length > 0
    ? payload.blockDomains
    : currentRec.recommendedBlockDomains;

  const focusMinutes = Number(payload.focusMinutes) || currentRec.recommendedFocusMinutes;
  const breakMinutes = Number(payload.breakMinutes) || currentRec.recommendedBreakMinutes;

  const updatedRules = [];
  for (const rawDomain of domainsToBlock) {
    const clean = String(rawDomain || '').trim().toLowerCase().replace(/^www\./, '');
    if (!clean || !clean.includes('.')) continue;
    const rule = await WebsiteCategory.findOneAndUpdate(
      { userId, domain: clean },
      {
        $set: {
          blockDuringFocus: true,
          source: 'user'
        },
        $setOnInsert: {
          userId,
          domain: clean,
          category: 'distracting',
          isBlocked: false
        }
      },
      { upsert: true, new: true }
    );
    updatedRules.push(rule);
  }

  const settings = await UserSettings.findOneAndUpdate(
    { userId },
    {
      $set: {
        preferredFocusMinutes: Math.min(180, Math.max(5, focusMinutes)),
        preferredBreakMinutes: Math.min(60, Math.max(1, breakMinutes)),
        autoBlockDuringFocus: true
      }
    },
    { upsert: true, new: true }
  );

  return {
    applied: true,
    focusMinutes: settings.preferredFocusMinutes,
    breakMinutes: settings.preferredBreakMinutes,
    blockedDuringFocusDomains: updatedRules.map((r) => r.domain)
  };
}

module.exports = {
  generateRecommendations,
  applyRecommendation
};
