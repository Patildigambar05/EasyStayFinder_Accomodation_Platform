const Listing = require('../models/listing');
const { logAiUsage } = require('./aiUsage');
const { fetchOpenAI } = require('./openaiFetch');

function toNumber(value) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
}

function calculateMedian(values) {
    if (!Array.isArray(values) || values.length === 0) return null;
    const sorted = [...values].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);

    if (sorted.length % 2 === 0) {
        return (sorted[mid - 1] + sorted[mid]) / 2;
    }

    return sorted[mid];
}

function calculatePercentile(currentPrice, prices) {
    if (!Array.isArray(prices) || prices.length === 0 || !Number.isFinite(currentPrice)) {
        return null;
    }

    const sorted = [...prices].sort((a, b) => a - b);
    const below = sorted.filter(price => price < currentPrice).length;
    const equal = sorted.filter(price => price === currentPrice).length;
    const total = sorted.length;

    if (total === 0) return null;

    return ((below + (equal / 2)) / total) * 100;
}

function getSuggestedPrice({ currentPrice, averagePrice, medianPrice, pricePercentile }) {
    if (!Number.isFinite(currentPrice) || !Number.isFinite(averagePrice) || !Number.isFinite(medianPrice)) {
        return null;
    }

    if (pricePercentile < 50) return Math.round(averagePrice * 1.03);
    if (pricePercentile > 75) return Math.round(medianPrice);
    return Math.round(currentPrice);
}

async function generatePricingSuggestionForListing(listingId, usageContext = {}) {
    const listing = await Listing.findById(listingId);
    if (!listing) {
        throw new Error('Listing not found');
    }

    const comparableCandidates = await Listing.find({
        _id: { $ne: listing._id },
        location: listing.location,
        price: { $ne: null, $gt: 0 }
    }).lean();

    const targetAmenities = new Set((listing.amenities || []).map(a => String(a)));
    const targetCategories = new Set((listing.categories || []).map(a => String(a)));

    const comparable = comparableCandidates
        .map(candidate => {
            const candidateAmenities = new Set((candidate.amenities || []).map(a => String(a)));
            const candidateCategories = new Set((candidate.categories || []).map(a => String(a)));

            const amenityIntersection = [...targetAmenities].filter(a => candidateAmenities.has(a)).length;
            const categoryIntersection = [...targetCategories].filter(c => candidateCategories.has(c)).length;

            const targetAmenityCount = Math.max(targetAmenities.size, 1);
            const targetCategoryCount = Math.max(targetCategories.size, 1);

            const amenitySimilarity = amenityIntersection / targetAmenityCount;
            const categorySimilarity = categoryIntersection / targetCategoryCount;
            const combinedSimilarity = (amenitySimilarity * 0.75) + (categorySimilarity * 0.25);

            const price = toNumber(candidate.price);
            return {
                booking: candidate,
                similarity: combinedSimilarity,
                price,
                amenityIntersection,
                categoryIntersection
            };
        })
        .filter(result => {
            const price = toNumber(result.booking.price);
            if (!Number.isFinite(price)) return false;
            if (result.similarity < 0.25 && result.amenityIntersection < 1) return false;
            return true;
        })
        .sort((a, b) => b.similarity - a.similarity)
        .slice(0, 10);

    const selected = comparable.map(entry => entry.booking);
    const priceValues = selected.map(entry => toNumber(entry.price)).filter(Number.isFinite);

    const currentPrice = toNumber(listing.price);
    const candidatePriceValues = [...priceValues, currentPrice];
    const comparablePrices = priceValues;

    const averagePrice = comparablePrices.length > 0
        ? comparablePrices.reduce((sum, price) => sum + price, 0) / comparablePrices.length
        : null;

    const medianPrice = calculateMedian(comparablePrices);

    const pricePercentile = calculatePercentile(currentPrice, candidatePriceValues);
    const suggestedPrice = getSuggestedPrice({ currentPrice, averagePrice, medianPrice, pricePercentile });

    const aiSuggestion = await buildPricingSuggestionText({
        currentPrice,
        averagePrice,
        medianPrice,
        pricePercentile,
        comparableCount: comparablePrices.length,
        location: listing.location,
        title: listing.title
    }, usageContext);

    return {
        listingId: listing._id,
        location: listing.location,
        currentPrice,
        averagePrice,
        medianPrice,
        comparableCount: comparablePrices.length,
        comparablePrices,
        pricePercentile,
        suggestedPrice,
        aiSuggestion,
        comparableListings: selected.slice(0, 10).map(candidate => ({
            id: candidate._id,
            title: candidate.title,
            location: candidate.location,
            price: toNumber(candidate.price),
            amenities: candidate.amenities || [],
            categories: candidate.categories || []
        }))
    };
}

async function buildPricingSuggestionText(context, { userId = null, endpoint = 'pricing-suggestion' } = {}) {
    const { currentPrice, averagePrice, medianPrice, pricePercentile, comparableCount, location, title } = context;

    if (!process.env.OPENAI_API_KEY) {
        return fallbackPriceSuggestion(context);
    }

    const payload = {
        model: 'gpt-4o-mini',
        response_format: { type: 'json_object' },
        messages: [
            {
                role: 'system',
                content: 'You are a pricing analyst for a short-term stay marketplace. Produce a short, plain-English host recommendation based on a listing and comparable nearby prices. Return JSON with an "explanation" string only.'
            },
            {
                role: 'user',
                content: `Current listing title: ${title}\nCurrent listing location: ${location}\nCurrent night price: ${currentPrice}\nComparable listings count: ${comparableCount}\nAverage nearby price: ${averagePrice}\nMedian nearby price: ${medianPrice}\nCurrent listing percentile rank among comparable prices: ${pricePercentile}%\nPlease write a plain-English suggestion to the host. Keep it concise and honest. Return a JSON object with only field "explanation".`
            }
        ],
        temperature: 0.2
    };

    try {
        const response = await fetchOpenAI('https://api.openai.com/v1/chat/completions', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${process.env.OPENAI_API_KEY}`
            },
            body: JSON.stringify(payload)
        });

        if (!response.ok) {
            throw new Error(`OpenAI API returned ${response.status}`);
        }

        const data = await response.json();
        await logAiUsage({ userId, endpoint, model: 'gpt-4o-mini', usage: data.usage });
        const raw = data.choices?.[0]?.message?.content || '';
        const content = raw.trim().startsWith('```')
            ? raw.trim().replace(/^```json\s*/, '').replace(/```$/, '').trim()
            : raw.trim();

        const parsed = JSON.parse(content);
        if (parsed.explanation && typeof parsed.explanation === 'string') {
            return { explanation: parsed.explanation };
        }

        return fallbackPriceSuggestion(context);
    } catch (err) {
        await logAiUsage({ userId, endpoint, model: 'gpt-4o-mini', success: false });
        console.error('Failed to generate pricing suggestion via OpenAI:', err.message);
        return fallbackPriceSuggestion(context);
    }
}

function fallbackPriceSuggestion(context) {
    const { currentPrice, averagePrice, medianPrice, pricePercentile } = context;

    if (!Number.isFinite(currentPrice) || !Number.isFinite(averagePrice) || !Number.isFinite(medianPrice)) {
        return {
            explanation: 'There are not enough comparable nearby listings to generate a confident price recommendation yet.'
        };
    }

    const percentBelowOrAbove = Number(pricePercentile || 0);
    const averageDelta = averagePrice - currentPrice;

    if (percentBelowOrAbove < 50) {
        const suggested = Math.round(averagePrice + Math.max(0, Math.round(averagePrice * 0.03)));
        return {
            explanation: `Your price is ${Math.round(100 - percentBelowOrAbove)}% below similar nearby listings in ${context.location}. The average nearby nightly price is ₹${Math.round(averagePrice)}, so consider testing a base rate near ₹${suggested}.`
        };
    }

    if (percentBelowOrAbove > 75) {
        return {
            explanation: `Your price is above most nearby comparable listings in ${context.location}. The median nearby nightly price is ₹${Math.round(medianPrice)} versus your ₹${Math.round(currentPrice)}. You may be able to lower the nightly rate slightly to stay competitive.`
        };
    }

    return {
        explanation: `Your price sits in the middle of nearby comparable listings in ${context.location}. The average nearby nightly price is ₹${Math.round(averagePrice)} and the median is ₹${Math.round(medianPrice)}. Your current rate of ₹${Math.round(currentPrice)} is broadly aligned with the market.`
    };
}

module.exports = {
    generatePricingSuggestionForListing,
    buildPricingSuggestionText,
    fallbackPriceSuggestion,
    calculateMedian,
    calculatePercentile,
    getSuggestedPrice
};
