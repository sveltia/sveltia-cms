/* eslint-disable jsdoc/require-param-description */
/* eslint-disable jsdoc/require-returns */
/* eslint-disable jsdoc/require-description */

import { beforeEach, describe, expect, it, vi } from 'vitest';

import google, { generateContent } from './google.js';

// Mock fetch globally
global.fetch = vi.fn();

const defaultOptions = {
  apiKey: 'AIzaSyTestKey1234567890abcdefghijk',
  model: 'gemini-3.5-flash-lite',
  systemPrompt: 'You are a helpful assistant.',
  userMessage: 'Hello!',
  maxTokens: 16_000,
};

/** @param {string} text */
const successResponse = (text) =>
  new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }), {
    status: 200,
  });

describe('Google Gemini AI Client', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('generateContent', () => {
    it('should return trimmed response text on success', async () => {
      vi.mocked(fetch).mockResolvedValueOnce(successResponse('  Hello there!  '));

      const result = await generateContent(defaultOptions);

      expect(result).toBe('Hello there!');
    });

    it('should join the text parts, skipping thought summaries and non-text parts', async () => {
      vi.mocked(fetch).mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    { text: 'Thinking about it…', thought: true },
                    { text: ' ["Bonjour", ' },
                    { inlineData: {} },
                    { text: '"Comment allez-vous ?"] ' },
                  ],
                },
                finishReason: 'STOP',
              },
            ],
          }),
          { status: 200 },
        ),
      );

      const result = await generateContent(defaultOptions);

      expect(result).toBe('["Bonjour", "Comment allez-vous ?"]');
    });

    it('should throw when the response is cut off at the token limit', async () => {
      vi.mocked(fetch).mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            candidates: [
              {
                content: { parts: [{ text: '["Bonjour", "Comment' }] },
                finishReason: 'MAX_TOKENS',
              },
            ],
          }),
          { status: 200 },
        ),
      );

      await expect(generateContent(defaultOptions)).rejects.toThrow(
        'The response from the Gemini API was cut off at the token limit.',
      );
    });

    it('should send a POST request to the Gemini generateContent endpoint', async () => {
      vi.mocked(fetch).mockResolvedValueOnce(successResponse('ok'));

      await generateContent(defaultOptions);

      expect(fetch).toHaveBeenCalledWith(
        expect.stringContaining(`${defaultOptions.model}:generateContent`),
        expect.objectContaining({ method: 'POST' }),
      );
    });

    it('should encode the model ID in the URL', async () => {
      vi.mocked(fetch).mockResolvedValueOnce(successResponse('ok'));

      await generateContent({ ...defaultOptions, model: 'x#1?y' });

      expect(fetch).toHaveBeenCalledWith(
        'https://generativelanguage.googleapis.com/v1beta/models/x%231%3Fy:generateContent',
        expect.anything(),
      );
    });

    it('should send the API key in a header rather than the URL', async () => {
      vi.mocked(fetch).mockResolvedValueOnce(successResponse('ok'));

      await generateContent(defaultOptions);

      const [url, init] = vi.mocked(fetch).mock.calls[0];

      expect(url).not.toContain(defaultOptions.apiKey);
      expect(init?.headers).toEqual(
        expect.objectContaining({ 'x-goog-api-key': defaultOptions.apiKey }),
      );
    });

    it('should send system prompt, user message, and model in the request body', async () => {
      vi.mocked(fetch).mockResolvedValueOnce(successResponse('ok'));

      await generateContent(defaultOptions);

      const body = JSON.parse(/** @type {string} */ (vi.mocked(fetch).mock.calls[0][1]?.body));

      expect(body.system_instruction).toEqual({
        parts: [{ text: defaultOptions.systemPrompt }],
      });
      expect(body.contents).toEqual([{ parts: [{ text: defaultOptions.userMessage }] }]);
    });

    it('should send the temperature and the given maxTokens', async () => {
      vi.mocked(fetch).mockResolvedValueOnce(successResponse('ok'));

      await generateContent({ ...defaultOptions, maxTokens: 1024 });

      const body = JSON.parse(/** @type {string} */ (vi.mocked(fetch).mock.calls[0][1]?.body));

      expect(body.generationConfig).toEqual({ temperature: 0.3, maxOutputTokens: 1024 });
    });

    it('should include the thinking level when provided', async () => {
      vi.mocked(fetch).mockResolvedValueOnce(successResponse('ok'));

      await generateContent({ ...defaultOptions, thinkingLevel: 'minimal' });

      const body = JSON.parse(/** @type {string} */ (vi.mocked(fetch).mock.calls[0][1]?.body));

      expect(body.generationConfig.thinkingConfig).toEqual({ thinkingLevel: 'minimal' });
    });

    it('should omit the thinking config when no thinking level is provided', async () => {
      vi.mocked(fetch).mockResolvedValueOnce(successResponse('ok'));

      await generateContent(defaultOptions);

      const body = JSON.parse(/** @type {string} */ (vi.mocked(fetch).mock.calls[0][1]?.body));

      expect(body.generationConfig).not.toHaveProperty('thinkingConfig');
    });

    it('should ask for a JSON response when json is true', async () => {
      vi.mocked(fetch).mockResolvedValueOnce(successResponse('["ok"]'));

      await generateContent({ ...defaultOptions, json: true });

      const body = JSON.parse(/** @type {string} */ (vi.mocked(fetch).mock.calls[0][1]?.body));

      expect(body.generationConfig.responseMimeType).toBe('application/json');
    });

    it('should omit responseMimeType when json is not true', async () => {
      vi.mocked(fetch).mockResolvedValueOnce(successResponse('ok'));

      await generateContent(defaultOptions);

      const body = JSON.parse(/** @type {string} */ (vi.mocked(fetch).mock.calls[0][1]?.body));

      expect(body.generationConfig).not.toHaveProperty('responseMimeType');
    });

    it('should merge the model options into the generation config, overriding defaults', async () => {
      vi.mocked(fetch).mockResolvedValueOnce(successResponse('ok'));

      await generateContent({
        ...defaultOptions,
        thinkingLevel: 'low',
        modelOptions: { temperature: 1, topP: 0.9 },
      });

      const body = JSON.parse(/** @type {string} */ (vi.mocked(fetch).mock.calls[0][1]?.body));

      expect(body.generationConfig).toEqual({
        temperature: 1,
        maxOutputTokens: 16_000,
        thinkingConfig: { thinkingLevel: 'low' },
        topP: 0.9,
      });
    });

    it('should throw with status and message on non-OK response with error body', async () => {
      vi.mocked(fetch).mockResolvedValueOnce(
        new Response(JSON.stringify({ error: { message: 'Invalid API key' } }), {
          status: 401,
          statusText: 'Unauthorized',
        }),
      );

      await expect(generateContent(defaultOptions)).rejects.toThrow(
        'Gemini API error: 401 Unauthorized - Invalid API key',
      );
    });

    it('should throw with status only on non-OK response without error message', async () => {
      vi.mocked(fetch).mockResolvedValueOnce(
        new Response('{}', { status: 500, statusText: 'Internal Server Error' }),
      );

      await expect(generateContent(defaultOptions)).rejects.toThrow(
        'Gemini API error: 500 Internal Server Error',
      );
    });

    it('should throw on non-OK response when error body is not valid JSON', async () => {
      vi.mocked(fetch).mockResolvedValueOnce(
        new Response('not json', { status: 503, statusText: 'Service Unavailable' }),
      );

      await expect(generateContent(defaultOptions)).rejects.toThrow(
        'Gemini API error: 503 Service Unavailable',
      );
    });

    it('should throw on missing candidates array in response', async () => {
      vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({}), { status: 200 }));

      await expect(generateContent(defaultOptions)).rejects.toThrow(
        'Invalid response format from Gemini API.',
      );
    });

    it('should throw on empty candidates array in response', async () => {
      vi.mocked(fetch).mockResolvedValueOnce(
        new Response(JSON.stringify({ candidates: [] }), { status: 200 }),
      );

      await expect(generateContent(defaultOptions)).rejects.toThrow(
        'Invalid response format from Gemini API.',
      );
    });

    it('should throw on a candidate without content', async () => {
      vi.mocked(fetch).mockResolvedValueOnce(
        new Response(JSON.stringify({ candidates: [{ finishReason: 'SAFETY' }] }), { status: 200 }),
      );

      await expect(generateContent(defaultOptions)).rejects.toThrow(
        'Invalid response format from Gemini API.',
      );
    });

    it('should throw on missing content parts in candidate', async () => {
      vi.mocked(fetch).mockResolvedValueOnce(
        new Response(JSON.stringify({ candidates: [{ content: { parts: [] } }] }), { status: 200 }),
      );

      await expect(generateContent(defaultOptions)).rejects.toThrow(
        'Invalid response format from Gemini API.',
      );
    });
  });
});

describe('Google Gemini service definition', () => {
  it('should use the Gemini API with a key', () => {
    expect(google.serviceId).toBe('google-ai');
    expect(google.apiType).toBe('generate-content');
    expect(google.apiKeyRequired).toBe(true);
    expect(google.models.length).toBeGreaterThan(0);
    google.models.forEach((model) => {
      expect(model.thinking).toBe(true);
      expect(model.maxOutputTokens).toBe(65_536);
    });
  });
});
