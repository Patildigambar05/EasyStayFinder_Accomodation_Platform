const express = require('express');
const request = require('supertest');

jest.mock('../models/listing', () => ({ find: jest.fn(), findById: jest.fn() }));
jest.mock('../middleware', () => ({
    isLoggedIn: (req, res, next) => next(),
    isOwner: (req, res, next) => next(),
    isListingOwner: (req, res, next) => next()
}));
jest.mock('../utils/aiUsage', () => ({ logAiUsage: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../utils/openaiFetch', () => ({ fetchOpenAI: jest.fn() }));
jest.mock('../utils/vectorSearch', () => ({ generateEmbedding: jest.fn().mockResolvedValue([0.1, 0.2]), semanticSearch: jest.fn() }));

const Listing = require('../models/listing');
const { fetchOpenAI } = require('../utils/openaiFetch');
const { semanticSearch } = require('../utils/vectorSearch');
const { windows } = require('../utils/aiRateLimit');
const apiRouter = require('../routes/api');
const app = express();
app.use(express.json());
app.use((req, res, next) => { req.user = { _id: 'user-1' }; next(); });
app.use('/api', apiRouter);

const aiResponse = content => ({
    ok: true,
    json: jest.fn().mockResolvedValue({ choices: [{ message: { content } }], usage: { prompt_tokens: 12, completion_tokens: 6, total_tokens: 18 } })
});

beforeEach(() => {
    jest.clearAllMocks();
    windows.clear();
    process.env.OPENAI_API_KEY = 'test-key';
});

afterAll(() => delete process.env.OPENAI_API_KEY);

describe('AI API integration routes', () => {
    test('vibe search returns semantic results for a valid AI response', async () => {
        semanticSearch.mockResolvedValue([{ _id: 'listing-1', title: 'Beach House', location: 'Goa', country: 'India', price: 2500, amenities: ['wifi'], vibeTags: ['beach-vibe'], similarityScore: 0.9 }]);
        fetchOpenAI
            .mockResolvedValueOnce(aiResponse('{"location":"Goa","minBudget":null,"maxBudget":null,"tripType":"leisure","amenities":["wifi"]}'))
            .mockResolvedValueOnce(aiResponse('{"listing-1":"Matches your beach and wifi preferences."}'));
        const response = await request(app).post('/api/search/vibe-match').send({ query: 'beach stay in Goa with wifi' });
        expect(response.status).toBe(200);
        expect(response.body.results[0]).toMatchObject({ _id: 'listing-1', explanation: 'Matches your beach and wifi preferences.' });
        expect(fetchOpenAI).toHaveBeenCalledTimes(2);
    });

    test('vibe search falls back to keyword search when AI returns malformed JSON', async () => {
        fetchOpenAI.mockResolvedValue(aiResponse('not valid JSON'));
        const fallbackListing = { _id: 'listing-2', title: 'Goa Cottage', location: 'Goa', country: 'India', price: 1800 };
        Listing.find.mockReturnValue({ limit: jest.fn().mockReturnValue({ lean: jest.fn().mockResolvedValue([fallbackListing]) }) });
        const response = await request(app).post('/api/search/vibe-match').send({ query: 'Goa cottage' });
        expect(response.status).toBe(200);
        expect(response.body.fallback).toBe(true);
        expect(response.body.results[0]).toMatchObject({ _id: 'listing-2', explanation: 'Matched by your keywords and selected filters.' });
    });

    test('vibe search rejects an empty query', async () => {
        const response = await request(app).post('/api/search/vibe-match').send({ query: '   ' });
        expect(response.status).toBe(400);
        expect(response.body.error).toMatch(/query parameter is required/i);
    });

    test('vibe search enforces the per-user hourly limit', async () => {
        windows.set('vibe-search:user-1', { count: 30, expiresAt: Date.now() + 60_000 });
        const response = await request(app).post('/api/search/vibe-match').send({ query: 'Goa' });
        expect(response.status).toBe(429);
        expect(response.headers['retry-after']).toBeDefined();
        expect(fetchOpenAI).not.toHaveBeenCalled();
    });

    test('tag generation returns generated tags for a valid AI response', async () => {
        Listing.findById.mockReturnValue({ populate: jest.fn().mockResolvedValue({ title: 'Villa', description: 'Quiet stay', amenities: ['pool'], reviews: [] }) });
        fetchOpenAI.mockResolvedValue(aiResponse('{"vibeTags":["beach-vibe","family-quiet"],"guestFitScore":{"family":0.9}}'));
        const response = await request(app).post('/api/listings/listing-1/generate-vibe-tags');
        expect(response.status).toBe(200);
        expect(response.body.vibeTags).toEqual(['beach-vibe', 'family-quiet']);
    });

    test('tag generation handles malformed AI JSON with manual-entry guidance', async () => {
        Listing.findById.mockReturnValue({ populate: jest.fn().mockResolvedValue({ title: 'Villa', description: 'Quiet stay', amenities: ['pool'], reviews: [] }) });
        fetchOpenAI.mockResolvedValue(aiResponse('not valid JSON'));
        const response = await request(app).post('/api/listings/listing-1/generate-vibe-tags');
        expect(response.status).toBe(503);
        expect(response.body).toEqual(expect.objectContaining({ error: 'AI unavailable, add tags manually', manualEntry: true }));
    });

    test('tag generation enforces the per-user hourly limit', async () => {
        windows.set('generate-vibe-tags:user-1', { count: 10, expiresAt: Date.now() + 60_000 });
        const response = await request(app).post('/api/listings/listing-1/generate-vibe-tags');
        expect(response.status).toBe(429);
        expect(fetchOpenAI).not.toHaveBeenCalled();
    });
});
