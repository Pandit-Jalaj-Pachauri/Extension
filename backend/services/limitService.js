const WebsiteLimit = require('../models/WebsiteLimit');
const Activity = require('../models/Activity');
const { normalizeDomain } = require('../utils/defaultCategories');
const { getTodayDateString } = require('../utils/dateUtils');
const AppError = require('../utils/AppError');

async function listLimitsWithUsage(userId, dateInput) {
  const today = getTodayDateString(dateInput);
  const [limits, todayActivities] = await Promise.all([
    WebsiteLimit.find({ userId }).sort({ domain: 1 }).lean(),
    Activity.find({ userId, date: today }).lean()
  ]);

  const usageSecondsByDomain = new Map();
  for (const act of todayActivities) {
    usageSecondsByDomain.set(
      act.domain,
      (usageSecondsByDomain.get(act.domain) || 0) + (Number(act.durationSeconds) || 0)
    );
  }

  return limits.map((lim) => {
    const consumedSeconds = usageSecondsByDomain.get(lim.domain) || 0;
    const limitSeconds = lim.dailyLimitMinutes * 60;
    const remainingSeconds = Math.max(0, limitSeconds - consumedSeconds);
    const percentUsed = limitSeconds > 0 ? Math.min(100, Math.round((consumedSeconds / limitSeconds) * 100)) : 0;

    return {
      ...lim,
      id: lim._id,
      date: today,
      consumedSeconds,
      consumedMinutes: Math.round((consumedSeconds / 60) * 10) / 10,
      remainingSeconds,
      remainingMinutes: Math.round((remainingSeconds / 60) * 10) / 10,
      percentUsed,
      isWarning: percentUsed >= lim.warnAtPercent && consumedSeconds < limitSeconds,
      isExceeded: consumedSeconds >= limitSeconds
    };
  });
}

async function createOrUpdateLimit(userId, payload) {
  const domain = normalizeDomain(payload.domain);
  if (!domain || !domain.includes('.')) {
    throw new AppError('Please provide a valid domain (e.g. instagram.com).', 400, 'INVALID_DOMAIN');
  }

  const dailyLimitMinutes = Number(payload.dailyLimitMinutes);
  if (!Number.isFinite(dailyLimitMinutes) || dailyLimitMinutes < 1 || dailyLimitMinutes > 1440) {
    throw new AppError('dailyLimitMinutes must be between 1 and 1440.', 400, 'VALIDATION_ERROR');
  }

  const warnAtPercent =
    payload.warnAtPercent !== undefined
      ? Math.min(99, Math.max(10, Number(payload.warnAtPercent) || 80))
      : 80;

  const limit = await WebsiteLimit.findOneAndUpdate(
    { userId, domain },
    {
      $set: {
        dailyLimitMinutes: Math.round(dailyLimitMinutes),
        blockOnExceed: payload.blockOnExceed !== undefined ? Boolean(payload.blockOnExceed) : true,
        warnAtPercent,
        isActive: payload.isActive !== undefined ? Boolean(payload.isActive) : true
      },
      $setOnInsert: { userId, domain }
    },
    { upsert: true, new: true, runValidators: true }
  ).lean();

  return limit;
}

async function updateLimitById(userId, id, payload) {
  const limit = await WebsiteLimit.findOne({ _id: id, userId });
  if (!limit) {
    throw new AppError('Website limit not found', 404, 'NOT_FOUND');
  }

  if (payload.dailyLimitMinutes !== undefined) {
    const mins = Number(payload.dailyLimitMinutes);
    if (!Number.isFinite(mins) || mins < 1 || mins > 1440) {
      throw new AppError('dailyLimitMinutes must be between 1 and 1440.', 400, 'VALIDATION_ERROR');
    }
    limit.dailyLimitMinutes = Math.round(mins);
  }
  if (typeof payload.blockOnExceed === 'boolean') {
    limit.blockOnExceed = payload.blockOnExceed;
  }
  if (typeof payload.isActive === 'boolean') {
    limit.isActive = payload.isActive;
  }
  if (payload.warnAtPercent !== undefined) {
    limit.warnAtPercent = Math.min(99, Math.max(10, Number(payload.warnAtPercent) || 80));
  }

  await limit.save();
  return limit.toObject();
}

async function deleteLimitById(userId, id) {
  const deleted = await WebsiteLimit.findOneAndDelete({ _id: id, userId });
  if (!deleted) {
    throw new AppError('Website limit not found', 404, 'NOT_FOUND');
  }
  return deleted;
}

module.exports = {
  listLimitsWithUsage,
  createOrUpdateLimit,
  updateLimitById,
  deleteLimitById
};
