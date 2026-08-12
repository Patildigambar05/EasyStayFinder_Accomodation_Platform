const Listing = require('../models/listing');
const Review = require('../models/review');
const { logAiUsage } = require('./aiUsage');
const { fetchOpenAI } = require('./openaiFetch');

function normalizeReviewText(comment) {
    if (typeof comment !== 'string') return '';
    return comment.trim().replace(/\s+/g, ' ');
}

async function generateAiSummaryForListing(listingId, options = {}) {
    const { force = false } = options;

    const listing = await Listing.findById(listingId).populate('reviews');
    if (!listing) {
        throw new Error('Listing not found');
    }

    const reviewCount = Array.isArray(listing.reviews) ? listing.reviews.length : 0;
    if (reviewCount < 5 && !force) {
        return {
            skipped: true,
            reason: 'Listing does not have enough reviews to qualify for AI summarization.',
            reviewCount
        };
    }

    if (reviewCount < 5) {
        throw new Error('Listing must have at least 5 reviews before generating an AI summary.');
    }

    const texts = (listing.reviews || [])
        .map(review => normalizeReviewText(review && review.comment))
        .filter(Boolean);

    if (texts.length === 0) {
        return {
            skipped: true,
            reason: 'No review text is available to summarize.',
            reviewCount
        };
    }

    const aiSummary = await summarizeReviewTexts(texts, options);
    listing.aiSummary = {
        ...aiSummary,
        lastGeneratedAt: new Date()
    };

    await listing.save();

    return {
        ok: true,
        listingId: listing._id,
        aiSummary: listing.aiSummary
    };
}

async function summarizeReviewTexts(reviewTexts, { userId = null, endpoint = 'review-summary' } = {}) {
    if (!process.env.OPENAI_API_KEY) {
        return createFallbackSummary(reviewTexts);
    }

    const payload = {
        model: 'gpt-4o-mini',
        response_format: { type: 'json_object' },
        messages: [
            {
                role: 'system',
                content: 'You compress guest review feedback into concise, practical short-form pros and cons. Return exactly a JSON object with { "pros": string[], "cons": string[] }. Each array may contain at most 4 concise items. Keep output brief and non-duplicative. Do not include Markdown.'
            },
            {
                role: 'user',
                content: `Summarize these guest reviews in JSON only. \nReviews:\n${reviewTexts.map((text, index) => `${index + 1}. ${text}`).join('\n')}`
            }
        ],
        temperature: 0.2
    };

    let attempts = 0;
    while (attempts < 2) {
        attempts += 1;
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
            const cleaned = raw.trim().startsWith('```')
                ? raw.trim().replace(/^```json\s*/, '').replace(/```$/, '').trim()
                : raw.trim();

            const parsed = JSON.parse(cleaned);
            const pros = Array.isArray(parsed.pros)
                ? parsed.pros.map(value => String(value).trim()).filter(Boolean).slice(0, 4)
                : [];
            const cons = Array.isArray(parsed.cons)
                ? parsed.cons.map(value => String(value).trim()).filter(Boolean).slice(0, 4)
                : [];

            return {
                pros: pros.slice(0, 4),
                cons: cons.slice(0, 4)
            };
        } catch (err) {
            await logAiUsage({ userId, endpoint, model: 'gpt-4o-mini', success: false });
            console.error(`AI review summary attempt ${attempts} failed:`, err.message);
            if (attempts >= 2) {
                return createFallbackSummary(reviewTexts);
            }
        }
    }
}

function createFallbackSummary(reviewTexts) {
    const positives = [];
    const negatives = [];

    const positiveKeywords = [
        'clean', 'comfortable', 'friendly', 'helpful', 'quiet', 'spacious', 'beautiful', 'great', 'nice', 'well located',
        'safe', 'family', 'good', 'host', 'responsive', 'private', 'cozy', 'convenient', 'scenic', 'peaceful'
    ];

    const negativeKeywords = [
        'dirty', 'noisy', 'small', 'late', 'unresponsive', 'problem', 'poor', 'slow', 'old', 'price', 'broken',
        'crowded', 'uncomfortable', 'no parking', 'weak wifi', 'hard to find'
    ];

    for (const text of reviewTexts) {
        const lower = text.toLowerCase();
        for (const keyword of positiveKeywords) {
            if (lower.includes(keyword) && positives.length < 4) {
                const concise = keyword.length > 2 ? keyword : 'Positive experience';
                if (!positives.includes(concise)) positives.push(concise);
            }
        }

        for (const keyword of negativeKeywords) {
            if (lower.includes(keyword) && negatives.length < 4) {
                const concise = keyword.length > 2 ? keyword : 'Room for improvement';
                if (!negatives.includes(concise)) negatives.push(concise);
            }
        }
    }

    return {
        pros: positives.slice(0, 4),
        cons: negatives.slice(0, 4)
    };
}

async function generateReviewSummariesForNewReviews(usageContext = {}) {
    const listings = await Listing.find({}).populate('reviews');
    const candidates = [];

    for (const listing of listings) {
        const reviewCount = Array.isArray(listing.reviews) ? listing.reviews.length : 0;
        if (reviewCount < 5) {
            continue;
        }

        const lastGeneratedAt = listing.aiSummary && listing.aiSummary.lastGeneratedAt
            ? new Date(listing.aiSummary.lastGeneratedAt)
            : null;

        const newReviews = (listing.reviews || []).filter(review => {
            if (!review || !review.createdAt) return false;
            const reviewDate = new Date(review.createdAt);
            if (!lastGeneratedAt) {
                return true;
            }
            return reviewDate > lastGeneratedAt;
        });

        if (newReviews.length > 0 || !lastGeneratedAt) {
            candidates.push(listing);
        }
    }

    const results = [];

    for (const listing of candidates) {
        try {
            const result = await generateAiSummaryForListing(listing._id, usageContext);
            results.push(result);
        } catch (err) {
            console.error(`Failed to generate AI summary for listing ${listing._id}:`, err.message);
            results.push({
                ok: false,
                listingId: listing._id,
                error: err.message
            });
        }
    }

    return {
        processed: results.length,
        results
    };
}

module.exports = {
    generateAiSummaryForListing,
    generateReviewSummariesForNewReviews,
    summarizeReviewTexts,
    createFallbackSummary
};
