const Listing = require("./models/listing");
const Review = require("./models/review");
const ExpressError = require("./utils/ExpressError.js");
const { listingSchema , reviewSchema} = require("./schema.js");

module.exports.isLoggedIn = (req , res , next) =>{
    if(!req.isAuthenticated()){
        req.session.redirectUrl = req.originalUrl;
        req.flash("error" , "you must be logged in to create listings !");
        return res.redirect("/login");
    }
    next();
}

module.exports.saveRedirectUrl = (req, res , next) =>{
    if(req.session.redirectUrl){
        res.locals.redirectUrl = req.session.redirectUrl;
    }
    next();
}

module.exports.isAdmin = (req, res, next) => {
    if (!req.isAuthenticated()) {
        req.session.redirectUrl = req.originalUrl;
        req.flash("error", "Please login first!");
        return res.redirect("/login");
    }
    if (req.user.role !== 'admin') {
        req.flash("error", "You don't have permission to access this page");
        return res.redirect("/listings");
    }
    next();
};

module.exports.isOwner = (req, res, next) => {
    if (!req.isAuthenticated()) {
        req.session.redirectUrl = req.originalUrl;
        req.flash("error", "Please login first!");
        return res.redirect("/login");
    }
    if (req.user.role !== 'owner') {
        req.flash("error", "You don't have permission to access this page");
        return res.redirect("/listings");
    }
    next();
};

module.exports.isVerifiedOwner = (req, res, next) => {
    if (!req.isAuthenticated()) {
        req.session.redirectUrl = req.originalUrl;
        req.flash("error", "Please login first!");
        return res.redirect("/login");
    }
    if (req.user.role !== 'owner' || !req.user.verified) {
        req.flash("error", "Your account needs to be verified before accessing this feature");
        return res.redirect("/listings");
    }
    next();
};
// Check that the current user is the owner of the listing identified by :id
module.exports.isListingOwner = async (req, res, next) => {
    try {
        let { id } = req.params;
        let listing = await Listing.findById(id);
        if (!listing) {
            req.flash('error', 'Listing not found');
            return res.redirect('/listings');
        }
        // Use req.user or res.locals.currUser (both should be available)
        const currentUserId = (req.user && req.user._id) || (res.locals.currUser && res.locals.currUser._id);
        if (!currentUserId || !listing.owner.equals(currentUserId)) {
            req.flash("error", "You are not the owner of this listing");
            return res.redirect(`/listings/${id}`);
        }
        next();
    } catch (err) {
        next(err);
    }
};

module.exports.validateListing = (req, res, next) =>{
    console.log("Raw req.body in validateListing:", JSON.stringify(req.body, null, 2));

    // Handle array fields manually since multer might not parse them correctly
    if (req.body.listing) {
        // Convert categories to array
        if (req.body.listing.categories) {
            if (Array.isArray(req.body.listing.categories)) {
                // Already an array, keep as is
                req.body.listing.categories = req.body.listing.categories;
            } else {
                // Single value, convert to array
                req.body.listing.categories = [req.body.listing.categories];
            }
        } else {
            req.body.listing.categories = [];
        }

        // Convert amenities to array
        if (req.body.listing.amenities) {
            if (Array.isArray(req.body.listing.amenities)) {
                // Already an array, keep as is
                req.body.listing.amenities = req.body.listing.amenities;
            } else {
                // Single value, convert to array
                req.body.listing.amenities = [req.body.listing.amenities];
            }
        } else {
            req.body.listing.amenities = [];
        }
    }

    console.log("After processing in validateListing:", JSON.stringify(req.body.listing, null, 2));

    let { error } = listingSchema.validate(req.body, { allowUnknown: true, stripUnknown: false, abortEarly: false });

    if(error){
        console.log("Validation error:", error.details);
        let errMsg =error.details.map((ele) => ele.message).join(",");
        throw new ExpressError(400 , errMsg);
    }else{
        next();
    }
};

module.exports.validateReview = (req, res, next) =>{
    
    let { error } = reviewSchema.validate(req.body);

    if(error){
        let errMsg =error.details.map((ele) => ele.message).join(",");
        throw new ExpressError(400 , errMsg);
    }else{
        next();
    }
}

module.exports.isReviewAuthor = async (req, res, next) =>{
    let { id, reviewId }= req.params;
    let review = await Review.findById(reviewId);
    if(!review.author.equals(res.locals.currUser._id)){
        req.flash("error" , "You are not the author of this review");
        return res.redirect(`/listings/${id}`);
    }

    next();
}

module.exports.isListingAuthor = async (req, res, next) => {
    let { id } = req.params;
    let listing = await Listing.findById(id);
    if (!listing.owner.equals(res.locals.currUser._id)) {
        req.flash("error", "You don't have permission to do that");
        return res.redirect(`/listings/${id}`);
    }
    next();
}

module.exports.validateObjectId = (req, res, next) => {
    const { id } = req.params;
    const mongoose = require('mongoose');
    
    if (!mongoose.Types.ObjectId.isValid(id)) {
        req.flash("error", "Invalid listing ID");
        return res.redirect("/listings");
    }
    next();
};