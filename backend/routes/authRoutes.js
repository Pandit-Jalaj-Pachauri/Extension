const express = require('express');
const authController = require('../controllers/authController');
const { requireAuth } = require('../middleware/authMiddleware');
const { requireFields } = require('../middleware/validateMiddleware');

const router = express.Router();

router.post('/register', requireFields(['name', 'email', 'password']), authController.register);
router.post('/login', requireFields(['email', 'password']), authController.login);
router.get('/me', requireAuth, authController.getMe);
router.post('/logout', requireAuth, authController.logout);
router.get('/export', requireAuth, authController.exportData);
router.delete('/account', requireAuth, authController.deleteAccount);

module.exports = router;
