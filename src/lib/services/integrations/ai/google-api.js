/**
 * Requests to the Gemini API, which has an API of its own.
 * @see https://ai.google.dev/api/generate-content
 */

import { createTruncationError, joinTextParts, postJSON } from '$lib/services/integrations/ai/api';

/**
 * @import { AiImageInput } from '$lib/types/private';
 */

/**
 * Send a request to a model with the Gemini API.
 * @param {object} args Arguments.
 * @param {string} args.apiKey API key.
 * @param {string} args.model Model ID.
 * @param {Record<string, any>} args.body Request body.
 * @param {AbortSignal} [args.signal] Signal to cancel the request.
 * @returns {Promise<Record<string, any>>} Parsed response body.
 * @throws {Error} When the API call fails.
 * @see https://ai.google.dev/api#authentication
 */
export const postToGemini = ({ apiKey, model, body, signal }) =>
  postJSON({
    endpoint: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    // The key goes in a header rather than the URL, which can end up in logs
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
    apiLabel: 'Gemini',
    body,
    signal,
  });

/**
 * Send a message to the Gemini API and return the response text.
 * @param {object} args Arguments.
 * @param {string} args.apiKey API key.
 * @param {string} args.model Model ID.
 * @param {string} args.systemPrompt System prompt.
 * @param {string} args.userMessage User message.
 * @param {AiImageInput} [args.image] Image the message is about.
 * @param {number} args.maxTokens Maximum number of output tokens.
 * @param {string} [args.thinkingLevel] Thinking level, e.g. `minimal`. Default: the model’s own.
 * @param {boolean} [args.json] Whether to ask for a JSON response, which comes without Markdown
 * code fences.
 * @param {Record<string, any>} [args.modelOptions] Additional generation options.
 * @returns {Promise<string>} Response text.
 * @throws {Error} When the API call fails or returns an invalid response.
 */
export const generateContent = async ({
  apiKey,
  model,
  systemPrompt,
  userMessage,
  image = undefined,
  maxTokens,
  thinkingLevel,
  json = false,
  modelOptions = {},
}) => {
  const data = await postToGemini({
    apiKey,
    model,
    body: {
      system_instruction: { parts: [{ text: systemPrompt }] },
      contents: [
        {
          parts: [
            ...(image ? [{ inlineData: { mimeType: image.type, data: image.data } }] : []),
            { text: userMessage },
          ],
        },
      ],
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
