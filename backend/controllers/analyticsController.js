const asyncHandler = require('../utils/asyncHandler');
const analyticsService = require('../services/analyticsService');

const getToday = asyncHandler(async (req, res) => {
  const data = await analyticsService.getTodayAnalytics(req.user.id, req.query.date);
  res.status(200).json({ success: true, data });
});

const getOverview = asyncHandler(async (req, res) => {
  const data = await analyticsService.getOverviewAnalytics(
    req.user.id,
    req.query.days,
    req.query.endDate
  );
  res.status(200).json({ success: true, data });
});

const getWebsites = asyncHandler(async (req, res) => {
  const data = await analyticsService.getWebsiteAnalytics(
    req.user.id,
    req.query.days,
    req.query.endDate
  );
  res.status(200).json({ success: true, data });
});

const getTrends = asyncHandler(async (req, res) => {
  const data = await analyticsService.getTrendsAnalytics(
    req.user.id,
    req.query.days,
    req.query.endDate
  );
  res.status(200).json({ success: true, data });
});

module.exports = {
  getToday,
  getOverview,
  getWebsites,
  getTrends
};
