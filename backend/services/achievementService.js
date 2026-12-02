const Achievement = require('../models/Achievement');
const FocusSession = require('../models/FocusSession');
const ProductivityScore = require('../models/ProductivityScore');
const DailyProductivity = require('../models/DailyProductivity');
const User = require('../models/User');
const { addDays, getTodayDateString } = require('../utils/dateUtils');

const ACHIEVEMENT_CATALOG = [
  {
    code: 'first_focus',
    title: 'First Focus Session',
    description: 'Completed your very first focus session with SyncFocus.',
    animal: 'panda',
    badgeIcon: 'sprout',
    starsAwarded: 2,
    pointsAwarded: 50
  },
  {
    code: 'five_sessions',
    title: 'Five Completed Sessions',
    description: 'Completed 5 genuine focus sessions.',
    animal: 'fox',
    badgeIcon: 'flame',
    starsAwarded: 4,
    pointsAwarded: 120
  },
  {
    code: 'consistent_learner',
    title: 'Consistent Learner',
    description: 'Logged productive activity across at least 3 distinct days.',
    animal: 'rabbit',
    badgeIcon: 'book',
    starsAwarded: 3,
    pointsAwarded: 100
  },
  {
    code: 'focus_streak',
    title: 'Focus Streak',
    description: 'Completed focus sessions on 3 consecutive days.',
    animal: 'cat',
    badgeIcon: 'sparkles',
    starsAwarded: 5,
    pointsAwarded: 150
  },
  {
    code: 'weekly_champion',
    title: 'Weekly Productivity Champion',
    description: 'Achieved a productivity score of 75+ on at least 4 days in a 7-day window.',
    animal: 'owl',
    badgeIcon: 'trophy',
    starsAwarded: 6,
    pointsAwarded: 200
  },
  {
    code: 'distraction_reducer',
    title: 'Distraction Reducer',
    description: 'Kept distracting browsing under 20% on a day with 30+ minutes of active work.',
    animal: 'deer',
    badgeIcon: 'shield',
    starsAwarded: 3,
    pointsAwarded: 90
  }
];

function computeStageFromPoints(points) {
  if (points >= 1000) return { level: 6, companionStage: 'Master' };
  if (points >= 650) return { level: 5, companionStage: 'Guardian' };
  if (points >= 400) return { level: 4, companionStage: 'Scholar' };
  if (points >= 220) return { level: 3, companionStage: 'Explorer' };
  if (points >= 80) return { level: 2, companionStage: 'Sprout' };
  return { level: 1, companionStage: 'Seedling' };
}

function calculateConsecutiveStreak(sortedDateStringsAsc, referenceDateStr) {
  if (!sortedDateStringsAsc.length) return 0;
  const dateSet = new Set(sortedDateStringsAsc);
  let cursor = dateSet.has(referenceDateStr) ? referenceDateStr : addDays(referenceDateStr, -1);
  let streak = 0;
  while (dateSet.has(cursor)) {
    streak += 1;
    cursor = addDays(cursor, -1);
  }
  return streak;
}

async function evaluateUserAchievements(userId, dateInput) {
  const today = getTodayDateString(dateInput);

  const [completedSessions, dailyRecords, scores, existingAchievements, user] = await Promise.all([
    FocusSession.find({ userId, status: 'completed' }).sort({ date: 1 }).lean(),
    DailyProductivity.find({ userId }).sort({ date: 1 }).lean(),
    ProductivityScore.find({ userId, insufficientData: false }).sort({ date: 1 }).lean(),
    Achievement.find({ userId }).lean(),
    User.findById(userId)
  ]);

  if (!user) return { newlyUnlocked: [], achievements: [], gamification: null };

  const unlockedSet = new Set(existingAchievements.map((a) => a.code));
  const newlyUnlocked = [];

  const sessionDates = Array.from(new Set(completedSessions.map((s) => s.date))).sort();
  const focusStreak = calculateConsecutiveStreak(sessionDates, today);
  const productiveDaysCount = dailyRecords.filter(
    (d) => d.productiveSeconds >= 600 || d.completedFocusSessions >= 1
  ).length;

  const last7Start = addDays(today, -6);
  const highScoreDaysLast7 = scores.filter(
    (s) => s.date >= last7Start && s.date <= today && s.score >= 75
  ).length;

  const hasLowDistractionDay = dailyRecords.some((d) => {
    const total = d.totalSeconds || 0;
    return total >= 1800 && d.productiveSeconds >= 900 && d.distractingSeconds / total <= 0.2;
  });

  const checks = {
    first_focus: completedSessions.length >= 1,
    five_sessions: completedSessions.length >= 5,
    consistent_learner: productiveDaysCount >= 3,
    focus_streak: focusStreak >= 3,
    weekly_champion: highScoreDaysLast7 >= 4,
    distraction_reducer: hasLowDistractionDay
  };

  for (const item of ACHIEVEMENT_CATALOG) {
    if (!unlockedSet.has(item.code) && checks[item.code]) {
      const created = await Achievement.findOneAndUpdate(
        { userId, code: item.code },
        {
          $setOnInsert: {
            userId,
            ...item,
            unlockedAt: new Date()
          }
        },
        { upsert: true, new: true }
      ).lean();
      newlyUnlocked.push(created);
    }
  }

  const allAchievements = await Achievement.find({ userId }).sort({ unlockedAt: -1 }).lean();

  // Compute genuine points & stars from completed focus sessions + unlocked achievements
  const achievementPoints = allAchievements.reduce((sum, a) => sum + (a.pointsAwarded || 0), 0);
  const achievementStars = allAchievements.reduce((sum, a) => sum + (a.starsAwarded || 0), 0);

  const sessionPoints = completedSessions.length * 20;
  const sessionStars = completedSessions.length;
  const totalPoints = achievementPoints + sessionPoints;
  const totalStars = achievementStars + sessionStars;
  const { level, companionStage } = computeStageFromPoints(totalPoints);

  user.gamification = {
    points: totalPoints,
    stars: totalStars,
    level,
    companionStage,
    currentStreak: focusStreak,
    longestStreak: Math.max(user.gamification?.longestStreak || 0, focusStreak),
    lastActiveDate: sessionDates[sessionDates.length - 1] || user.gamification?.lastActiveDate || null
  };
  await user.save();

  return {
    newlyUnlocked,
    achievements: allAchievements,
    catalog: ACHIEVEMENT_CATALOG.map((c) => ({
      ...c,
      unlocked: allAchievements.some((a) => a.code === c.code),
      unlockedAt: allAchievements.find((a) => a.code === c.code)?.unlockedAt || null
    })),
    gamification: user.gamification
  };
}

async function getAchievements(userId) {
  return evaluateUserAchievements(userId);
}

module.exports = {
  ACHIEVEMENT_CATALOG,
  evaluateUserAchievements,
  getAchievements
};
