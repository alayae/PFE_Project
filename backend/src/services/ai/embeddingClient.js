const env = require('../../config/env');
const crypto = require('crypto');

const OLLAMA_URL = env.ai.ollamaUrl;
const EMBEDDING_MODEL = env.ai.embeddingModel;
const EMBEDDING_DIMS = env.ai.embeddingDims || 1024;
const TIMEOUT_MS = env.ai.embeddingTimeoutMs || 10000;

function normalizeL2(vec) {
  if (!Array.isArray(vec) || vec.length === 0) return vec;
  let sum = 0;
  for (let i = 0; i < vec.length; i++) sum += vec[i] * vec[i];
  const norm = Math.sqrt(sum);
  if (norm === 0) return vec.slice();
  const out = new Array(vec.length);
  for (let i = 0; i < vec.length; i++) out[i] = vec[i] / norm;
  return out;
}

function mockEmbedding(texts) {
  const results = [];
  for (let t = 0; t < texts.length; t++) {
    const h = crypto.createHash('sha256').update(String(texts[t] || '')).digest();
    const vec = new Array(EMBEDDING_DIMS).fill(0);
    for (let i = 0; i < EMBEDDING_DIMS; i++) {
      const b = h[i % h.length];
      vec[i] = ((b / 255) * 2 - 1);
    }
    results.push(normalizeL2(vec));
  }
  return results;
}

async function callOllamaEmbed(texts) {
  const url = `${OLLAMA_URL.replace(/\/$/, '')}/api/embed`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: EMBEDDING_MODEL, input: texts }),
      signal: controller.signal
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Ollama embed error ${res.status}: ${errText}`);
    }

    const data = await res.json();
    if (Array.isArray(data.embeddings)) {
      return data.embeddings.map(e => normalizeL2(e));
    }
    if (Array.isArray(data.embedding)) {
      return [normalizeL2(data.embedding)];
    }
    throw new Error('Unexpected Ollama embed response');
  } finally {
    clearTimeout(timeout);
  }
}

async function embed(texts, opts = {}) {
  if (!Array.isArray(texts)) texts = [texts];
  const cleaned = texts.map(t => (typeof t === 'string' ? t : String(t || '')));

  if (env.ai.embeddingProvider === 'mock' || process.env.NODE_ENV === 'test') {
    return mockEmbedding(cleaned);
  }

  try {
    return await callOllamaEmbed(cleaned);
  } catch (err) {
    if (opts.fallbackToMock) {
      return mockEmbedding(cleaned);
    }
    throw err;
  }
}

module.exports = { embed, normalizeL2, EMBEDDING_DIMS, EMBEDDING_MODEL };
