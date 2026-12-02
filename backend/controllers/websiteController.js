const asyncHandler = require('../utils/asyncHandler');
const categoryService = require('../services/categoryService');
const analyticsService = require('../services/analyticsService');
const scoringService = require('../services/scoringService');
const { getTodayDateString } = require('../utils/dateUtils');

const listCategories = asyncHandler(async (req, res) => {
  const data = await categoryService.listCategories(req.user.id);
  res.status(200).json({ success: true, data });
});

const upsertCategory = asyncHandler(async (req, res) => {
  const category = await categoryService.upsertCategory(req.user.id, req.body);
  const today = getTodayDateString(req.body.date);
  await analyticsService.recalculateDailyProductivity(req.user.id, today);
  await scoringService.calculateAndSaveDailyScore(req.user.id, today);
  res.status(201).json({ success: true, data: { category } });
});

const updateCategory = asyncHandler(async (req, res) => {
  const category = await categoryService.updateCategoryById(req.user.id, req.params.id, req.body);
  const today = getTodayDateString(req.body.date);
  await analyticsService.recalculateDailyProductivity(req.user.id, today);
  await scoringService.calculateAndSaveDailyScore(req.user.id, today);
  res.status(200).json({ success: true, data: { category } });
});

const deleteCategory = asyncHandler(async (req, res) => {
  const deleted = await categoryService.deleteCategoryById(req.user.id, req.params.id);
  const today = getTodayDateString(req.query.date);
  await analyticsService.recalculateDailyProductivity(req.user.id, today);
  await scoringService.calculateAndSaveDailyScore(req.user.id, today);
  res.status(200).json({ success: true, data: { deleted: true, domain: deleted.domain } });
});

module.exports = {
  listCategories,
  upsertCategory,
  updateCategory,
  deleteCategory
};
