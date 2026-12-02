const express = require('express');
const activityController = require('../controllers/activityController');
const { requireAuth } = require('../middleware/authMiddleware');

const router = express.Router();

router.use(requireAuth);
router.post('/', activityController.createActivity);
router.post('/bulk', activityController.createBulkActivities);
router.get('/', activityController.listActivities);
router.get('/daily', activityController.getDailyActivity);

module.exports = router;
