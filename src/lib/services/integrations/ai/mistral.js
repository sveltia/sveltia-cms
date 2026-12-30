/**
 * Mistral AI, a built-in AI provider.
 * @see https://docs.mistral.ai/getting-started/models/models_overview/
 * @see https://docs.mistral.ai/api
 */

/**
 * @import { AiModel, AiService } from '$lib/types/private';
 */

const modelOptions = { temperature: 0.3 };

/**
 * Models, from the smallest to the largest.
 * @type {AiModel[]}
 * @see https://docs.mistral.ai/inference/conversations/reasoning
 * @see https://docs.mistral.ai/capabilities/vision/
 */
const models = [
  {
    id: 'mistral-small-latest',
    name: 'Mistral Small 4',
    contextWindow: 256_000,
    supportsReasoningEffort: ['none', 'high'],
    vision: true,
    modelOptions,
  },
  {
    id: 'mistral-large-4-0',
    name: 'Mistral Large 4',
    contextWindow: 1_000_000,
    supportsReasoningEffort: ['low', 'medium', 'high'],
    vision: true,
    modelOptions,
  },
];

/**
 * @type {AiService}
 */
export default {
  serviceId: 'mistral',
  serviceLabel: 'Mistral',
  apiLabel: 'Mistral AI API',
  developerURL: 'https://docs.mistral.ai/',
  apiKeyURL: 'https://console.mistral.ai/home?profile_dialog=api-keys',
  // Either a legacy 32-character key or a newer `mstrl_`-prefixed one. Anchored, and a Google key
  // (`AIza…`) excluded, so a key for another service entered while this one is selected isn’t
  // accepted and sent to the wrong API
  apiKeyPattern: /^(?:(?!AIza)[a-zA-Z0-9]{32,}|mstrl_[a-zA-Z0-9_-]{32,})$/,
  apiKeyRequired: true,
  apiType: 'chat-completions',
  url: 'https://api.mistral.ai/v1/chat/completions',
  models,
  // The fastest and cheapest model, which is good enough for translation
  defaultModel: 'mistral-small-latest',
};
