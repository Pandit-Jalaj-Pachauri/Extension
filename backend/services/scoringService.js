const ProductivityScore = require('../models/ProductivityScore');
const DailyProductivity = require('../models/DailyProductivity');
const UserSettings = require('../models/UserSettings');
const analyticsService = require('./analyticsService');
const { getTodayDateString, addDays, getDateRange } = require('../utils/dateUtils');

/**
 * Pure, testable Productivity Score calculation (0 - 100).
 *
 * Weights (Total positive = 100 pts, Excess Screen Penalty up to -10 pts):
 *  1. Productive Browsing Ratio   (0 - 35 pts)
 *  2. Distraction Control         (0 - 20 pts)
 *  3. Focus Session Completion    (0 - 20 pts)
 *  4. Daily Focus Goal Progress   (0 - 15 pts)
 *  5. Multi-day Consistency       (0 - 10 pts)
 *  - Excess Browsing Guard        (0 - 10 pts deduction if browsing > 8h/day)
 *
 * Guards:
 *  - Insufficient Data: < 5 minutes browsing AND 0 completed focus sessions -> score = 0, insufficientData = true
 *  - Low Volume Cap: < 15 minutes productive browsing with 0 focus sessions scales down ratio score so 1 min of coding never yields 100
 *  - Excessive Screen Time: > 480 min browsing gently reduces score so endless screen time is never rewarded
 */
function computeProductivityScore({
  productiveSeconds = 0,
  distractingSeconds = 0,
  neutralSeconds = 0,
  focusMinutes = 0,
  completedSessions = 0,
  startedSessions = 0,
  dailyFocusGoalMinutes = 90,
  recentProductiveDays = 0,
  topDistractingDomain = null
}) {
  const productiveMin = productiveSeconds / 60;
  const distractingMin = distractingSeconds / 60;
  const neutralMin = neutralSeconds / 60;
  const totalMin = productiveMin + distractingMin + neutralMin;

  const metricsSnapshot = {
    productiveMinutes: Math.round(productiveMin * 10) / 10,
    distractingMinutes: Math.round(distractingMin * 10) / 10,
    neutralMinutes: Math.round(neutralMin * 10) / 10,
    totalMinutes: Math.round(totalMin * 10) / 10,
    focusMinutes: Math.round(focusMinutes),
    completedSessions,
    startedSessions
  };

  if (totalMin < 5 && completedSessions === 0 && focusMinutes < 5) {
    return {
      score: 0,
      insufficientData: true,
      breakdown: {
        productiveRatioScore: 0,
        distractionControlScore: 0,
        focusCompletionScore: 0,
        dailyGoalScore: 0,
        consistencyScore: 0,
        excessScreenPenalty: 0
      },
      metricsSnapshot,
      suggestions: [
        'Browse actively for at least 5 minutes or complete a focus session to calculate today’s score.'
      ]
    };
  }

  // 1. Productive Browsing Ratio (0 - 35)
  const effectiveDenominator = productiveMin + distractingMin + neutralMin * 0.35;
  let rawRatio = 0;
  if (effectiveDenominator > 0) {
    rawRatio = productiveMin / effectiveDenominator;
  } else if (completedSessions > 0) {
    rawRatio = 0.7;
  }
  const volumeScale = completedSessions > 0 ? 1 : Math.min(1, productiveMin / 15);
  const productiveRatioScore = Math.round(rawRatio * 35 * volumeScale * 10) / 10;

  // 2. Distraction Control (0 - 20)
  const distractingShare = totalMin > 0 ? distractingMin / totalMin : 0;
  const distractionPenalty = Math.min(
    20,
    distractingShare * 16 + Math.max(0, distractingMin - 15) * 0.12
  );
  const distractionControlScore = Math.round(Math.max(0, 20 - distractionPenalty) * 10) / 10;

  // 3. Focus Session Completion (0 - 20)
  let focusCompletionScore = 0;
  if (completedSessions > 0 || startedSessions > 0) {
    const completionRate = completedSessions / Math.max(1, startedSessions);
    const ratePart = completionRate * 12;
    const volumePart = Math.min(8, completedSessions * 4);
    focusCompletionScore = Math.round((ratePart + volumePart) * 10) / 10;
  }

  // 4. Daily Focus Goal Progress (0 - 15)
  const safeGoal = Math.max(15, Number(dailyFocusGoalMinutes) || 90);
  const goalRatio = Math.min(1, focusMinutes / safeGoal);
  const dailyGoalScore = Math.round(goalRatio * 15 * 10) / 10;

  // 5. Consistency (0 - 10)
  const consistencyScore = Math.round(Math.min(10, (recentProductiveDays / 5) * 10) * 10) / 10;

  // Excess screen time deduction (> 480 min = 8 hrs)
  let excessScreenPenalty = 0;
  if (totalMin > 480) {
    excessScreenPenalty = Math.min(10, Math.round(((totalMin - 480) / 30) * 10) / 10);
  }

  const rawScore =
    productiveRatioScore +
    distractionControlScore +
    focusCompletionScore +
    dailyGoalScore +
    consistencyScore -
    excessScreenPenalty;

  const score = Math.max(0, Math.min(100, Math.round(rawScore)));

  // Actionable suggestions
  const suggestions = [];
  if (completedSessions === 0) {
    suggestions.push('Complete a 25-minute focus session to boost your Focus Completion & Goal points.');
  } else if (focusMinutes < safeGoal) {
    const remaining = Math.max(5, Math.round(safeGoal - focusMinutes));
    suggestions.push(`Log ${remaining} more focus minutes today to reach your ${safeGoal}-minute daily goal.`);
  }

  if (distractingMin > 20 || distractingShare > 0.25) {
    if (topDistractingDomain) {
      suggestions.push(
        `Distracting time on ${topDistractingDomain} lowered your score. Try adding it to your Focus Blocker or setting a daily limit.`
      );
    } else {
      suggestions.push('Reduce distracting browsing during work blocks to recover Distraction Control points.');
    }
  }

  if (excessScreenPenalty > 0) {
    suggestions.push('You have been browsing for over 8 hours today — take a restorative break!');
  }

  if (suggestions.length === 0) {
    suggestions.push('Balanced and focused pace today! Keep maintaining your streak.');
  }

  return {
    score,
    insufficientData: false,
    breakdown: {
      productiveRatioScore,
      distractionControlScore,
      focusCompletionScore,
      dailyGoalScore,
      consistencyScore,
      excessScreenPenalty
    },
    metricsSnapshot,
    suggestions
  };
}

async function calculateAndSaveDailyScore(userId, dateInput) {
  const targetDate = getTodayDateString(dateInput);
  const [dailySummary, settings] = await Promise.all([
    analyticsService.recalculateDailyProductivity(userId, targetDate),
    UserSettings.findOne({ userId }).lean()
  ]);

  const recentDates = getDateRange(targetDate, 7);
  const recentRecords = await DailyProductivity.find({
    userId,
    date: { $in: recentDates }
  }).lean();

  let recentProductiveDays = 0;
  for (const rec of recentRecords) {
    if (rec.date === targetDate) {
      if (rec.completedFocusSessions >= 1 || rec.productiveSeconds >= 900) {
        recentProductiveDays += 1;
      }
    } else if (rec.completedFocusSessions >= 1 || rec.productiveSeconds >= 900) {
      recentProductiveDays += 1;
    }
  }

  const topDistracting = (dailySummary.topDomains || []).find((d) => d.category === 'distracting');

  const computed = computeProductivityScore({
    productiveSeconds: dailySummary.productiveSeconds,
    distractingSeconds: dailySummary.distractingSeconds,
    neutralSeconds: dailySummary.neutralSeconds,
    focusMinutes: dailySummary.focusMinutes,
    completedSessions: dailySummary.completedFocusSessions,
    startedSessions: dailySummary.startedFocusSessions,
    dailyFocusGoalMinutes: settings?.dailyFocusGoalMinutes || 90,
    recentProductiveDays,
    topDistractingDomain: topDistracting?.domain || null
  });

  const saved = await ProductivityScore.findOneAndUpdate(
    { userId, date: targetDate },
    {
      $set: {
        ...computed,
        calculatedAt: new Date()
      }
    },
    { upsert: true, new: true }
  ).lean();

  return saved;
}

async function getTodayScoreWithComparison(userId, dateInput) {
  const targetDate = getTodayDateString(dateInput);
  const yesterdayDate = addDays(targetDate, -1);

  const [todayScore, yesterdayScore] = await Promise.all([
    calculateAndSaveDailyScore(userId, targetDate),
    ProductivityScore.findOne({ userId, date: yesterdayDate }).lean()
  ]);

  const hasYesterday = Boolean(yesterdayScore && !yesterdayScore.insufficientData);
  const delta = hasYesterday && !todayScore.insufficientData
    ? todayScore.score - yesterdayScore.score
    : null;

  let trend = 'neutral';
  if (delta !== null) {
    if (delta > 0) trend = 'up';
    else if (delta < 0) trend = 'down';
    else trend = 'same';
  }

  return {
    ...todayScore,
    comparison: {
      yesterdayDate,
      hasYesterdayData: hasYesterday,
      yesterdayScore: hasYesterday ? yesterdayScore.score : null,
      delta,
      trend
    }
  };
}

async function getScoreHistory(userId, days = 14, endDateInput) {
  const numDays = Math.min(90, Math.max(1, Number(days) || 14));
  const endDate = getTodayDateString(endDateInput);
  const dates = getDateRange(endDate, numDays);
  const startDate = dates[0];

  const records = await ProductivityScore.find({
    userId,
    date: { $gte: startDate, $lte: endDate }
  })
    .sort({ date: 1 })
    .lean();

  const recordMap = new Map(records.map((r) => [r.date, r]));

  return {
    period: { startDate, endDate, days: numDays },
    history: dates.map((d) => {
      const rec = recordMap.get(d);
      return rec
        ? {
            date: d,
            score: rec.score,
            insufficientData: rec.insufficientData,
            hasData: !rec.insufficientData,
            breakdown: rec.breakdown
          }
        : {
            date: d,
            score: null,
            insufficientData: true,
            hasData: false,
            breakdown: null
          };
    }),
    recordedDaysCount: records.filter((r) => !r.insufficientData).length
  };
}

module.exports = {
  computeProductivityScore,
  calculateAndSaveDailyScore,
  getTodayScoreWithComparison,
  getScoreHistory
};
