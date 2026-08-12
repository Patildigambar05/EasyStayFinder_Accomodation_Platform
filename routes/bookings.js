const express = require('express');
const router = express.Router({ mergeParams: true });
const bookings = require('../controllers/bookings');
const { isLoggedIn, isListingAuthor } = require('../middleware');
const wrapAsync = require('../utils/wrapAsync');

const Booking = require('../models/booking');

router.get('/check-availability/:id', isLoggedIn, wrapAsync(async (req, res) => {
    const { id } = req.params;
    const { checkIn, checkOut } = req.query;
    
    const isAvailable = await Booking.checkAvailability(
        id,
        new Date(checkIn),
        new Date(checkOut)
    );
    
    res.json({ available: isAvailable });
}));

router.post('/', isLoggedIn, wrapAsync(bookings.createBooking));
router.get('/', isLoggedIn, wrapAsync(bookings.getUserBookings));
router.get('/:id', isLoggedIn, isListingAuthor, wrapAsync(bookings.getListingBookings));
router.post('/:bookingId/confirm', isLoggedIn, isListingAuthor, wrapAsync(bookings.confirmBooking));
router.post('/:bookingId/cancel', isLoggedIn, wrapAsync(bookings.cancelBooking));

module.exports = router;