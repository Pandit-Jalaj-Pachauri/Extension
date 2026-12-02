const express = require('express');
const sessionController = require('../controllers/sessionController');
const { requireAuth } = require('../middleware/authMiddleware');

const router = express.Router();

router.use(requireAuth);
router.post('/', sessionController.createSession);
router.get('/', sessionController.listSessions);
router.get('/today', sessionController.getTodaySessions);

module.exports = router;
