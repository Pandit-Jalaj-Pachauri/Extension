const Activity = require('../models/Activity');
const categoryService = require('./categoryService');
const analyticsService = require('./analyticsService');
const scoringService = require('./scoringService');
const achievementService = require('./achievementService');
const { normalizeDomain } = require('../utils/defaultCategories');
const { getTodayDateString, isValidDateString } = require('../utils/dateUtils');
const AppError = require('../utils/AppError');

function normalizeActivityEvent(rawEvent, userId, userCategoryMap) {
  const domain = normalizeDomain(rawEvent.domain);
  if (!domain) {
    throw new AppError('Activity domain is required.', 400, 'VALIDATION_ERROR');
  }

  const durationSeconds = Math.round(Number(rawEvent.durationSeconds));
  if (!Number.isFinite(durationSeconds) || durationSeconds < 1 || durationSeconds > 86400) {
    throw new AppError('durationSeconds must be between 1 and 86400.', 400, 'VALIDATION_ERROR');
  }

  const visitCount = rawEvent.visitCount !== undefined
    ? Math.max(0, Math.min(10000, Math.round(Number(rawEvent.visitCount) || 0)))
    : 1;

  const date = isValidDateString(rawEvent.date) ? rawEvent.date : getTodayDateString();
  const hour = rawEvent.hour !== undefined
    ? Math.min(23, Math.max(0, Math.round(Number(rawEvent.hour))))
    : new Date().getHours();

  const category = categoryService.resolveCategoryWithMap(domain, userCategoryMap);

  return {
    userId,
    eventId: rawEvent.eventId ? String(rawEvent.eventId).trim() : undefined,
    domain,
    category,
    durationSeconds,
    visitCount,
    date,
    hour,
    startedAt: rawEvent.startedAt ? new Date(rawEvent.startedAt) : null,
    endedAt: rawEvent.endedAt ? new Date(rawEvent.endedAt) : null,
    source: ['extension', 'manual', 'sync'].includes(rawEvent.source) ? rawEvent.source : 'extension'
  };
}

async function recordSingleActivity(userId, payload) {
  const userMap = await categoryService.getUserCategoryMap(userId);
  const doc = normalizeActivityEvent(payload, userId, userMap);

  if (doc.eventId) {
    const existing = await Activity.findOne({ userId, eventId: doc.eventId }).lean();
    if (existing) {
      return { activity: existing, duplicate: true };
    }
  }

  let created;
  try {
    created = await Activity.create(doc);
  } catch (err) {
    if (err.code === 11000 && doc.eventId) {
      const existing = await Activity.findOne({ userId, eventId: doc.eventId }).lean();
      return { activity: existing, duplicate: true };
    }
    throw err;
  }

  await analyticsService.recalculateDailyProductivity(userId, doc.date);
  const [score] = await Promise.all([
    scoringService.calculateAndSaveDailyScore(userId, doc.date),
    achievementService.evaluateUserAchievements(userId, doc.date)
  ]);

  return {
    activity: created.toObject(),
    duplicate: false,
    score
  };
}

async function recordBulkActivities(userId, events) {
  if (!Array.isArray(events) || events.length === 0) {
    throw new AppError('events must be a non-empty array.', 400, 'VALIDATION_ERROR');
  }
  if (events.length > 500) {
    throw new AppError('Bulk sync accepts at most 500 events per request.', 400, 'VALIDATION_ERROR');
  }

  const userMap = await categoryService.getUserCategoryMap(userId);
  const docs = events.map((ev) => normalizeActivityEvent(ev, userId, userMap));

  // Idempotent insert: check existing eventIds first and use ordered: false
  const eventIds = docs.map((d) => d.eventId).filter(Boolean);
  let existingIds = new Set();
  if (eventIds.length > 0) {
    const found = await Activity.find({ userId, eventId: { $in: eventIds } })
      .select('eventId')
      .lean();
    existingIds = new Set(found.map((f) => f.eventId));
  }

  const toInsert = [];
  const seenInBatch = new Set();
  const duplicates = [];

  for (const doc of docs) {
    if (doc.eventId) {
      if (existingIds.has(doc.eventId) || seenInBatch.has(doc.eventId)) {
        duplicates.push(doc.eventId);
        continue;
      }
      seenInBatch.add(doc.eventId);
    }
    toInsert.push(doc);
  }

  let insertedCount = 0;
  if (toInsert.length > 0) {
    try {
      const inserted = await Activity.insertMany(toInsert, { ordered: false });
      insertedCount = inserted.length;
    } catch (err) {
      // Handle race-condition duplicate key errors gracefully
      if (err.code === 11000 || err.writeErrors) {
        insertedCount = err.insertedDocs ? err.insertedDocs.length : 0;
      } else {
        throw err;
      }
    }
  }

  const affectedDates = Array.from(new Set(docs.map((d) => d.date))).sort();
  for (const d of affectedDates) {
    await analyticsService.recalculateDailyProductivity(userId, d);
    await scoringService.calculateAndSaveDailyScore(userId, d);
  }

  if (affectedDates.length > 0) {
    await achievementService.evaluateUserAchievements(userId, affectedDates[affectedDates.length - 1]);
  }

  return {
    receivedCount: events.length,
    insertedCount,
    duplicateCount: events.length - insertedCount,
    acknowledgedEventIds: eventIds,
    affectedDates
  };
}

async function listActivities(userId, { date, startDate, endDate, domain, limit = 100 } = {}) {
  const query = { userId };
  if (isValidDateString(date)) {
    query.date = date;
  } else if (startDate || endDate) {
    query.date = {};
    if (isValidDateString(startDate)) query.date.$gte = startDate;
    if (isValidDateString(endDate)) query.date.$lte = endDate;
  }
  if (domain) {
    query.domain = normalizeDomain(domain);
  }

  const safeLimit = Math.min(500, Math.max(1, Number(limit) || 100));
  return Activity.find(query).sort({ date: -1, hour: -1, createdAt: -1 }).limit(safeLimit).lean();
}

async function getDailyActivitySummary(userId, dateInput) {
  const targetDate = getTodayDateString(dateInput);
  return analyticsService.getTodayAnalytics(userId, targetDate);
}

module.exports = {
  recordSingleActivity,
  recordBulkActivities,
  listActivities,
  getDailyActivitySummary
};
