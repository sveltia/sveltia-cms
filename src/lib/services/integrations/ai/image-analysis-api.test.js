import { beforeEach, describe, expect, it, vi } from 'vitest';

import { complete } from '$lib/services/integrations/ai/client';

import anthropic from './anthropic';
import google from './google';
import { analyzeImageWithAi } from './image-analysis-api';

/**
 * @import { ImageAnalysisRequest } from './image-analysis';
 */

vi.mock('$lib/services/integrations/ai/client', async (importOriginal) => ({
  .../** @type {object} */ (await importOriginal()),
  complete: vi.fn(),
}));

/**
 * Analyze an image with the given answer from the model.
 * @param {ImageAnalysisRequest} request Request.
 * @param {unknown} answer Answer, which is sent as JSON unless it’s a string.
 * @param {any} [service] Service.
 * @returns {Promise<any>} Result.
 */
const analyze = async (request, answer, service = anthropic) => {
  vi.mocked(complete).mockResolvedValue(
    typeof answer === 'string' ? answer : JSON.stringify(answer),
  );

  return analyzeImageWithAi({
    service,
    model: service.models[0],
    apiKey: 'key',
    image: { type: 'image/webp', data: 'AAAA', width: 800, height: 400 },
    request,
    languages: { en: 'English', fr: 'French' },
  });
};

/**
 * Create tag choices labeled with themselves.
 * @param {string[]} tags Tags.
 * @returns {{ label: string, value: string }[]} Choices.
 */
const toChoices = (...tags) => tags.map((tag) => ({ label: tag, value: tag }));
/**
 * Get the message sent to the model.
 * @returns {string} Message.
 */
const getMessage = () => /** @type {string} */ (vi.mocked(complete).mock.calls[0][0].userMessage);

describe('analyzeImageWithAi()', () => {
  beforeEach(() => {
    vi.mocked(complete).mockReset();
  });

  describe('focal point', () => {
    /** @type {ImageAnalysisRequest} */
    const request = { property: 'focus' };

    it('should convert pixels to percentages', async () => {
      expect(await analyze(request, { x: 200, y: 300 })).toEqual({ x: 25, y: 75 });
      expect(getMessage()).toContain('800 pixels wide and 400 pixels high');
      expect(vi.mocked(complete).mock.calls[0][0]).toMatchObject({
        image: { type: 'image/webp', data: 'AAAA' },
        reasoning: 'none',
        json: true,
      });
    });

    it('should use normalized coordinates with Gemini', async () => {
      expect(await analyze(request, { x: 250, y: 333 }, google)).toEqual({ x: 25, y: 33.3 });
      expect(getMessage()).toContain('normalized to 0-1000');
    });

    it('should keep the point within the image', async () => {
      expect(await analyze(request, { x: 900, y: 0 })).toEqual({ x: 100, y: 0 });
    });

    it('should reject an invalid answer', async () => {
      await expect(analyze(request, { x: '1', y: 2 })).rejects.toThrow('couldn’t be read');
      await expect(analyze(request, { x: -1, y: 2 })).rejects.toThrow('couldn’t be read');
      await expect(analyze(request, 'Sorry')).rejects.toThrow('couldn’t be read');
    });
  });

  describe('text', () => {
    it('should get the text in each language, also in a code fence', async () => {
      expect(
        await analyze(
          { property: 'alt', locales: ['en', 'fr'] },
          '```json\n{"en": " A barn\\nat dusk ", "fr": "Une grange", "de": "Scheune"}\n```',
        ),
      ).toEqual({ en: 'A barn at dusk', fr: 'Une grange' });
      expect(getMessage()).toContain('alternative text');
      expect(getMessage()).toContain('{"en":"English","fr":"French"}');
    });

    it('should leave out a language without text', async () => {
      expect(
        await analyze({ property: 'description', locales: ['en', 'fr'] }, { en: 'A barn', fr: '' }),
      ).toEqual({ en: 'A barn' });
      expect(getMessage()).toContain('two or three sentences');
    });

    it('should reject an answer without any text', async () => {
      await expect(analyze({ property: 'alt', locales: ['en'] }, { en: 1 })).rejects.toThrow();
      await expect(analyze({ property: 'alt', locales: ['en'] }, ['A barn'])).rejects.toThrow();
    });
  });

  describe('several at once', () => {
    /** @type {ImageAnalysisRequest} */
    const request = {
      property: 'all',
      requests: [
        { property: 'alt', locales: ['fr'] },
        { property: 'tags', choices: toChoices('Barn'), restricted: false },
        { property: 'focus' },
      ],
    };

    it('should ask for everything with one image', async () => {
      expect(
        await analyze(request, {
          alt: { en: 'A barn', fr: 'Une grange' },
          tags: ['barn'],
          focus: { x: 200, y: 300 },
        }),
      ).toEqual({ alt: { fr: 'Une grange' }, tags: ['Barn'], focus: { x: 25, y: 75 } });
      expect(complete).toHaveBeenCalledOnce();

      const message = getMessage();

      // Only the language the text is missing in
      expect(message).toContain('"alt": Write alternative text');
      expect(message).toContain('{"fr":"French"}');
      expect(message).not.toContain('English');
      expect(message).toContain('"tags": Give up to 5 tags');
      expect(message).toContain('"focus": Find the focal point');
      expect(message).not.toContain('"description"');
    });

    it('should take what can be read, and reject an answer without any', async () => {
      expect(await analyze(request, { alt: 'Une grange', tags: [], focus: {} })).toEqual({
        tags: [],
      });
      await expect(analyze(request, { alt: 'Une grange' })).rejects.toThrow('couldn’t be read');
      await expect(analyze(request, ['barn'])).rejects.toThrow('couldn’t be read');
    });
  });

  describe('tags', () => {
    it('should prefer the tags in use', async () => {
      expect(
        await analyze({ property: 'tags', choices: toChoices('Barn', 'Farm'), restricted: false }, [
          'barn',
          ' dusk ',
          'Barn',
          1,
          '',
        ]),
      ).toEqual(['Barn', 'dusk']);
      expect(getMessage()).toContain('Prefer these existing tags');
      expect(getMessage()).toContain('["Barn","Farm"]');
    });

    it('should ask for any tag if there are none yet', async () => {
      expect(
        await analyze({ property: 'tags', choices: [], restricted: false }, [
          'a',
          'b',
          'c',
          'd',
          'e',
          'f',
        ]),
      ).toEqual(['a', 'b', 'c', 'd', 'e']);
      expect(getMessage()).not.toContain('existing tags');
    });

    it('should go by the labels, leaving out a tag that isn’t allowed', async () => {
      expect(
        await analyze(
          { property: 'tags', choices: [{ label: 'Red Barn', value: '12' }], restricted: true },
          ['red barn', 'dusk'],
        ),
      ).toEqual(['12']);
      expect(getMessage()).toContain(
        'Only use tags from this list, exactly as written: ["Red Barn"]',
      );
    });

    it('should reject an invalid answer', async () => {
      await expect(
        analyze({ property: 'tags', choices: [], restricted: false }, { tags: [] }),
      ).rejects.toThrow();
    });
  });
});
