const express = require('express');
const achievementController = require('../controllers/achievementController');
const { requireAuth } = require('../middleware/authMiddleware');

const router = express.Router();

router.use(requireAuth);
router.get('/', achievementController.listAchievements);
router.post('/check', achievementController.checkAchievements);

module.exports = router;
