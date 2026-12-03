import { describe, expect, it, vi } from 'vitest';

import { complete } from '$lib/services/integrations/ai/client';

import {
  availability,
  createAiTranslationService,
  createTranslationSystemPrompt,
  createTranslationUserPrompt,
  normalizeLanguage,
  resolveLanguageNames,
} from './ai-translation.js';

vi.mock('$lib/services/integrations/ai/client', () => ({ complete: vi.fn() }));

// Mock the i18n functions
vi.mock('$lib/services/contents/i18n', () => ({
  getLocaleLabel: vi.fn((locale, options) => {
    // Normalize locale code (handle both - and _ separators, case variations)
    const normalizedLocale = String(locale || '')
      .toLowerCase()
      .replace(/_/g, '-');

    /** @type {Record<string, string>} */
    const labels = {
      // Base languages
      en: 'English',
      fr: 'French',
      de: 'German',
      es: 'Spanish',
      zh: 'Chinese',
      ja: 'Japanese',
      pt: 'Portuguese',
      // Regional variants
      'en-ca': 'Canadian English',
      'en-us': 'American English',
      'en-gb': 'British English',
      'fr-ca': 'Canadian French',
      'fr-fr': 'French (France)',
      'zh-cn': 'Chinese (China)',
      'zh-tw': 'Chinese (Taiwan)',
      'pt-br': 'Brazilian Portuguese',
      'pt-pt': 'European Portuguese',
      'es-mx': 'Mexican Spanish',
      'es-es': 'Spanish (Spain)',
      'de-de': 'German (Germany)',
      'de-at': 'Austrian German',
    };

    // When displayLocale is 'en', undefined, or not provided, return the English name
    if (!options || !options.displayLocale || options.displayLocale === 'en') {
      return labels[normalizedLocale] || undefined;
    }

    // Otherwise return the label or the locale itself (for other display locales)
    return labels[normalizedLocale] || locale;
  }),
}));

describe('Translation Shared Utilities', () => {
  describe('normalizeLanguage', () => {
    it('should return language label for supported locales', () => {
      expect(normalizeLanguage('en')).toBe('English');
      expect(normalizeLanguage('fr')).toBe('French');
      expect(normalizeLanguage('de')).toBe('German');
      expect(normalizeLanguage('es')).toBe('Spanish');
      expect(normalizeLanguage('zh')).toBe('Chinese');
      expect(normalizeLanguage('ja')).toBe('Japanese');
      expect(normalizeLanguage('pt')).toBe('Portuguese');
    });

    it('should return regional language labels for locale codes with regions', () => {
      expect(normalizeLanguage('en-CA')).toBe('Canadian English');
      expect(normalizeLanguage('en-US')).toBe('American English');
      expect(normalizeLanguage('en-GB')).toBe('British English');
      expect(normalizeLanguage('fr-CA')).toBe('Canadian French');
      expect(normalizeLanguage('fr-FR')).toBe('French (France)');
      expect(normalizeLanguage('zh-CN')).toBe('Chinese (China)');
      expect(normalizeLanguage('zh-TW')).toBe('Chinese (Taiwan)');
      expect(normalizeLanguage('pt-BR')).toBe('Brazilian Portuguese');
      expect(normalizeLanguage('pt-PT')).toBe('European Portuguese');
    });

    it('should handle case variations in locale codes', () => {
      expect(normalizeLanguage('EN')).toBe('English');
      expect(normalizeLanguage('En-Ca')).toBe('Canadian English');
      expect(normalizeLanguage('FR-ca')).toBe('Canadian French');
      expect(normalizeLanguage('ZH-CN')).toBe('Chinese (China)');
    });

    it('should handle underscore separators in locale codes', () => {
      expect(normalizeLanguage('en_CA')).toBe('Canadian English');
      expect(normalizeLanguage('fr_CA')).toBe('Canadian French');
      expect(normalizeLanguage('pt_BR')).toBe('Brazilian Portuguese');
    });

    it('should return undefined for unsupported locales', () => {
      expect(normalizeLanguage('unsupported')).toBeUndefined();
      expect(normalizeLanguage('xyz')).toBeUndefined();
      expect(normalizeLanguage('')).toBeUndefined();
      expect(normalizeLanguage('en-XX')).toBeUndefined();
    });
  });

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

  describe('availability', () => {
    it('should return true when both languages are supported', async () => {
      await expect(availability({ sourceLanguage: 'en', targetLanguage: 'fr' })).resolves.toBe(
        true,
      );
      await expect(
        availability({ sourceLanguage: 'fr-CA', targetLanguage: 'zh-CN' }),
      ).resolves.toBe(true);
    });

    it('should return false when source language is not supported', async () => {
      await expect(
        availability({ sourceLanguage: 'unsupported', targetLanguage: 'fr' }),
      ).resolves.toBe(false);
    });

    it('should return false when target language is not supported', async () => {
      await expect(
        availability({ sourceLanguage: 'en', targetLanguage: 'unsupported' }),
      ).resolves.toBe(false);
    });

    it('should return false when both languages are not supported', async () => {
      await expect(
        availability({ sourceLanguage: 'unsupported1', targetLanguage: 'unsupported2' }),
      ).resolves.toBe(false);
    });
  });

  describe('resolveLanguageNames', () => {
    it('should return language names for supported locales', () => {
      expect(resolveLanguageNames('en', 'fr')).toEqual(['English', 'French']);
      expect(resolveLanguageNames('de', 'ja')).toEqual(['German', 'Japanese']);
      expect(resolveLanguageNames('fr-CA', 'zh-CN')).toEqual([
        'Canadian French',
        'Chinese (China)',
      ]);
    });

    it('should throw when source locale is not supported', () => {
      expect(() => resolveLanguageNames('unsupported', 'fr')).toThrow(
        'Source locale is not supported.',
      );
    });

    it('should throw when target locale is not supported', () => {
      expect(() => resolveLanguageNames('en', 'unsupported')).toThrow(
        'Target locale is not supported.',
      );
    });

    it('should throw when both locales are not supported', () => {
      expect(() => resolveLanguageNames('unsupported1', 'unsupported2')).toThrow(
        'Source locale is not supported.',
      );
    });
  });

  describe('Integration', () => {
    it('should produce prompts that work together', () => {
      const systemPrompt = createTranslationSystemPrompt('English', 'French');
      const userPrompt = createTranslationUserPrompt(['Hello', 'World']);

      expect(systemPrompt).toContain('English to French');
      expect(userPrompt).toContain('["Hello","World"]');
      // Both should reference JSON format requirements
      expect(systemPrompt).toContain('valid JSON array');
      expect(systemPrompt).toContain('Output ONLY valid JSON');
      expect(userPrompt).toContain('ONLY valid JSON');
    });

    it('should handle markdown and HTML preservation instructions', () => {
      const prompt = createTranslationSystemPrompt('English', 'French');

      expect(prompt).toContain(
        'markdown formatting (headers, links, bold, italic, code blocks, lists, etc.)',
      );
      expect(prompt).toContain('HTML tags and attributes exactly as they are');
      expect(prompt).toContain('original structure and formatting');
    });

    it('should include code and technical content preservation instructions', () => {
      const prompt = createTranslationSystemPrompt('English', 'French');

      expect(prompt).toContain('Do not translate code content within code blocks or inline code');
      expect(prompt).toContain('Do not translate URLs, email addresses, or technical identifiers');
    });

    it('should include translation skip instructions for comments and notranslate elements', () => {
      const prompt = createTranslationSystemPrompt('English', 'French');

      expect(prompt).toContain(
        'CRITICAL: Leave content EXACTLY unchanged within HTML elements that have translate="no"',
      );
      expect(prompt).toContain(
        'CRITICAL: Leave content EXACTLY unchanged within HTML elements that have class="notranslate"',
      );
      expect(prompt).toContain(
        'CRITICAL: Leave content EXACTLY unchanged between "notranslate" and "/notranslate" comments',
      );
    });
  });

  describe('createAiTranslationService', () => {
    /** @type {any} */
    const service = {
      serviceId: 'anthropic',
      serviceLabel: 'Anthropic Claude',
      apiLabel: 'Anthropic API',
      developerURL: 'https://docs.claude.com/en/api/overview',
      apiKeyURL: 'https://platform.claude.com/settings/keys',
      apiKeyPattern: /^sk-ant-/,
      apiKeyRequired: true,
      models: [{ id: 'claude-haiku-5-5', name: 'Claude Haiku 5.5' }],
    };

    const [model] = service.models;
    const options = { sourceLanguage: 'en', targetLanguage: 'fr', apiKey: 'sk-ant-key' };
    const translator = createAiTranslationService({ service, model });

    it('should take the service’s metadata and the model ID', () => {
      expect(translator).toEqual({
        serviceId: 'anthropic',
        serviceLabel: 'Anthropic Claude',
        apiLabel: 'Anthropic API',
        developerURL: 'https://docs.claude.com/en/api/overview',
        apiKeyURL: 'https://platform.claude.com/settings/keys',
        apiKeyPattern: service.apiKeyPattern,
        apiKeyRequired: true,
        modelId: 'claude-haiku-5-5',
        markdownSupported: true,
        availability,
        translate: expect.any(Function),
      });
    });

    it('should translate the texts with the model, asking for JSON without reasoning', async () => {
      vi.mocked(complete).mockResolvedValueOnce(
        JSON.stringify(['Bonjour le monde', 'Comment allez-vous ?']),
      );

      const texts = ['Hello world', 'How are you?'];

      await expect(translator.translate(texts, options)).resolves.toEqual([
        'Bonjour le monde',
        'Comment allez-vous ?',
      ]);
      expect(complete).toHaveBeenCalledExactlyOnceWith({
        service,
        model,
        apiKey: 'sk-ant-key',
        systemPrompt: createTranslationSystemPrompt('English', 'French'),
        userMessage: createTranslationUserPrompt(texts),
        reasoning: 'none',
        json: true,
      });
    });

    it('should throw for an unsupported locale without sending a request', async () => {
      await expect(
        translator.translate(['test'], { ...options, sourceLanguage: 'unsupported' }),
      ).rejects.toThrow('Source locale is not supported.');
      await expect(
        translator.translate(['test'], { ...options, targetLanguage: 'unsupported' }),
      ).rejects.toThrow('Target locale is not supported.');
      expect(complete).not.toHaveBeenCalled();
    });

    it('should pass on an error from the AI client', async () => {
      vi.mocked(complete).mockRejectedValueOnce(new Error('Invalid API key'));

      await expect(translator.translate(['test'], options)).rejects.toThrow('Invalid API key');
    });

    it('should throw when the response is not valid JSON', async () => {
      vi.mocked(complete).mockResolvedValueOnce('Bonjour');

      await expect(translator.translate(['Hello'], options)).rejects.toThrow(
        'Failed to parse JSON response from Anthropic API.',
      );
    });

    it('should throw when the response is not a JSON array', async () => {
      vi.mocked(complete).mockResolvedValueOnce('{"translations":["Bonjour"]}');

      await expect(translator.translate(['Hello'], options)).rejects.toThrow(
        'Invalid JSON structure in Anthropic API response.',
      );
    });

    it('should throw when the number of translations doesn’t match', async () => {
      vi.mocked(complete).mockResolvedValueOnce('["Bonjour"]');

      await expect(translator.translate(['Hello', 'World'], options)).rejects.toThrow(
        'Translation count mismatch: expected 2, got 1',
      );
    });
  });
});
