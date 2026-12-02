const express = require('express');
const websiteController = require('../controllers/websiteController');
const { requireAuth } = require('../middleware/authMiddleware');

const router = express.Router();

router.use(requireAuth);
router.get('/categories', websiteController.listCategories);
router.post('/categories', websiteController.upsertCategory);
router.put('/categories/:id', websiteController.updateCategory);
router.delete('/categories/:id', websiteController.deleteCategory);

module.exports = router;
