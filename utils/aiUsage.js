const AiUsageLog = require('../models/AiUsageLog');

// USD per million tokens. Keep these configurable to accommodate future model pricing changes.
const MODEL_RATES = {
    'gpt-4o-mini': { input: Number(process.env.OPENAI_GPT4O_MINI_INPUT_PER_1M || 0.15), output: Number(process.env.OPENAI_GPT4O_MINI_OUTPUT_PER_1M || 0.60) },
    'text-embedding-3-small': { input: Number(process.env.OPENAI_EMBEDDING_SMALL_INPUT_PER_1M || 0.02), output: 0 }
};

function estimateCost(model, promptTokens = 0, completionTokens = 0) {
    const rates = MODEL_RATES[model] || { input: 0, output: 0 };
    return (promptTokens / 1_000_000) * rates.input + (completionTokens / 1_000_000) * rates.output;
}

async function logAiUsage({ userId = null, endpoint, model, usage = {}, success = true }) {
    const promptTokens = Number(usage.prompt_tokens ?? usage.input_tokens ?? 0);
    const completionTokens = Number(usage.completion_tokens ?? usage.output_tokens ?? 0);
    const totalTokens = Number(usage.total_tokens ?? promptTokens + completionTokens);
    try {
        await AiUsageLog.create({ user: userId, endpoint, model, promptTokens, completionTokens, totalTokens, costEstimateUsd: estimateCost(model, promptTokens, completionTokens), success });
    } catch (error) {
        console.error('Failed to record AI usage:', error.message);
    }
}

module.exports = { estimateCost, logAiUsage };
