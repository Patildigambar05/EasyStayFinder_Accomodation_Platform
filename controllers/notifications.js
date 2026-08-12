const Notification = require('../models/notification');

module.exports.createNotification = async ({ recipient, type, content, relatedBooking }) => {
    const notification = new Notification({
        recipient,
        type,
        content,
        relatedBooking
    });
    await notification.save();
    return notification;
};

module.exports.getUserNotifications = async (req, res) => {
    const notifications = await Notification.find({ recipient: req.user._id })
        .sort('-createdAt')
        .populate('relatedBooking');
    res.render('notifications/index', { notifications });
};

module.exports.markNotificationAsRead = async (req, res) => {
    const { id } = req.params;
    await Notification.findByIdAndUpdate(id, { read: true });
    res.redirect('/notifications');
};