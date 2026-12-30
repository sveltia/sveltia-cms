/**
 * Google Gemini, a built-in AI provider, which has an API of its own.
 * @see https://aistudio.google.com/docs/models
 * @see https://ai.google.dev/api/generate-content
 */

/**
 * @import { AiImageModel, AiModel, AiService } from '$lib/types/private';
 */

/**
 * Properties shared by the models, which think by default.
 * @see https://aistudio.google.com/docs/thinking
 */
const MODEL = /** @type {const} */ ({
  maxOutputTokens: 65_536,
  thinking: true,
  vision: true,
});

/**
 * Models, from the smallest to the largest.
 * @type {AiModel[]}
 */
const models = [
  {
    id: 'gemini-3.5-flash-lite',
    name: 'Gemini 3.5 Flash-Lite',
    ...MODEL,
    maxInputTokens: 1_048_576,
    supportsReasoningEffort: ['minimal', 'low', 'medium', 'high'],
  },
  {
    id: 'gemini-3.6-flash',
    name: 'Gemini 3.6 Flash',
    ...MODEL,
    maxInputTokens: 1_048_576,
    supportsReasoningEffort: ['minimal', 'low', 'medium', 'high'],
  },
  {
    id: 'gemini-3.8-flash',
    name: 'Gemini 3.8 Flash',
    ...MODEL,
    maxInputTokens: 1_048_576,
    supportsReasoningEffort: ['low', 'medium', 'high'],
  },
  {
    id: 'gemini-helium',
    name: 'Gemini Helium',
    ...MODEL,
    contextWindow: 1_048_576,
    supportsReasoningEffort: ['minimal', 'low', 'medium', 'high', 'xhigh'],
  },
  {
    id: 'gemini-4-neon',
    name: 'Gemini 4 Neon',
    ...MODEL,
    contextWindow: 1_048_576,
    supportsReasoningEffort: ['low', 'medium', 'high', 'xhigh'],
  },
  {
    id: 'gemini-4-carbon',
    name: 'Gemini 4 Carbon',
    ...MODEL,
    contextWindow: 1_048_576,
    supportsReasoningEffort: ['low', 'medium', 'high'],
  },
];

/**
 * Models that generate an image, from the fastest to the most capable. None is in the free tier.
 * @type {AiImageModel[]}
 * @see https://aistudio.google.com/docs/image-generation?generate-content=true
 */
const imageModels = [
  { id: 'gemini-3.1-flash-lite-image', name: 'Nano Banana 2 Lite' },
  { id: 'gemini-nano-banana-3', name: 'Nano Banana 3' },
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
  imageModels,
};
