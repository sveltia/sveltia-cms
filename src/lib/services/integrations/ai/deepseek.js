/**
 * DeepSeek, a built-in AI provider.
 * @see https://api-docs.deepseek.com/quick_start/pricing
 * @see https://api-docs.deepseek.com/api/create-chat-completion
 */

/**
 * @import { AiModel, AiService } from '$lib/types/private';
 */

/**
 * Options sent with every request. Thinking, which is on by default, is turned off with an option
 * of DeepSeek’s own, as its reasoning effort can’t go below `low`.
 * @see https://api-docs.deepseek.com/guides/thinking_mode
 */
const modelOptions = { temperature: 0.3, thinking: { type: 'disabled' } };

/**
 * Models, from the smallest to the largest. Only Flash accepts images.
 * @type {AiModel[]}
 * @see https://api-docs.deepseek.com/guides/vision
 */
const models = [
  {
    id: 'deepseek-flash',
    name: 'DeepSeek V4.1 Flash',
    contextWindow: 1_000_000,
    maxOutputTokens: 384_000,
    vision: true,
    modelOptions,
  },
  {
    id: 'deepseek-v4-pro',
    name: 'DeepSeek V4 Pro',
    contextWindow: 1_000_000,
    maxOutputTokens: 384_000,
    modelOptions,
  },
];

/**
 * @type {AiService}
 */
export default {
  serviceId: 'deepseek',
  serviceLabel: 'DeepSeek',
  apiLabel: 'DeepSeek API',
  developerURL: 'https://api-docs.deepseek.com/',
  apiKeyURL: 'https://platform.deepseek.com/api_keys',
  // Anchored, so a key for another service entered while this one is selected isn’t accepted and
  // sent to the wrong API
  apiKeyPattern: /^sk-[a-zA-Z0-9]{32,}$/,
  apiKeyRequired: true,
  apiType: 'chat-completions',
  url: 'https://api.deepseek.com/chat/completions',
  models,
  // The fastest and cheapest model, which is good enough for translation
  defaultModel: 'deepseek-flash',
};
