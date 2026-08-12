const User = require("../models/user");
const Booking = require('../models/booking');
const Listing = require('../models/listing');

module.exports.renderSignupForm = (req, res) => {
    res.render("users/signup.ejs");
};

module.exports.signup = async (req, res) => {
    try {
        let { username, email, password, role, firstName, lastName, phoneNumber } = req.body;
        // Ensure required fields for schema are provided
        if (!firstName || !lastName) {
            req.flash('error', 'First name and last name are required');
            return res.redirect('/signup');
        }

        const newUser = new User({
            email,
            username,
            role: role || 'guest',
            firstName,
            lastName,
            phoneNumber
        });

        if (newUser.role === 'owner') {
            // Owners require verification
            newUser.verified = false;
        }

        const registeredUser = await User.register(newUser, password);

        req.login(registeredUser, (err) => {
            if (err) {
                return next(err);
            }
            let welcomeMessage = 'Welcome to WanderLust!';
            if (registeredUser.role === 'owner') {
                welcomeMessage += ' Your account will be verified by our team soon.';
            }
            req.flash('success', welcomeMessage);
            res.redirect('/listings');
        });
    } catch (er) {
        req.flash('error', er.message);
        res.redirect('/signup');
    }
};

module.exports.renderLoginForm = (req, res) => {
    res.render("users/login.ejs");
};

module.exports.login = async (req, res) => {
    req.flash("success", "Welcome to WanderLust, you are logged in!");
    let redirectUrl = res.locals.redirectUrl || "/listings";
    res.redirect(redirectUrl);
};

module.exports.logout = (req, res, next) => {
    req.logout((err) => {
        if (err) {
            return next(err);
        }
        req.flash("success", "You are logged out!");
        res.redirect("/listings");
    });
};

// Admin handlers
module.exports.renderAdminSignupForm = (req, res) => {
    // Route that renders admin signup - route should be protected by isAdmin middleware
    res.render('users/admin-signup.ejs');
};

module.exports.adminSignup = async (req, res) => {
    try {
        let { username, email, password, firstName, lastName } = req.body;
        const newAdmin = new User({
            email,
            username,
            firstName,
            lastName,
            role: 'admin',
            isAdmin: true,
            verified: true
        });
        await User.register(newAdmin, password);
        req.flash('success', 'New admin account created successfully!');
        res.redirect('/admin/dashboard');
    } catch (er) {
        req.flash('error', er.message);
        res.redirect('/admin/signup');
    }
};

module.exports.renderProfile = async (req, res, next) => {
    try {
        if (!req.user) {
            req.flash('error', 'Please login to view your profile');
            return res.redirect('/login');
        }
        const user = await User.findById(req.user._id).populate('properties').lean();

        if (user.role === 'guest') {
            const bookings = await Booking.find({ user: user._id }).populate('listing').lean();
            return res.render('users/profile', { user, bookings, listings: [] });
        } else if (user.role === 'owner') {
            // Use the populated properties directly
            return res.render('users/profile', { user, listings: user.properties, bookings: [] });
        } else {
            // admin or other roles
            return res.render('users/profile', { user, listings: [], bookings: [] });
        }
    } catch (err) {
        next(err);
    }
};