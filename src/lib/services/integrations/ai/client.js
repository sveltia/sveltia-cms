/**
 * Generic AI client, which sends a message to any AI model, built in or configured with the
 * `ai_providers` option, in the format of its API.
 * @see https://code.visualstudio.com/docs/agent-customization/model-providers
 */

import {
  chatCompletions,
  DEFAULT_MAX_TOKENS,
  messages,
  responses,
} from '$lib/services/integrations/ai/api';
import { generateContent } from '$lib/services/integrations/ai/google-api';

/**
 * @import { AiCompletionOptions, AiMessage, AiModel, AiService } from '$lib/types/private';
 * @import { AiApiType, AiReasoningEffort } from '$lib/types/public';
 */

/**
 * Path of the operation of each API type.
 * @type {Record<AiApiType, string>}
 */
const API_PATHS = {
  'chat-completions': '/chat/completions',
  responses: '/responses',
  messages: '/messages',
};

/**
 * Functions sending a request in the format of each API type.
 */
const API_FUNCTIONS = { 'chat-completions': chatCompletions, responses, messages };
/**
 * Reasoning effort levels, from the lowest to the highest.
 * @type {AiReasoningEffort[]}
 */
const REASONING_EFFORTS = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
/**
 * Headers that carry the API key, in lowercase. One of them in the configured headers replaces
 * the default authentication header.
 */
const AUTH_HEADERS = ['authorization', 'api-key', 'x-api-key', 'x-goog-api-key', 'apikey'];
/**
 * Placeholder of the API key in a configured header value, as in VS Code.
 */
// eslint-disable-next-line no-template-curly-in-string
const API_KEY_PLACEHOLDER = '${apiKey}';

/**
 * Split a URL into its path, without trailing slashes, and its query string and fragment.
 * @param {string} url URL.
 * @returns {[string, string]} Path and the rest, which can be empty.
 */
const splitURL = (url) => {
  const index = url.search(/[?#]/);
  const [path, rest] = index < 0 ? [url, ''] : [url.slice(0, index), url.slice(index)];

  return [path.replace(/\/+$/, ''), rest];
};

/**
 * Get the API type the path of a URL ends with, if any.
 * @param {string | undefined} url URL.
 * @returns {AiApiType | undefined} API type.
 */
const getApiTypeFromURL = (url) => {
  const [path] = splitURL(url ?? '');

  return /** @type {AiApiType[]} */ (Object.keys(API_PATHS)).find((type) =>
    path.endsWith(API_PATHS[type]),
  );
};

/**
 * Get the API type of a model: its own, or else its provider’s, or else the one its URL ends with,
 * or else Chat Completions.
 * @param {AiService} service Service.
 * @param {AiModel} model Model.
 * @returns {AiApiType | 'generate-content'} API type.
 */
export const getApiType = (service, model) =>
  model.apiType ??
  service.apiType ??
  getApiTypeFromURL(model.url ?? service.url) ??
  'chat-completions';

/**
 * Get the endpoint URL of an operation. A URL whose path already ends with the path of an API type
 * is used as is. Otherwise, the path of the given type is appended, after `/v1` if the path doesn’t
 * end with a version segment, e.g. `/v1` or `/v1beta`. A query string and a fragment are kept.
 * @param {string} url Endpoint or base URL.
 * @param {AiApiType} apiType API type.
 * @returns {string} Endpoint URL.
 */
export const resolveEndpoint = (url, apiType) => {
  // Only the path is changed, so a query string, e.g. an API version, is kept
  const [path, rest] = splitURL(url);

  if (getApiTypeFromURL(path)) {
    return `${path}${rest}`;
  }

  const version = /\/v\d+[a-z\d]*$/i.test(path) ? '' : '/v1';

  return `${path}${version}${API_PATHS[apiType]}${rest}`;
};

/**
 * Get the request headers: the default authentication header, unless a configured header carries
 * the key, and the provider’s and the model’s own headers, where `${apiKey}` is replaced with the
 * key. Without a key, no authentication header is sent.
 * @param {object} args Arguments.
 * @param {AiService} args.service Service.
 * @param {AiModel} args.model Model.
 * @param {AiApiType} args.apiType API type.
 * @param {string} args.apiKey API key, which can be empty.
 * @returns {Record<string, string>} Headers.
 */
export const getRequestHeaders = ({ service, model, apiType, apiKey }) => {
  const headers = Object.fromEntries(
    Object.entries({ ...service.requestHeaders, ...model.requestHeaders }).map(([name, value]) => [
      name,
      // Use a function so that `$` patterns in the key, like `$&`, are not interpreted
      String(value).replaceAll(API_KEY_PLACEHOLDER, () => apiKey),
    ]),
  );

  const hasAuthHeader = Object.keys(headers).some((name) =>
    AUTH_HEADERS.includes(name.toLowerCase()),
  );

  /** @type {Record<string, string>} */
  const authHeader =
    !apiKey || hasAuthHeader
      ? {}
      : apiType === 'messages'
        ? { 'x-api-key': apiKey }
        : { Authorization: `Bearer ${apiKey}` };

  // A configured header replaces the default one whatever its letter case, as a header in two
  // cases would be sent with both values
  const hasContentType = Object.keys(headers).some((name) => name.toLowerCase() === 'content-type');

  return {
    ...(hasContentType ? {} : { 'Content-Type': 'application/json' }),
    ...authHeader,
    ...headers,
  };
};

/**
 * Get the reasoning effort to send: the requested level if the model accepts it, or else the
 * closest higher level it accepts.
 * @param {AiReasoningEffort | undefined} requested Requested level.
 * @param {AiReasoningEffort[] | undefined} supported Levels the model accepts.
 * @returns {AiReasoningEffort | undefined} Level, or `undefined` if none is to be sent.
 */
export const resolveReasoningEffort = (requested, supported) => {
  if (!requested || !supported?.length) {
    return undefined;
  }

  return REASONING_EFFORTS.slice(REASONING_EFFORTS.indexOf(requested)).find((level) =>
    supported.includes(level),
  );
};

/**
 * Get the request body parameters that set the reasoning effort. A model that doesn’t take an
 * effort but thinks can turn thinking off with the Messages API.
 * @param {object} args Arguments.
 * @param {AiModel} args.model Model.
 * @param {AiApiType} args.apiType API type.
 * @param {AiReasoningEffort} [args.reasoning] Requested reasoning effort.
 * @returns {Record<string, any>} Body parameters.
 */
export const getReasoningParams = ({ model, apiType, reasoning }) => {
  const effort = resolveReasoningEffort(reasoning, model.supportsReasoningEffort);

  if (effort) {
    const format = model.reasoningEffortFormat ?? apiType;

    if (format === 'responses') {
      return { reasoning: { effort } };
    }

    if (format === 'messages') {
      return { output_config: { effort } };
    }

    return { reasoning_effort: effort };
  }

  if (reasoning === 'none' && model.thinking && apiType === 'messages') {
    return { thinking: { type: 'disabled' } };
  }

  return {};
};

/**
 * Parse an answer that should be JSON, which some models put in a code fence no matter what.
 * @param {string} content Answer.
 * @returns {unknown} Parsed answer, or `undefined` if it isn’t valid JSON.
 */
export const parseJsonAnswer = (content) => {
  try {
    return JSON.parse(content.replace(/^```(?:json)?\s*|\s*```$/g, ''));
  } catch {
    return undefined;
  }
};

/**
 * Get the messages of a request: the given conversation, or else a single user message, which is
 * then given.
 * @param {Pick<AiCompletionOptions, 'messages' | 'userMessage' | 'image'>} options Options.
 * @returns {AiMessage[]} Messages.
 */
const getMessages = ({ messages: conversation, userMessage, image }) =>
  conversation ?? [
    {
      role: 'user',
      text: /** @type {string} */ (userMessage),
      ...(image ? { images: [image] } : {}),
    },
  ];

/**
 * Send a message, or a whole conversation, to an AI model and return the response text.
 * @param {AiCompletionOptions} options Options.
 * @returns {Promise<string>} Response text.
 * @throws {Error} When the API call fails, returns an invalid response or is aborted.
 */
export const complete = async ({
  service,
  model,
  apiKey,
  systemPrompt,
  userMessage,
  image = undefined,
  messages: conversation = undefined,
  reasoning,
  json,
  signal,
  onText,
  tools,
  maxTokens: requestedTokens = DEFAULT_MAX_TOKENS,
}) => {
  const requestMessages = getMessages({ messages: conversation, userMessage, image });
  const apiType = getApiType(service, model);
  const { maxOutputTokens } = model;
  // The default is only ever raised
  const wantedTokens = Math.max(DEFAULT_MAX_TOKENS, requestedTokens);

  // A request never asks for more than the model can generate. A limit that isn’t positive is
  // ignored, as no answer would fit in it
  const maxTokens =
    typeof maxOutputTokens === 'number' && maxOutputTokens > 0
      ? Math.min(wantedTokens, maxOutputTokens)
      : wantedTokens;

  if (apiType === 'generate-content') {
    return generateContent({
      apiKey,
      model: model.id,
      systemPrompt,
      messages: requestMessages,
      maxTokens,
      thinkingLevel: resolveReasoningEffort(reasoning, model.supportsReasoningEffort),
      json,
      modelOptions: model.modelOptions,
      signal,
      onText,
      tools,
    });
  }

  return API_FUNCTIONS[apiType]({
    endpoint: resolveEndpoint(/** @type {string} */ (model.url ?? service.url), apiType),
    headers: getRequestHeaders({ service, model, apiType, apiKey }),
    model: model.id,
    systemPrompt,
    messages: requestMessages,
    maxTokens,
    extraBody: { ...getReasoningParams({ model, apiType, reasoning }), ...model.modelOptions },
    signal,
    onText,
    tools,
  });
};
