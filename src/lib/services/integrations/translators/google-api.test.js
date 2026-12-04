import { describe, expect, it } from 'vitest';

import { chunkTexts } from './google-api.js';

describe('Google Translator Service', () => {
  describe('chunkTexts', () => {
    it('should return no chunks for no texts', () => {
      expect(chunkTexts([])).toEqual([]);
    });

    it('should split texts into chunks of at most 128 segments', () => {
      const texts = Array.from({ length: 300 }, (_, index) => `Text ${index}`);
      const chunks = chunkTexts(texts);

      expect(chunks.map((chunk) => chunk.length)).toEqual([128, 128, 44]);
      expect(chunks.flat()).toEqual(texts);
    });

    it('should split texts into chunks of at most 90,000 bytes', () => {
      // 3 bytes per character in UTF-8
      const texts = Array.from({ length: 4 }, () => 'あ'.repeat(10_000));
      const chunks = chunkTexts(texts);

      expect(chunks.map((chunk) => chunk.length)).toEqual([3, 1]);
      expect(chunks.flat()).toEqual(texts);
    });

    it('should give a text larger than the byte budget a chunk of its own', () => {
      const large = 'a'.repeat(100_000);

      expect(chunkTexts(['a', large, 'b'])).toEqual([['a'], [large], ['b']]);
    });
  });
});
