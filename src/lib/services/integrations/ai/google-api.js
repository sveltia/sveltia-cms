/**
 * Requests to the Gemini API, which has an API of its own.
 * @see https://ai.google.dev/api/generate-content
 */

import { isObject } from '@sveltia/utils/object';

import {
  createTruncationError,
  joinTextParts,
  postJSON,
  postStream,
} from '$lib/services/integrations/ai/api';
import { GeminiBuilder } from '$lib/services/integrations/ai/builders';
import { converse, parseArguments } from '$lib/services/integrations/ai/tools';

/**
 * @import { Round, RoundRequest } from '$lib/services/integrations/ai/tools';
 * @import { AiMessage, AiTool } from '$lib/types/private';
 */

/**
 * Send a request to a model with the Gemini API.
 * @param {object} args Arguments.
 * @param {string} args.apiKey API key.
 * @param {string} args.model Model ID.
 * @param {Record<string, any>} args.body Request body.
 * @param {AbortSignal} [args.signal] Signal to cancel the request.
 * @param {(text: string) => void} [args.onText] Function called with the text received so far each
 * time more of it comes. If given, the response is streamed.
 * @returns {Promise<Record<string, any>>} Parsed response body.
 * @throws {Error} When the API call fails.
 * @see https://ai.google.dev/api#authentication
 */
export const postToGemini = ({ apiKey, model, body, signal, onText }) => {
  const args = {
    endpoint:
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:` +
      `${onText ? 'streamGenerateContent?alt=sse' : 'generateContent'}`,
    // The key goes in a header rather than the URL, which can end up in logs
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
    apiLabel: 'Gemini',
    body,
    signal,
  };

  return onText ? postStream(args, new GeminiBuilder(), onText) : postJSON(args);
};

/**
 * Send a conversation to the Gemini API and return the response text.
 * @param {object} args Arguments.
 * @param {string} args.apiKey API key.
 * @param {string} args.model Model ID.
 * @param {string} args.systemPrompt System prompt.
 * @param {AiMessage[]} args.messages Messages of the conversation, from the oldest to the newest,
 * which is the user’s. An image comes before the text of its message.
 * @param {number} args.maxTokens Maximum number of output tokens.
 * @param {string} [args.thinkingLevel] Thinking level, e.g. `minimal`. Default: the model’s own.
 * @param {boolean} [args.json] Whether to ask for a JSON response, which comes without Markdown
 * code fences.
 * @param {Record<string, any>} [args.modelOptions] Additional generation options.
 * @param {AbortSignal} [args.signal] Signal to cancel the request.
 * @param {(text: string) => void} [args.onText] See {@link postToGemini}.
 * @param {AiTool[]} [args.tools] Tools the model can call.
 * @returns {Promise<string>} Response text.
 * @throws {Error} When the API call fails or returns an invalid response.
 */
export const generateContent = async ({
  apiKey,
  model,
  systemPrompt,
  messages,
  maxTokens,
  thinkingLevel,
  json = false,
  modelOptions = {},
  signal,
  onText,
  tools = [],
}) => {
  const apiLabel = 'Gemini';

  // The model’s own turns are called `model` rather than `assistant`
  /** @type {Record<string, any>[]} */
  const contents = messages.map(({ role, text, images = [] }) => ({
    role: role === 'assistant' ? 'model' : 'user',
    parts: [
      ...images.map((image) => ({ inlineData: { mimeType: image.type, data: image.data } })),
      { text },
    ],
  }));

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
      const data = await postToGemini({
        apiKey,
        model,
        signal,
        onText: onRoundText,
        body: {
          system_instruction: { parts: [{ text: systemPrompt }] },
          contents,
          generationConfig: {
            temperature: 0.3,
            maxOutputTokens: maxTokens,
            ...(json ? { responseMimeType: 'application/json' } : {}),
            ...(thinkingLevel ? { thinkingConfig: { thinkingLevel } } : {}),
            ...modelOptions,
          },
          ...(tools.length
            ? {
                tools: [
                  {
                    functionDeclarations: tools.map(({ name, description, parameters }) => ({
                      name,
                      description,
                      // `parameters` only takes a subset of JSON schema
                      parametersJsonSchema: parameters,
                    })),
                  },
                ],
              }
            : {}),
          ...(forbidCalls ? { toolConfig: { functionCallingConfig: { mode: 'NONE' } } } : {}),
        },
      });

      const candidate = Array.isArray(data.candidates) ? data.candidates[0] : undefined;

      if (candidate?.finishReason === 'MAX_TOKENS') {
        throw createTruncationError(apiLabel);
      }

      /** @type {any[]} */
      const parts = Array.isArray(candidate?.content?.parts)
        ? candidate.content.parts.filter(isObject)
        : [];

      const calls = parts.flatMap(({ functionCall }) => (functionCall ? [functionCall] : []));

      return {
        // The answer can be split into several parts, and a thinking model adds thought summaries
        text: joinTextParts(parts, (part) => !part.thought),
        calls: calls.map(({ name, args }) => ({ name, args: parseArguments(args) })),
        /**
         * Add the turn and the results.
         * @type {Round['addResults']}
         */
        addResults: (results) => {
          contents.push(
            // Send the parts back as is, with their thought signatures. An empty part, which can
            // come in a stream, would be rejected
            { role: 'model', parts: parts.filter((part) => Object.keys(part).length) },
            {
              role: 'user',
              parts: results.map(({ content, isError }, index) => {
                const { id, name } = calls[index];

                return {
                  functionResponse: {
                    ...(id ? { id } : {}),
                    name,
                    response: isError ? { error: content } : { result: content },
                  },
                };
              }),
            },
          );
        },
      };
    },
  });
};
