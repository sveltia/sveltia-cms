/**
 * Requests to the Gemini API, which has an API of its own.
 * @see https://ai.google.dev/api/generate-content
 */

import {
  createTruncationError,
  joinTextParts,
  postJSON,
  postStream,
} from '$lib/services/integrations/ai/api';
import { GeminiBuilder } from '$lib/services/integrations/ai/builders';

/**
 * @import { AiMessage } from '$lib/types/private';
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
}) => {
  const data = await postToGemini({
    apiKey,
    model,
    signal,
    onText,
    body: {
      system_instruction: { parts: [{ text: systemPrompt }] },
      // The model’s own turns are called `model` rather than `assistant`
      contents: messages.map(({ role, text, images = [] }) => ({
        role: role === 'assistant' ? 'model' : 'user',
        parts: [
          ...images.map((image) => ({ inlineData: { mimeType: image.type, data: image.data } })),
          { text },
        ],
      })),
      generationConfig: {
        temperature: 0.3,
        maxOutputTokens: maxTokens,
        ...(json ? { responseMimeType: 'application/json' } : {}),
        ...(thinkingLevel ? { thinkingConfig: { thinkingLevel } } : {}),
        ...modelOptions,
      },
    },
  });

  const candidate = Array.isArray(data.candidates) ? data.candidates[0] : undefined;

  if (candidate?.finishReason === 'MAX_TOKENS') {
    throw createTruncationError('Gemini');
  }

  // The answer can be split into several parts, and a thinking model can add a thought summary
  return joinTextParts(candidate?.content?.parts, (part) => !part.thought, 'Gemini');
};
