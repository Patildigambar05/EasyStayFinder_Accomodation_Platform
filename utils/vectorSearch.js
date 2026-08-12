const Listing = require('../models/listing');
const { logAiUsage } = require('./aiUsage');
const { fetchOpenAI } = require('./openaiFetch');

/**
 * Calculates the cosine similarity between two numeric vectors.
 * Formula: (A . B) / (||A|| * ||B||)
 * 
 * @param {number[]} vecA - The first vector.
 * @param {number[]} vecB - The second vector.
 * @returns {number} The similarity score between 0.0 and 1.0 (or -1.0 to 1.0).
 */
function cosineSimilarity(vecA, vecB) {
    if (!vecA || !vecB || vecA.length === 0 || vecA.length !== vecB.length) {
        return 0;
    }
    
    let dotProduct = 0;
    let normA = 0;
    let normB = 0;
    
    for (let i = 0; i < vecA.length; i++) {
        dotProduct += vecA[i] * vecB[i];
        normA += vecA[i] * vecA[i];
        normB += vecB[i] * vecB[i];
    }
    
    if (normA === 0 || normB === 0) {
        return 0;
    }
    
    return dotProduct / (Math.sqrt(normA) * Math.sqrt(normB));
}

/**
 * Performs semantic search over property listings.
 * Tries using Atlas Vector Search first, falling back to local in-memory cosine-similarity calculation if unsupported.
 * 
 * @param {number[]} queryEmbedding - Vector embedding of the search query.
 * @param {number} [limit=10] - Maximum number of results to return.
 * @returns {Promise<Object[]>} Array of listing objects scored by relevance.
 */
async function semanticSearch(queryEmbedding, limit = 10) {
    try {
        console.log('Attempting MongoDB Atlas Vector Search...');
        // Perform native Atlas Vector Search aggregation
        const results = await Listing.aggregate([
            {
                $vectorSearch: {
                    index: "vector_index", // Name of the Atlas vector index
                    path: "vibeEmbedding",
                    queryVector: queryEmbedding,
                    numCandidates: limit * 10,
                    limit: limit
                }
            }
        ]);
        
        console.log('Atlas Vector Search completed successfully.');
        return results;
    } catch (err) {
        console.warn(
            'Atlas Vector Search stage failed or is unsupported. ' +
            'Falling back to local in-memory cosine similarity search. Error details:',
            err.message || err
        );

        // Fallback: fetch listings with valid embeddings and evaluate in-memory
        const listings = await Listing.find({
            vibeEmbedding: { $exists: true, $not: { $size: 0 } }
        });

        const scored = listings
            .map(listing => {
                const score = cosineSimilarity(queryEmbedding, listing.vibeEmbedding);
                const doc = listing.toObject();
                doc.similarityScore = score;
                return doc;
            })
            .sort((a, b) => b.similarityScore - a.similarityScore)
            .slice(0, limit);

        return scored;
    }
}

/**
 * Generates a deterministic normalized unit vector embedding of dimension 1536 based on text.
 * Ensures consistent output and unit-length properties for local testing.
 * 
 * @param {string} text - The input text to hash and embed.
 * @returns {number[]} A 1536-dimensional float vector normalized to length 1.0.
 */
function generateMockEmbedding(text) {
    let hash = 0;
    for (let i = 0; i < text.length; i++) {
        hash = (hash << 5) - hash + text.charCodeAt(i);
        hash |= 0;
    }
    const embedding = [];
    let seed = Math.abs(hash) || 1;
    for (let i = 0; i < 1536; i++) {
        seed = (seed * 9301 + 49297) % 233280;
        embedding.push(seed / 233280);
    }
    let norm = 0;
    for (const val of embedding) {
        norm += val * val;
    }
    norm = Math.sqrt(norm);
    return embedding.map(val => val / (norm || 1));
}

/**
 * Request real embedding vector from OpenAI embeddings API.
 * 
 * @param {string} text - Input text.
 * @returns {Promise<number[]>}
 */
async function getOpenAIEmbedding(text, usageContext = {}) {
    const response = await fetchOpenAI('https://api.openai.com/v1/embeddings', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${process.env.OPENAI_API_KEY}`
        },
        body: JSON.stringify({
            model: 'text-embedding-3-small',
            input: text
        })
    });

    if (!response.ok) {
        throw new Error(`OpenAI Embeddings API returned status ${response.status}`);
    }

    const data = await response.json();
    await logAiUsage({ userId: usageContext.userId, endpoint: usageContext.endpoint || 'listing-embedding', model: 'text-embedding-3-small', usage: data.usage });
    return data.data[0].embedding;
}

/**
 * Unified embedding generator helper.
 * 
 * @param {string} text - The input string to embed.
 * @returns {Promise<number[]>}
 */
async function generateEmbedding(text, usageContext = {}) {
    if (!process.env.OPENAI_API_KEY) {
        return generateMockEmbedding(text);
    }
    try {
        return await getOpenAIEmbedding(text, usageContext);
    } catch (err) {
        await logAiUsage({ userId: usageContext.userId, endpoint: usageContext.endpoint || 'listing-embedding', model: 'text-embedding-3-small', success: false });
        console.warn('OpenAI embedding retrieval failed, using mock fallback. Error:', err.message);
        return generateMockEmbedding(text);
    }
}

module.exports = {
    cosineSimilarity,
    semanticSearch,
    generateEmbedding,
    generateMockEmbedding
};
