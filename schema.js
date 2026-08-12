const Joi = require("joi");

module.exports.listingSchema = Joi.object({
    listing : Joi.object({
        title : Joi.string().required(),
        description : Joi.string().required(),
        location : Joi.string().required(),
        country : Joi.string().required(),
        price : Joi.alternatives().try(Joi.string(), Joi.number()).required(),
        image : Joi.string().allow("", null),
        categories: Joi.array().items(Joi.string()).optional(),
        amenities: Joi.array().items(Joi.string()).optional()
    }).unknown(true)
}).unknown(true)

module.exports.reviewSchema = Joi.object({
    review: Joi.object({
        rating: Joi.number().required().min(1).max(5),
        comment: Joi.string().required()
    }).required()
});