const express = require("express");
const router = express.Router();
const wrapAsync = require("../utils/wrapAsync.js");
const Listing = require("../models/listing.js");
const { listingSchema , reviewSchema} = require("../schema.js");
const { isLoggedIn , isListingOwner , validateListing, isOwner, validateObjectId } = require("../middleware.js");

const listingController = require("../controllers/listings.js");
const multer = require("multer");

const {storage} = require("../cloudConfig.js");
const upload = multer({ storage});

router
    .route("/")
    .get(wrapAsync(listingController.index))
    .post(isLoggedIn, isOwner, upload.single('listing[image]'), validateListing, wrapAsync(listingController.createListing));

// More specific owner pages must stay ahead of the parameterized /:id catch-all.
router.get("/new" , isLoggedIn, isOwner, listingController.renderNewForm);
router.get("/mylistings", isLoggedIn, isOwner, wrapAsync(listingController.myListings));

router.get("/:id/edit" , isLoggedIn, validateObjectId, isListingOwner, wrapAsync(listingController.renderEditForm));

router.route("/:id")
    .get(validateObjectId, wrapAsync(listingController.showListing))
    .put(isLoggedIn, validateObjectId, isListingOwner, upload.single('listing[image]'), validateListing, wrapAsync(listingController.updateListing))
    .delete(isLoggedIn, validateObjectId, isListingOwner, wrapAsync(listingController.destroyListing));


module.exports = router;
