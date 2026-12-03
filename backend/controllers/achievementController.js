const asyncHandler = require('../utils/asyncHandler');
const achievementService = require('../services/achievementService');

const listAchievements = asyncHandler(async (req, res) => {
  const data = await achievementService.getAchievements(req.user.id);
  res.status(200).json({ success: true, data });
});

const checkAchievements = asyncHandler(async (req, res) => {
  const data = await achievementService.evaluateUserAchievements(req.user.id, req.body?.date);
  res.status(200).json({ success: true, data });
});

module.exports = {
  listAchievements,
  checkAchievements
};
