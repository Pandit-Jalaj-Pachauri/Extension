const asyncHandler = require('../utils/asyncHandler');
const limitService = require('../services/limitService');

const listLimits = asyncHandler(async (req, res) => {
  const limits = await limitService.listLimitsWithUsage(req.user.id, req.query.date);
  res.status(200).json({ success: true, data: { limits } });
});

const createLimit = asyncHandler(async (req, res) => {
  const limit = await limitService.createOrUpdateLimit(req.user.id, req.body);
  res.status(201).json({ success: true, data: { limit } });
});

const updateLimit = asyncHandler(async (req, res) => {
  const limit = await limitService.updateLimitById(req.user.id, req.params.id, req.body);
  res.status(200).json({ success: true, data: { limit } });
});

const deleteLimit = asyncHandler(async (req, res) => {
  await limitService.deleteLimitById(req.user.id, req.params.id);
  res.status(200).json({ success: true, data: { deleted: true } });
});

module.exports = {
  listLimits,
  createLimit,
  updateLimit,
  deleteLimit
};
