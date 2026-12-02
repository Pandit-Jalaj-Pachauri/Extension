const express = require('express');
const limitController = require('../controllers/limitController');
const { requireAuth } = require('../middleware/authMiddleware');

const router = express.Router();

router.use(requireAuth);
router.get('/', limitController.listLimits);
router.post('/', limitController.createLimit);
router.put('/:id', limitController.updateLimit);
router.delete('/:id', limitController.deleteLimit);

module.exports = router;
