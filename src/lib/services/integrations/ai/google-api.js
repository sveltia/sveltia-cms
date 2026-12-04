/**
 * Requests to the Gemini API, which has an API of its own.
 * @see https://ai.google.dev/api/generate-content
 */

import { createTruncationError, joinTextParts, postJSON } from '$lib/services/integrations/ai/api';

/**
 * Send a message to the Gemini API and return the response text.
 * @param {object} args Arguments.
 * @param {string} args.apiKey API key.
 * @param {string} args.model Model ID.
 * @param {string} args.systemPrompt System prompt.
 * @param {string} args.userMessage User message.
 * @param {number} args.maxTokens Maximum number of output tokens.
 * @param {string} [args.thinkingLevel] Thinking level, e.g. `minimal`. Default: the model’s own.
 * @param {boolean} [args.json] Whether to ask for a JSON response, which comes without Markdown
 * code fences.
 * @param {Record<string, any>} [args.modelOptions] Additional generation options.
 * @returns {Promise<string>} Response text.
 * @throws {Error} When the API call fails or returns an invalid response.
 * @see https://ai.google.dev/api#authentication
 */
export const generateContent = async ({
  apiKey,
  model,
  systemPrompt,
  userMessage,
  maxTokens,
  thinkingLevel,
  json = false,
  modelOptions = {},
}) => {
  const data = await postJSON({
    endpoint: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    // The key goes in a header rather than the URL, which can end up in logs
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
    apiLabel: 'Gemini',
    body: {
      system_instruction: { parts: [{ text: systemPrompt }] },
      contents: [{ parts: [{ text: userMessage }] }],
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
