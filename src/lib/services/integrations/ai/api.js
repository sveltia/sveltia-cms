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
import { converse, getToolParams, parseArguments } from '$lib/services/integrations/ai/tools';

/**
 * @import { ResponseBuilder } from '$lib/services/integrations/ai/builders';
 * @import { Round, RoundRequest } from '$lib/services/integrations/ai/tools';
 * @import { AiImageInput, AiMessage, AiTool } from '$lib/types/private';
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
 * @property {AiTool[]} [tools] Tools the model can call.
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
 * @param {unknown[]} parts Parts of the response.
 * @param {(part: Record<string, any>) => boolean} isAnswer Function to check whether a part holds
 * the answer rather than, e.g., a thought.
 * @returns {string | undefined} Joined text, trimmed, or `undefined` if there’s no text part.
 */
export const joinTextParts = (parts, isAnswer) => {
  const texts = /** @type {Record<string, any>[]} */ (parts.filter(isObject))
    .filter((part) => isAnswer(part) && typeof part.text === 'string')
    .map(({ text }) => text);

  return texts.length ? texts.join('').trim() : undefined;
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
  tools = [],
}) => {
  const apiLabel = 'Chat Completions';

  /** @type {Record<string, any>[]} */
  const history = [
    { role: 'system', content: systemPrompt },
    ...conversation.map((message) =>
      convertMessage(
        message,
        (image) => ({ type: 'image_url', image_url: { url: getDataURL(image) } }),
        'text',
      ),
    ),
  ];

  return converse({
    apiLabel,
    tools,
    signal,
    onText,
    /**
     * Send the conversation so far.
     * @type {RoundRequest}
     */
    request: async ({ forbidCalls, onText: onRoundText }) => {
      const data = await send(
        {
          endpoint,
          headers,
          apiLabel,
          signal,
          body: {
            model,
            messages: history,
            max_tokens: maxTokens,
            stream: false,
            ...extraBody,
            ...getToolParams({
              tools,
              extraBody,
              forbidCalls,
              noChoice: 'none',
              /**
               * Define a tool.
               * @type {(tool: AiTool) => Record<string, any>}
               */
              toDefinition: ({ name, description, parameters }) => ({
                type: 'function',
                function: { name, description, parameters },
              }),
            }),
          },
        },
        new ChatCompletionsBuilder(),
        onRoundText,
      );

      // The content can be empty or cut off mid-way when the budget runs out, e.g. on reasoning
      if (data.choices?.[0]?.finish_reason === 'length') {
        throw createTruncationError(apiLabel);
      }

      const message = Array.isArray(data.choices) ? data.choices[0]?.message : undefined;

      // Mistral gives a list of parts when a model thinks
      const content = Array.isArray(message?.content)
        ? message.content.map((/** @type {any} */ part) => part.text ?? '').join('')
        : message?.content;

      // Some compatible services omit the ID, and finish with `stop` despite the calls
      const toolCalls = Array.isArray(message?.tool_calls) ? message.tool_calls : [];

      const calls = toolCalls
        .filter(isObject)
        .map((/** @type {any} */ call, /** @type {number} */ index) => ({
          call,
          id: call.id || `call_${history.length}_${index}`,
          name: call.function?.name,
          args: parseArguments(call.function?.arguments),
        }));

      return {
        text: content ? content.trim() : undefined,
        calls,
        /**
         * Add the turn and the results.
         * @type {Round['addResults']}
         */
        addResults: (results) => {
          history.push(
            {
              role: 'assistant',
              content: message.contentParts ?? message.content ?? null,
              ...(message.reasoning_content
                ? { reasoning_content: message.reasoning_content }
                : {}),
              tool_calls: calls.map((/** @type {any} */ { call, id, args }) => {
                const raw = call.function?.arguments;

                return {
                  ...call,
                  id,
                  type: call.type ?? 'function',
                  function: {
                    ...call.function,
                    // Some services reject arguments that can’t be parsed
                    arguments:
                      args && typeof raw === 'string' && raw ? raw : JSON.stringify(args ?? {}),
                  },
                };
              }),
            },
            ...results.map(({ content: result }, index) => ({
              role: 'tool',
              tool_call_id: calls[index].id,
              content: result,
            })),
          );
        },
      };
    },
  });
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
  tools = [],
}) => {
  const apiLabel = 'Responses';
  const [firstMessage] = conversation;

  // A single message without an image can be given as is, unless more is to be added to it
  /** @type {string | Record<string, any>[]} */
  const input =
    conversation.length === 1 && !firstMessage.images?.length && !tools.length
      ? firstMessage.text
      : conversation.map((message) =>
          convertMessage(
            message,
            (image) => ({ type: 'input_image', image_url: getDataURL(image) }),
            'input_text',
          ),
        );

  return converse({
    apiLabel,
    tools,
    signal,
    onText,
    /**
     * Send the conversation so far.
     * @type {RoundRequest}
     */
    request: async ({ forbidCalls, onText: onRoundText }) => {
      const data = await send(
        {
          endpoint,
          headers,
          apiLabel,
          signal,
          body: {
            model,
            instructions: systemPrompt,
            input,
            store: false,
            // Without storage, the reasoning has to come with the response to be sent back
            ...(tools.length ? { include: ['reasoning.encrypted_content'] } : {}),
            // Reasoning tokens count toward this limit
            max_output_tokens: maxTokens,
            ...extraBody,
            ...getToolParams({
              tools,
              extraBody,
              forbidCalls,
              noChoice: 'none',
              /**
               * Define a tool.
               * @type {(tool: AiTool) => Record<string, any>}
               */
              toDefinition: ({ name, description, parameters }) => ({
                type: 'function',
                name,
                description,
                parameters,
              }),
            }),
          },
        },
        new ResponsesBuilder(),
        onRoundText,
      );

      // An incomplete response can also be cut off by a content filter, which is reported as
      // invalid
      if (data.status === 'incomplete' && data.incomplete_details?.reason === 'max_output_tokens') {
        throw createTruncationError(apiLabel);
      }

      /** @type {any[]} */
      const output = Array.isArray(data.output) ? data.output : [];
      const calls = output.filter((item) => isObject(item) && item.type === 'function_call');

      // There can be several message items, e.g. when the model tells what it’s going to do before
      // the actual answer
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

      // Try to get output_text directly first (simpler response format)
      const text =
        typeof data.output_text === 'string'
          ? data.output_text.trim()
          : texts.length
            ? texts.join(MESSAGE_SEPARATOR).trim()
            : undefined;

      return {
        text,
        calls: calls.map(({ name, arguments: args }) => ({ name, args: parseArguments(args) })),
        /**
         * Add the turn and the results.
         * @type {Round['addResults']}
         */
        addResults: (results) => {
          /** @type {Record<string, any>[]} */ (input).push(
            ...output,
            ...results.map(({ content }, index) => ({
              type: 'function_call_output',
              call_id: calls[index].call_id,
              output: content,
            })),
          );
        },
      };
    },
  });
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
  tools = [],
}) => {
  const apiLabel = 'Messages';

  /** @type {Record<string, any>[]} */
  const history = conversation.map((message) =>
    convertMessage(
      message,
      (image) => ({
        type: 'image',
        source: { type: 'base64', media_type: image.type, data: image.data },
      }),
      'text',
    ),
  );

  return converse({
    apiLabel,
    tools,
    signal,
    onText,
    /**
     * Send the conversation so far.
     * @type {RoundRequest}
     */
    request: async ({ forbidCalls, onText: onRoundText }) => {
      const data = await send(
        {
          endpoint,
          headers,
          apiLabel,
          signal,
          body: {
            model,
            max_tokens: maxTokens,
            system: systemPrompt,
            messages: history,
            ...extraBody,
            ...getToolParams({
              tools,
              extraBody,
              forbidCalls,
              noChoice: { type: 'none' },
              /**
               * Define a tool.
               * @type {(tool: AiTool) => Record<string, any>}
               */
              toDefinition: ({ name, description, parameters }) => ({
                name,
                description,
                input_schema: parameters,
              }),
            }),
          },
        },
        new MessagesBuilder(),
        onRoundText,
      );

      if (data.stop_reason === 'refusal') {
        throw new Error('The request was declined by the Messages API.');
      }

      if (data.stop_reason === 'max_tokens') {
        throw createTruncationError(apiLabel);
      }

      /** @type {any[]} */
      const content = Array.isArray(data.content) ? data.content.filter(isObject) : [];
      const calls = content.filter(({ type }) => type === 'tool_use');

      return {
        // The response can begin with `thinking` blocks and split the answer into several text
        // blocks
        text: joinTextParts(content, (block) => block.type === 'text'),
        calls: calls.map(({ name, input }) => ({ name, args: parseArguments(input) })),
        /**
         * Add the turn and the results.
         * @type {Round['addResults']}
         */
        addResults: (results) => {
          history.push(
            {
              role: 'assistant',
              // Send every block back as is, except for what the API would reject, such as a text
              // block with nothing but line breaks
              content: content
                .filter((block) => block.type !== 'text' || !!block.text?.trim())
                .map((block) =>
                  block.type === 'tool_use'
                    ? { ...block, input: parseArguments(block.input) ?? {} }
                    : block,
                ),
            },
            {
              role: 'user',
              content: results.map(({ content: result, isError }, index) => ({
                type: 'tool_result',
                tool_use_id: calls[index].id,
                content: result,
                ...(isError ? { is_error: true } : {}),
              })),
            },
          );
        },
      };
    },
  });
};
