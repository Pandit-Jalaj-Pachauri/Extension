const asyncHandler = require('../utils/asyncHandler');
const weeklyService = require('../services/weeklyService');

const getWeeklySummary = asyncHandler(async (req, res) => {
  const data = await weeklyService.getWeeklySummary(req.user.id, {
    weekOffset: req.query.weekOffset,
    endDate: req.query.endDate
  });
  res.status(200).json({ success: true, data });
});

const getWeeklyTrends = asyncHandler(async (req, res) => {
  const data = await weeklyService.getWeeklySummary(req.user.id, {
    weekOffset: req.query.weekOffset,
    endDate: req.query.endDate
  });
  res.status(200).json({
    success: true,
    data: {
      period: data.period,
      weekOffset: data.weekOffset,
      navigation: data.navigation,
      days: data.days,
      comparison: data.comparison,
      insights: data.insights
    }
  });
});

module.exports = {
  getWeeklySummary,
  getWeeklyTrends
};
