const express = require('express');
const focusController = require('../controllers/focusController');
const { requireAuth } = require('../middleware/authMiddleware');

const router = express.Router();

router.use(requireAuth);
router.get('/recommendations', focusController.getRecommendations);
router.post('/recommendations/apply', focusController.applyRecommendations);

module.exports = router;
