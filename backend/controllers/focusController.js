const asyncHandler = require('../utils/asyncHandler');
const adaptiveFocusService = require('../services/adaptiveFocusService');

const getRecommendations = asyncHandler(async (req, res) => {
  const data = await adaptiveFocusService.generateRecommendations(req.user.id, req.query.endDate);
  res.status(200).json({ success: true, data });
});

const applyRecommendations = asyncHandler(async (req, res) => {
  const data = await adaptiveFocusService.applyRecommendation(req.user.id, req.body);
  res.status(200).json({ success: true, data });
});

module.exports = {
  getRecommendations,
  applyRecommendations
};
