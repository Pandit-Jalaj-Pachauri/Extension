const asyncHandler = require('../utils/asyncHandler');
const activityService = require('../services/activityService');

const createActivity = asyncHandler(async (req, res) => {
  const result = await activityService.recordSingleActivity(req.user.id, req.body);
  res.status(result.duplicate ? 200 : 201).json({ success: true, data: result });
});

const createBulkActivities = asyncHandler(async (req, res) => {
  const events = Array.isArray(req.body) ? req.body : req.body.events;
  const result = await activityService.recordBulkActivities(req.user.id, events);
  res.status(201).json({ success: true, data: result });
});

const listActivities = asyncHandler(async (req, res) => {
  const { date, startDate, endDate, domain, limit } = req.query;
  const activities = await activityService.listActivities(req.user.id, {
    date,
    startDate,
    endDate,
    domain,
    limit
  });
  res.status(200).json({ success: true, data: { activities } });
});

const getDailyActivity = asyncHandler(async (req, res) => {
  const summary = await activityService.getDailyActivitySummary(req.user.id, req.query.date);
  res.status(200).json({ success: true, data: summary });
});

module.exports = {
  createActivity,
  createBulkActivities,
  listActivities,
  getDailyActivity
};
