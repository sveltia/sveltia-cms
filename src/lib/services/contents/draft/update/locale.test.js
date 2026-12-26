import { beforeEach, describe, expect, it, vi } from 'vitest';

import { isDraftModified } from '$lib/services/contents/draft';
import { createProxy, getListItemMatcher } from '$lib/services/contents/draft/create/proxy.svelte';
import { getDefaultValues } from '$lib/services/contents/draft/defaults';
import { getField } from '$lib/services/contents/entry/fields';
import { getLocalizedDateTimeValue } from '$lib/services/contents/fields/date-time/value';
import { isDuplicatedField } from '$lib/services/contents/i18n/shared-values';
import { useActualDraftFieldArgs } from '$lib/test/fields';

import {
  copyDefaultLocaleValues as _copyDefaultLocaleValues,
  forEachTargetLocale,
  toggleLocale,
} from './locale';

vi.mock('$lib/services/contents/draft/create/proxy.svelte');
vi.mock('$lib/services/contents/i18n/shared-values', async (importOriginal) => ({
  .../** @type {any} */ (await importOriginal()),
  isDuplicatedField: vi.fn(),
}));
vi.mock('$lib/services/contents/draft/defaults');
// A Hidden field’s default can take the signed-in user’s details
vi.mock('$lib/services/user/account.svelte', () => ({
  user: { account: { email: 'jane@example.com', login: 'jane', name: 'Jane' } },
}));
vi.mock('$lib/services/contents/entry/fields');
vi.mock('$lib/services/contents/fields/date-time/value', async (importOriginal) => ({
  .../** @type {object} */ (await importOriginal()),
  getLocalizedDateTimeValue: vi.fn(({ fieldConfig, value, targetLocale }) =>
    fieldConfig.widget === 'datetime' ? `${value} (${targetLocale})` : value,
  ),
}));

await useActualDraftFieldArgs();

describe('draft/update/locale', () => {
  /** @type {any} */
  let mockEntryDraft;

  /**
   * Populate the given content from the mock entry draft’s default locale.
   * @param {Record<string, any>} content Content.
   * @param {string} targetLanguage Target locale.
   * @param {{ keyPathPrefix?: string }} [options] Options.
   * @returns {Record<string, any>} Updated content.
   */
  const copyDefaultLocaleValues = (content, targetLanguage, { keyPathPrefix } = {}) =>
    _copyDefaultLocaleValues({ draft: mockEntryDraft, content, targetLanguage, keyPathPrefix });

  beforeEach(async () => {
    vi.clearAllMocks();

    mockEntryDraft = {
      collectionName: 'posts',
      fileName: undefined,
      isIndexFile: false,
      fields: [
        { name: 'title', widget: 'string', i18n: 'translate' },
        { name: 'body', widget: 'markdown', i18n: true },
        { name: 'date', widget: 'datetime', i18n: false },
      ],
      defaultLocale: 'en',
      collection: {
        _i18n: { defaultLocale: 'en' },
      },
      collectionFile: undefined,
      currentLocales: { en: true },
      currentValues: {
        en: {
          title: 'English Title',
          body: 'English Body',
          date: '2024-01-01',
        },
      },
      originalValues: {
        en: {
          title: 'English Title',
          body: 'English Body',
          date: '2024-01-01',
        },
      },
      validities: { en: {} },
      validationMessages: { en: {} },
    };

    vi.mocked(createProxy).mockImplementation(({ target }) => target);

    vi.mocked(getDefaultValues).mockReturnValue({
      title: '',
      body: '',
      date: '',
    });

    vi.mocked(getField).mockImplementation(({ keyPath }) => {
      if (keyPath === 'title') {
        return { name: 'title', widget: 'string', i18n: 'translate' };
      }

      if (keyPath === 'body') {
        return { name: 'body', widget: 'markdown', i18n: true };
      }

      if (keyPath === 'date') {
        return { name: 'date', widget: 'datetime', i18n: false };
      }

      return undefined;
    });
  });

  describe('forEachTargetLocale', () => {
    /** @type {Record<string, any>} */
    const valueStore = { en: { title: 'en' }, ja: { title: 'ja' }, fr: { title: 'fr' } };

    it('should visit only the given locale by default', () => {
      /** @type {string[]} */
      const visited = [];

      forEachTargetLocale({ valueStore, locale: 'ja', i18n: true }, (_valueMap, _locale) => {
        visited.push(_locale);
      });

      expect(visited).toEqual(['ja']);
    });

    it('should visit every locale for a duplicate or sync field', () => {
      ['duplicate', 'sync'].forEach((i18n) => {
        /** @type {string[]} */
        const visited = [];

        forEachTargetLocale(
          { valueStore, locale: 'ja', i18n: /** @type {any} */ (i18n) },
          (_valueMap, _locale) => {
            visited.push(_locale);
          },
        );

        expect(visited).toEqual(['en', 'ja', 'fr']);
      });
    });

    it('should visit the default locale first', () => {
      const draft = /** @type {any} */ ({ defaultLocale: 'ja', currentValues: {} });
      /** @type {string[]} */
      const visited = [];

      forEachTargetLocale(
        { valueStore, locale: 'fr', i18n: 'sync', draft, keyPath: 'title' },
        (_valueMap, _locale) => {
          visited.push(_locale);
        },
      );

      expect(visited).toEqual(['ja', 'en', 'fr']);
    });

    it('should visit every locale for a field in a duplicated List or Object field', () => {
      const draft = {
        collectionName: 'posts',
        fileName: undefined,
        isIndexFile: false,
        currentValues: valueStore,
      };

      /** @type {string[]} */
      const visited = [];

      /**
       * Run the function for the given field.
       * @param {object} args Arguments.
       * @param {Record<string, any>} [args.store] Value store.
       * @param {any} [args.i18n] `i18n` option given by the caller.
       */
      const run = ({ store = valueStore, i18n = false } = {}) => {
        visited.length = 0;
        forEachTargetLocale(
          {
            valueStore: store,
            locale: 'en',
            i18n,
            draft: /** @type {any} */ (draft),
            keyPath: 'meta.tags',
          },
          (_valueMap, _locale) => {
            visited.push(_locale);
          },
        );
      };

      vi.mocked(isDuplicatedField).mockReturnValue(true);
      vi.mocked(getListItemMatcher).mockReturnValue(() => true);

      // The field configuration is looked up, so the `false` the caller defaulted to is ignored
      const tagsField = { name: 'tags', widget: 'list' };

      vi.mocked(getField).mockReturnValue(/** @type {any} */ (tagsField));
      run();
      expect(visited).toEqual(['en', 'ja', 'fr']);
      expect(isDuplicatedField).toHaveBeenCalledWith({
        fieldConfig: tagsField,
        getFieldArgs: {
          collectionName: 'posts',
          fileName: undefined,
          isIndexFile: false,
          keyPath: 'meta.tags',
          valueMap: valueStore.en,
        },
      });

      // The given `i18n` is used if the field can’t be found
      vi.mocked(getField).mockReturnValue(undefined);
      run({ i18n: true });
      expect(isDuplicatedField).toHaveBeenLastCalledWith(
        expect.objectContaining({ fieldConfig: { i18n: true } }),
      );

      // Another value store, e.g. the rich text editor components’ values, isn’t looked up
      vi.mocked(isDuplicatedField).mockClear();
      run({ store: { en: {}, ja: {} } });
      expect(visited).toEqual(['en']);
      expect(isDuplicatedField).not.toHaveBeenCalled();
      vi.mocked(isDuplicatedField).mockReset();
    });

    it('should skip a locale without the list item the field belongs to', () => {
      // https://github.com/sveltia/sveltia-cms/issues/1075
      const draft = {
        collectionName: 'posts',
        fileName: undefined,
        isIndexFile: false,
        currentValues: valueStore,
      };

      const limitField = { name: 'limit', widget: 'number', i18n: 'duplicate' };
      /** @type {string[]} */
      const visited = [];

      vi.mocked(getField).mockReturnValue(/** @type {any} */ (limitField));
      vi.mocked(isDuplicatedField).mockReturnValue(true);
      vi.mocked(getListItemMatcher).mockReturnValue((content) => content === valueStore.fr);

      forEachTargetLocale(
        {
          valueStore,
          locale: 'en',
          i18n: 'duplicate',
          draft: /** @type {any} */ (draft),
          keyPath: 'blocks.1.limit',
        },
        (_valueMap, _locale) => {
          visited.push(_locale);
        },
      );

      expect(visited).toEqual(['en', 'fr']);
      expect(getListItemMatcher).toHaveBeenCalledOnce();
      expect(getListItemMatcher).toHaveBeenCalledWith({
        fieldConfig: limitField,
        getFieldArgs: {
          collectionName: 'posts',
          fileName: undefined,
          isIndexFile: false,
          keyPath: 'blocks.1.limit',
          valueMap: valueStore.en,
        },
      });
      vi.mocked(getListItemMatcher).mockReset();
      vi.mocked(isDuplicatedField).mockReset();
    });

    it('should hand the callback that locale’s own content', () => {
      forEachTargetLocale({ valueStore, locale: 'fr', i18n: false }, (valueMap, _locale) => {
        expect(valueMap).toBe(valueStore[_locale]);
        expect(valueMap.title).toBe('fr');
      });
    });

    it('should do nothing when the locale is not in the store', () => {
      const callback = vi.fn();

      forEachTargetLocale({ valueStore, locale: 'de', i18n: false }, callback);
      expect(callback).not.toHaveBeenCalled();
    });

    it('should tolerate an undefined value store', () => {
      const callback = vi.fn();

      forEachTargetLocale({ valueStore: undefined, locale: 'en', i18n: false }, callback);
      expect(callback).not.toHaveBeenCalled();
    });
  });

  describe('copyDefaultLocaleValues', () => {
    it('should copy values from default locale', () => {
      const content = {};
      const result = copyDefaultLocaleValues(content, 'fr');

      // Translatable fields should be empty when not provided in content
      expect(result.title).toBe('');
      expect(result.body).toBe('');
      // Non-translatable fields (i18n: false) should not be copied to other locales
      expect(result.date).toBeUndefined();
    });

    it('should reset translatable text fields to empty when not provided', () => {
      const content = {};
      const result = copyDefaultLocaleValues(content, 'en');

      expect(result.title).toBe('');
    });

    it('keeps the default locale’s time zone, which goes with the date', () => {
      vi.mocked(getField).mockImplementation(({ keyPath }) =>
        keyPath === 'title'
          ? { name: 'title', widget: 'string', i18n: true, _dateTimeProperty: 'timezone' }
          : undefined,
      );

      expect(copyDefaultLocaleValues({ title: '' }, 'fr').title).toBe('English Title');
    });

    it('keeps the default locale’s value of a `duplicate_if_empty` text field', () => {
      vi.mocked(getField).mockImplementation(({ keyPath }) =>
        keyPath === 'title'
          ? { name: 'title', widget: 'string', i18n: 'duplicate_if_empty' }
          : undefined,
      );

      expect(copyDefaultLocaleValues({ title: '' }, 'fr').title).toBe('English Title');
    });

    it('should not copy non-translatable fields to other locales', () => {
      const content = {};
      const result = copyDefaultLocaleValues(content, 'fr');

      // Fields with i18n: false should NOT be copied to new locales
      expect(result.date).toBeUndefined();
    });

    it('gives a translatable UUID field a new UUID rather than the default locale’s', () => {
      const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

      /** @type {Record<string, any>} */
      const fieldMap = {
        id: { name: 'id', widget: 'uuid', i18n: true },
        slug: { name: 'slug', widget: 'uuid', i18n: 'translate', prefix: 'post-' },
        shared: { name: 'shared', widget: 'uuid', i18n: 'duplicate' },
        given: { name: 'given', widget: 'uuid', i18n: true },
        'blocks.0.id': { name: 'id', widget: 'uuid', i18n: true },
        key: { name: 'key', widget: 'compute', i18n: true, value: '{{uuid_short}}' },
        sharedKey: { name: 'sharedKey', widget: 'compute', i18n: 'duplicate', value: '{{uuid}}' },
        label: { name: 'label', widget: 'compute', i18n: true, value: '{{fields.title}}' },
      };

      vi.mocked(getField).mockImplementation(({ keyPath }) => fieldMap[keyPath]);

      const enId = '11111111-1111-4111-8111-111111111111';

      mockEntryDraft.currentValues.en = {
        id: enId,
        slug: `post-${enId}`,
        shared: enId,
        given: enId,
        'blocks.0.id': enId,
        key: 'abcd1234',
        sharedKey: enId,
        label: 'English Title',
      };

      const result = copyDefaultLocaleValues({ given: 'existing' }, 'fr');

      expect(result.id).toMatch(uuidRegex);
      expect(result.id).not.toBe(enId);
      expect(result.slug).toMatch(/^post-[0-9a-f-]{36}$/);
      expect(result.slug).not.toBe(`post-${enId}`);
      expect(result['blocks.0.id']).toMatch(uuidRegex);
      expect(result['blocks.0.id']).not.toBe(enId);
      // A value already there is kept
      expect(result.given).toBe('existing');
      // A duplicated field follows the default locale
      expect(result.shared).toBe(enId);
      expect(result.sharedKey).toBe(enId);
      // A Compute field generating UUIDs is cleared to be resolved again, but not any other one
      expect(result.key).toBe('');
      expect(result.label).toBe('English Title');
    });

    it('replaces the locale prefix of a Relation field value copied from the default locale', () => {
      /** @type {Record<string, any>} */
      const fieldMap = {
        author: {
          name: 'author',
          widget: 'relation',
          i18n: 'duplicate',
          collection: 'authors',
          value_field: '{{locale}}/{{slug}}',
        },
        'tags.0': {
          name: 'tags',
          widget: 'relation',
          i18n: 'duplicate',
          multiple: true,
          collection: 'tags',
          value_field: '{{locale}}/{{slug}}',
        },
        title: { name: 'title', widget: 'string', i18n: true },
      };

      vi.mocked(getField).mockImplementation(({ keyPath }) => fieldMap[keyPath]);
      mockEntryDraft.currentValues.en = { author: 'en/jane', 'tags.0': 'en/news', title: 'Launch' };

      const result = copyDefaultLocaleValues({}, 'fr');

      expect(result.author).toBe('fr/jane');
      expect(result['tags.0']).toBe('fr/news');
      expect(result.title).toBe('');
    });

    it('writes a DateTime field value copied from the default locale in the target locale', () => {
      /** @type {Record<string, any>} */
      const fieldMap = {
        date: { name: 'date', widget: 'datetime', i18n: 'duplicate', localize_format: true },
        title: { name: 'title', widget: 'string', i18n: true },
      };

      vi.mocked(getField).mockImplementation(({ keyPath }) => fieldMap[keyPath]);
      mockEntryDraft.currentValues.en = { date: '1 March 2026', title: 'Launch' };

      const result = copyDefaultLocaleValues({}, 'fr');

      expect(result.date).toBe('1 March 2026 (fr)');
      expect(result.title).toBe('');
      expect(getLocalizedDateTimeValue).toHaveBeenCalledWith({
        fieldConfig: fieldMap.date,
        value: '1 March 2026',
        sourceLocale: 'en',
        targetLocale: 'fr',
      });
    });

    it('should remove i18n disabled fields', () => {
      vi.mocked(getField).mockImplementation(({ keyPath }) => {
        if (keyPath === 'title') {
          return { name: 'title', widget: 'string', i18n: 'none' };
        }

        return undefined;
      });

      const content = { title: 'Title' };
      const result = copyDefaultLocaleValues(content, 'fr');

      expect(result.title).toBeUndefined();
    });

    it('should preserve existing values for translatable fields', () => {
      const content = { title: 'Existing Translation', body: '' };
      const result = copyDefaultLocaleValues(content, 'en');

      // Existing values in content should be preserved
      expect(result.title).toBe('Existing Translation');
      expect(result.body).toBe('');
    });

    it('should reset richtext fields to empty for translation (line 48)', () => {
      vi.mocked(getField).mockImplementation(({ keyPath }) => {
        if (keyPath === 'title') {
          return { name: 'title', widget: 'string', i18n: 'translate' };
        }

        if (keyPath === 'body') {
          return { name: 'body', widget: 'richtext', i18n: true };
        }

        return undefined;
      });

      const content = {};
      const result = copyDefaultLocaleValues(content, 'en');

      // Richtext fields with i18n enabled should be reset to empty string
      expect(result.title).toBe('');
      expect(result.body).toBe('');
    });

    it('should preserve existing richtext values for translation', () => {
      vi.mocked(getField).mockImplementation(({ keyPath }) => {
        if (keyPath === 'title') {
          return { name: 'title', widget: 'string', i18n: 'translate' };
        }

        if (keyPath === 'body') {
          return { name: 'body', widget: 'richtext', i18n: true };
        }

        return undefined;
      });

      const content = { body: 'Existing Richtext Translation' };
      const result = copyDefaultLocaleValues(content, 'en');

      // Existing richtext values should be preserved
      expect(result.body).toBe('Existing Richtext Translation');
    });

    it('should remove nested non-i18n fields matching parent key pattern (line 51)', () => {
      vi.mocked(getField).mockImplementation(({ keyPath }) => {
        if (keyPath === 'date') {
          return { name: 'date', widget: 'datetime', i18n: false };
        }

        if (keyPath === 'date.timestamp') {
          // This field has a different i18n setting but its parent is non-i18n
          return { name: 'timestamp', widget: 'number', i18n: true };
        }

        if (keyPath === 'title') {
          return { name: 'title', widget: 'string', i18n: 'translate' };
        }

        return undefined;
      });

      const content = {
        title: 'Title',
        date: '2024-01-01',
        'date.timestamp': '123456',
      };

      const result = copyDefaultLocaleValues(content, 'fr');

      // date is i18n: false, so it should be removed
      expect(result.date).toBeUndefined();
      // date.timestamp should also be removed because it matches the date pattern
      expect(result['date.timestamp']).toBeUndefined();
      expect(result.title).toBe('Title');
    });

    it('should delete object field when i18n is true and value exists in default locale (lines 51-61)', () => {
      vi.mocked(getField).mockImplementation(({ keyPath }) => {
        if (keyPath === 'metadata') {
          return { name: 'metadata', widget: 'object', i18n: true };
        }

        return undefined;
      });

      mockEntryDraft.currentValues.en.metadata = { key: 'value' };

      const content = { metadata: { key: 'translated' } };
      const result = copyDefaultLocaleValues(content, 'en');

      // Object field with i18n: true and existing value in default locale should be deleted
      expect(result.metadata).toBeUndefined();
    });

    it('should delete object field when i18n is "translate" and value exists in default locale (lines 51-61)', () => {
      vi.mocked(getField).mockImplementation(({ keyPath }) => {
        if (keyPath === 'seo') {
          return { name: 'seo', widget: 'object', i18n: 'translate' };
        }

        return undefined;
      });

      mockEntryDraft.currentValues.en.seo = { title: 'SEO Title' };

      const content = { seo: { title: 'Translated SEO' } };
      const result = copyDefaultLocaleValues(content, 'en');

      // Object field with i18n: "translate" and existing value in default locale should be deleted
      expect(result.seo).toBeUndefined();
    });

    it('should delete object field when i18n is "duplicate" and value exists in default locale (lines 51-61)', () => {
      vi.mocked(getField).mockImplementation(({ keyPath }) => {
        if (keyPath === 'config') {
          return { name: 'config', widget: 'object', i18n: 'duplicate' };
        }

        return undefined;
      });

      mockEntryDraft.currentValues.en.config = { mode: 'prod' };

      const content = { config: { mode: 'dev' } };
      const result = copyDefaultLocaleValues(content, 'en');

      // Object field with i18n: "duplicate" and existing value in default locale should be deleted
      expect(result.config).toBeUndefined();
    });

    it('should not delete object field when default locale value is null (lines 51-61)', () => {
      vi.mocked(getField).mockImplementation(({ keyPath }) => {
        if (keyPath === 'metadata') {
          return { name: 'metadata', widget: 'object', i18n: true };
        }

        return undefined;
      });

      mockEntryDraft.currentValues.en.metadata = null;

      const content = { metadata: { key: 'value' } };
      const result = copyDefaultLocaleValues(content, 'en');

      // Object field with null value in default locale should NOT be deleted
      // After merge with null from default locale, it becomes null (not deleted, but overwritten by
      // merge)
      expect(result.metadata).toBeNull();
    });

    it('should not delete object field when i18n is false (lines 51-61)', () => {
      vi.mocked(getField).mockImplementation(({ keyPath }) => {
        if (keyPath === 'metadata') {
          return { name: 'metadata', widget: 'object', i18n: false };
        }

        return undefined;
      });

      mockEntryDraft.currentValues.en.metadata = { key: 'value' };

      const content = { metadata: { key: 'value' } };
      const result = copyDefaultLocaleValues(content, 'fr');

      // Object field with i18n: false should be removed by i18n disabled rule, not object rule
      expect(result.metadata).toBeUndefined();
    });

    it('should replace {{locale}} placeholder for hidden field with i18n: true (lines 53-63)', () => {
      vi.mocked(getField).mockImplementation(({ keyPath }) => {
        if (keyPath === 'locale_code') {
          return {
            name: 'locale_code',
            widget: 'hidden',
            i18n: true,
            default: '{{locale}}',
          };
        }

        if (keyPath === 'title') {
          return { name: 'title', widget: 'string', i18n: 'translate' };
        }

        return undefined;
      });

      const content = { locale_code: 'en' };
      const result = copyDefaultLocaleValues(content, 'fr');

      // Hidden field with default: '{{locale}}' should be replaced with target language
      expect(result.locale_code).toBe('fr');
    });

    it('should fill in a templated Hidden default again but copy a static one', () => {
      /** @type {Record<string, any>} */
      const hiddenFields = {
        ref: { name: 'ref', widget: 'hidden', i18n: true, default: '{{uuid}}' },
        created_by: {
          name: 'created_by',
          widget: 'hidden',
          i18n: true,
          default: '{{author-login}}',
        },
        // A template tag escaped with a backslash isn’t one
        literal: { name: 'literal', widget: 'hidden', i18n: true, default: '\\{{uuid}}' },
        kind: { name: 'kind', widget: 'hidden', i18n: true, default: 'post' },
      };

      vi.mocked(getField).mockImplementation(({ keyPath }) => hiddenFields[keyPath]);
      mockEntryDraft.currentValues.en = {
        ref: 'old-uuid',
        created_by: 'someone',
        literal: '{{uuid}}',
        kind: 'page',
      };

      const result = copyDefaultLocaleValues({}, 'fr');

      expect(result.ref).toMatch(/^[\da-f]{8}-[\da-f]{4}-/);
      expect(result.created_by).toBe('jane');
      expect(result.literal).toBe('{{uuid}}');
      // An entry keeps a value saved with an older configuration
      expect(result.kind).toBe('page');
    });

    it('should replace {{locale}} placeholder for hidden field with i18n: "translate" (lines 53-63)', () => {
      vi.mocked(getField).mockImplementation(({ keyPath }) => {
        if (keyPath === 'lang') {
          return {
            name: 'lang',
            widget: 'hidden',
            i18n: 'translate',
            default: '{{locale}}',
          };
        }

        if (keyPath === 'title') {
          return { name: 'title', widget: 'string', i18n: 'translate' };
        }

        return undefined;
      });

      const content = { lang: 'en' };
      const result = copyDefaultLocaleValues(content, 'de');

      // Hidden field with i18n: 'translate' and default: '{{locale}}' should be replaced
      expect(result.lang).toBe('de');
    });

    it('should not replace placeholder if default is not "{{locale}}" for hidden field (lines 53-63)', () => {
      vi.mocked(getField).mockImplementation(({ keyPath }) => {
        if (keyPath === 'locale_code') {
          return {
            name: 'locale_code',
            widget: 'hidden',
            i18n: true,
            default: 'fixed_value',
          };
        }

        if (keyPath === 'title') {
          return { name: 'title', widget: 'string', i18n: 'translate' };
        }

        return undefined;
      });

      const content = { locale_code: 'en' };
      const result = copyDefaultLocaleValues(content, 'es');

      // Hidden field with different default value should not be replaced
      expect(result.locale_code).toBe('en');
    });

    it('should not apply locale replacement for hidden field with i18n: false (lines 53-63)', () => {
      vi.mocked(getField).mockImplementation(({ keyPath }) => {
        if (keyPath === 'locale_code') {
          return {
            name: 'locale_code',
            widget: 'hidden',
            i18n: false,
            default: '{{locale}}',
          };
        }

        if (keyPath === 'title') {
          return { name: 'title', widget: 'string', i18n: 'translate' };
        }

        return undefined;
      });

      const content = { locale_code: 'en' };
      const result = copyDefaultLocaleValues(content, 'it');

      // Hidden field with i18n: false should not apply locale replacement
      // It should be removed entirely by the i18n disabled rule
      expect(result.locale_code).toBeUndefined();
    });

    it('should not apply locale replacement for hidden field with i18n: "none" (lines 53-63)', () => {
      vi.mocked(getField).mockImplementation(({ keyPath }) => {
        if (keyPath === 'system_id') {
          return {
            name: 'system_id',
            widget: 'hidden',
            i18n: 'none',
            default: '{{locale}}',
          };
        }

        if (keyPath === 'title') {
          return { name: 'title', widget: 'string', i18n: 'translate' };
        }

        return undefined;
      });

      const content = { system_id: 'en' };
      const result = copyDefaultLocaleValues(content, 'pt');

      // Hidden field with i18n: 'none' should be removed and not have locale replacement
      expect(result.system_id).toBeUndefined();
    });

    it('should replace {{locale}} with correct locale code when multiple locales present (lines 53-63)', () => {
      vi.mocked(getField).mockImplementation(({ keyPath }) => {
        if (keyPath === 'locale_code') {
          return {
            name: 'locale_code',
            widget: 'hidden',
            i18n: true,
            default: '{{locale}}',
          };
        }

        if (keyPath === 'title') {
          return { name: 'title', widget: 'string', i18n: 'translate' };
        }

        return undefined;
      });

      // Test with different target languages
      const testCases = [
        { targetLanguage: 'en', expected: 'en' },
        { targetLanguage: 'ja', expected: 'ja' },
        { targetLanguage: 'zh-CN', expected: 'zh-CN' },
      ];

      testCases.forEach(({ targetLanguage, expected }) => {
        const content = { locale_code: 'en' };
        const result = copyDefaultLocaleValues(content, targetLanguage);

        expect(result.locale_code).toBe(expected);
      });
    });

    it('should handle multiple hidden fields with {{locale}} placeholder (lines 53-63)', () => {
      vi.mocked(getField).mockImplementation(({ keyPath }) => {
        if (keyPath === 'locale_code') {
          return {
            name: 'locale_code',
            widget: 'hidden',
            i18n: true,
            default: '{{locale}}',
          };
        }

        if (keyPath === 'language') {
          return {
            name: 'language',
            widget: 'hidden',
            i18n: 'translate',
            default: '{{locale}}',
          };
        }

        if (keyPath === 'title') {
          return { name: 'title', widget: 'string', i18n: 'translate' };
        }

        return undefined;
      });

      const content = { locale_code: 'en', language: 'en' };
      const result = copyDefaultLocaleValues(content, 'ko');

      // Both hidden fields should have locale replacement
      expect(result.locale_code).toBe('ko');
      expect(result.language).toBe('ko');
    });

    it('should preserve existing value in content and not apply {{locale}} replacement (lines 53-63)', () => {
      vi.mocked(getField).mockImplementation(({ keyPath }) => {
        if (keyPath === 'locale_code') {
          return {
            name: 'locale_code',
            widget: 'hidden',
            i18n: true,
            default: '{{locale}}',
          };
        }

        if (keyPath === 'title') {
          return { name: 'title', widget: 'string', i18n: 'translate' };
        }

        return undefined;
      });

      // Content already has a value from merge with default locale
      mockEntryDraft.currentValues.en.locale_code = 'en';

      const content = { locale_code: 'en' };
      const result = copyDefaultLocaleValues(content, 'fr');

      // The existing value from merge should be overwritten with the target locale
      expect(result.locale_code).toBe('fr');
    });

    it('should keep a subfield duplicated along with its parent List field', () => {
      vi.mocked(getField).mockImplementation(({ keyPath }) => {
        if (keyPath === 'title') {
          return { name: 'title', widget: 'string', i18n: 'translate' };
        }

        if (keyPath === 'items') {
          return { name: 'items', widget: 'list', i18n: 'duplicate' };
        }

        if (/^items\.\d+\.name$/.test(keyPath)) {
          return { name: 'name', widget: 'string' };
        }

        if (keyPath === 'note') {
          return { name: 'note', widget: 'string' };
        }

        return undefined;
      });

      vi.mocked(isDuplicatedField).mockImplementation(({ getFieldArgs }) =>
        getFieldArgs.keyPath.startsWith('items.'),
      );

      mockEntryDraft.currentValues.en = {
        title: 'English Title',
        'items.0.name': 'A',
        'items.1.name': 'B',
        note: 'Note',
      };

      const result = copyDefaultLocaleValues({ title: '', items: [] }, 'fr');

      expect(result).toEqual({ title: '', items: [], 'items.0.name': 'A', 'items.1.name': 'B' });
      vi.mocked(isDuplicatedField).mockReset();
    });

    it('should not copy the default locale’s URL aliases', () => {
      mockEntryDraft.collection._type = 'entry';
      mockEntryDraft.currentValues.en = {
        title: 'English Title',
        'aliases.0': '/en/posts/old-hello/',
        'aliases.1': '/en/posts/older-hello/',
      };

      expect(copyDefaultLocaleValues({ title: '' }, 'fr')).toEqual({ title: '' });
      // The default locale keeps its own
      expect(mockEntryDraft.currentValues.en['aliases.0']).toBe('/en/posts/old-hello/');
      expect(mockEntryDraft.currentValues.en['aliases.1']).toBe('/en/posts/older-hello/');

      // The property name can be customized
      mockEntryDraft.collection.aliases_field = 'redirects';
      mockEntryDraft.currentValues.en = { title: 'English Title', 'redirects.0': '/en/old/' };

      expect(copyDefaultLocaleValues({ title: '' }, 'fr')).toEqual({ title: '' });
    });

    it('should copy an aliases property not managed by the CMS', () => {
      mockEntryDraft.collection._type = 'entry';
      mockEntryDraft.collection.aliases_field = false;
      mockEntryDraft.currentValues.en = { title: 'English Title', 'aliases.0': '/old-hello/' };

      expect(copyDefaultLocaleValues({ title: '' }, 'fr')).toEqual({
        title: '',
        'aliases.0': '/old-hello/',
      });
    });

    describe('keyPathPrefix option', () => {
      // The same configuration objects are returned for every lookup, like the real `getField()`
      // does, so an object can be told apart from another one in the default locale
      const imageField = { name: 'image', widget: 'object', i18n: true };
      const galleryImageField = { name: 'image', widget: 'object', i18n: true };
      const altField = { name: 'alt', widget: 'string', i18n: true };

      const srcField = {
        name: 'src',
        widget: 'string',
        i18n: /** @type {const} */ ('duplicate'),
      };

      const alphaField = { name: 'alpha', widget: 'string', i18n: true };
      const numField = { name: 'num', widget: 'number', i18n: true };
      const betaField = { name: 'beta', widget: 'string', i18n: true };

      const blockField = {
        name: 'block',
        widget: 'object',
        i18n: true,
        types: [
          { name: 'a', fields: [alphaField, numField] },
          { name: 'b', fields: [betaField] },
        ],
      };

      beforeEach(() => {
        vi.mocked(getField).mockImplementation(({ keyPath, valueMap = {} }) => {
          if (keyPath === 'title') {
            return { name: 'title', widget: 'string', i18n: true };
          }

          if (/^blocks\.\d+\.markdown$/.test(keyPath)) {
            return { name: 'markdown', widget: 'richtext', i18n: true };
          }

          // A list item of the `gallery` type has an `image` field of its own
          const [, index, subKeyPath] = keyPath.match(/^blocks\.(\d+)\.(image(?:\..+)?)$/) ?? [];

          if (subKeyPath) {
            const gallery = valueMap[`blocks.${index}.type`] === 'gallery';

            return {
              image: gallery ? galleryImageField : imageField,
              'image.alt': altField,
              'image.src': srcField,
            }[subKeyPath];
          }

          if (/^blocks\.\d+\.limit$/.test(keyPath)) {
            return { name: 'limit', widget: 'number', i18n: true };
          }

          if (keyPath === 'block') {
            return blockField;
          }

          if (keyPath.startsWith('block.')) {
            return blockField.types
              .find(({ name }) => name === valueMap['block.type'])
              ?.fields.find(({ name }) => name === keyPath.slice(6));
          }

          return undefined;
        });

        mockEntryDraft.currentValues.en = {
          title: 'English Title',
          'blocks.0.type': 'richtext',
          'blocks.0.image': null,
          'blocks.0.markdown': 'English Body',
          'blocks.1.type': 'artworkGrid',
          'blocks.1.limit': 10,
        };
      });

      it('should only return the values under the given key path', () => {
        const content = { 'blocks.0.image.alt': '' };
        const result = copyDefaultLocaleValues(content, 'fr', { keyPathPrefix: 'blocks.0.image' });

        // Unrelated fields, including a list item that doesn’t exist in the target locale, should
        // not be copied over
        expect(result).toEqual({ 'blocks.0.image.alt': '' });
      });

      it('should still copy the values under the given key path from the default locale', () => {
        mockEntryDraft.currentValues.en['blocks.0.image'] = {};
        mockEntryDraft.currentValues.en['blocks.0.image.src'] = '/media/image.png';

        const content = { 'blocks.0.image.alt': '' };
        const result = copyDefaultLocaleValues(content, 'fr', { keyPathPrefix: 'blocks.0.image' });

        expect(result).toEqual({
          'blocks.0.image.alt': '',
          'blocks.0.image.src': '/media/image.png',
        });
      });

      it('should copy the values of an object of the same type', () => {
        mockEntryDraft.currentValues.en = {
          'block.type': 'a',
          'block.alpha': 'Hello',
          'block.num': 5,
        };
        mockEntryDraft.currentValues.fr = { 'block.type': 'a' };

        const content = { 'block.alpha': '', 'block.num': 0 };
        const result = copyDefaultLocaleValues(content, 'fr', { keyPathPrefix: 'block' });

        expect(result).toEqual({ 'block.type': 'a', 'block.alpha': '', 'block.num': 5 });
      });

      it('should not copy the values of an object of another type', () => {
        mockEntryDraft.currentValues.en = {
          'block.type': 'a',
          'block.alpha': 'Hello',
          'block.num': 5,
        };
        mockEntryDraft.currentValues.fr = { 'block.type': 'b' };

        const content = { 'block.beta': '' };
        const result = copyDefaultLocaleValues(content, 'fr', { keyPathPrefix: 'block' });

        // Neither the other type’s subfields nor the type itself are copied over
        expect(result).toEqual({ 'block.beta': '' });
      });

      it('should not copy the values of another field in a list item of another type', () => {
        mockEntryDraft.currentValues.en['blocks.0.type'] = 'gallery';
        mockEntryDraft.currentValues.en['blocks.0.image'] = {};
        mockEntryDraft.currentValues.en['blocks.0.image.src'] = '/media/gallery.png';
        mockEntryDraft.currentValues.fr = { 'blocks.0.type': 'richtext' };

        const content = { 'blocks.0.image.alt': '' };
        const result = copyDefaultLocaleValues(content, 'fr', { keyPathPrefix: 'blocks.0.image' });

        expect(result).toEqual({ 'blocks.0.image.alt': '' });
      });

      it('should not copy any value for an unknown field', () => {
        mockEntryDraft.currentValues.en['unknown.src'] = '/media/image.png';
        mockEntryDraft.currentValues.fr = {};

        const content = { 'unknown.alt': '', title: '' };
        const result = copyDefaultLocaleValues(content, 'fr', { keyPathPrefix: 'unknown' });

        expect(result).toEqual({ 'unknown.alt': '' });
      });

      it('should return the whole content when the option is omitted', () => {
        const content = { 'blocks.0.image.alt': '' };
        const result = copyDefaultLocaleValues(content, 'fr');

        expect(Object.keys(result)).toEqual(
          expect.arrayContaining(['title', 'blocks.1.type', 'blocks.1.limit']),
        );
      });
    });

    describe('with a `duplicate_keys` KeyValue field', () => {
      beforeEach(() => {
        vi.mocked(getField).mockImplementation(({ keyPath }) => {
          if (keyPath === 'title') {
            return { name: 'title', widget: 'string', i18n: 'translate' };
          }

          if (keyPath === 'metadata') {
            return { name: 'metadata', widget: 'keyvalue', i18n: 'duplicate_keys' };
          }

          if (keyPath === 'labels') {
            return { name: 'labels', widget: 'keyvalue', i18n: true };
          }

          return undefined;
        });

        mockEntryDraft.currentValues.en = {
          title: 'English Title',
          'metadata.a': '1',
          'metadata.b': '2',
          'labels.x': 'X',
        };
      });

      it('should copy the keys but not the values from the default locale', () => {
        const result = copyDefaultLocaleValues({}, 'fr');

        expect(result).toEqual({
          title: '',
          'metadata.a': '',
          'metadata.b': '',
          // A translatable KeyValue field is copied as-is
          'labels.x': 'X',
        });
      });

      it('should keep the locale’s own default values under the default locale’s keys', () => {
        const content = { 'metadata.b': 'deux', 'metadata.c': 'trois' };
        const result = copyDefaultLocaleValues(content, 'fr');

        expect(result).toEqual({
          title: '',
          'metadata.a': '',
          'metadata.b': 'deux',
          'labels.x': 'X',
        });
      });
    });
  });

  describe('toggleLocale', () => {
    it('should enable a locale', () => {
      toggleLocale({ draft: mockEntryDraft, locale: 'ja' });

      const result = mockEntryDraft;

      expect(result.currentLocales.ja).toBe(true);
      expect(result.currentValues.ja).toBeDefined();
    });

    it('should disable a locale', () => {
      mockEntryDraft.currentLocales = { en: true, ja: true };
      mockEntryDraft.currentValues.ja = { title: 'Japanese Title' };
      mockEntryDraft.validities.ja = {};

      toggleLocale({ draft: mockEntryDraft, locale: 'ja' });

      const result = mockEntryDraft;

      expect(result.currentLocales.ja).toBe(false);
    });

    it('should initialize new locale with default values', () => {
      toggleLocale({ draft: mockEntryDraft, locale: 'ja' });

      expect(vi.mocked(getDefaultValues)).toHaveBeenCalledWith({
        fields: mockEntryDraft.fields,
        locale: 'ja',
        defaultLocale: 'en',
      });
      expect(vi.mocked(createProxy)).toHaveBeenCalledWith({
        draft: mockEntryDraft,
        locale: 'ja',
        target: expect.any(Object),
      });
      expect(mockEntryDraft.originalValues.ja).toEqual({ title: '', body: '', date: '' });
    });

    it('should not copy the default locale’s URL aliases to a new locale', () => {
      mockEntryDraft.collection._type = 'entry';
      mockEntryDraft.currentValues.en['aliases.0'] = '/en/posts/old-hello/';

      toggleLocale({ draft: mockEntryDraft, locale: 'fr' });

      expect(mockEntryDraft.currentValues.fr).toEqual({ title: '', body: '' });
      expect(mockEntryDraft.currentValues.en['aliases.0']).toBe('/en/posts/old-hello/');
    });

    it('should not reinitialize locale values when already exists', () => {
      mockEntryDraft.currentLocales = { en: true, ja: false };
      mockEntryDraft.currentValues.ja = { title: 'Existing' };
      mockEntryDraft.originalValues.ja = { title: 'Existing' };

      toggleLocale({ draft: mockEntryDraft, locale: 'ja' });

      const result = mockEntryDraft;

      expect(result.currentLocales.ja).toBe(true);
      expect(result.currentValues.ja.title).toBe('Existing');
    });

    it('enables the default locale of an entry that only exists in another locale', () => {
      vi.mocked(getField).mockImplementation(({ keyPath }) => {
        if (keyPath === 'title') {
          return { name: 'title', widget: 'string', i18n: true };
        }

        if (keyPath === 'category') {
          return { name: 'category', widget: 'string', i18n: 'sync' };
        }

        if (keyPath === 'order') {
          return { name: 'order', widget: 'number', i18n: 'duplicate' };
        }

        return undefined;
      });
      vi.mocked(getDefaultValues).mockReturnValue({ title: '', category: '', order: '' });

      const frValues = { title: 'Titre', category: 'Général', order: 3 };

      mockEntryDraft.currentLocales = { en: false, fr: true };
      mockEntryDraft.currentValues = { fr: frValues };
      mockEntryDraft.originalValues = { fr: { ...frValues } };

      toggleLocale({ draft: mockEntryDraft, locale: 'en' });

      expect(mockEntryDraft.currentLocales.en).toBe(true);
      // The shared fields are copied from the French content, the translatable one left empty
      expect(mockEntryDraft.currentValues.en).toEqual({
        title: '',
        category: 'Général',
        order: 3,
      });
      expect(mockEntryDraft.currentValues.fr).toEqual(frValues);
    });

    it('copies from an enabled locale when the default locale has no content', () => {
      vi.mocked(getField).mockImplementation(({ keyPath }) =>
        keyPath === 'category' ? { name: 'category', widget: 'string', i18n: 'sync' } : undefined,
      );
      vi.mocked(getDefaultValues).mockReturnValue({ category: '' });

      mockEntryDraft.currentLocales = { en: false, de: false, fr: true, ja: false };
      mockEntryDraft.currentValues = {
        de: { category: 'Allgemein' },
        es: undefined,
        fr: { category: 'Général' },
        ja: undefined,
      };

      toggleLocale({ draft: mockEntryDraft, locale: 'ja' });

      expect(mockEntryDraft.currentValues.ja).toEqual({ category: 'Général' });
    });

    it('leaves a `duplicate_if_empty` text field empty when copying from another locale', () => {
      vi.mocked(getField).mockImplementation(({ keyPath }) =>
        keyPath === 'summary'
          ? { name: 'summary', widget: 'string', i18n: 'duplicate_if_empty' }
          : undefined,
      );
      vi.mocked(getDefaultValues).mockReturnValue({ summary: '' });

      mockEntryDraft.currentLocales = { en: false, fr: true };
      mockEntryDraft.currentValues = { fr: { summary: 'Résumé' } };

      toggleLocale({ draft: mockEntryDraft, locale: 'en' });

      // The French text isn’t the default locale’s value, so it isn’t duplicated
      expect(mockEntryDraft.currentValues.en).toEqual({ summary: '' });
    });

    it('enables a locale with only default values when no other locale has content', () => {
      vi.mocked(getDefaultValues).mockReturnValue({ title: 'Default' });

      mockEntryDraft.currentLocales = { en: false };
      mockEntryDraft.currentValues = {};

      toggleLocale({ draft: mockEntryDraft, locale: 'en' });

      expect(mockEntryDraft.currentValues.en).toEqual({ title: 'Default' });
    });

    it('should leave the draft unmodified when a locale is enabled and then disabled', () => {
      mockEntryDraft.originalLocales = { en: true, ja: false };
      mockEntryDraft.currentLocales = { en: true, ja: false };
      mockEntryDraft.originalSlugs = {};
      mockEntryDraft.currentSlugs = {};
      mockEntryDraft.currentValues.en.rating = 5;
      mockEntryDraft.originalValues.en.rating = 5;

      vi.mocked(getField).mockImplementation(({ keyPath }) =>
        keyPath === 'rating' ? { name: 'rating', widget: 'number', i18n: true } : undefined,
      );

      toggleLocale({ draft: mockEntryDraft, locale: 'ja' });

      // A number is copied from the default locale, unlike the original values
      expect(mockEntryDraft.currentValues.ja.rating).toBe(5);
      expect(mockEntryDraft.originalValues.ja.rating).toBeUndefined();
      expect(isDraftModified(mockEntryDraft)).toBe(true);

      toggleLocale({ draft: mockEntryDraft, locale: 'ja' });

      expect(isDraftModified(mockEntryDraft)).toBe(false);
    });

    it('should clear validities when disabling locale', () => {
      mockEntryDraft.currentLocales = { en: true, ja: true };
      mockEntryDraft.currentValues.ja = { title: 'Japanese' };
      mockEntryDraft.validities.ja = { title: { valid: false } };

      toggleLocale({ draft: mockEntryDraft, locale: 'ja' });

      const result = mockEntryDraft;

      expect(result.validities.ja).toEqual({});
    });
  });
});
