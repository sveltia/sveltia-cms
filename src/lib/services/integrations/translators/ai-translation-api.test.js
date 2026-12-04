import { describe, expect, it } from 'vitest';

import {
  createTranslationSystemPrompt,
  createTranslationUserPrompt,
} from './ai-translation-api.js';

describe('Translation Shared Utilities', () => {
  describe('createTranslationSystemPrompt', () => {
    it('should create a system prompt with all instructions', () => {
      const prompt = createTranslationSystemPrompt('English', 'French');

      expect(prompt).toContain('You are a professional translator');
      expect(prompt).toContain('English to French');
      expect(prompt).toContain(
        'CRITICAL: Leave content EXACTLY unchanged within HTML elements that have translate="no"',
      );
      expect(prompt).toContain(
        'CRITICAL: Leave content EXACTLY unchanged within HTML elements that have class="notranslate"',
      );
      expect(prompt).toContain(
        'CRITICAL: Leave content EXACTLY unchanged between "notranslate" and "/notranslate" comments',
      );
      expect(prompt).toContain('Preserve all markdown formatting');
      expect(prompt).toContain('Preserve all HTML tags and attributes');
      expect(prompt).toContain('Do not translate code content');
      expect(prompt).toContain('Do not translate URLs, email addresses');
      expect(prompt).toContain('Do not split translations into separate paragraphs');
      expect(prompt).toContain('Keep each translation as a single continuous text');
      expect(prompt).toContain('valid JSON array');
      expect(prompt).toContain('["translation 1", "translation 2", ...]');
      expect(prompt).toContain('Output ONLY valid JSON');
      expect(prompt).toContain('Do NOT use markdown code blocks');
    });
  });

  describe('createTranslationUserPrompt', () => {
    it('should create a user prompt with single text', () => {
      const texts = ['Hello world'];
      const prompt = createTranslationUserPrompt(texts);

      expect(prompt).toContain('["Hello world"]');
      expect(prompt).toContain('ONLY valid JSON');
      expect(prompt).toContain('Respond with JSON only');
    });

    it('should create a user prompt with multiple texts', () => {
      const texts = ['Hello world', 'How are you?', 'Good morning'];
      const prompt = createTranslationUserPrompt(texts);

      expect(prompt).toContain('["Hello world","How are you?","Good morning"]');
      expect(prompt).toContain('ONLY valid JSON');
    });

    it('should handle empty array', () => {
      /** @type {string[]} */
      const texts = [];
      const prompt = createTranslationUserPrompt(texts);

      expect(prompt).toContain('[]');
      expect(prompt).toContain('ONLY valid JSON');
    });

    it('should properly escape JSON content', () => {
      const texts = ['Hello "world"', 'Line\nbreak', 'Tab\ttab'];
      const prompt = createTranslationUserPrompt(texts);

      expect(prompt).toContain('"Hello \\"world\\""');
      expect(prompt).toContain('"Line\\nbreak"');
      expect(prompt).toContain('"Tab\\ttab"');
    });
  });
});
