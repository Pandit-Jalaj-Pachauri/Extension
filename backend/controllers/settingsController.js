const asyncHandler = require('../utils/asyncHandler');
const settingsService = require('../services/settingsService');

const getSettings = asyncHandler(async (req, res) => {
  const settings = await settingsService.getSettings(req.user.id);
  res.status(200).json({ success: true, data: { settings } });
});

const updateSettings = asyncHandler(async (req, res) => {
  const settings = await settingsService.updateSettings(req.user.id, req.body);
  res.status(200).json({ success: true, data: { settings } });
});

module.exports = {
  getSettings,
  updateSettings
};
