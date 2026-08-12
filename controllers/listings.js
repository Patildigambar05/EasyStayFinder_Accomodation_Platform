const Listing = require("../models/listing.js");
const { listingSchema , reviewSchema} = require("../schema.js");

module.exports.searchListings = async (req, res) => {
    const { q } = req.query;
    if (!q) {
        return res.redirect('/listings');
    }

    // Create a case-insensitive search query for both title and location
    const searchQuery = {
        $or: [
            { title: { $regex: q, $options: 'i' } },
            { location: { $regex: q, $options: 'i' } },
            { country: { $regex: q, $options: 'i' } }
        ]
    };

    try {
        const searchResults = await Listing.find(searchQuery);
        res.render("listings/search.ejs", { 
            allListings: searchResults,
            searchQuery: q
        });
    } catch (error) {
        req.flash("error", "Error occurred while searching");
        res.redirect('/listings');
    }
};

module.exports.myListings = async (req, res) => {
    try {
        const ownerListings = await Listing.find({ owner: req.user._id });
        res.render("listings/mylistings.ejs", { allListings: ownerListings });
    } catch (error) {
        req.flash("error", "Error occurred while fetching your listings");
        res.redirect('/listings');
    }
};



module.exports.index = async (req ,res) =>{
    const { category, amenity, minPrice, maxPrice } = req.query;
    let filter = {};

    // Handle multiple categories
    if (category) {
        const categories = Array.isArray(category) ? category : [category];
        filter.categories = { $in: categories };
    }

    // Handle multiple amenities
    if (amenity) {
        const amenities = Array.isArray(amenity) ? amenity : [amenity];
        filter.amenities = { $in: amenities };
    }

    if (minPrice || maxPrice) {
        filter.price = {};
        if (minPrice) filter.price.$gte = parseInt(minPrice);
        if (maxPrice) filter.price.$lte = parseInt(maxPrice);
    }

    const allListings = await Listing.find(filter);
    res.render("listings/index.ejs" , { allListings });
};

module.exports.renderNewForm = (req,res) =>{
    res.render("listings/new.ejs");
};

module.exports.showListing = async (req ,res) =>{
    let { id } = req.params;
    
    // Check if id is a valid MongoDB ObjectId
    if (!id.match(/^[0-9a-fA-F]{24}$/)) {
        req.flash("error", "Invalid listing ID!");
        return res.redirect("/listings");
    }
    
    const listing = await Listing.findById(id).populate({path : "reviews" , populate : {path : "author"},}).populate("owner");
    if(!listing){
        req.flash("error", "Listing you requested for does not exist!");
        return res.redirect("/listings");
    }
    console.log(listing);
    res.render("listings/show.ejs" , { listing });
};

module.exports.createListing = async (req ,res, next) =>{

    console.log("createListing called with req.body:", JSON.stringify(req.body, null, 2));
    
    let url = req.file.path;
    let filename = req.file.filename;
    
    let result = listingSchema.validate(req.body);
    
    if (result.error) {
        console.log("Controller validation error:", result.error.details);
        req.flash("error", result.error.details.map(ele => ele.message).join(", "));
        return res.redirect("/listings/new");
    }
    
    const newListing = new Listing(req.body.listing);
    newListing.owner = req.user._id;
    newListing.image = { url , filename};
    
    console.log("About to save listing:", JSON.stringify(newListing, null, 2));
    
    try {
        await newListing.save();
        console.log("Listing saved successfully with ID:", newListing._id);
    } catch (saveError) {
        console.log("Error saving listing:", saveError);
        req.flash("error", "Error creating listing: " + saveError.message);
        return res.redirect("/listings/new");
    }
    
    // Add the listing to the owner's properties array
    const User = require("../models/user.js");
    const owner = await User.findById(req.user._id);
    owner.properties.push(newListing._id);
    await owner.save();
    
    console.log("Listing created successfully");
    req.flash("success", "New Listing Created!");
    res.redirect("/listings");
};

module.exports.renderEditForm = async (req ,res) =>{
    let { id } = req.params;
    
    // Check if id is a valid MongoDB ObjectId
    if (!id.match(/^[0-9a-fA-F]{24}$/)) {
        req.flash("error", "Invalid listing ID!");
        return res.redirect("/listings");
    }
    
    const listing = await Listing.findById(id);
    if(!listing){
        req.flash("error", "Listing you requested for does not exist!");
        return res.redirect("/listings");
    }
    let originalImageUrl = listing.image.url || "";
    
    if(originalImageUrl){
    originalImageUrl = originalImageUrl.replace("/upload" , "/upload/w_250");
    }
    res.render("listings/edit.ejs" , { listing , originalImageUrl});
}

module.exports.updateListing = async (req ,res) =>{
    let { id } = req.params;
    
    // Check if id is a valid MongoDB ObjectId
    if (!id.match(/^[0-9a-fA-F]{24}$/)) {
        req.flash("error", "Invalid listing ID!");
        return res.redirect("/listings");
    }

    // Ensure categories and amenities are arrays
    if (req.body.listing.categories && !Array.isArray(req.body.listing.categories)) {
        req.body.listing.categories = [req.body.listing.categories];
    }
    if (req.body.listing.amenities && !Array.isArray(req.body.listing.amenities)) {
        req.body.listing.amenities = [req.body.listing.amenities];
    }

    try {
        let listing = await Listing.findById(id);
        if (!listing) {
            req.flash("error", "Listing you requested for does not exist!");
            return res.redirect("/listings");
        }

        Object.assign(listing, req.body.listing);

        if (typeof req.file !== "undefined") {
            let url = req.file.path;
            let filename = req.file.filename;
            listing.image = { url , filename };
        }

        await listing.save();
        req.flash("success", "Listing Updated!");
        return res.redirect(`/listings/${id}`);
    } catch (error) {
        console.log("Error updating listing:", error);
        req.flash("error", "Error updating listing: " + (error.message || error));
        return res.redirect(`/listings/${id}/edit`);
    }
}

module.exports.destroyListing = async (req ,res) =>{
    let { id } = req.params;
    
    // Check if id is a valid MongoDB ObjectId
    if (!id.match(/^[0-9a-fA-F]{24}$/)) {
        req.flash("error", "Invalid listing ID!");
        return res.redirect("/listings");
    }
    
    let deletedListing = await Listing.findByIdAndDelete(id);
    console.log(deletedListing);
    req.flash("success", "Listing Deleted!");
    res.redirect("/listings");
}
