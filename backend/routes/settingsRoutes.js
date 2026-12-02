const express = require('express');
const settingsController = require('../controllers/settingsController');
const { requireAuth } = require('../middleware/authMiddleware');

const router = express.Router();

router.use(requireAuth);
router.get('/', settingsController.getSettings);
router.put('/', settingsController.updateSettings);

module.exports = router;
