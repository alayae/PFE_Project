const OpenAI = require('openai');

const apiKey = process.env.LLM_API_KEY || process.env.OPENAI_API_KEY;
const baseURL = process.env.LLM_BASE_URL || process.env.OPENAI_BASE_URL || undefined;
const model = process.env.LLM_MODEL || process.env.OPENAI_MODEL || 'openai/gpt-oss-120b';
const timeoutMs = parseInt(process.env.LLM_TIMEOUT_MS) || parseInt(process.env.OPENAI_TIMEOUT_MS) || 60000;

let client = null;
if (apiKey) {
  const opts = { apiKey };
  if (baseURL) opts.baseURL = baseURL;
  client = new OpenAI(opts);
}

async function generateChat({ system, user, temperature = 0.2, maxTokens = 900, responseFormatJson = true }) {
  if (!client) {
    throw new Error('LLM_API_KEY manquante dans .env');
  }

  const messages = [];
  if (system) messages.push({ role: 'system', content: system });
  messages.push({ role: 'user', content: user });

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const params = {
      model,
      messages,
      temperature,
      max_tokens: maxTokens
    };
    if (responseFormatJson) {
      params.response_format = { type: 'json_object' };
    }

    const completion = await client.chat.completions.create(params, { signal: controller.signal });
    const content = completion.choices?.[0]?.message?.content || '';
    return content;
  } finally {
    clearTimeout(timeout);
  }
}

module.exports = { generateChat, model };
