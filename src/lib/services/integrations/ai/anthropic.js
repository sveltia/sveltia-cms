/**
 * Anthropic Claude, a built-in AI provider.
 * @see https://platform.claude.com/docs/en/about-claude/models/overview
 * @see https://platform.claude.com/docs/en/api/messages
 */

/**
 * @import { AiModel, AiService } from '$lib/types/private';
 */

/**
 * Properties shared by the models that take a reasoning effort. They can’t turn thinking off, and
 * reject a request that tries, so a translation asks for the lowest effort instead.
 * @type {Pick<AiModel,
 * 'contextWindow' | 'maxOutputTokens' | 'thinking' | 'supportsReasoningEffort' | 'vision'>}
 * @see https://platform.claude.com/docs/en/build-with-claude/effort
 */
const EFFORT_MODEL = {
  contextWindow: 1_000_000,
  maxOutputTokens: 128_000,
  thinking: true,
  vision: true,
  supportsReasoningEffort: ['low', 'medium', 'high', 'xhigh', 'max'],
};

/**
 * Models, from the smallest to the largest.
 * @type {AiModel[]}
 */
const models = [
  // Haiku can turn thinking off, which a translation does, so no reasoning effort is sent
  {
    id: 'claude-haiku-5-5',
    name: 'Claude Haiku 5.5',
    contextWindow: 1_000_000,
    maxOutputTokens: 128_000,
    thinking: true,
    vision: true,
  },
  { id: 'claude-sonnet-5-6', name: 'Claude Sonnet 5.6', ...EFFORT_MODEL },
  { id: 'claude-opus-5-6', name: 'Claude Opus 5.6', ...EFFORT_MODEL },
  { id: 'claude-fable-5-2', name: 'Claude Fable 5.2', ...EFFORT_MODEL },
];

/**
 * @type {AiService}
 */
export default {
  serviceId: 'anthropic',
  serviceLabel: 'Anthropic Claude',
  providerLabel: 'Anthropic',
  apiLabel: 'Anthropic API',
  developerURL: 'https://platform.claude.com/docs/en/api/overview',
  apiKeyURL: 'https://platform.claude.com/settings/keys',
  // Anchored, so a key for another service entered while this one is selected isn’t accepted and
  // sent to the wrong API. The key type after `sk-ant-` varies, e.g. `api03` or `usr`
  apiKeyPattern: /^sk-ant-[a-z]+\d*-[a-zA-Z0-9-_]{40,}$/,
  apiKeyRequired: true,
  apiType: 'messages',
  url: 'https://api.anthropic.com/v1/messages',
  requestHeaders: {
    'anthropic-version': '2023-06-01',
    // Work around for CORS issues in browsers
    // @see https://simonwillison.net/2024/Aug/23/anthropic-dangerous-direct-browser-access/
    'anthropic-dangerous-direct-browser-access': 'true',
  },
  models,
  // The fastest and cheapest model, which is good enough for translation
  defaultModel: 'claude-haiku-5-5',
};
