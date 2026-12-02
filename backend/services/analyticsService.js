const Activity = require('../models/Activity');
const DailyProductivity = require('../models/DailyProductivity');
const FocusSession = require('../models/FocusSession');
const categoryService = require('./categoryService');
const { getTodayDateString, getDateRange, isValidDateString } = require('../utils/dateUtils');

/**
 * Recompute DailyProductivity snapshot for a user on a given YYYY-MM-DD date.
 * Always resolves domains using the user's current WebsiteCategory rules so
 * category updates immediately propagate into analytics.
 */
async function recalculateDailyProductivity(userId, dateStr) {
  const targetDate = getTodayDateString(dateStr);
  const [activities, sessions, userMap] = await Promise.all([
    Activity.find({ userId, date: targetDate }).lean(),
    FocusSession.find({ userId, date: targetDate }).lean(),
    categoryService.getUserCategoryMap(userId)
  ]);

  let productiveSeconds = 0;
  let distractingSeconds = 0;
  let neutralSeconds = 0;
  let totalVisits = 0;

  const domainStats = new Map();
  const hourlyMap = new Map();
  for (let h = 0; h < 24; h += 1) {
    hourlyMap.set(h, { hour: h, productiveSeconds: 0, distractingSeconds: 0, neutralSeconds: 0 });
  }

  for (const act of activities) {
    const category = categoryService.resolveCategoryWithMap(act.domain, userMap);
    const secs = Number(act.durationSeconds) || 0;
    const visits = Number(act.visitCount) || 0;

    if (category === 'productive') productiveSeconds += secs;
    else if (category === 'distracting') distractingSeconds += secs;
    else neutralSeconds += secs;

    totalVisits += visits;

    const existing = domainStats.get(act.domain) || {
      domain: act.domain,
      category,
      seconds: 0,
      visits: 0
    };
    existing.seconds += secs;
    existing.visits += visits;
    domainStats.set(act.domain, existing);

    const hr = Math.min(23, Math.max(0, Number(act.hour) || 0));
    const hourEntry = hourlyMap.get(hr);
    if (category === 'productive') hourEntry.productiveSeconds += secs;
    else if (category === 'distracting') hourEntry.distractingSeconds += secs;
    else hourEntry.neutralSeconds += secs;
  }

  const totalSeconds = productiveSeconds + distractingSeconds + neutralSeconds;

  let focusMinutes = 0;
  let completedFocusSessions = 0;
  let startedFocusSessions = 0;

  for (const sess of sessions) {
    if (sess.status !== 'cancelled') {
      startedFocusSessions += 1;
    }
    if (sess.status === 'completed') {
      completedFocusSessions += 1;
      focusMinutes += Number(sess.actualMinutes || sess.plannedMinutes || 0);
    } else if (sess.status === 'interrupted') {
      focusMinutes += Number(sess.actualMinutes || 0);
    }
  }

  const topDomains = Array.from(domainStats.values())
    .sort((a, b) => b.seconds - a.seconds)
    .slice(0, 15);

  const hourlyBreakdown = Array.from(hourlyMap.values());

  const summary = await DailyProductivity.findOneAndUpdate(
    { userId, date: targetDate },
    {
      $set: {
        productiveSeconds,
        distractingSeconds,
        neutralSeconds,
        totalSeconds,
        totalVisits,
        focusMinutes: Math.round(focusMinutes),
        completedFocusSessions,
        startedFocusSessions,
        topDomains,
        hourlyBreakdown,
        lastCalculatedAt: new Date()
      }
    },
    { upsert: true, new: true }
  ).lean();

  return summary;
}

function computeHourlyAggregates(activities, userMap) {
  const hours = Array.from({ length: 24 }, (_, hour) => ({
    hour,
    label: `${String(hour).padStart(2, '0')}:00`,
    productiveSeconds: 0,
    distractingSeconds: 0,
    neutralSeconds: 0,
    totalSeconds: 0
  }));

  for (const act of activities) {
    const h = Math.min(23, Math.max(0, Number(act.hour) || 0));
    const cat = categoryService.resolveCategoryWithMap(act.domain, userMap);
    const secs = Number(act.durationSeconds) || 0;
    hours[h].totalSeconds += secs;
    if (cat === 'productive') hours[h].productiveSeconds += secs;
    else if (cat === 'distracting') hours[h].distractingSeconds += secs;
    else hours[h].neutralSeconds += secs;
  }

  return hours;
}

function buildWebsiteBreakdown(activities, userMap) {
  const domainMap = new Map();
  let totalSeconds = 0;

  for (const act of activities) {
    const cat = categoryService.resolveCategoryWithMap(act.domain, userMap);
    const secs = Number(act.durationSeconds) || 0;
    const visits = Number(act.visitCount) || 0;
    totalSeconds += secs;

    const item = domainMap.get(act.domain) || {
      domain: act.domain,
      category: cat,
      totalSeconds: 0,
      totalMinutes: 0,
      visitCount: 0,
      sharePercent: 0
    };
    item.totalSeconds += secs;
    item.visitCount += visits;
    domainMap.set(act.domain, item);
  }

  const allWebsites = Array.from(domainMap.values())
    .map((item) => ({
      ...item,
      totalMinutes: Math.round((item.totalSeconds / 60) * 10) / 10,
      sharePercent: totalSeconds > 0 ? Math.round((item.totalSeconds / totalSeconds) * 1000) / 10 : 0
    }))
    .sort((a, b) => b.totalSeconds - a.totalSeconds);

  return {
    totalSeconds,
    allWebsites,
    mostVisited: [...allWebsites].sort((a, b) => b.visitCount - a.visitCount).slice(0, 10),
    mostProductive: allWebsites.filter((w) => w.category === 'productive').slice(0, 10),
    mostDistracting: allWebsites.filter((w) => w.category === 'distracting').slice(0, 10),
    neutralWebsites: allWebsites.filter((w) => w.category === 'neutral').slice(0, 10)
  };
}

async function getTodayAnalytics(userId, dateInput) {
  const targetDate = getTodayDateString(dateInput);
  const [summary, activities, userMap] = await Promise.all([
    recalculateDailyProductivity(userId, targetDate),
    Activity.find({ userId, date: targetDate }).lean(),
    categoryService.getUserCategoryMap(userId)
  ]);

  const websites = buildWebsiteBreakdown(activities, userMap);
  const hourly = computeHourlyAggregates(activities, userMap);

  const totalSeconds = summary.totalSeconds || 0;
  const productivityPercentage =
    totalSeconds > 0 ? Math.round((summary.productiveSeconds / totalSeconds) * 1000) / 10 : 0;

  const peakDistractionHours = [...hourly]
    .filter((h) => h.distractingSeconds > 0)
    .sort((a, b) => b.distractingSeconds - a.distractingSeconds)
    .slice(0, 3);

  const peakProductiveHours = [...hourly]
    .filter((h) => h.productiveSeconds > 0)
    .sort((a, b) => b.productiveSeconds - a.productiveSeconds)
    .slice(0, 3);

  return {
    date: targetDate,
    hasData: totalSeconds > 0 || summary.completedFocusSessions > 0,
    totals: {
      totalSeconds: summary.totalSeconds,
      productiveSeconds: summary.productiveSeconds,
      distractingSeconds: summary.distractingSeconds,
      neutralSeconds: summary.neutralSeconds,
      totalMinutes: Math.round((summary.totalSeconds / 60) * 10) / 10,
      productiveMinutes: Math.round((summary.productiveSeconds / 60) * 10) / 10,
      distractingMinutes: Math.round((summary.distractingSeconds / 60) * 10) / 10,
      neutralMinutes: Math.round((summary.neutralSeconds / 60) * 10) / 10,
      totalVisits: summary.totalVisits,
      productivityPercentage,
      focusMinutes: summary.focusMinutes,
      completedFocusSessions: summary.completedFocusSessions,
      startedFocusSessions: summary.startedFocusSessions
    },
    websites: websites.allWebsites.slice(0, 15),
    mostVisited: websites.mostVisited,
    mostProductive: websites.mostProductive,
    mostDistracting: websites.mostDistracting,
    hourlyDistribution: hourly,
    peakDistractionHours,
    peakProductiveHours
  };
}

async function getOverviewAnalytics(userId, days = 7, endDateInput) {
  const numDays = Math.min(90, Math.max(1, Number(days) || 7));
  const endDate = getTodayDateString(endDateInput);
  const dates = getDateRange(endDate, numDays);
  const startDate = dates[0];

  const [activities, sessions, userMap] = await Promise.all([
    Activity.find({ userId, date: { $gte: startDate, $lte: endDate } }).lean(),
    FocusSession.find({ userId, date: { $gte: startDate, $lte: endDate } }).lean(),
    categoryService.getUserCategoryMap(userId)
  ]);

  let productiveSeconds = 0;
  let distractingSeconds = 0;
  let neutralSeconds = 0;
  let totalVisits = 0;
  const activeDatesSet = new Set();

  for (const act of activities) {
    activeDatesSet.add(act.date);
    const cat = categoryService.resolveCategoryWithMap(act.domain, userMap);
    const secs = Number(act.durationSeconds) || 0;
    totalVisits += Number(act.visitCount) || 0;
    if (cat === 'productive') productiveSeconds += secs;
    else if (cat === 'distracting') distractingSeconds += secs;
    else neutralSeconds += secs;
  }

  let totalFocusMinutes = 0;
  let completedSessions = 0;
  for (const sess of sessions) {
    if (sess.status === 'completed') {
      completedSessions += 1;
      totalFocusMinutes += Number(sess.actualMinutes || sess.plannedMinutes || 0);
    } else if (sess.status === 'interrupted') {
      totalFocusMinutes += Number(sess.actualMinutes || 0);
    }
  }

  const totalSeconds = productiveSeconds + distractingSeconds + neutralSeconds;
  const activeDaysCount = activeDatesSet.size;
  const averageDailyBrowsingSeconds =
    activeDaysCount > 0 ? Math.round(totalSeconds / activeDaysCount) : 0;

  const productivityPercentage =
    totalSeconds > 0 ? Math.round((productiveSeconds / totalSeconds) * 1000) / 10 : 0;

  const websites = buildWebsiteBreakdown(activities, userMap);
  const hourly = computeHourlyAggregates(activities, userMap);

  const peakDistractionHours = [...hourly]
    .filter((h) => h.distractingSeconds > 0)
    .sort((a, b) => b.distractingSeconds - a.distractingSeconds)
    .slice(0, 3);

  return {
    period: { startDate, endDate, requestedDays: numDays, activeDaysCount },
    hasData: totalSeconds > 0 || completedSessions > 0,
    totals: {
      totalSeconds,
      productiveSeconds,
      distractingSeconds,
      neutralSeconds,
      totalMinutes: Math.round((totalSeconds / 60) * 10) / 10,
      productiveMinutes: Math.round((productiveSeconds / 60) * 10) / 10,
      distractingMinutes: Math.round((distractingSeconds / 60) * 10) / 10,
      neutralMinutes: Math.round((neutralSeconds / 60) * 10) / 10,
      totalVisits,
      averageDailyBrowsingSeconds,
      averageDailyBrowsingMinutes: Math.round((averageDailyBrowsingSeconds / 60) * 10) / 10,
      productivityPercentage,
      totalFocusMinutes: Math.round(totalFocusMinutes),
      completedFocusSessions: completedSessions
    },
    mostVisited: websites.mostVisited,
    mostProductive: websites.mostProductive,
    mostDistracting: websites.mostDistracting,
    peakDistractionHours
  };
}

async function getWebsiteAnalytics(userId, days = 7, endDateInput) {
  const numDays = Math.min(90, Math.max(1, Number(days) || 7));
  const endDate = getTodayDateString(endDateInput);
  const dates = getDateRange(endDate, numDays);
  const startDate = dates[0];

  const [activities, userMap] = await Promise.all([
    Activity.find({ userId, date: { $gte: startDate, $lte: endDate } }).lean(),
    categoryService.getUserCategoryMap(userId)
  ]);

  const breakdown = buildWebsiteBreakdown(activities, userMap);
  return {
    period: { startDate, endDate, requestedDays: numDays },
    hasData: breakdown.allWebsites.length > 0,
    ...breakdown
  };
}

async function getTrendsAnalytics(userId, days = 7, endDateInput) {
  const numDays = Math.min(30, Math.max(1, Number(days) || 7));
  const endDate = isValidDateString(endDateInput) ? endDateInput : getTodayDateString();
  const dates = getDateRange(endDate, numDays);
  const startDate = dates[0];

  const [activities, sessions, userMap] = await Promise.all([
    Activity.find({ userId, date: { $gte: startDate, $lte: endDate } }).lean(),
    FocusSession.find({ userId, date: { $gte: startDate, $lte: endDate } }).lean(),
    categoryService.getUserCategoryMap(userId)
  ]);

  const byDate = new Map();
  for (const d of dates) {
    byDate.set(d, {
      date: d,
      productiveSeconds: 0,
      distractingSeconds: 0,
      neutralSeconds: 0,
      totalSeconds: 0,
      visitCount: 0,
      focusMinutes: 0,
      completedSessions: 0,
      hasData: false
    });
  }

  for (const act of activities) {
    const entry = byDate.get(act.date);
    if (!entry) continue;
    entry.hasData = true;
    const cat = categoryService.resolveCategoryWithMap(act.domain, userMap);
    const secs = Number(act.durationSeconds) || 0;
    entry.totalSeconds += secs;
    entry.visitCount += Number(act.visitCount) || 0;
    if (cat === 'productive') entry.productiveSeconds += secs;
    else if (cat === 'distracting') entry.distractingSeconds += secs;
    else entry.neutralSeconds += secs;
  }

  for (const sess of sessions) {
    const entry = byDate.get(sess.date);
    if (!entry) continue;
    entry.hasData = true;
    if (sess.status === 'completed') {
      entry.completedSessions += 1;
      entry.focusMinutes += Number(sess.actualMinutes || sess.plannedMinutes || 0);
    } else if (sess.status === 'interrupted') {
      entry.focusMinutes += Number(sess.actualMinutes || 0);
    }
  }

  const dailyTrends = Array.from(byDate.values()).map((d) => ({
    ...d,
    productiveMinutes: Math.round((d.productiveSeconds / 60) * 10) / 10,
    distractingMinutes: Math.round((d.distractingSeconds / 60) * 10) / 10,
    neutralMinutes: Math.round((d.neutralSeconds / 60) * 10) / 10,
    totalMinutes: Math.round((d.totalSeconds / 60) * 10) / 10,
    productivityPercentage:
      d.totalSeconds > 0 ? Math.round((d.productiveSeconds / d.totalSeconds) * 1000) / 10 : 0
  }));

  const hourlyDistribution = computeHourlyAggregates(activities, userMap);
  const peakDistractionHours = [...hourlyDistribution]
    .filter((h) => h.distractingSeconds > 0)
    .sort((a, b) => b.distractingSeconds - a.distractingSeconds)
    .slice(0, 4);
  const peakProductiveHours = [...hourlyDistribution]
    .filter((h) => h.productiveSeconds > 0)
    .sort((a, b) => b.productiveSeconds - a.productiveSeconds)
    .slice(0, 4);

  return {
    period: { startDate, endDate, days: numDays },
    dailyTrends,
    hourlyDistribution,
    peakDistractionHours,
    peakProductiveHours
  };
}

module.exports = {
  recalculateDailyProductivity,
  getTodayAnalytics,
  getOverviewAnalytics,
  getWebsiteAnalytics,
  getTrendsAnalytics
};
