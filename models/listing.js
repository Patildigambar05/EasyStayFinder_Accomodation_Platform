const mongoose = require("mongoose");
const Schema = mongoose.Schema;
const Review = require("./review.js");

const listingSchema = new Schema({
    title: {
        type: String,
        required: true
    },
    description: String,
    image: {
        url: String,
        filename : String,
     },
    price: Number,
    location: String,
    country: String,
    categories: [{
        type: String,
        enum: ['beach', 'mountain', 'city', 'countryside', 'lake', 'forest', 'desert', 'island']
    }],
    amenities: [{
        type: String,
        enum: ['wifi', 'pool', 'parking', 'kitchen', 'ac', 'tv', 'washer', 'gym', 'fireplace', 'hot_tub']
    }],
    houseRules: [String],
    reviews: [
        {
            type: Schema.Types.ObjectId,
            ref: "Review",
        },
    ],
    bookings: [
        {
            type: Schema.Types.ObjectId,
            ref: "Booking",
        },
    ],
    owner: {
        type : Schema.Types.ObjectId,
        ref : "User",
    },
    vibeTags: [String],
    vibeEmbedding: [Number],
    guestFitScore: {
        type: Map,
        of: Number
    },
    aiSummary: {
        pros: [String],
        cons: [String],
        lastGeneratedAt: Date
    },
});

listingSchema.pre('save', function(next) {
    if (this.isNew || this.isModified('description') || this.isModified('amenities') || this.isModified('title')) {
        this._shouldUpdateEmbedding = true;
    }
    next();
});

listingSchema.post('save', function(doc) {
    if (doc._shouldUpdateEmbedding) {
        doc._shouldUpdateEmbedding = false;
        const listingId = doc._id;
        const titleText = doc.title || '';
        const descText = doc.description || '';
        const amenitiesText = Array.isArray(doc.amenities) ? doc.amenities.join(', ') : '';
        const combinedText = `${titleText} ${descText} ${amenitiesText}`.trim();

        // Run asynchronously in the background so it does not block the save response
        (async () => {
            try {
                console.log(`Async embedding generation started for listing: ${listingId}`);
                const { generateEmbedding } = require('../utils/vectorSearch');
                const embedding = await generateEmbedding(combinedText);
                
                const Listing = mongoose.model('Listing');
                await Listing.updateOne({ _id: listingId }, { $set: { vibeEmbedding: embedding } });
                console.log(`Async embedding generation successfully saved for listing: ${listingId}`);
            } catch (err) {
                console.error(`Error in async embedding generation for listing ${listingId}:`, err);
            }
        })();
    }
});

listingSchema.post("findOneAndDelete", async (listing) =>{
    if(listing){
        await Review.deleteMany({_id : {$in: listing.reviews}});
    }
})

const Listing = mongoose.model("Listing", listingSchema);
module.exports = Listing;