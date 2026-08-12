const windows = new Map();

function aiRateLimit({ key, maxRequests, windowMs = 60 * 60 * 1000 }) {
    return (req, res, next) => {
        const userId = req.user && req.user._id;
        if (!userId) return res.status(401).json({ error: 'Please log in to use AI features.' });
        const now = Date.now();
        const bucketKey = `${key}:${userId}`;
        const existing = windows.get(bucketKey);
        const bucket = !existing || existing.expiresAt <= now ? { count: 0, expiresAt: now + windowMs } : existing;
        if (bucket.count >= maxRequests) {
            const retryAfterSeconds = Math.ceil((bucket.expiresAt - now) / 1000);
            res.set('Retry-After', String(retryAfterSeconds));
            return res.status(429).json({ error: 'AI request limit reached. Please try again later.', retryAfterSeconds });
        }
        bucket.count += 1;
        windows.set(bucketKey, bucket);
        res.set('X-RateLimit-Remaining', String(maxRequests - bucket.count));
        next();
    };
}

module.exports = { aiRateLimit, windows };
