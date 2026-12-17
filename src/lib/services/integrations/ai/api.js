/**
 * Request and response handling of the Chat Completions, Responses and Messages APIs, which are
 * used by the built-in AI providers and custom compatible endpoints.
 */

import { isObject } from '@sveltia/utils/object';

/**
 * @import { AiImageInput } from '$lib/types/private';
 */

/**
 * Options for a request to an API.
 * @typedef {object} RequestOptions
 * @property {string} endpoint API endpoint URL.
 * @property {Record<string, string>} headers Request headers, including the authentication.
 * @property {string} model Model ID.
 * @property {string} systemPrompt System prompt.
 * @property {string} userMessage User message.
 * @property {AiImageInput} [image] Image the message is about.
 * @property {number} [maxTokens] Maximum number of output tokens, including reasoning tokens.
 * @property {Record<string, any>} [extraBody] Additional body parameters, e.g. the reasoning
 * effort and the model options.
 */

/**
 * Default maximum number of output tokens. A translation of a long entry needs a large budget, and
 * a model that thinks spends part of it on reasoning, so this is well above the length of a typical
 * answer while staying within the output limit of every default model used by the integrations.
 */
export const DEFAULT_MAX_TOKENS = 16_000;

/**
 * Create the error thrown when a response was cut off at the output token limit, so that the
 * truncated, likely unparsable, text isn’t returned as if it were complete.
 * @param {string} apiLabel API name, e.g. `Messages`, which is followed by `API`.
 * @returns {Error} Error.
 */
export const createTruncationError = (apiLabel) =>
  new Error(`The response from the ${apiLabel} API was cut off at the token limit.`);

/**
 * Join the text parts of a response, which can be split into several parts and include other
 * kinds of parts, such as thinking blocks.
 * @param {unknown} parts Parts of the response, expected to be an array.
 * @param {(part: Record<string, any>) => boolean} isAnswer Function to check whether a part holds
 * the answer rather than, e.g., a thought.
 * @param {string} apiLabel API name, e.g. `Messages`, which is followed by `API`.
 * @returns {string} Joined text, trimmed.
 * @throws {Error} When the response has no text part.
 */
export const joinTextParts = (parts, isAnswer, apiLabel) => {
  /** @type {string[]} */
  const texts = Array.isArray(parts)
    ? parts
        .filter((part) => isObject(part) && isAnswer(part) && typeof part.text === 'string')
        .map(({ text }) => text)
    : [];

  if (!texts.length) {
    throw new Error(`Invalid response format from ${apiLabel} API.`);
  }

  return texts.join('').trim();
};

/**
 * Details of a request an API has declined, given as the `cause` of the error thrown.
 * @typedef {object} ApiErrorCause
 * @property {number} status HTTP status code.
 * @property {string} [code] Error code, if the service gives one.
 * @property {string} message Message from the service, which can be empty.
 */

/**
 * Send a JSON request to an API endpoint and return the parsed response.
 * @param {object} args Arguments.
 * @param {string} args.endpoint API endpoint URL.
 * @param {Record<string, string>} args.headers Request headers.
 * @param {Record<string, any>} args.body Request body, serialized as JSON.
 * @param {string} args.apiLabel API name to be used in an error message, e.g. `Messages`, which
 * is followed by `API error`.
 * @param {AbortSignal} [args.signal] Signal to cancel the request.
 * @returns {Promise<Record<string, any>>} Parsed response body.
 * @throws {Error} When the API returns a non-OK response, with an {@link ApiErrorCause} as its
 * `cause`.
 */
export const postJSON = async ({ endpoint, headers, body, apiLabel, signal }) => {
  const response = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal,
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    // The services disagree on where they put the message, so both places are looked at
    const errorMessage = errorData.error?.message || errorData.message || '';

    throw new Error(
      `${apiLabel} API error: ${response.status} ${response.statusText}` +
        `${errorMessage ? ` - ${errorMessage}` : ''}`,
      {
        cause: /** @type {ApiErrorCause} */ ({
          status: response.status,
          code: errorData.error?.code,
          message: errorMessage,
        }),
      },
    );
  }

  return response.json();
};

/**
 * Get the data URL of an image.
 * @param {AiImageInput} image Image.
 * @returns {string} URL.
 */
const getDataURL = ({ type, data }) => `data:${type};base64,${data}`;

/**
 * Send a message with the Chat Completions API and return the response text.
 * @param {RequestOptions} options Options.
 * @returns {Promise<string>} Response text.
 * @throws {Error} When the API call fails or returns an invalid response.
 */
export const chatCompletions = async ({
  endpoint,
  headers,
  model,
  systemPrompt,
  userMessage,
  image = undefined,
  maxTokens = DEFAULT_MAX_TOKENS,
  extraBody = {},
}) => {
  const data = await postJSON({
    endpoint,
    headers,
    apiLabel: 'Chat Completions',
    body: {
      model,
      messages: [
        { role: 'system', content: systemPrompt },
        {
          role: 'user',
          content: image
            ? [
                { type: 'image_url', image_url: { url: getDataURL(image) } },
                { type: 'text', text: userMessage },
              ]
            : userMessage,
        },
      ],
      max_tokens: maxTokens,
      stream: false,
      ...extraBody,
    },
  });

  // The content can be empty or cut off mid-way when the budget runs out, e.g. on reasoning
  if (data.choices?.[0]?.finish_reason === 'length') {
    throw createTruncationError('Chat Completions');
  }

  if (!data.choices || !Array.isArray(data.choices) || !data.choices[0]?.message?.content) {
    throw new Error('Invalid response format from Chat Completions API.');
  }

  return data.choices[0].message.content.trim();
};

/**
 * Send a message with the Responses API and return the response text.
 * @param {RequestOptions} options Options.
 * @returns {Promise<string>} Response text.
 * @throws {Error} When the API call fails or returns an invalid response.
 */
export const responses = async ({
  endpoint,
  headers,
  model,
  systemPrompt,
  userMessage,
  image = undefined,
  maxTokens = DEFAULT_MAX_TOKENS,
  extraBody = {},
}) => {
  const data = await postJSON({
    endpoint,
    headers,
    apiLabel: 'Responses',
    body: {
      model,
      instructions: systemPrompt,
      input: image
        ? [
            {
              role: 'user',
              content: [
                { type: 'input_image', image_url: getDataURL(image) },
                { type: 'input_text', text: userMessage },
              ],
            },
          ]
        : userMessage,
      store: false,
      // Reasoning tokens count toward this limit
      max_output_tokens: maxTokens,
      ...extraBody,
    },
  });

  // An incomplete response can also be cut off by a content filter, which is reported as invalid
  if (data.status === 'incomplete' && data.incomplete_details?.reason === 'max_output_tokens') {
    throw createTruncationError('Responses');
  }

  // Try to get output_text directly first (simpler response format)
  if (typeof data.output_text === 'string') {
    return data.output_text.trim();
  }

  // Otherwise parse the output array for message items
  /** @type {unknown[]} */
  const output = Array.isArray(data.output) ? data.output : [];

  /** @type {unknown} */
  const message = output.find(
    (item) =>
      isObject(item) &&
      'type' in item &&
      item.type === 'message' &&
      'content' in item &&
      Array.isArray(item.content),
  );

  if (!isObject(message) || !('content' in message) || !Array.isArray(message.content)) {
    throw new Error('Invalid response format from Responses API.');
  }

  const { content } = message;

  /** @type {unknown} */
  const textItem = content.find(
    (item) =>
      isObject(item) &&
      'type' in item &&
      item.type === 'output_text' &&
      'text' in item &&
      typeof item.text === 'string',
  );

  if (isObject(textItem) && 'text' in textItem && typeof textItem.text === 'string') {
    return textItem.text.trim();
  }

  throw new Error('Invalid response format from Responses API.');
};

/**
 * Send a message with the Messages API and return the response text.
 * @param {RequestOptions} options Options.
 * @returns {Promise<string>} Response text.
 * @throws {Error} When the API call fails or returns an invalid response.
 */
export const messages = async ({
  endpoint,
  headers,
  model,
  systemPrompt,
  userMessage,
  image = undefined,
  maxTokens = DEFAULT_MAX_TOKENS,
  extraBody = {},
}) => {
  const data = await postJSON({
    endpoint,
    headers,
    apiLabel: 'Messages',
    body: {
      model,
      max_tokens: maxTokens,
      system: systemPrompt,
      messages: [
        {
          role: 'user',
          content: image
            ? [
                {
                  type: 'image',
                  source: { type: 'base64', media_type: image.type, data: image.data },
                },
                { type: 'text', text: userMessage },
              ]
            : userMessage,
        },
      ],
      ...extraBody,
    },
  });

  if (data.stop_reason === 'refusal') {
    throw new Error('The request was declined by the Messages API.');
  }

  if (data.stop_reason === 'max_tokens') {
    throw createTruncationError('Messages');
  }

  // The response can begin with `thinking` blocks and split the answer into several text blocks
  return joinTextParts(data.content, (block) => block.type === 'text', 'Messages');
};
