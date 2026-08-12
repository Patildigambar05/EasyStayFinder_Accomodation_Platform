function fetchOpenAI(url, options = {}, timeoutMs = Number(process.env.OPENAI_REQUEST_TIMEOUT_MS || 15000)) {
    return fetch(url, { ...options, signal: AbortSignal.timeout(timeoutMs) });
}

module.exports = { fetchOpenAI };
