const Activity = require('../models/Activity');
const FocusSession = require('../models/FocusSession');
const ProductivityScore = require('../models/ProductivityScore');
const UserSettings = require('../models/UserSettings');
const categoryService = require('./categoryService');
const scoringService = require('./scoringService');
const { getTodayDateString, addDays, getDateRange, getDayName } = require('../utils/dateUtils');

async function buildWeekMetrics(userId, endDateStr, categoryMap, settings) {
  const dates = getDateRange(endDateStr, 7);
  const startDate = dates[0];

  const [activities, sessions, scores] = await Promise.all([
    Activity.find({ userId, date: { $gte: startDate, $lte: endDateStr } }).lean(),
    FocusSession.find({ userId, date: { $gte: startDate, $lte: endDateStr } }).lean(),
    ProductivityScore.find({ userId, date: { $gte: startDate, $lte: endDateStr } }).lean()
  ]);

  const scoreMap = new Map(scores.map((s) => [s.date, s]));
  const dayBuckets = new Map();

  for (const d of dates) {
    dayBuckets.set(d, {
      date: d,
      dayName: getDayName(d),
      productiveSeconds: 0,
      distractingSeconds: 0,
      neutralSeconds: 0,
      totalSeconds: 0,
      focusMinutes: 0,
      completedSessions: 0,
      startedSessions: 0,
      productivityScore: null,
      hasData: false
    });
  }

  for (const act of activities) {
    const bucket = dayBuckets.get(act.date);
    if (!bucket) continue;
    bucket.hasData = true;
    const cat = categoryService.resolveCategoryWithMap(act.domain, categoryMap);
    const secs = Number(act.durationSeconds) || 0;
    bucket.totalSeconds += secs;
    if (cat === 'productive') bucket.productiveSeconds += secs;
    else if (cat === 'distracting') bucket.distractingSeconds += secs;
    else bucket.neutralSeconds += secs;
  }

  for (const sess of sessions) {
    const bucket = dayBuckets.get(sess.date);
    if (!bucket) continue;
    bucket.hasData = true;
    if (sess.status !== 'cancelled') bucket.startedSessions += 1;
    if (sess.status === 'completed') {
      bucket.completedSessions += 1;
      bucket.focusMinutes += Number(sess.actualMinutes || sess.plannedMinutes || 0);
    } else if (sess.status === 'interrupted') {
      bucket.focusMinutes += Number(sess.actualMinutes || 0);
    }
  }

  const days = [];
  let totalProductiveSeconds = 0;
  let totalDistractingSeconds = 0;
  let totalNeutralSeconds = 0;
  let totalFocusMinutes = 0;
  let totalCompletedSessions = 0;
  let scoreSum = 0;
  let scoredDaysCount = 0;
  let activeDaysCount = 0;

  for (const bucket of dayBuckets.values()) {
    const savedScore = scoreMap.get(bucket.date);
    let dayScore = null;

    if (savedScore && !savedScore.insufficientData) {
      dayScore = savedScore.score;
    } else if (bucket.hasData) {
      const computed = scoringService.computeProductivityScore({
        productiveSeconds: bucket.productiveSeconds,
        distractingSeconds: bucket.distractingSeconds,
        neutralSeconds: bucket.neutralSeconds,
        focusMinutes: bucket.focusMinutes,
        completedSessions: bucket.completedSessions,
        startedSessions: bucket.startedSessions,
        dailyFocusGoalMinutes: settings?.dailyFocusGoalMinutes || 90,
        recentProductiveDays: 1
      });
      if (!computed.insufficientData) {
        dayScore = computed.score;
      }
    }

    if (bucket.hasData) activeDaysCount += 1;
    if (dayScore !== null) {
      scoreSum += dayScore;
      scoredDaysCount += 1;
    }

    totalProductiveSeconds += bucket.productiveSeconds;
    totalDistractingSeconds += bucket.distractingSeconds;
    totalNeutralSeconds += bucket.neutralSeconds;
    totalFocusMinutes += bucket.focusMinutes;
    totalCompletedSessions += bucket.completedSessions;

    days.push({
      date: bucket.date,
      dayName: bucket.dayName,
      hasData: bucket.hasData,
      productiveSeconds: bucket.productiveSeconds,
      distractingSeconds: bucket.distractingSeconds,
      neutralSeconds: bucket.neutralSeconds,
      totalSeconds: bucket.totalSeconds,
      productiveMinutes: Math.round((bucket.productiveSeconds / 60) * 10) / 10,
      distractingMinutes: Math.round((bucket.distractingSeconds / 60) * 10) / 10,
      neutralMinutes: Math.round((bucket.neutralSeconds / 60) * 10) / 10,
      focusMinutes: Math.round(bucket.focusMinutes),
      completedSessions: bucket.completedSessions,
      productivityScore: dayScore
    });
  }

  const scoredDays = days.filter((d) => d.productivityScore !== null);
  const mostProductiveDay = scoredDays.length
    ? [...scoredDays].sort((a, b) => b.productivityScore - a.productivityScore)[0]
    : null;
  const leastProductiveDay = scoredDays.length > 1
    ? [...scoredDays].sort((a, b) => a.productivityScore - b.productivityScore)[0]
    : null;

  const averageDailyProductivity =
    scoredDaysCount > 0 ? Math.round(scoreSum / scoredDaysCount) : null;

  const totalBrowsingSeconds =
    totalProductiveSeconds + totalDistractingSeconds + totalNeutralSeconds;

  return {
    startDate,
    endDate: endDateStr,
    days,
    activeDaysCount,
    scoredDaysCount,
    weeklyScore: averageDailyProductivity,
    averageDailyProductivity,
    totalProductiveSeconds,
    totalDistractingSeconds,
    totalNeutralSeconds,
    totalBrowsingSeconds,
    totalFocusMinutes: Math.round(totalFocusMinutes),
    totalCompletedSessions,
    mostProductiveDay,
    leastProductiveDay
  };
}

async function getWeeklySummary(userId, { weekOffset = 0, endDate } = {}) {
  const offset = Math.max(0, Math.min(52, Number(weekOffset) || 0));
  const baseToday = getTodayDateString(endDate);
  const targetEndDate = offset > 0 ? addDays(baseToday, -offset * 7) : baseToday;
  const prevWeekEndDate = addDays(targetEndDate, -7);

  const [categoryMap, settings, earliestActivity, earliestSession] = await Promise.all([
    categoryService.getUserCategoryMap(userId),
    UserSettings.findOne({ userId }).lean(),
    Activity.findOne({ userId }).sort({ date: 1 }).select('date').lean(),
    FocusSession.findOne({ userId }).sort({ date: 1 }).select('date').lean()
  ]);

  const [currentWeek, previousWeek] = await Promise.all([
    buildWeekMetrics(userId, targetEndDate, categoryMap, settings),
    buildWeekMetrics(userId, prevWeekEndDate, categoryMap, settings)
  ]);

  const hasPreviousWeekData = previousWeek.activeDaysCount > 0;
  let comparison = {
    hasPreviousWeekData: false,
    scoreDelta: null,
    productiveMinutesDelta: null,
    distractingMinutesDelta: null,
    focusMinutesDelta: null,
    trendLabel: 'insufficient_history'
  };

  if (hasPreviousWeekData && currentWeek.activeDaysCount > 0) {
    const scoreDelta =
      currentWeek.weeklyScore !== null && previousWeek.weeklyScore !== null
        ? currentWeek.weeklyScore - previousWeek.weeklyScore
        : null;
    const productiveMinutesDelta = Math.round(
      (currentWeek.totalProductiveSeconds - previousWeek.totalProductiveSeconds) / 60
    );
    const distractingMinutesDelta = Math.round(
      (currentWeek.totalDistractingSeconds - previousWeek.totalDistractingSeconds) / 60
    );
    const focusMinutesDelta = currentWeek.totalFocusMinutes - previousWeek.totalFocusMinutes;

    let trendLabel = 'steady';
    if (scoreDelta !== null) {
      if (scoreDelta >= 5) trendLabel = 'improving';
      else if (scoreDelta <= -5) trendLabel = 'declining';
    }

    comparison = {
      hasPreviousWeekData: true,
      previousPeriod: { startDate: previousWeek.startDate, endDate: previousWeek.endDate },
      previousWeeklyScore: previousWeek.weeklyScore,
      scoreDelta,
      productiveMinutesDelta,
      distractingMinutesDelta,
      focusMinutesDelta,
      trendLabel
    };
  }

  // Determine earliest recorded date so UI knows if older weeks exist
  const earliestDates = [earliestActivity?.date, earliestSession?.date].filter(Boolean).sort();
  const earliestRecordedDate = earliestDates[0] || null;
  const hasOlderWeeks = Boolean(
    earliestRecordedDate && earliestRecordedDate < currentWeek.startDate
  );

  // Build plain-English behaviour change insights
  const insights = [];
  if (currentWeek.activeDaysCount === 0) {
    insights.push('No activity recorded in this 7-day window yet.');
  } else {
    if (currentWeek.activeDaysCount < 7) {
      insights.push(
        `Showing ${currentWeek.activeDaysCount} recorded day(s) out of 7 in this period.`
      );
    }
    if (currentWeek.mostProductiveDay) {
      insights.push(
        `Most productive day: ${currentWeek.mostProductiveDay.dayName} (${currentWeek.mostProductiveDay.date}) with score ${currentWeek.mostProductiveDay.productivityScore}.`
      );
    }
    if (comparison.hasPreviousWeekData) {
      if (comparison.scoreDelta !== null && comparison.scoreDelta !== 0) {
        const dir = comparison.scoreDelta > 0 ? 'up' : 'down';
        insights.push(
          `Weekly productivity score is ${dir} by ${Math.abs(comparison.scoreDelta)} points compared to the previous week.`
        );
      }
      if (comparison.distractingMinutesDelta !== 0) {
        const verb = comparison.distractingMinutesDelta < 0 ? 'decreased' : 'increased';
        insights.push(
          `Distracting browsing ${verb} by ${Math.abs(comparison.distractingMinutesDelta)} minutes vs last week.`
        );
      }
    }
  }

  return {
    weekOffset: offset,
    period: {
      startDate: currentWeek.startDate,
      endDate: currentWeek.endDate,
      availableDaysCount: currentWeek.activeDaysCount,
      isPartialWeek: currentWeek.activeDaysCount > 0 && currentWeek.activeDaysCount < 7
    },
    navigation: {
      canGoOlder: hasOlderWeeks,
      canGoNewer: offset > 0,
      earliestRecordedDate
    },
    summary: {
      weeklyScore: currentWeek.weeklyScore,
      averageDailyProductivity: currentWeek.averageDailyProductivity,
      totalProductiveSeconds: currentWeek.totalProductiveSeconds,
      totalDistractingSeconds: currentWeek.totalDistractingSeconds,
      totalNeutralSeconds: currentWeek.totalNeutralSeconds,
      totalBrowsingSeconds: currentWeek.totalBrowsingSeconds,
      totalProductiveMinutes: Math.round(currentWeek.totalProductiveSeconds / 60),
      totalDistractingMinutes: Math.round(currentWeek.totalDistractingSeconds / 60),
      totalNeutralMinutes: Math.round(currentWeek.totalNeutralSeconds / 60),
      totalFocusMinutes: currentWeek.totalFocusMinutes,
      totalCompletedSessions: currentWeek.totalCompletedSessions,
      mostProductiveDay: currentWeek.mostProductiveDay,
      leastProductiveDay: currentWeek.leastProductiveDay
    },
    days: currentWeek.days,
    comparison,
    insights
  };
}

module.exports = {
  getWeeklySummary
};
