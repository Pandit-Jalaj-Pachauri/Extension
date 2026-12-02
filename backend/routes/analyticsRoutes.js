const express = require('express');
const analyticsController = require('../controllers/analyticsController');
const { requireAuth } = require('../middleware/authMiddleware');

const router = express.Router();

router.use(requireAuth);
router.get('/today', analyticsController.getToday);
router.get('/overview', analyticsController.getOverview);
router.get('/websites', analyticsController.getWebsites);
router.get('/trends', analyticsController.getTrends);

module.exports = router;
