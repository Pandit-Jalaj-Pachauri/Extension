const FocusSession = require('../models/FocusSession');
const analyticsService = require('./analyticsService');
const scoringService = require('./scoringService');
const achievementService = require('./achievementService');
const AppError = require('../utils/AppError');
const { getTodayDateString, isValidDateString } = require('../utils/dateUtils');

async function createSession(userId, payload) {
  const plannedMinutes = Number(payload.plannedMinutes);
  if (!Number.isFinite(plannedMinutes) || plannedMinutes < 1 || plannedMinutes > 240) {
    throw new AppError('plannedMinutes must be between 1 and 240.', 400, 'VALIDATION_ERROR');
  }

  const status = ['completed', 'interrupted', 'cancelled'].includes(payload.status)
    ? payload.status
    : 'completed';

  const mode = ['focus', 'recommended', 'custom'].includes(payload.mode) ? payload.mode : 'focus';

  const endedAt = payload.endedAt ? new Date(payload.endedAt) : new Date();
  const startedAt = payload.startedAt
    ? new Date(payload.startedAt)
    : new Date(endedAt.getTime() - plannedMinutes * 60000);

  if (Number.isNaN(startedAt.getTime()) || Number.isNaN(endedAt.getTime())) {
    throw new AppError('Invalid startedAt or endedAt timestamp.', 400, 'VALIDATION_ERROR');
  }

  const actualSeconds =
    payload.actualSeconds !== undefined
      ? Math.max(0, Math.min(14400, Math.round(Number(payload.actualSeconds) || 0)))
      : status === 'completed'
        ? Math.round(plannedMinutes * 60)
        : Math.max(0, Math.round((endedAt.getTime() - startedAt.getTime()) / 1000));

  const actualMinutes =
    payload.actualMinutes !== undefined
      ? Math.max(0, Math.min(240, Math.round(Number(payload.actualMinutes) || 0)))
      : Math.round(actualSeconds / 60);

  const date = isValidDateString(payload.date)
    ? payload.date
    : getTodayDateString();

  const blockedDomains = Array.isArray(payload.blockedDomains)
    ? payload.blockedDomains.map((d) => String(d).trim().toLowerCase()).filter(Boolean)
    : [];

  // Idempotent handling if clientSessionId is provided
  if (payload.clientSessionId) {
    const existing = await FocusSession.findOne({
      userId,
      clientSessionId: String(payload.clientSessionId)
    }).lean();
    if (existing) {
      return { session: existing, duplicate: true };
    }
  }

  const session = await FocusSession.create({
    userId,
    clientSessionId: payload.clientSessionId ? String(payload.clientSessionId) : undefined,
    date,
    plannedMinutes,
    actualMinutes,
    actualSeconds,
    status,
    mode,
    blockedDomains,
    startedAt,
    endedAt,
    notes: payload.notes ? String(payload.notes).slice(0, 300) : ''
  });

  await analyticsService.recalculateDailyProductivity(userId, date);
  const [score, achievementResult] = await Promise.all([
    scoringService.calculateAndSaveDailyScore(userId, date),
    achievementService.evaluateUserAchievements(userId, date)
  ]);

  return {
    session: session.toObject(),
    duplicate: false,
    score,
    newlyUnlockedAchievements: achievementResult.newlyUnlocked,
    gamification: achievementResult.gamification
  };
}

async function listSessions(userId, { limit = 50, startDate, endDate } = {}) {
  const query = { userId };
  if (startDate || endDate) {
    query.date = {};
    if (isValidDateString(startDate)) query.date.$gte = startDate;
    if (isValidDateString(endDate)) query.date.$lte = endDate;
  }

  const safeLimit = Math.min(200, Math.max(1, Number(limit) || 50));
  const sessions = await FocusSession.find(query)
    .sort({ startedAt: -1 })
    .limit(safeLimit)
    .lean();

  return sessions;
}

async function getTodaySessions(userId, dateInput) {
  const today = getTodayDateString(dateInput);
  const sessions = await FocusSession.find({ userId, date: today })
    .sort({ startedAt: -1 })
    .lean();

  const completedCount = sessions.filter((s) => s.status === 'completed').length;
  const totalFocusMinutes = sessions.reduce((acc, s) => {
    if (s.status === 'completed') return acc + (s.actualMinutes || s.plannedMinutes);
    if (s.status === 'interrupted') return acc + (s.actualMinutes || 0);
    return acc;
  }, 0);

  return {
    date: today,
    completedCount,
    totalFocusMinutes: Math.round(totalFocusMinutes),
    sessions
  };
}

module.exports = {
  createSession,
  listSessions,
  getTodaySessions
};
