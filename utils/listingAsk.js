const Listing = require('../models/listing');
const { logAiUsage } = require('./aiUsage');
const { fetchOpenAI } = require('./openaiFetch');

const RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000;
const MAX_QUESTIONS_PER_HOUR = 10;
const rateLimitStore = new Map();

function getRateLimitBucketKey(userId, listingId) {
    return `${String(userId)}:${String(listingId)}`;
}

function checkRateLimit(userId, listingId) {
    const key = getRateLimitBucketKey(userId, listingId);
    const now = Date.now();

    const existing = rateLimitStore.get(key);
    if (!existing || existing.windowExpiresAt <= now) {
        rateLimitStore.set(key, {
            count: 1,
            windowExpiresAt: now + RATE_LIMIT_WINDOW_MS
        });
        return { allowed: true, remaining: MAX_QUESTIONS_PER_HOUR - 1 };
    }

    if (existing.count >= MAX_QUESTIONS_PER_HOUR) {
        return { allowed: false, retryAfterMs: existing.windowExpiresAt - now };
    }

    existing.count += 1;
    rateLimitStore.set(key, existing);

    return {
        allowed: true,
        remaining: MAX_QUESTIONS_PER_HOUR - existing.count
    };
}

function buildListingAskContext(listing) {
    const description = listing.description || 'No description provided.';
    const location = listing.location || 'Unknown location';
    const country = listing.country || 'Unknown country';
    const amenities = Array.isArray(listing.amenities) && listing.amenities.length > 0
        ? listing.amenities
        : ['No listed amenities'];
    const rules = Array.isArray(listing.houseRules) && listing.houseRules.length > 0
        ? listing.houseRules
        : ['No house rules listed'];

    return {
        title: listing.title || 'Untitled listing',
        description,
        location,
        country,
        price: listing.price || null,
        amenities,
        houseRules: rules,
        fullContext: `Listing title: ${listing.title || 'Untitled listing'}\nDescription: ${description}\nLocation: ${location}, ${country}\nAmenities: ${amenities.join(', ')}\nHouse Rules: ${rules.join(', ')}.`
    };
}

async function askListingQuestion(listingId, question, { userId = null, endpoint = 'listing-ask' } = {}) {
    const listing = await Listing.findById(listingId);
    if (!listing) {
        throw new Error('Listing not found');
    }

    const context = buildListingAskContext(listing);
    const questionText = String(question || '').trim();

    if (!questionText) {
        throw new Error('Question text is required');
    }

    if (!process.env.OPENAI_API_KEY) {
        return { ...fallbackListingAnswer(questionText, context.fullContext, context), fallback: true };
    }

    const messages = [
        {
            role: 'system',
            content: 'You answer questions about a specific accommodation listing using only the listing context below. If the answer is not present in the context, reply with exactly: "I don\'t have that info, please message the host". Do not infer or invent facts. Return JSON with an "answer" string.'
        },
        {
            role: 'user',
            content: `Question: ${questionText}\n\nListing context:\n${context.fullContext}`
        }
    ];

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
                messages,
                temperature: 0.1
            })
        });

        if (!response.ok) {
            throw new Error(`OpenAI API returned ${response.status}`);
        }

        const data = await response.json();
        await logAiUsage({ userId, endpoint, model: 'gpt-4o-mini', usage: data.usage });
        const raw = data.choices?.[0]?.message?.content || '';
        const sanitized = raw.trim().startsWith('```')
            ? raw.trim().replace(/^```json\s*/, '').replace(/```$/, '').trim()
            : raw.trim();

        const parsed = JSON.parse(sanitized);
        const answer = typeof parsed.answer === 'string' ? parsed.answer : 'I don\'t have that info, please message the host';

        return { answer, fallback: false };
    } catch (err) {
        await logAiUsage({ userId, endpoint, model: 'gpt-4o-mini', success: false });
        console.error('OpenAI listing ask failed:', err.message);
        return { ...fallbackListingAnswer(questionText, context.fullContext, context), fallback: true };
    }
}

function fallbackListingAnswer(question, contextText, context) {
    const lowerQuestion = String(question || '').toLowerCase();
    const lowerContext = String(contextText || '').toLowerCase();

    if (!lowerQuestion || !lowerContext) {
        return { answer: 'I don\'t have that info, please message the host' };
    }

    const answers = {
        description: context.description || '',
        location: `${context.location}, ${context.country}`,
        price: context.price ? `₹${context.price}` : null,
        amenities: context.amenities.join(', '),
        rules: context.houseRules.join(', ')
    };

    if (lowerQuestion.includes('description') || lowerQuestion.includes('what is it') || lowerQuestion.includes('about')) {
        return { answer: answers.description };
    }

    if (lowerQuestion.includes('location') || lowerQuestion.includes('where')) {
        return { answer: answers.location };
    }

    if (lowerQuestion.includes('price') || lowerQuestion.includes('cost') || lowerQuestion.includes('night')) {
        return answers.price
            ? { answer: `The listing is priced at ${answers.price} per night.` }
            : { answer: 'I don\'t have that info, please message the host' };
    }

    if (lowerQuestion.includes('amenit') || lowerQuestion.includes('wifi') || lowerQuestion.includes('pool') || lowerQuestion.includes('facilit')) {
        return { answer: `The listing includes: ${answers.amenities}.` };
    }

    if (lowerQuestion.includes('rules') || lowerQuestion.includes('rule') || lowerQuestion.includes('check in') || lowerQuestion.includes('house')) {
        return { answer: `House rules: ${answers.rules}.` };
    }

    if (lowerQuestion.includes('host')) {
        return { answer: 'I don\'t have that info, please message the host' };
    }

    return { answer: 'I don\'t have that info, please message the host' };
}

module.exports = {
    askListingQuestion,
    checkRateLimit,
    RATE_LIMIT_WINDOW_MS,
    MAX_QUESTIONS_PER_HOUR,
    rateLimitStore
};
