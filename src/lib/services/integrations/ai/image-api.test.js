import { beforeEach, describe, expect, test, vi } from 'vitest';

import { generateImage } from './image-api';

const PNG = 'iVBORw0KGgo=';

const OPENAI = {
  serviceId: 'openai',
  modelId: 'gpt-image-2.6-flare',
  apiKey: 'sk-test',
  prompt: 'A cat',
  format: /** @type {const} */ ('webp'),
};

const GEMINI = {
  serviceId: 'google-ai',
  modelId: 'gemini-nano-banana-3',
  apiKey: 'AIza',
  prompt: 'A cat',
  format: /** @type {const} */ ('webp'),
};

/**
 * Mock the response from a service.
 * @param {any} body Response body.
 * @param {number} [status] HTTP status code.
 */
const mockResponse = (body, status = 200) => {
  vi.mocked(fetch).mockResolvedValueOnce(Response.json(body, { status }));
};

/**
 * Create a response from the Gemini API.
 * @param {any[]} parts Parts of the answer.
 * @param {string} [finishReason] Reason the answer ended.
 * @returns {object} Response body.
 */
const createAnswer = (parts, finishReason = 'STOP') => ({
  candidates: [{ content: { parts }, finishReason }],
});

/**
 * Get the request sent last.
 * @returns {{ url: string, headers: Record<string, string>, body: any }} Request.
 */
const getRequest = () => {
  const [url, { headers, body }] = /** @type {any} */ (vi.mocked(fetch).mock.lastCall);

  return { url, headers, body: JSON.parse(body) };
};

describe('generateImage()', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  test('generates an image with OpenAI', async () => {
    mockResponse({ data: [{ b64_json: PNG }] });

    const { blob } = await generateImage(OPENAI);

    expect(blob?.type).toBe('image/webp');
    expect((await blob?.bytes())?.toBase64()).toBe(PNG);
    expect(getRequest()).toEqual({
      url: 'https://api.openai.com/v1/images/generations',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer sk-test' },
      body: {
        model: 'gpt-image-2.6-flare',
        prompt: 'A cat',
        output_format: 'webp',
        output_compression: 90,
      },
    });
  });

  test.each(
    /** @type {const} */ ([
      ['png', { output_format: 'png' }],
      ['jpeg', { output_format: 'jpeg', output_compression: 90 }],
    ]),
  )('asks OpenAI for a %s image', async (format, options) => {
    mockResponse({ data: [{ b64_json: PNG }] });

    const { blob } = await generateImage({ ...OPENAI, format });

    expect(blob?.type).toBe(`image/${format}`);
    expect(getRequest().body).toEqual({
      model: 'gpt-image-2.6-flare',
      prompt: 'A cat',
      ...options,
    });
  });

  test('generates an image with Gemini, leaving out the drafts', async () => {
    mockResponse(
      createAnswer([
        { thought: true, inlineData: { mimeType: 'image/png', data: 'AAAA' } },
        { text: 'Here is your cat.' },
        { inlineData: { mimeType: 'image/png', data: PNG } },
      ]),
    );

    const { blob } = await generateImage(GEMINI);

    expect(blob?.type).toBe('image/png');
    expect((await blob?.bytes())?.toBase64()).toBe(PNG);
    expect(getRequest()).toEqual({
      url: 'https://generativelanguage.googleapis.com/v1beta/models/gemini-nano-banana-3:generateContent',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': 'AIza' },
      body: { contents: [{ parts: [{ text: 'A cat' }] }] },
    });
  });

  test('reports an answer without an image', async () => {
    mockResponse({});
    expect(await generateImage(OPENAI)).toEqual({ error: 'no_image' });
    mockResponse({ data: [] });
    expect(await generateImage(OPENAI)).toEqual({ error: 'no_image' });
    mockResponse({});
    expect(await generateImage(GEMINI)).toEqual({ error: 'no_image' });
    mockResponse(createAnswer([{ text: 'What kind of cat?' }], 'NO_IMAGE'));
    expect(await generateImage(GEMINI)).toEqual({ error: 'no_image' });
    // It could contain a script
    mockResponse(createAnswer([{ inlineData: { mimeType: 'image/svg+xml', data: PNG } }]));
    expect(await generateImage(GEMINI)).toEqual({ error: 'no_image' });
    mockResponse(createAnswer([{ inlineData: { data: PNG } }]));
    expect(await generateImage(GEMINI)).toEqual({ error: 'no_image' });
  });

  test('reports a blocked request', async () => {
    mockResponse({ error: { code: 'moderation_blocked', message: 'Rejected.' } }, 400);
    expect(await generateImage(OPENAI)).toEqual({ error: 'blocked', message: 'Rejected.' });
    mockResponse({ promptFeedback: { blockReason: 'OTHER' } });
    expect(await generateImage(GEMINI)).toEqual({ error: 'blocked' });
    mockResponse({ candidates: [{ finishReason: 'IMAGE_SAFETY' }] });
    expect(await generateImage(GEMINI)).toEqual({ error: 'blocked' });
  });

  test.each([
    [OPENAI, 401, 'Incorrect API key provided', 'invalid_key'],
    [GEMINI, 400, 'API key not valid. Please pass a valid API key.', 'invalid_key'],
    [OPENAI, 429, 'You have no credits left.', 'quota'],
    [OPENAI, 403, 'Your organization must be verified.', 'failed'],
    [OPENAI, 500, '', 'failed'],
  ])('reports a declined request', async (options, status, message, error) => {
    mockResponse({ error: { message } }, status);
    expect(await generateImage(options)).toEqual({ error, message: message || undefined });
  });

  test('reports a network error', async () => {
    vi.mocked(fetch).mockRejectedValueOnce(new TypeError('Failed to fetch'));
    expect(await generateImage(OPENAI)).toEqual({ error: 'failed' });
  });

  test('throws once canceled', async () => {
    const controller = new AbortController();

    vi.mocked(fetch).mockImplementationOnce(async () => {
      controller.abort();

      throw new DOMException('Aborted', 'AbortError');
    });

    await expect(generateImage({ ...OPENAI, signal: controller.signal })).rejects.toThrow(
      DOMException,
    );
    expect(fetch).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ signal: controller.signal }),
    );
  });
});
