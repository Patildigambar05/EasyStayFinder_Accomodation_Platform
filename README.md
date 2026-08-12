# WanderLust

## AI-Powered Features

### Vibe Match Search

Vibe Match turns a natural-language accommodation request into structured travel intent, including location, budget, trip type, and requested amenities. The service generates an embedding for the query and uses MongoDB Atlas Vector Search when available, with an in-memory cosine-similarity implementation as a local-development fallback. Semantic relevance is combined with explicit filters before results are ranked, and a second constrained prompt generates a concise explanation for each match. If the LLM is unavailable, the API safely falls back to conventional keyword and filter search rather than interrupting discovery.

### AI Vibe Tagging

Hosts can generate a compact set of descriptive vibe tags from a listing’s title, description, amenities, and guest reviews. The LLM prompt restricts output to a controlled vocabulary and requires structured JSON containing both tags and traveller-type fit scores, which keeps results useful for downstream filtering and recommendation logic. Generated tags are returned as a reviewable draft, so hosts can edit, regenerate, or explicitly accept them before persistence. Failed or timed-out requests present a manual-tagging path instead of writing speculative metadata.

### Review Summarization

Review summarization aggregates qualifying guest feedback into short, non-duplicative pros and cons for a listing. The prompt requests JSON only, caps each list at four items, and is run when sufficient review data exists, preventing thin evidence from being presented as insight. Summaries are stored with a generation timestamp so new feedback can trigger a targeted refresh rather than repeatedly processing unchanged reviews. A deterministic keyword-based fallback preserves the listing detail experience if the model cannot respond.

### Dynamic Pricing

Dynamic pricing first computes comparable listings in the same location and scores similarity primarily by amenities, with categories as a secondary signal. It derives average, median, and percentile context from those comparables before asking the LLM for a concise host-facing explanation of the recommendation. The proposed numeric price remains an explicit host action; it is never automatically applied. If model access fails, a deterministic recommendation based on the same market statistics remains available.

### Concierge Chatbot

The concierge chatbot answers questions about one listing using a tightly scoped context containing only its description, location, price, amenities, and house rules. Its system prompt prohibits invented facts and requires a structured answer, allowing the UI to keep an in-memory React conversation without persisting chat transcripts. The endpoint is rate-limited per user and the floating chat panel shows a typing state while waiting for the model. On unavailable or incomplete AI responses, the interface surfaces a direct “message host” path so booking decisions can still proceed.
