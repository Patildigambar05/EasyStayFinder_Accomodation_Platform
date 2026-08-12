const Booking = require('../models/booking');
const Listing = require('../models/listing');
const Notification = require('../models/notification');
const ExpressError = require('../utils/ExpressError');
const { createNotification } = require('./notifications');

module.exports.createBooking = async (req, res) => {
    const { id } = req.params;
    const listing = await Listing.findById(id);
    if (!listing) {
        throw new ExpressError(404, 'Listing not found');
        
    }

    // Parse and validate dates
    const checkIn = new Date(req.body.checkIn);
    const checkOut = new Date(req.body.checkOut);
    
    // Validate dates
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    
    if (checkIn < today) {
        req.flash('error', 'Check-in date cannot be in the past');
        return res.redirect(`/listings/${id}`);
    }
    
    if (checkOut <= checkIn) {
        req.flash('error', 'Check-out date must be after check-in date');
        return res.redirect(`/listings/${id}`);
    }

    // Check if the dates are available
    const isAvailable = await Booking.checkAvailability(
        id,
        checkIn,
        checkOut
    );

    if (!isAvailable) {
        req.flash('error', 'Selected dates are not available. Please choose different dates.');
        return res.redirect(`/listings/${id}`);
    }

    const booking = new Booking({
        listing: id,
        user: req.user._id,
        checkIn: req.body.checkIn,
        checkOut: req.body.checkOut,
        totalPrice: req.body.totalPrice
    });

    await booking.save();

    // Create notification for listing owner
    await createNotification({
        recipient: listing.owner,
        type: 'booking_request',
        content: `New booking request for ${listing.title}`,
        relatedBooking: booking._id
    });

    req.flash('success', 'Booking request sent successfully!');
    res.redirect(`/listings/${id}`);
};

module.exports.confirmBooking = async (req, res) => {
    const { id, bookingId } = req.params;
    const booking = await Booking.findById(bookingId).populate('user');
    
    booking.status = 'confirmed';
    await booking.save();

    // Create notification for user
    await createNotification({
        recipient: booking.user._id,
        type: 'booking_confirmed',
        content: 'Your booking has been confirmed!',
        relatedBooking: booking._id
    });

    req.flash('success', 'Booking confirmed successfully!');
    res.redirect(`/listings/${id}/bookings`);
};

module.exports.cancelBooking = async (req, res) => {
    const { id, bookingId } = req.params;
    const booking = await Booking.findById(bookingId).populate('user').populate('listing');
    
    booking.status = 'cancelled';
    await booking.save();

    // Create notification for both parties
    await createNotification({
        recipient: booking.user._id,
        type: 'booking_cancelled',
        content: 'Your booking has been cancelled',
        relatedBooking: booking._id
    });

    await createNotification({
        recipient: booking.listing.owner,
        type: 'booking_cancelled',
        content: `Booking for ${booking.listing.title} has been cancelled`,
        relatedBooking: booking._id
    });

    req.flash('success', 'Booking cancelled successfully!');
    res.redirect(`/listings/${id}/bookings`);
};

module.exports.getUserBookings = async (req, res) => {
    const bookings = await Booking.find({ user: req.user._id })
        .populate('listing')
        .sort('-createdAt');
    res.render('bookings/index', { bookings });
};

module.exports.getListingBookings = async (req, res) => {
    const { id } = req.params;
    const bookings = await Booking.find({ listing: id })
        .populate('user')
        .sort('-createdAt');
    res.render('bookings/listing', { bookings });
};