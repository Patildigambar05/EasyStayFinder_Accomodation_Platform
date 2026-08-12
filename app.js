if (process.env.NODE_ENV != "production") {
    require('dotenv').config();
}

// Global error handlers to surface uncaught exceptions/rejections during development
process.on('uncaughtException', (err) => {
    console.error('UNCAUGHT EXCEPTION:', err && err.stack ? err.stack : err);
    // don't exit immediately in development - allow logs to flush
});
process.on('unhandledRejection', (reason, promise) => {
    console.error('UNHANDLED REJECTION at:', promise, 'reason:', reason);
});


const express = require("express");
const app = express();
const mongoose = require("mongoose");
const path = require("path");
const methodOverride = require("method-override");
const ejsMate = require("ejs-mate");
const session = require("express-session");
const MongoStore = require("connect-mongo");
const flash = require("connect-flash");
const passport = require("passport");
const LocalStrategy = require("passport-local");
const User = require("./models/user.js");


const listingRouter = require("./routes/listings.js");
const reviewRouter = require("./routes/review.js");
const userRouter = require("./routes/user.js");
const bookingRouter = require("./routes/bookings.js");
const notificationRouter = require("./routes/notifications.js");
const adminRouter = require("./routes/admin.js");
const apiRouter = require("./routes/api.js");
const cron = require('node-cron');
const { generateReviewSummariesForNewReviews } = require('./utils/aiReviewSummary');
const dbUrl = process.env.ATLASDB_URL || "mongodb://127.0.0.1:27017/wanderlust";
const localDbUrl = "mongodb://127.0.0.1:27017/wanderlust";

main().catch((err) => {
    console.log("DB startup error:", err);
});

async function main() {
    try {
        await mongoose.connect(dbUrl, {
            serverSelectionTimeoutMS: 5000,
        });
        console.log("connected to DB");
    } catch (err) {
        console.log("Primary MongoDB connection failed:", err && err.message ? err.message : err);

        if (dbUrl !== localDbUrl) {
            console.log("Falling back to local MongoDB at 127.0.0.1:27017/wanderlust");
            await mongoose.connect(localDbUrl, {
                serverSelectionTimeoutMS: 5000,
            });
            console.log("connected to local DB");
        } else {
            throw err;
        }
    }
}

app.engine('ejs', ejsMate);
app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));
app.use(methodOverride('_method'));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, "public")));


const store = MongoStore.create({
    mongoUrl: dbUrl,
    crypto: {
        secret: process.env.SECRET,
    },
    touchAfter: 24 * 3600,
});

store.on("error", (err) => {
    console.log("ERROR in MONGO SESSION STORE", err);
});

const sessionOptions = {
    store: store,
    secret: process.env.SECRET,
    resave: false,
    saveUninitialized: true,
    cookie: {
        expires: Date.now() + 1000 * 60 * 60 * 24 * 7,
        maxAge: 1000 * 60 * 60 * 24 * 7,
        httpOnly: true,
    }
}



app.use(session(sessionOptions));
app.use(flash());

app.use(passport.initialize());
app.use(passport.session());
passport.use(new LocalStrategy(User.authenticate()));

passport.serializeUser(User.serializeUser());
passport.deserializeUser(User.deserializeUser());

app.use((req, res, next) => {
    res.locals.success = req.flash("success");
    res.locals.error = req.flash("error");
    res.locals.currUser = req.user;
    next();
})

// app.get("/demouser" , async (req , res) =>{
//     let fakeUser = new User({
//         email : "student@gmail.com",
//         username : "Digambar1234"
//     });

//     let registeredUser = await User.register(fakeUser , "helloworld");
//     res.send(registeredUser);
// })

app.use("/listings", listingRouter);
app.use("/listings/:id/reviews", reviewRouter);
app.use("/listings/:id/bookings", bookingRouter);
app.use("/bookings", bookingRouter);
app.use("/notifications", notificationRouter);
app.use('/admin', adminRouter);
app.use("/api", apiRouter);
app.use("/", userRouter);

// app.get("/testListing" , async (req ,res) =>{

//     let sampleListing = new Listing({
//         title : "My New Villa",
//         description : "By the beach",
//         price : 1200,
//         location : "Calangute , Goa",
//         country : "India",
//     })

//     await sampleListing.save();
//     console.log("Sample was Send");
//     res.send("Successsful Sending");

// })

// app.all("*", (req , res , next) =>{
//      next(new ExpressError(404 , "Page not found!"));
// });
app.get("/", (req, res) => {
    res.redirect("/listings");
});


app.use((err, req, res, next) => {
    let { statusCode = 500, message = "Something any error" } = err;
    res.render("error.ejs", { message });
    // res.status(statusCode).send(message);
});

cron.schedule('0 2 * * *', async () => {
    console.log('Running nightly listing AI review-summary refresh job');
    try {
        const result = await generateReviewSummariesForNewReviews();
        console.log(`Nightly summary refresh completed. Processed ${result.processed} listing(s)`);
    } catch (err) {
        console.error('Nightly listing AI review-summary refresh job failed:', err);
    }
});

const PORT = process.env.PORT || 8080;
app.listen(PORT, () => {
    console.log("app is listening on port 8080");
});

