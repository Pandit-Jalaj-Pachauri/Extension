const express = require('express');
const weeklyController = require('../controllers/weeklyController');
const { requireAuth } = require('../middleware/authMiddleware');

const router = express.Router();

router.use(requireAuth);
router.get('/summary', weeklyController.getWeeklySummary);
router.get('/trends', weeklyController.getWeeklyTrends);

module.exports = router;
