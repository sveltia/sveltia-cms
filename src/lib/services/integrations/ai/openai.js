/**
 * OpenAI GPT, a built-in AI provider.
 * @see https://developers.openai.com/api/docs/models
 * @see https://developers.openai.com/api/reference/resources/responses/methods/create
 */

/**
 * @import { AiModel, AiService } from '$lib/types/private';
 */

/**
 * Models, from the smallest to the largest. The largest ones can’t turn reasoning off.
 * @type {AiModel[]}
 * @see https://developers.openai.com/api/docs/guides/reasoning
 */
const models = [
  {
    id: 'gpt-6-luna',
    name: 'GPT-6 Luna',
    maxOutputTokens: 128_000,
    supportsReasoningEffort: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
  },
  {
    id: 'gpt-6.1-terra',
    name: 'GPT-6.1 Terra',
    maxOutputTokens: 128_000,
    supportsReasoningEffort: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
  },
  {
    id: 'gpt-6.2-sol',
    name: 'GPT-6.2 Sol',
    maxOutputTokens: 128_000,
    supportsReasoningEffort: ['low', 'medium', 'high', 'xhigh', 'max'],
  },
  {
    id: 'gpt-6.2-astra',
    name: 'GPT-6.2 Astra',
    maxOutputTokens: 128_000,
    supportsReasoningEffort: ['low', 'medium', 'high', 'xhigh', 'max'],
  },
];

/**
 * @type {AiService}
 */
export default {
  serviceId: 'openai',
  serviceLabel: 'OpenAI GPT',
  providerLabel: 'OpenAI',
  apiLabel: 'OpenAI API',
  developerURL: 'https://developers.openai.com/api/docs',
  apiKeyURL: 'https://platform.openai.com/api-keys',
  // Anchored, and an Anthropic key (`sk-ant-…`) excluded, so a key for another service entered
  // while this one is selected isn’t accepted and sent to the wrong API
  apiKeyPattern: /^sk-(?!ant-)[a-zA-Z0-9-_]{40,}$/,
  apiKeyRequired: true,
  apiType: 'responses',
  url: 'https://api.openai.com/v1/responses',
  models,
  // The fastest and cheapest model, which is good enough for translation
  defaultModel: 'gpt-6-luna',
};
