const mongoose = require('mongoose');
const Schema = mongoose.Schema;

// Create a function to check if a date range overlaps with existing bookings
async function checkAvailability(listingId, checkIn, checkOut, excludeBookingId = null) {
    const query = {
        listing: listingId,
        status: { $ne: 'cancelled' },
        $or: [
            // Check if the new booking overlaps with any existing booking
            {
                checkIn: { $lt: checkOut },
                checkOut: { $gt: checkIn }
            }
        ]
    };

    // Only exclude the booking if an ID is provided
    if (excludeBookingId) {
        query._id = { $ne: excludeBookingId };
    }

    const overlappingBookings = await this.find(query);
    return overlappingBookings.length === 0;
}

const bookingSchema = new Schema({
    listing: {
        type: Schema.Types.ObjectId,
        ref: 'Listing',
        required: true
    },
    user: {
        type: Schema.Types.ObjectId,
        ref: 'User',
        required: true
    },
    checkIn: {
        type: Date,
        required: true
    },
    checkOut: {
        type: Date,
        required: true
    },
    totalPrice: {
        type: Number,
        required: true
    },
    status: {
        type: String,
        enum: ['pending', 'confirmed', 'cancelled'],
        default: 'pending'
    },
    createdAt: {
        type: Date,
        default: Date.now
    }
});

// Add the static method to the schema
bookingSchema.statics.checkAvailability = checkAvailability;

// Add instance method to check if specific booking dates can be modified
bookingSchema.methods.canModifyDates = async function(newCheckIn, newCheckOut) {
    return await this.constructor.checkAvailability(
        this.listing,
        newCheckIn,
        newCheckOut,
        this._id
    );
};

bookingSchema.pre('save', async function(next) {
    if (this.isModified('status') && this.status === 'confirmed') {
        try {
            const User = mongoose.model('User');
            const Listing = mongoose.model('Listing');

            const [user, listing] = await Promise.all([
                User.findById(this.user),
                Listing.findById(this.listing)
            ]);

            if (user && listing) {
                const vibeTags = listing.vibeTags || [];
                
                // Add to user's bookingHistory
                user.bookingHistory.push({
                    listingId: listing._id,
                    bookedAt: new Date(),
                    vibeTagsAtBooking: vibeTags
                });

                // Auto-update inferredPreferences based on the confirmed booking's vibe tags
                const currentPrefs = user.inferredPreferences || [];
                const updatedPrefs = Array.from(new Set([...currentPrefs, ...vibeTags]));
                user.inferredPreferences = updatedPrefs;

                await user.save();
            }
        } catch (err) {
            console.error('Error in Booking pre-save hook updating User data:', err);
        }
    }
    next();
});

const Booking = mongoose.model('Booking', bookingSchema);
module.exports = Booking;