const mongoose = require('mongoose');
const Schema = mongoose.Schema;

const notificationSchema = new Schema({
    recipient: {
        type: Schema.Types.ObjectId,
        ref: 'User',
        required: true
    },
    type: {
        type: String,
        enum: ['booking_request', 'booking_confirmed', 'booking_cancelled', 'review_received'],
        required: true
    },
    content: {
        type: String,
        required: true
    },
    relatedBooking: {
        type: Schema.Types.ObjectId,
        ref: 'Booking'
    },
    read: {
        type: Boolean,
        default: false
    },
    createdAt: {
        type: Date,
        default: Date.now
    }
});

module.exports = mongoose.model('Notification', notificationSchema);