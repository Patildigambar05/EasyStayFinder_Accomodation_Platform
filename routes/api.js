const express = require('express');
const router = express.Router();
const Listing = require('../models/listing');
const User = require('../models/user');
const wrapAsync = require('../utils/wrapAsync');
const { isLoggedIn, isOwner, isListingOwner } = require('../middleware');
const { generatePricingSuggestionForListing } = require('../utils/pricingSuggestion');
const { askListingQuestion } = require('../utils/listingAsk');
const { generateAiSummaryForListing, generateReviewSummariesForNewReviews } = require('../utils/aiReviewSummary');
const { logAiUsage } = require('../utils/aiUsage');
const { aiRateLimit } = require('../utils/aiRateLimit');
const { fetchOpenAI } = require('../utils/openaiFetch');

// Controlled vocabulary for vibe tags (20 elements)
const CONTROLLED_VOCABULARY = [
  "workation-friendly", "family-quiet", "nightlife-close", "beach-vibe", 
  "mountain-retreat", "city-pulse", "historic-charm", "modern-luxury",
  "budget-friendly", "romantic-getaway", "pet-friendly", "eco-friendly",
  "adventure-hub", "rustic-cabin", "spacious-living", "cozy-space",
  "lakefront", "forest-hideaway", "surf-spot", "foodie-heaven"
];

// Simple in-memory LRU-like cache for search query embeddings and extracted intents
const searchCache = new Map();
const MAX_CACHE_SIZE = 100;

function getCachedSearch(query) {
    return searchCache.get(query);
}

function cacheSearch(query, data) {
    if (searchCache.size >= MAX_CACHE_SIZE) {
        const oldestKey = searchCache.keys().next().value;
        searchCache.delete(oldestKey);
    }
    searchCache.set(query, data);
}

function getHighestGuestFitScore(guestFitScore) {
    const scores = guestFitScore instanceof Map
        ? [...guestFitScore.values()]
        : Object.values(guestFitScore || {});
    const numericScores = scores.map(Number).filter(Number.isFinite);
    return numericScores.length ? Math.max(...numericScores) : 0;
}

async function standardListingSearch(query, filters = {}) {
    const keywords = String(query || '').trim().split(/\s+/).filter(Boolean);
    const filter = {};
    if (keywords.length) {
        const keywordRegex = new RegExp(keywords.map(word => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'i');
        filter.$or = [
            { title: keywordRegex }, { description: keywordRegex }, { location: keywordRegex },
            { country: keywordRegex }, { vibeTags: keywordRegex }, { amenities: keywordRegex }
        ];
    }
    if (filters.location) filter.location = new RegExp(filters.location, 'i');
    if (filters.minPrice || filters.maxPrice) {
        filter.price = {};
        if (filters.minPrice) filter.price.$gte = Number(filters.minPrice);
        if (filters.maxPrice) filter.price.$lte = Number(filters.maxPrice);
    }
    if (Array.isArray(filters.amenities) && filters.amenities.length) filter.amenities = { $all: filters.amenities };
    const listings = await Listing.find(filter).limit(20).lean();
    return listings.map(listing => ({ ...listing, explanation: 'Matched by your keywords and selected filters.' }));
}

router.get('/recommendations', isLoggedIn, wrapAsync(async (req, res) => {
    const user = await User.findById(req.user._id)
        .populate({ path: 'wishlist', select: 'vibeTags' })
        .lean();

    if (!user) return res.status(404).json({ error: 'User not found' });

    const tagFrequency = new Map();
    const addTags = tags => (tags || []).forEach(tag => {
        if (typeof tag !== 'string' || !tag.trim()) return;
        const normalizedTag = tag.trim();
        tagFrequency.set(normalizedTag, (tagFrequency.get(normalizedTag) || 0) + 1);
    });

    (user.bookingHistory || []).forEach(entry => addTags(entry.vibeTagsAtBooking));
    (user.wishlist || []).forEach(listing => addTags(listing.vibeTags));

    const preferenceTags = [...tagFrequency.keys()];
    const seenListingIds = [
        ...(user.bookingHistory || []).map(entry => entry.listingId).filter(Boolean),
        ...(user.wishlist || []).map(listing => listing._id)
    ];

    if (!preferenceTags.length) return res.json({ recommendations: [] });

    const candidates = await Listing.find({
        _id: { $nin: seenListingIds },
        owner: { $ne: user._id },
        vibeTags: { $in: preferenceTags }
    }).select('title image price location country vibeTags guestFitScore').lean();

    const recommendations = candidates
        .map(listing => {
            const overlapCount = (listing.vibeTags || []).filter(tag => tagFrequency.has(tag)).length;
            return {
                ...listing,
                overlapCount,
                guestFitScoreRelevance: getHighestGuestFitScore(listing.guestFitScore)
            };
        })
        .sort((a, b) => b.guestFitScoreRelevance - a.guestFitScoreRelevance || b.overlapCount - a.overlapCount)
        .slice(0, 12);

    res.json({ recommendations });
}));

/**
 * Extracts structured intent details from a natural language query using AI.
 * Falls back to keyword parsing offline.
 */
async function extractSearchIntentFromAI(query, userId) {
    if (!process.env.OPENAI_API_KEY) {
        // Fallback programmatic keyword matching
        const locationMatch = query.match(/in\s+([A-Za-z\s]+)/i);
        const location = locationMatch ? locationMatch[1].trim() : null;
        
        let maxBudget = null;
        if (query.match(/under\s*\$*(\d+)/i)) {
            maxBudget = parseInt(query.match(/under\s*\$*(\d+)/i)[1]);
        } else if (query.match(/budget\s*of\s*\$*(\d+)/i)) {
            maxBudget = parseInt(query.match(/budget\s*of\s*\$*(\d+)/i)[1]);
        }

        const amenities = [];
        if (query.match(/wifi/i)) amenities.push('wifi');
        if (query.match(/pool/i)) amenities.push('pool');
        if (query.match(/kitchen/i)) amenities.push('kitchen');
        if (query.match(/ac/i)) amenities.push('ac');

        const tripType = query.match(/family/i) ? 'family' : (query.match(/work/i) ? 'business' : 'leisure');

        return {
            location,
            minBudget: null,
            maxBudget,
            tripType,
            amenities
        };
    }

    let attempts = 0;
    while (attempts < 2) {
        attempts++;
        try {
            const response = await fetchOpenAI('https://api.openai.com/v1/chat/completions', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${process.env.OPENAI_API_KEY}`
                },
                body: JSON.stringify({
                    model: 'gpt-4o-mini',
                    response_format: { type: 'json_object' },
                    messages: [
                        {
                            role: 'system',
                            content: `You are an AI assistant that extracts structured search intent from natural language queries for accommodations.
Return a JSON object containing:
- "location": location string or null
- "minBudget": number budget minimum or null
- "maxBudget": number budget maximum or null
- "tripType": one of "family", "couple", "solo", "group", "business", or null
- "amenities": array of amenities requested (e.g. "wifi", "pool", "kitchen", "ac", "tv", "washer", "gym", "fireplace", "hot_tub")

Do not output markdown formatting. Output only valid raw JSON.`
                        },
                        {
                            role: 'user',
                            content: `Query: "${query}"`
                        }
                    ],
                    temperature: 0.1
                })
            });

            if (!response.ok) {
                throw new Error(`OpenAI API returned status ${response.status}`);
            }

            const data = await response.json();
            await logAiUsage({ userId, endpoint: 'vibe-search:intent', model: 'gpt-4o-mini', usage: data.usage });
            let text = data.choices[0].message.content.trim();
            if (text.startsWith('```')) {
                text = text.replace(/^```json\s*/, '').replace(/```$/, '').trim();
            }
            return JSON.parse(text);
        } catch (err) {
            await logAiUsage({ userId, endpoint: 'vibe-search:intent', model: 'gpt-4o-mini', success: false });
            console.error(`AI intent extraction attempt ${attempts} failed:`, err.message);
            if (attempts >= 2) throw err;
        }
    }
}

/**
 * Generates explanations in a single batch for why each matched listing matches the query.
 * Falls back to tag/location-based strings offline.
 */
async function generateExplanationsFromAI(query, extractedIntent, listings, userId) {
    if (!process.env.OPENAI_API_KEY || listings.length === 0) {
        const explanationMap = {};
        listings.forEach(l => {
            const primaryTag = l.vibeTags && l.vibeTags.length > 0 ? l.vibeTags[0] : 'great features';
            explanationMap[l._id.toString()] = `This matches your query perfectly as it offers a ${primaryTag} atmosphere situated in ${l.location || 'a prime location'} matching your preferences.`;
        });
        return explanationMap;
    }

    let attempts = 0;
    while (attempts < 2) {
        attempts++;
        try {
            const response = await fetchOpenAI('https://api.openai.com/v1/chat/completions', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${process.env.OPENAI_API_KEY}`
                },
                body: JSON.stringify({
                    model: 'gpt-4o-mini',
                    response_format: { type: 'json_object' },
                    messages: [
                        {
                            role: 'system',
                            content: `You are an AI assistant that provides a short one-sentence explanation for why each listing fits a traveler's search context.
Return a JSON object mapping each listing ID to a short explanation string (15-25 words).
Format:
{
  "listing_id_1": "Explanation for listing 1.",
  "listing_id_2": "Explanation for listing 2."
}`
                        },
                        {
                            role: 'user',
                            content: `Traveler Query: "${query}"
Extracted Intent: ${JSON.stringify(extractedIntent)}

Listings to explain:
${listings.map(l => `ID: ${l._id} | Title: "${l.title}" | Price: $${l.price} | Location: ${l.location}, ${l.country} | Vibe Tags: ${(l.vibeTags || []).join(', ')}`).join('\n')}`
                        }
                    ],
                    temperature: 0.3
                })
            });

            if (!response.ok) {
                throw new Error(`OpenAI API returned status ${response.status}`);
            }

            const data = await response.json();
            await logAiUsage({ userId, endpoint: 'vibe-search:explanations', model: 'gpt-4o-mini', usage: data.usage });
            let text = data.choices[0].message.content.trim();
            if (text.startsWith('```')) {
                text = text.replace(/^```json\s*/, '').replace(/```$/, '').trim();
            }
            return JSON.parse(text);
        } catch (err) {
            await logAiUsage({ userId, endpoint: 'vibe-search:explanations', model: 'gpt-4o-mini', success: false });
            console.error(`AI explanation generation attempt ${attempts} failed:`, err.message);
            if (attempts >= 2) throw err;
        }
    }
}

/**
 * Sends listing payload to OpenAI GPT API to extract vibe tags and fit scores.
 * Includes a retry-once policy and handles error scenarios.
 * Availability failures are returned to the host so tags can be entered manually.
 */
async function generateVibeTagsFromAI(payload, userId) {
    if (!process.env.OPENAI_API_KEY) {
        throw new Error('OPENAI_API_KEY is not configured');
    }

    let attempts = 0;
    while (attempts < 2) {
        attempts++;
        try {
            const response = await fetchOpenAI('https://api.openai.com/v1/chat/completions', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${process.env.OPENAI_API_KEY}`
                },
                body: JSON.stringify({
                    model: 'gpt-4o-mini',
                    response_format: { type: 'json_object' },
                    messages: [
                        {
                            role: 'system',
                            content: `You are an AI that extracts vibe tags and guest fit scores for accommodation listings. 
Return a JSON object containing:
1. "vibeTags": an array of 3-6 strings selected ONLY from this list: ${JSON.stringify(CONTROLLED_VOCABULARY)}.
2. "guestFitScore": an object mapping traveler types ("solo-traveler", "family", "couple", "group", "business-traveler") to scores between 0.0 and 1.0.

Do not output markdown block backticks or formatting. Output only valid raw JSON.`
                        },
                        {
                            role: 'user',
                            content: `Listing Title: ${payload.title}
Description: ${payload.description}
Amenities: ${payload.amenities.join(', ')}
Reviews: ${payload.reviews.join('\n')}`
                        }
                    ],
                    temperature: 0.2
                })
            });

            if (!response.ok) {
                throw new Error(`OpenAI API returned status ${response.status}`);
            }

            const data = await response.json();
            await logAiUsage({ userId, endpoint: 'generate-vibe-tags', model: 'gpt-4o-mini', usage: data.usage });
            let text = data.choices[0].message.content.trim();
            
            // Sanitization: strip markdown code blocks if the model returned them anyway
            if (text.startsWith('```')) {
                text = text.replace(/^```json\s*/, '').replace(/```$/, '').trim();
            }

            const parsed = JSON.parse(text);
            if (!parsed.vibeTags || !Array.isArray(parsed.vibeTags) || !parsed.guestFitScore) {
                throw new Error('AI response structure is missing vibeTags or guestFitScore properties');
            }
            
            return parsed;
        } catch (err) {
            await logAiUsage({ userId, endpoint: 'generate-vibe-tags', model: 'gpt-4o-mini', success: false });
            console.error(`AI vibe tags generation attempt ${attempts} failed:`, err.message);
            if (attempts >= 2) {
                throw err;
            }
        }
    }
}

router.post('/listings/:id/generate-vibe-tags', isLoggedIn, aiRateLimit({ key: 'generate-vibe-tags', maxRequests: 10 }), isListingOwner, wrapAsync(async (req, res) => {
    const { id } = req.params;
    const listing = await Listing.findById(id).populate('reviews');

    if (!listing) {
        return res.status(404).json({ error: 'Listing not found' });
    }

    const reviewTexts = listing.reviews.map(r => r.comment || '');
    const payload = {
        title: listing.title,
        description: listing.description || '',
        amenities: listing.amenities || [],
        reviews: reviewTexts
    };

    try {
        const { vibeTags, guestFitScore } = await generateVibeTagsFromAI(payload, req.user._id);

        return res.status(200).json({
            message: 'Vibe tags generated successfully. Review them before saving.',
            vibeTags,
            guestFitScore
        });
    } catch (err) {
        console.error('Failed to generate vibe tags:', err);
        return res.status(503).json({
            error: 'AI unavailable, add tags manually',
            manualEntry: true
        });
    }
}));

// Save AI-assisted listing changes only after the host has reviewed them.
router.patch('/listings/:id/ai-details', isLoggedIn, isListingOwner, wrapAsync(async (req, res) => {
    const { id } = req.params;
    const { vibeTags, guestFitScore, price } = req.body || {};
    const updates = {};

    if (vibeTags !== undefined) {
        if (!Array.isArray(vibeTags) || vibeTags.some(tag => typeof tag !== 'string' || !tag.trim())) {
            return res.status(400).json({ error: 'Vibe tags must be an array of non-empty strings' });
        }
        updates.vibeTags = vibeTags.map(tag => tag.trim());
    }

    if (guestFitScore !== undefined) updates.guestFitScore = guestFitScore;

    if (price !== undefined) {
        const numericPrice = Number(price);
        if (!Number.isFinite(numericPrice) || numericPrice <= 0) {
            return res.status(400).json({ error: 'Price must be a positive number' });
        }
        updates.price = numericPrice;
    }

    if (Object.keys(updates).length === 0) {
        return res.status(400).json({ error: 'No AI-assisted changes were provided' });
    }

    const listing = await Listing.findByIdAndUpdate(id, { $set: updates }, { new: true });
    return res.status(200).json({
        message: 'Listing updated successfully',
        listing: {
            vibeTags: listing.vibeTags,
            guestFitScore: listing.guestFitScore,
            price: listing.price
        }
    });
}));

/**
 * POST /api/search/vibe-match
 * Accepts { query: string, filters?: { minPrice, maxPrice, location, amenities } }
 * Returns top 20 listings matched semantic-vibe embedding + weighted structured filters + AI matched explanation.
 */
router.get('/listings/:id/pricing-suggestion', isLoggedIn, aiRateLimit({ key: 'pricing-suggestion', maxRequests: 15 }), wrapAsync(async (req, res) => {
    const { id } = req.params;

    const listing = await Listing.findById(id);
    if (!listing) {
        return res.status(404).json({ error: 'Listing not found' });
    }

    if (!listing.owner || !req.user || !listing.owner.equals(req.user._id)) {
        return res.status(403).json({ error: 'Host-only route: only the listing owner may request pricing suggestions' });
    }

    const suggestion = await generatePricingSuggestionForListing(id, { userId: req.user._id, endpoint: 'pricing-suggestion' });
    return res.status(200).json(suggestion);
}));

router.post('/listings/:id/ask', isLoggedIn, aiRateLimit({ key: 'listing-ask', maxRequests: 10 }), wrapAsync(async (req, res) => {
    const { id } = req.params;
    const { question } = req.body || {};

    if (!question || typeof question !== 'string' || !question.trim()) {
        return res.status(400).json({ error: 'Question is required and must be a string' });
    }

    const listing = await Listing.findById(id);
    if (!listing) {
        return res.status(404).json({ error: 'Listing not found' });
    }

    const answer = await askListingQuestion(id, question, { userId: req.user._id, endpoint: 'listing-ask' });

    return res.status(200).json({
        answer: answer.answer,
        fallback: Boolean(answer.fallback),
        rateLimitWindowHours: 1
    });
}));

router.post('/listings/:id/ai-review-summary', isLoggedIn, aiRateLimit({ key: 'review-summary', maxRequests: 5 }), wrapAsync(async (req, res) => {
    const { id } = req.params;
    const { force = false } = req.body || {};

    const listing = await Listing.findById(id);
    if (!listing) {
        return res.status(404).json({ error: 'Listing not found' });
    }

    if (!listing.owner || !req.user || !listing.owner.equals(req.user._id)) {
        return res.status(403).json({ error: 'Host-only route: only the listing owner may request a review summary refresh' });
    }

    const result = await generateAiSummaryForListing(id, { force: Boolean(force), userId: req.user._id, endpoint: 'review-summary' });
    return res.status(200).json(result);
}));

router.post('/listings/ai-review-summaries', isLoggedIn, aiRateLimit({ key: 'bulk-review-summary', maxRequests: 2 }), wrapAsync(async (req, res) => {
    const { force = false } = req.body || {};

    const summary = await generateReviewSummariesForNewReviews({ userId: req.user._id, endpoint: 'bulk-review-summary' });
    return res.status(200).json({
        processed: summary.processed,
        date: new Date().toISOString(),
        results: summary.results
    });
}));

router.post('/search/vibe-match', isLoggedIn, aiRateLimit({ key: 'vibe-search', maxRequests: 30 }), wrapAsync(async (req, res) => {
    const { query, filters = {} } = req.body;
    if (!query || typeof query !== 'string') {
        return res.status(400).json({ error: 'Query parameter is required and must be a string' });
    }

    if (!process.env.OPENAI_API_KEY) {
        const fallbackResults = await standardListingSearch(query, filters);
        return res.status(200).json({ query, fallback: true, resultsCount: fallbackResults.length, results: fallbackResults });
    }

    try {
    const startCacheCheck = Date.now();
    let cached = getCachedSearch(query);
    let queryEmbedding;
    let extractedIntent;

    if (cached) {
        console.log(`Cache HIT for query: "${query}" (check took ${Date.now() - startCacheCheck}ms)`);
        queryEmbedding = cached.queryEmbedding;
        extractedIntent = cached.extractedIntent;
    } else {
        console.log(`Cache MISS for query: "${query}"`);
        const { generateEmbedding } = require('../utils/vectorSearch');
        
        // Execute AI intent extraction and embedding generation concurrently
        const [intentResult, embeddingResult] = await Promise.all([
            extractSearchIntentFromAI(query, req.user._id),
            generateEmbedding(query, { userId: req.user._id, endpoint: 'vibe-search:embedding' })
        ]);

        extractedIntent = intentResult;
        queryEmbedding = embeddingResult;

        cacheSearch(query, { queryEmbedding, extractedIntent });
    }

    // Perform vector semantic search (will fallback to local cosine similarity calculation if Atlas is unavailable)
    const { semanticSearch } = require('../utils/vectorSearch');
    const rawResults = await semanticSearch(queryEmbedding, 50);

    // Score and rank listings using combined similarity (60%) + filter matching (40%) weights
    const scoredListings = rawResults.map(listing => {
        const semScore = listing.similarityScore || listing.score || 0;
        let matchCount = 0;
        let matchTotal = 0;

        // Budget matching
        const maxPrice = filters.maxPrice || extractedIntent.maxBudget;
        const minPrice = filters.minPrice || extractedIntent.minBudget;
        if (maxPrice || minPrice) {
            matchTotal++;
            const price = listing.price || 0;
            let priceFit = true;
            if (minPrice && price < minPrice) priceFit = false;
            if (maxPrice && price > maxPrice) priceFit = false;
            if (priceFit) matchCount++;
        }

        // Location matching
        const locConstraint = filters.location || extractedIntent.location;
        if (locConstraint) {
            matchTotal++;
            const lRegex = new RegExp(locConstraint, 'i');
            if (lRegex.test(listing.location) || lRegex.test(listing.country)) {
                matchCount++;
            }
        }

        // Amenities matching
        const reqAmenities = [
            ...(filters.amenities || []),
            ...(extractedIntent.amenities || [])
        ];
        if (reqAmenities.length > 0) {
            matchTotal++;
            const present = reqAmenities.filter(am => 
                listing.amenities && listing.amenities.includes(am)
            );
            matchCount += (present.length / reqAmenities.length);
        }

        const filterScore = matchTotal > 0 ? (matchCount / matchTotal) : 1.0;
        const combinedScore = (0.6 * semScore) + (0.4 * filterScore);

        return {
            ...listing,
            semScore,
            filterScore,
            combinedScore
        };
    });

    // Rank descending by combined score and slice to top 20
    scoredListings.sort((a, b) => b.combinedScore - a.combinedScore);
    const top20 = scoredListings.slice(0, 20);

    // Generate explanations for matches in a single batch
    const explanationMap = await generateExplanationsFromAI(query, extractedIntent, top20, req.user._id);

    // Map explanations back into top results
    const finalResults = top20.map(l => {
        const idStr = l._id.toString();
        return {
            ...l,
            explanation: explanationMap[idStr] || 'This listing fits your search context.'
        };
    });

    return res.status(200).json({
        query,
        extractedIntent,
        resultsCount: finalResults.length,
        results: finalResults
    });
    } catch (error) {
        console.error('Vibe search unavailable; using keyword search:', error.message);
        const fallbackResults = await standardListingSearch(query, filters);
        return res.status(200).json({
            query,
            fallback: true,
            resultsCount: fallbackResults.length,
            results: fallbackResults
        });
    }
}));

module.exports = router;
