const express = require('express');
const router = express.Router();
const notifications = require('../controllers/notifications');
const { isLoggedIn } = require('../middleware');
const wrapAsync = require('../utils/wrapAsync');

router.get('/', isLoggedIn, wrapAsync(notifications.getUserNotifications));
router.post('/:id/read', isLoggedIn, wrapAsync(notifications.markNotificationAsRead));

module.exports = router;