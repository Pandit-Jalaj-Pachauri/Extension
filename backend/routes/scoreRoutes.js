const express = require('express');
const scoreController = require('../controllers/scoreController');
const { requireAuth } = require('../middleware/authMiddleware');

const router = express.Router();

router.use(requireAuth);
router.get('/today', scoreController.getTodayScore);
router.get('/history', scoreController.getScoreHistory);
router.get('/breakdown', scoreController.getScoreBreakdown);

module.exports = router;
