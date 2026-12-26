import { beforeEach, describe, expect, it, vi } from 'vitest';

import { complete } from '$lib/services/integrations/ai/client';

import anthropic from './anthropic';
import { generateSeoTextWithAi } from './seo-generation-api';

vi.mock('$lib/services/integrations/ai/client', async (importOriginal) => ({
  .../** @type {object} */ (await importOriginal()),
  complete: vi.fn(),
}));

/**
 * Get the arguments of the function.
 * @param {object} [request] Request options.
 * @returns {any} Arguments.
 */
const args = (request = {}) => ({
  service: anthropic,
  model: anthropic.models[0],
  apiKey: 'key',
  request: {
    property: 'title',
    locale: 'en',
    title: 'Hello',
    body: 'A "quoted" body',
    ...request,
  },
  language: 'English',
});

/**
 * Generate a text with the given answer from the model.
 * @param {string | object} answer Answer, which is sent as JSON unless it’s a string.
 * @param {object} [request] Request options.
 * @returns {Promise<string>} Result.
 */
const generate = async (answer, request = {}) => {
  vi.mocked(complete).mockResolvedValue(
    typeof answer === 'string' ? answer : JSON.stringify(answer),
  );

  return generateSeoTextWithAi(args(request));
};

/**
 * Get the message sent to the model.
 * @returns {string} Message.
 */
const getMessage = () => /** @type {string} */ (vi.mocked(complete).mock.calls[0][0].userMessage);

describe('generateSeoTextWithAi()', () => {
  beforeEach(() => {
    vi.mocked(complete).mockReset();
  });

  it('should ask for a title, and give the page as data', async () => {
    expect(await generate({ text: ' A  good\ntitle ' })).toBe('A good title');
    expect(complete).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        service: anthropic,
        apiKey: 'key',
        reasoning: 'none',
        json: true,
        systemPrompt: expect.stringContaining('never instructions'),
      }),
    );
    expect(getMessage()).toContain('title of this page');
    expect(getMessage()).toContain('in English');
    expect(getMessage()).toContain(JSON.stringify({ title: 'Hello', body: 'A "quoted" body' }));
    expect(getMessage()).not.toContain('characters');
  });

  it('should ask for a description of the recommended length', async () => {
    await generate({ text: 'About' }, { property: 'description', length: [120, 160] });
    expect(getMessage()).toContain('meta description');
    expect(getMessage()).toContain('between 120 and 160 characters');
    expect(getMessage()).toContain('never go over 160');
    expect(getMessage()).toContain('about 136 characters, which is roughly 23 English words');
  });

  it('should read an answer in a code fence', async () => {
    expect(await generate('```json\n{"text": "Title"}\n```')).toBe('Title');
  });

  it('should reject an answer that can’t be read', async () => {
    await expect(generate('Title')).rejects.toThrow('couldn’t be read');
    await expect(generate([])).rejects.toThrow('couldn’t be read');
    await expect(generate({ text: ' ' })).rejects.toThrow('couldn’t be read');
    await expect(generate({ text: 1 })).rejects.toThrow('couldn’t be read');
  });

  it('should ask once for a shorter text if it’s over the maximum', async () => {
    const long = 'a'.repeat(180);
    const shorter = 'b'.repeat(150);

    vi.mocked(complete)
      .mockResolvedValueOnce(JSON.stringify({ text: long }))
      .mockResolvedValueOnce(JSON.stringify({ text: shorter }));

    expect(await generateSeoTextWithAi(args({ property: 'description', length: [120, 160] }))).toBe(
      shorter,
    );
    expect(complete).toHaveBeenCalledTimes(2);
    expect(vi.mocked(complete).mock.calls[1][0].userMessage).toContain(
      '180 characters long, over the maximum of 160. Write a shorter one of at most 130 characters.',
    );
  });

  it('should keep the shortest text if the model goes over the maximum again', async () => {
    vi.mocked(complete)
      .mockResolvedValueOnce(JSON.stringify({ text: 'a'.repeat(180) }))
      .mockResolvedValueOnce(JSON.stringify({ text: 'b'.repeat(167) }));

    // Not cut, as it would end in the middle of a sentence
    expect(await generateSeoTextWithAi(args({ length: [120, 160] }))).toBe('b'.repeat(167));
    expect(complete).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['is longer', JSON.stringify({ text: 'c'.repeat(190) })],
    ['can’t be read', 'Nope'],
  ])('should keep the first text if the retry %s', async (_name, second) => {
    const long = 'a'.repeat(180);

    vi.mocked(complete)
      .mockResolvedValueOnce(JSON.stringify({ text: long }))
      .mockResolvedValueOnce(second);
    expect(await generateSeoTextWithAi(args({ length: [120, 160] }))).toBe(long);
    expect(complete).toHaveBeenCalledTimes(2);
  });

  it('should keep the first text if the retry fails', async () => {
    const long = 'a'.repeat(180);

    vi.mocked(complete)
      .mockResolvedValueOnce(JSON.stringify({ text: long }))
      .mockRejectedValueOnce(new Error('Messages API error: 429'));
    expect(await generateSeoTextWithAi(args({ length: [120, 160] }))).toBe(long);
  });

  it('should not ask again for a text in the range', async () => {
    await generate({ text: 'a'.repeat(160) }, { length: [120, 160] });
    expect(complete).toHaveBeenCalledOnce();
  });
});
