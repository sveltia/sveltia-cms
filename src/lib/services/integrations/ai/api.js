/**
 * Request and response handling of the Chat Completions, Responses and Messages APIs, which are
 * used by the built-in AI providers and custom compatible endpoints.
 */

import { isObject } from '@sveltia/utils/object';

import {
  ChatCompletionsBuilder,
  MESSAGE_SEPARATOR,
  MessagesBuilder,
  ResponsesBuilder,
} from '$lib/services/integrations/ai/builders';
import { readEvents } from '$lib/services/integrations/ai/events';

/**
 * @import { ResponseBuilder } from '$lib/services/integrations/ai/builders';
 * @import { AiImageInput, AiMessage } from '$lib/types/private';
 */

/**
 * Options for a request to an API.
 * @typedef {object} RequestOptions
 * @property {string} endpoint API endpoint URL.
 * @property {Record<string, string>} headers Request headers, including the authentication.
 * @property {string} model Model ID.
 * @property {string} systemPrompt System prompt.
 * @property {AiMessage[]} messages Messages of the conversation, from the oldest to the newest,
 * which is the user’s.
 * @property {number} [maxTokens] Maximum number of output tokens, including reasoning tokens.
 * @property {Record<string, any>} [extraBody] Additional body parameters, e.g. the reasoning
 * effort and the model options.
 * @property {AbortSignal} [signal] Signal to cancel the request.
 * @property {(text: string) => void} [onText] Function called with the text received so far each
 * time more of it comes. If given, the response is streamed.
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
 * Arguments of a JSON request to an API endpoint.
 * @typedef {object} PostArgs
 * @property {string} endpoint API endpoint URL.
 * @property {Record<string, string>} headers Request headers.
 * @property {Record<string, any>} body Request body, serialized as JSON.
 * @property {string} apiLabel API name to be used in an error message, e.g. `Messages`, which is
 * followed by `API error`.
 * @property {AbortSignal} [signal] Signal to cancel the request.
 */

/**
 * Send a JSON request to an API endpoint.
 * @param {PostArgs} args Arguments.
 * @returns {Promise<Response>} Response.
 * @throws {Error} When the API returns a non-OK response, with an {@link ApiErrorCause} as its
 * `cause`.
 */
const post = async ({ endpoint, headers, body, apiLabel, signal }) => {
  const response = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal,
    // On a cross-origin redirect, the browser drops `Authorization` but not the other API key
    // headers, such as `x-api-key`, so don’t follow redirects at all
    redirect: 'error',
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

  return response;
};

/**
 * Send a JSON request to an API endpoint and return the parsed response.
 * @param {PostArgs} args Arguments.
 * @returns {Promise<Record<string, any>>} Parsed response body.
 * @throws {Error} When the API returns a non-OK response, with an {@link ApiErrorCause} as its
 * `cause`.
 */
export const postJSON = async (args) => (await post(args)).json();

/**
 * Send a JSON request to an API endpoint that streams the response.
 * @param {PostArgs} args Arguments.
 * @param {ResponseBuilder} builder Response builder.
 * @param {(text: string) => void} onText Function called with the text received so far.
 * @returns {Promise<Record<string, any>>} Response, as if it had come at once.
 * @throws {Error} When the API returns a non-OK response, reports an error in the stream, or closes
 * the connection early.
 */
export const postStream = async (args, builder, onText) => {
  const response = await post(args);

  // A custom endpoint may not support streaming, and send the whole response
  if (!response.headers.get('Content-Type')?.includes('text/event-stream')) {
    return response.json();
  }

  let text = '';

  const marked = await readEvents(
    /** @type {ReadableStream<Uint8Array>} */ (response.body),
    (event) => {
      // The services send an error that occurs in the middle of a response as an event
      const error = event.error ?? event.response?.error;

      if (error || event.type === 'error') {
        throw new Error(
          `${args.apiLabel} API error: ${error?.message ?? event.message ?? 'Unknown error'}`,
        );
      }

      const addedText = builder.add(event);

      if (addedText) {
        text += addedText;
        onText(text);
      }
    },
  );

  const data = builder.build(marked);

  if (!data) {
    throw new Error(`The connection to the ${args.apiLabel} API was closed before the end.`);
  }

  return data;
};

/**
 * Send a request, streaming the response if there’s a function to be called with the text.
 * @param {PostArgs} args Arguments.
 * @param {ResponseBuilder} builder Response builder.
 * @param {((text: string) => void) | undefined} onText Function called with the text so far.
 * @returns {Promise<Record<string, any>>} Response.
 */
const send = (args, builder, onText) =>
  onText
    ? postStream({ ...args, body: { ...args.body, stream: true } }, builder, onText)
    : postJSON(args);

/**
 * Get the data URL of an image.
 * @param {AiImageInput} image Image.
 * @returns {string} URL.
 */
export const getDataURL = ({ type, data }) => `data:${type};base64,${data}`;

/**
 * Convert a message to the format of an API: its text alone, or its images followed by its text,
 * which is how the APIs expect an image to be asked about.
 * @param {AiMessage} message Message.
 * @param {(image: AiImageInput) => Record<string, any>} getImagePart Function to get the part of an
 * image.
 * @param {string} textType Type of a text part, e.g. `text`.
 * @returns {{ role: AiMessage['role'], content: string | Record<string, any>[] }} Message.
 */
const convertMessage = ({ role, text, images = [] }, getImagePart, textType) => ({
  role,
  content: images.length ? [...images.map(getImagePart), { type: textType, text }] : text,
});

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
  messages: conversation,
  maxTokens = DEFAULT_MAX_TOKENS,
  extraBody = {},
  signal,
  onText,
}) => {
  const data = await send(
    {
      endpoint,
      headers,
      apiLabel: 'Chat Completions',
      signal,
      body: {
        model,
        messages: [
          { role: 'system', content: systemPrompt },
          ...conversation.map((message) =>
            convertMessage(
              message,
              (image) => ({ type: 'image_url', image_url: { url: getDataURL(image) } }),
              'text',
            ),
          ),
        ],
        max_tokens: maxTokens,
        stream: false,
        ...extraBody,
      },
    },
    new ChatCompletionsBuilder(),
    onText,
  );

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
  messages: conversation,
  maxTokens = DEFAULT_MAX_TOKENS,
  extraBody = {},
  signal,
  onText,
}) => {
  const [firstMessage] = conversation;

  const data = await send(
    {
      endpoint,
      headers,
      apiLabel: 'Responses',
      signal,
      body: {
        model,
        instructions: systemPrompt,
        // A single message without an image can be given as is
        input:
          conversation.length === 1 && !firstMessage.images?.length
            ? firstMessage.text
            : conversation.map((message) =>
                convertMessage(
                  message,
                  (image) => ({ type: 'input_image', image_url: getDataURL(image) }),
                  'input_text',
                ),
              ),
        store: false,
        // Reasoning tokens count toward this limit
        max_output_tokens: maxTokens,
        ...extraBody,
      },
    },
    new ResponsesBuilder(),
    onText,
  );

  // An incomplete response can also be cut off by a content filter, which is reported as invalid
  if (data.status === 'incomplete' && data.incomplete_details?.reason === 'max_output_tokens') {
    throw createTruncationError('Responses');
  }

  // Try to get output_text directly first (simpler response format)
  if (typeof data.output_text === 'string') {
    return data.output_text.trim();
  }

  // Otherwise parse the output array for message items. There can be several, e.g. when the model
  // tells what it’s going to do before the actual answer
  /** @type {unknown[]} */
  const output = Array.isArray(data.output) ? data.output : [];

  const texts = output
    .map((item) =>
      isObject(item) && item.type === 'message' && Array.isArray(item.content)
        ? item.content.filter(
            (/** @type {unknown} */ part) =>
              isObject(part) && part.type === 'output_text' && typeof part.text === 'string',
          )
        : [],
    )
    .filter((parts) => parts.length)
    .map((parts) => parts.map((/** @type {{ text: string }} */ { text }) => text).join(''));

  if (!texts.length) {
    throw new Error('Invalid response format from Responses API.');
  }

  return texts.join(MESSAGE_SEPARATOR).trim();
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
  messages: conversation,
  maxTokens = DEFAULT_MAX_TOKENS,
  extraBody = {},
  signal,
  onText,
}) => {
  const data = await send(
    {
      endpoint,
      headers,
      apiLabel: 'Messages',
      signal,
      body: {
        model,
        max_tokens: maxTokens,
        system: systemPrompt,
        messages: conversation.map((message) =>
          convertMessage(
            message,
            (image) => ({
              type: 'image',
              source: { type: 'base64', media_type: image.type, data: image.data },
            }),
            'text',
          ),
        ),
        ...extraBody,
      },
    },
    new MessagesBuilder(),
    onText,
  );

  if (data.stop_reason === 'refusal') {
    throw new Error('The request was declined by the Messages API.');
  }

  if (data.stop_reason === 'max_tokens') {
    throw createTruncationError('Messages');
  }

  // The response can begin with `thinking` blocks and split the answer into several text blocks
  return joinTextParts(data.content, (block) => block.type === 'text', 'Messages');
};
