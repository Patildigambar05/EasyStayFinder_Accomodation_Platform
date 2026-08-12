const express = require("express");
const router = express.Router();
const User = require("../models/user.js");
const wrapAsync = require("../utils/wrapAsync.js");
const e = require("connect-flash");
const passport = require("passport");
const { saveRedirectUrl, isAdmin, isOwner, isVerifiedOwner, isLoggedIn } = require("../middleware.js");

const userController = require("../controllers/users.js");

const Booking = require('../models/booking');
const Review = require('../models/review');
const Listing = require('../models/listing');

router.route("/signup")
    .get(userController.renderSignupForm)
    .post( wrapAsync(userController.signup));

router.route("/login")
    .get(userController.renderLoginForm)
    .post(
    saveRedirectUrl,
     passport.authenticate("local" , 
        { failureRedirect : "/login" ,
             failureFlash : true}),
             userController.login
              );

router.get("/logout" , userController.logout);

// Admin routes
router.route("/admin/signup")
    .get(isAdmin, userController.renderAdminSignupForm)
    .post(isAdmin, wrapAsync(userController.adminSignup));

// Owner Dashboard - populate owner's properties before render
router.get("/owner/dashboard", isOwner, wrapAsync(async (req, res) => {
    const owner = await User.findById(req.user._id).populate('properties');
    res.render("users/owner-dashboard.ejs", { owner });
}));

// Profile
router.get('/profile', isLoggedIn, userController.renderProfile);

// Admin Dashboard
router.get("/admin/dashboard", isAdmin, (req, res) => {
    res.render("users/admin-dashboard.ejs");
});

// Owner verification routes
router.post("/owner/:id/verify", isAdmin, wrapAsync(async (req, res) => {
    const owner = await User.findById(req.params.id);
    owner.verified = true;
    await owner.save();
    req.flash("success", "Owner account has been verified");
    res.redirect("/admin/dashboard");
}));

// Owner - view bookings for all their listings
router.get('/owner/bookings', isOwner, wrapAsync(async (req, res) => {
    // get owner's listings
    const owner = await User.findById(req.user._id).populate('properties');
    const listingIds = owner.properties.map(p => p._id);
    const bookings = await Booking.find({ listing: { $in: listingIds } }).populate('user listing').lean();
    res.render('users/owner-bookings', { bookings });
}));

// Owner - view reviews for their listings
router.get('/owner/reviews', isOwner, wrapAsync(async (req, res) => {
    const owner = await User.findById(req.user._id).populate('properties');
    const listingIds = owner.properties.map(p => p._id);
    const reviews = await Review.find({ listing: { $in: listingIds } })
        .populate('author')
        .populate('listing')
        .sort('-createdAt')
        .lean();
    res.render('users/owner-reviews', { reviews });
}));

module.exports = router;