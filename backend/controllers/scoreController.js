const asyncHandler = require('../utils/asyncHandler');
const scoringService = require('../services/scoringService');

const getTodayScore = asyncHandler(async (req, res) => {
  const data = await scoringService.getTodayScoreWithComparison(req.user.id, req.query.date);
  res.status(200).json({ success: true, data });
});

const getScoreHistory = asyncHandler(async (req, res) => {
  const data = await scoringService.getScoreHistory(
    req.user.id,
    req.query.days,
    req.query.endDate
  );
  res.status(200).json({ success: true, data });
});

const getScoreBreakdown = asyncHandler(async (req, res) => {
  const data = await scoringService.getTodayScoreWithComparison(req.user.id, req.query.date);
  res.status(200).json({
    success: true,
    data: {
      date: data.date,
      score: data.score,
      insufficientData: data.insufficientData,
      breakdown: data.breakdown,
      metricsSnapshot: data.metricsSnapshot,
      comparison: data.comparison,
      suggestions: data.suggestions
    }
  });
});

module.exports = {
  getTodayScore,
  getScoreHistory,
  getScoreBreakdown
};
