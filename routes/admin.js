const express = require('express');
const router = express.Router();
const adminController = require('../controllers/admin');
const { isAdmin } = require('../middleware');
const wrapAsync = require('../utils/wrapAsync');

router.get('/users', isAdmin, wrapAsync(adminController.usersIndex));
router.get('/users/:id', isAdmin, wrapAsync(adminController.userShow));
router.post('/users/:id/suspend', isAdmin, wrapAsync(adminController.suspendUser));
router.post('/users/:id/unsuspend', isAdmin, wrapAsync(adminController.unsuspendUser));

module.exports = router;
