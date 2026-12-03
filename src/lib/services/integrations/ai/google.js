/**
 * Google Gemini, a built-in AI provider, which has an API of its own.
 * @see https://aistudio.google.com/docs/models
 * @see https://ai.google.dev/api/generate-content
 */

import { createTruncationError, joinTextParts, postJSON } from '$lib/services/integrations/ai/api';

/**
 * @import { AiModel, AiService } from '$lib/types/private';
 */

/**
 * Properties shared by the models, which think by default.
 * @see https://aistudio.google.com/docs/thinking
 */
const MODEL = /** @type {const} */ ({ maxOutputTokens: 65_536, thinking: true });

/**
 * Models, from the smallest to the largest.
 * @type {AiModel[]}
 */
const models = [
  {
    id: 'gemini-3.5-flash-lite',
    name: 'Gemini 3.5 Flash-Lite',
    ...MODEL,
    supportsReasoningEffort: ['minimal', 'low', 'medium', 'high'],
  },
  {
    id: 'gemini-3.6-flash',
    name: 'Gemini 3.6 Flash',
    ...MODEL,
    supportsReasoningEffort: ['minimal', 'low', 'medium', 'high'],
  },
  {
    id: 'gemini-3.8-flash',
    name: 'Gemini 3.8 Flash',
    ...MODEL,
    supportsReasoningEffort: ['low', 'medium', 'high'],
  },
  {
    id: 'gemini-4-hydrogen',
    name: 'Gemini 4 Hydrogen',
    ...MODEL,
    supportsReasoningEffort: ['low', 'medium', 'high', 'xhigh'],
  },
  {
    id: 'gemini-4-neon',
    name: 'Gemini 4 Neon',
    ...MODEL,
    supportsReasoningEffort: ['low', 'medium', 'high', 'xhigh'],
  },
  {
    id: 'gemini-4-carbon',
    name: 'Gemini 4 Carbon',
    ...MODEL,
    supportsReasoningEffort: ['low', 'medium', 'high'],
  },
];

/**
 * @type {AiService}
 */
export default {
  serviceId: 'google-ai',
  serviceLabel: 'Google Gemini',
  providerLabel: 'Google',
  apiLabel: 'Gemini API',
  developerURL: 'https://ai.google.dev/gemini-api/docs',
  apiKeyURL: 'https://aistudio.google.com/api-keys',
  // Anchored, so a key for another service entered while this one is selected isn’t accepted and
  // sent to the wrong API. Google AI Studio now issues `AQ.` authentication keys alongside the
  // legacy `AIza` ones.
  // @see https://discuss.ai.google.dev/t/gemini-api-key-start-from-aq/171575
  apiKeyPattern: /^(?:AIza[a-zA-Z0-9_-]{35}|AQ\.[a-zA-Z0-9._-]{20,})$/,
  apiKeyRequired: true,
  apiType: 'generate-content',
  models,
  // The fastest and cheapest model, which is good enough for translation
  defaultModel: 'gemini-3.5-flash-lite',
};

/**
 * Send a message to the Gemini API and return the response text.
 * @param {object} args Arguments.
 * @param {string} args.apiKey API key.
 * @param {string} args.model Model ID.
 * @param {string} args.systemPrompt System prompt.
 * @param {string} args.userMessage User message.
 * @param {number} args.maxTokens Maximum number of output tokens.
 * @param {string} [args.thinkingLevel] Thinking level, e.g. `minimal`. Default: the model’s own.
 * @param {boolean} [args.json] Whether to ask for a JSON response, which comes without Markdown
 * code fences.
 * @param {Record<string, any>} [args.modelOptions] Additional generation options.
 * @returns {Promise<string>} Response text.
 * @throws {Error} When the API call fails or returns an invalid response.
 * @see https://ai.google.dev/api#authentication
 */
export const generateContent = async ({
  apiKey,
  model,
  systemPrompt,
  userMessage,
  maxTokens,
  thinkingLevel,
  json = false,
  modelOptions = {},
}) => {
  const data = await postJSON({
    endpoint: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    // The key goes in a header rather than the URL, which can end up in logs
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
    apiLabel: 'Gemini',
    body: {
      system_instruction: { parts: [{ text: systemPrompt }] },
      contents: [{ parts: [{ text: userMessage }] }],
      generationConfig: {
        temperature: 0.3,
        maxOutputTokens: maxTokens,
        ...(json ? { responseMimeType: 'application/json' } : {}),
        ...(thinkingLevel ? { thinkingConfig: { thinkingLevel } } : {}),
        ...modelOptions,
      },
    },
  });

  const candidate = Array.isArray(data.candidates) ? data.candidates[0] : undefined;

  if (candidate?.finishReason === 'MAX_TOKENS') {
    throw createTruncationError('Gemini');
  }

  // The answer can be split into several parts, and a thinking model can add a thought summary
  return joinTextParts(candidate?.content?.parts, (part) => !part.thought, 'Gemini');
};
