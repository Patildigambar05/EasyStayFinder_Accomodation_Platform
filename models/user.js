const mongoose = require("mongoose");
const Schema = mongoose.Schema;
const passportLocalMongoose = require("passport-local-mongoose");

const userSchema = new Schema({
    email: {
        type: String,
        required: true,
        unique: true
    },
    role: {
        type: String,
        enum: ['guest', 'owner', 'admin'],
        default: 'guest'
    },
    firstName: {
        type: String,
        required: true
    },
    lastName: {
        type: String,
        required: true
    },
    phoneNumber: {
        type: String
    },
    verified: {
        type: Boolean,
        default: false
    },
    // Additional fields for property owners
    properties: [{
        type: Schema.Types.ObjectId,
        ref: 'Listing'
    }],
    // Additional fields for admin
    isAdmin: {
        type: Boolean,
        default: false
    },
    bookingHistory: [{
        listingId: {
            type: Schema.Types.ObjectId,
            ref: 'Listing'
        },
        bookedAt: {
            type: Date,
            default: Date.now
        },
        vibeTagsAtBooking: [String]
    }],
    wishlist: [{
        type: Schema.Types.ObjectId,
        ref: 'Listing'
    }],
    inferredPreferences: [String]
});

userSchema.plugin(passportLocalMongoose);
module.exports = mongoose.model("User" , userSchema);