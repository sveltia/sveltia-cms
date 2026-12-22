// @ts-nocheck
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  validateFields as _validateFields,
  revalidateField,
  validateAnyField,
  validateField,
  validateList,
} from '$lib/services/contents/draft/validate/fields';
import {
  getField,
  getFieldKind,
  isFieldMultiple,
  isFieldRequired,
} from '$lib/services/contents/entry/fields';
import {
  getKeyValueField,
  getPairsFromContent,
} from '$lib/services/contents/fields/key-value/pairs';
import { stripComponentNamePrefix } from '$lib/services/contents/fields/rich-text';
import { useActualDraftFieldArgs } from '$lib/test/fields';

import { isValueTaken } from './unique';

vi.mock('$lib/services/contents/entry/fields');
vi.mock('$lib/services/contents/fields/key-value/pairs');
vi.mock('$lib/services/contents/fields/list/helpers');
vi.mock('$lib/services/contents/fields/rich-text');
vi.mock('$lib/services/contents/fields/string/validate');
vi.mock('$lib/services/contents/draft/validate/messages', () => ({
  getFieldValidationMessages: vi.fn(() => []),
}));
vi.mock('$lib/services/contents/draft/validate/required', () => ({
  isRequiredEnforced: vi.fn(() => true),
}));
vi.mock('$lib/services/contents/draft/validate/unique', async (importOriginal) => ({
  ...(await importOriginal()),
  isValueTaken: vi.fn(() => false),
}));
vi.mock('$lib/services/common/template');
vi.mock('$lib/services/config');

await useActualDraftFieldArgs();
vi.mocked(stripComponentNamePrefix).mockImplementation(
  (await vi.importActual('$lib/services/contents/fields/rich-text')).stripComponentNamePrefix,
);
vi.mock('$lib/services/utils/regex');
vi.mock('$lib/components/contents/details/fields', () => {
  const editors = {};

  const supportedTypes = [
    'string',
    'text',
    'number',
    'datetime',
    'list',
    'object',
    'keyvalue',
    'code',
    'image',
    'file',
  ];

  supportedTypes.forEach((type) => {
    Object.defineProperty(editors, type, {
      value: true,
      enumerable: true,
      configurable: true,
      writable: true,
    });
  });

  return { editors };
});
vi.mock('$lib/services/api/registries', () => {
  const registry = new Map();

  // Add a custom registered type
  registry.set('custom-registered', true);
  return {
    customFieldTypeRegistry: registry,
  };
});

describe('draft/validate/fields', () => {
  let mockEntryDraft;

  /**
   * Validate the mock entry draft’s fields.
   * @param {string} valueStoreKey Value store key.
   * @param {object} [options] Options other than the draft.
   * @returns {object} Validation results.
   */
  const validateFields = (valueStoreKey, options = {}) =>
    _validateFields(valueStoreKey, { draft: mockEntryDraft, ...options });

  beforeEach(async () => {
    vi.clearAllMocks();

    mockEntryDraft = {
      collection: {
        name: 'posts',
        _type: 'entry',
        _i18n: {
          i18nEnabled: true,
          defaultLocale: 'en',
        },
      },
      collectionName: 'posts',
      fileName: undefined,
      collectionFile: undefined,
      files: {},
      isIndexFile: false,
      currentLocales: { en: true },
      currentValues: { en: {} },
      extraValues: { en: {} },
      currentSlugs: { en: 'test-post' },
      slugEditor: { en: false },
    };

    vi.mocked(isFieldRequired).mockReturnValue(false);
    vi.mocked(isFieldMultiple).mockReturnValue(false);

    // Mock validation functions
    const { validateStringField } = await import('$lib/services/contents/fields/string/validate');
    const validateStringFieldMock = vi.mocked(validateStringField);

    validateStringFieldMock.mockReturnValue({
      tooShort: false,
      tooLong: false,
    });

    // Mock getListFieldInfo
    const { getListFieldInfo } = await import('$lib/services/contents/fields/list/helpers');
    const getListFieldInfoMock = vi.mocked(getListFieldInfo);

    getListFieldInfoMock.mockReturnValue({
      hasSubFields: false,
    });
  });

  describe('validateFields', () => {
    it('should validate all fields and return valid state', () => {
      mockEntryDraft.currentValues = {
        en: {
          title: 'Test Post',
          body: 'Content',
        },
      };

      vi.mocked(getField).mockReturnValue({
        name: 'title',
        widget: 'string',
      });

      const result = validateFields('currentValues');

      expect(result.valid).toBe(true);
      expect(result.validities).toHaveProperty('en');
      expect(result.validationMessages).toHaveProperty('en');
    });

    it('should populate validationMessages for invalid fields', async () => {
      const { getFieldValidationMessages } =
        await import('$lib/services/contents/draft/validate/messages');

      vi.mocked(getFieldValidationMessages).mockReturnValue(['This field is required']);

      mockEntryDraft.currentValues = { en: { title: '' } };

      vi.mocked(getField).mockReturnValue({ name: 'title', widget: 'string', required: true });
      vi.mocked(isFieldRequired).mockReturnValue(true);

      const result = validateFields('currentValues');

      expect(result.validationMessages.en.title).toEqual(['This field is required']);
    });

    it('should mark required field as invalid when empty', () => {
      mockEntryDraft.currentValues = {
        en: {
          title: '',
        },
      };

      vi.mocked(getField).mockReturnValue({
        name: 'title',
        widget: 'string',
        required: true,
      });

      vi.mocked(isFieldRequired).mockReturnValue(true);

      const result = validateFields('currentValues');

      expect(result.valid).toBe(false);
      expect(result.validities.en.title).toMatchObject({
        valueMissing: true,
      });
      // valid is a computed property from the Proxy
      expect(result.validities.en.title.valid).toBe(false);
    });

    it('should skip validation for a DateTime field set automatically on save', () => {
      mockEntryDraft.currentValues = { en: { updated: '' } };

      vi.mocked(getField).mockReturnValue({
        name: 'updated',
        widget: 'datetime',
        required: true,
        auto_now: true,
      });

      vi.mocked(isFieldRequired).mockReturnValue(true);

      const result = validateFields('currentValues');

      expect(result.valid).toBe(true);
      expect(result.validities.en.updated).toBeUndefined();
    });

    it('should validate a DateTime field with `auto_now` in a rich text editor component', () => {
      vi.mocked(getField).mockReturnValue({
        name: 'published',
        widget: 'datetime',
        required: true,
        auto_now: true,
      });
      vi.mocked(isFieldRequired).mockReturnValue(true);

      const result = validateAnyField({
        draft: mockEntryDraft,
        validities: { en: {} },
        locale: 'en',
        keyPath: '_component.published',
        componentName: '_component',
        valueMap: { '_component.published': '' },
        value: '',
      });

      // The option is ignored there, so the field is validated like any other
      expect(result?.valueMissing).toBe(true);
    });

    it('should skip validation for disabled locales', () => {
      mockEntryDraft.currentLocales = { en: true, ja: false };
      mockEntryDraft.currentValues = {
        en: { title: 'Test' },
        ja: { title: '' },
      };

      vi.mocked(getField).mockReturnValue({
        name: 'title',
        widget: 'string',
        required: true,
      });

      vi.mocked(isFieldRequired).mockReturnValue(true);

      const result = validateFields('currentValues');

      expect(result.validities.ja.title).toMatchObject({
        valid: true,
      });
    });

    it('should validate list field with minimum items', () => {
      mockEntryDraft.currentValues = {
        en: {
          tags: [],
          'tags.0': 'tag1',
        },
      };

      vi.mocked(getField).mockReturnValue({
        name: 'tags',
        widget: 'list',
        min: 2,
      });

      const result = validateFields('currentValues');

      expect(result.valid).toBe(false);
      expect(result.validities.en.tags).toMatchObject({
        rangeUnderflow: true,
      });
      expect(result.validities.en.tags.valid).toBe(false);
    });

    it('should validate list field with maximum items', () => {
      mockEntryDraft.currentValues = {
        en: {
          'tags.0': 'tag1',
          'tags.1': 'tag2',
          'tags.2': 'tag3',
        },
      };

      vi.mocked(getField).mockReturnValue({
        name: 'tags',
        widget: 'list',
        max: 2,
      });

      const result = validateFields('currentValues');

      expect(result.valid).toBe(false);
      expect(result.validities.en.tags).toMatchObject({
        rangeOverflow: true,
      });
      expect(result.validities.en.tags.valid).toBe(false);
    });

    it('should reuse cached regex when validateAnyField is called twice for the same list keyPath', () => {
      // Exercises the listKeyPathRegexCache hit path added by the perf optimisation.
      mockEntryDraft.currentValues = {
        en: { 'tags.0': 'a', 'tags.1': 'b' },
      };

      vi.mocked(getField).mockReturnValue({ name: 'tags', widget: 'list' });

      // First validation populates listKeyPathRegexCache for 'tags'.
      const result1 = validateFields('currentValues');

      // Mutate the value and re-validate — the cache HIT path must still yield correct results.
      mockEntryDraft.currentValues = {
        en: { 'tags.0': 'x', 'tags.1': 'y', 'tags.2': 'z' },
      };

      const result2 = validateFields('currentValues');

      expect(result1.valid).toBe(true);
      expect(result2.valid).toBe(true);
    });

    it('should validate object field as required', () => {
      mockEntryDraft.currentValues = {
        en: {
          metadata: undefined, // Present but undefined
        },
      };

      vi.mocked(getField).mockReturnValue({
        name: 'metadata',
        widget: 'object',
        required: true,
      });

      vi.mocked(isFieldRequired).mockReturnValue(true);

      const result = validateFields('currentValues');

      expect(result.valid).toBe(false);
      expect(result.validities.en.metadata).toMatchObject({
        valueMissing: true,
      });
      expect(result.validities.en.metadata.valid).toBe(false);
    });

    it('should skip validation for compute field', () => {
      mockEntryDraft.currentValues = {
        en: {
          computed: '',
        },
      };

      vi.mocked(getField).mockReturnValue({
        name: 'computed',
        widget: 'compute',
      });

      const result = validateFields('currentValues');

      expect(result.valid).toBe(true);
    });

    it('should handle fields with pattern validation', async () => {
      mockEntryDraft.currentValues = {
        en: {
          phone: '123',
        },
      };

      vi.mocked(getField).mockReturnValue({
        name: 'phone',
        widget: 'string',
        pattern: ['^\\d{10}$', 'Must be 10 digits'],
      });

      const { getRegex } = await import('$lib/services/utils/regex');

      vi.mocked(getRegex).mockReturnValue(/^\d{10}$/);

      const result = validateFields('currentValues');

      expect(result.valid).toBe(false);
      expect(result.validities.en.phone).toMatchObject({
        patternMismatch: true,
      });
      expect(result.validities.en.phone.valid).toBe(false);
    });

    it('should skip validation for non-editable i18n fields', () => {
      mockEntryDraft.currentLocales = { en: true, ja: true };
      mockEntryDraft.currentValues = {
        en: { title: 'Test' },
        ja: { title: '' },
      };

      vi.mocked(getField).mockReturnValue({
        name: 'title',
        widget: 'string',
        i18n: 'duplicate',
        required: true,
      });

      vi.mocked(isFieldRequired).mockReturnValue(false);

      const result = validateFields('currentValues');

      // Japanese locale should not be validated
      expect(result.validities.ja.title).toBeUndefined();
    });

    it('should validate a field kept in sync across the locales in every locale', () => {
      // https://github.com/sveltia/sveltia-cms/issues/1128
      mockEntryDraft.currentLocales = { en: true, ja: true };
      mockEntryDraft.currentValues = {
        en: { title: '', 'links.0.url': '' },
        ja: { title: '', 'links.0.url': '' },
      };

      /** @type {Record<string, any>} */
      const fields = {
        title: { name: 'title', widget: 'string', i18n: 'sync', required: true },
        links: { name: 'links', widget: 'list', i18n: 'sync' },
        // Edited in every locale along with the List field
        'links.0.url': { name: 'url', widget: 'string', required: true },
      };

      vi.mocked(getField).mockImplementation(({ keyPath }) => fields[keyPath]);
      vi.mocked(isFieldRequired).mockReturnValue(true);

      const result = validateFields('currentValues');

      expect(result.validities.ja.title).toMatchObject({ valueMissing: true, valid: false });
      expect(result.validities.ja['links.0.url']).toMatchObject({ valueMissing: true });

      // A subfield of a duplicated List field can’t be edited in another locale
      fields.links = { ...fields.links, i18n: 'duplicate' };

      expect(validateFields('currentValues').validities.ja['links.0.url']).toBeUndefined();
    });

    it('should skip fields when getField returns undefined', () => {
      mockEntryDraft.currentValues = {
        en: {
          title: 'Test',
          unknown: 'value',
        },
      };

      vi.mocked(getField).mockImplementation(({ keyPath }) => {
        if (keyPath === 'title') {
          return { name: 'title', widget: 'string' };
        }

        // Return undefined for unknown field
        return undefined;
      });

      const result = validateFields('currentValues');

      // Title should be validated
      expect(result.validities.en.title).toBeDefined();
      // Unknown field should be skipped (not in validities)
      expect(result.validities.en.unknown).toBeUndefined();
    });

    it('should not set patternMismatch when value matches the pattern (line 270 else branch)', async () => {
      // Pattern validation passes → the `else` branch of `if (!regex.test(str))` is taken
      // → patternMismatch is NOT set → result is valid
      mockEntryDraft.currentValues = {
        en: {
          phone: '1234567890',
        },
      };

      vi.mocked(getField).mockReturnValue({
        name: 'phone',
        widget: 'string',
        pattern: ['^\\d{10}$', '10 digits'],
      });

      const { getRegex } = await import('$lib/services/utils/regex');

      vi.mocked(getRegex).mockReturnValue(/^\d{10}$/);

      const result = validateFields('currentValues');

      // Value matches regex → no patternMismatch
      expect(result.valid).toBe(true);
      expect(result.validities.en.phone?.patternMismatch).toBeFalsy();
    });

    it('should resolve component name prefix in keyPath for rich text fields (line 369)', () => {
      // COMPONENT_NAME_PREFIX_REGEX matches 'rt:comp:' prefix.
      // When keyPath starts with the prefix, the prefix part is stripped to get the real keyPath
      // for getField lookup, exercising the `prefix ? ...` true branch.
      mockEntryDraft.currentValues = {
        en: {
          'rt:MyComp:title': 'Hello',
        },
      };

      vi.mocked(getField).mockReturnValue({
        name: 'title',
        widget: 'string',
      });

      vi.mocked(isFieldRequired).mockReturnValue(false);

      const result = validateFields('currentValues');

      expect(result).toBeDefined();
    });

    it('should validate list items when list field has subfields (line 398 else branch)', async () => {
      // A keyPath ending in '.\d+' (matching ITEM_INDEX_SUFFIX_REGEX) triggers validateList.
      // When getListFieldInfo.hasSubFields=true and the field is not multiple,
      // validateList returns { validateItems: true } → `if (!validateItems)` false branch taken.
      mockEntryDraft.currentValues = {
        en: {
          'items.0': 'Item 1',
        },
      };

      vi.mocked(getField).mockReturnValue({
        name: 'items',
        widget: 'list',
        fields: [{ name: 'title', widget: 'string' }],
      });

      const listHelperModule = await import('$lib/services/contents/fields/list/helpers');
      const { getListFieldInfo } = vi.mocked(listHelperModule);

      getListFieldInfo.mockReturnValue({ hasSubFields: true });

      const result = validateFields('currentValues');

      expect(result).toBeDefined();
    });

    it('should compute the list’s own messages with the list config, not the subfield config', async () => {
      // A list with `field` stores its items as `tags.0`, whose config is the subfield, which has
      // no `min`, so the list’s messages have to be computed with the list’s own config
      mockEntryDraft.currentValues = { en: { 'tags.0': 'a' } };

      const listConfig = { name: 'tags', widget: 'list', min: 3, field: { name: 'tag' } };
      const subfieldConfig = { name: 'tag', widget: 'string' };

      vi.mocked(getField).mockImplementation(({ keyPath }) =>
        keyPath === 'tags' ? listConfig : subfieldConfig,
      );

      const { getFieldValidationMessages } =
        await import('$lib/services/contents/draft/validate/messages');

      validateFields('currentValues');

      expect(getFieldValidationMessages).toHaveBeenCalledWith({
        validity: expect.any(Object),
        fieldConfig: listConfig,
      });
      expect(getFieldValidationMessages).toHaveBeenLastCalledWith({
        validity: expect.any(Object),
        fieldConfig: subfieldConfig,
      });
    });

    it('should skip validationMessages for list parent when its validity is absent', () => {
      // When the value map only contains list item keys (no parent key), validateAnyField for
      // the parent returns undefined (getField returns undefined for it), so
      // validities[locale][listKeyPath] is never set → listValidity is undefined → the
      // `if (listValidity)` false branch is taken and no messages entry is created for the parent.
      mockEntryDraft.currentValues = {
        en: { 'tags.0': 'tag1' },
      };

      vi.mocked(getField).mockImplementation(({ keyPath }) => {
        // Return undefined for the parent list path to trigger the uncovered branch
        if (keyPath === 'tags') return undefined;

        return { name: 'tags', widget: 'list' };
      });

      const result = validateFields('currentValues');

      expect(result).toBeDefined();
      expect(result.validationMessages.en.tags).toBeUndefined();
    });

    it('should process field types in editors (line 360 false branch: fieldType in editors)', () => {
      // Test the false branch of line 360: when field type IS in editors
      mockEntryDraft.currentValues = {
        en: {
          supported: 'test',
        },
      };

      vi.mocked(getField).mockReturnValue({
        name: 'supported',
        widget: 'string',
      });

      vi.mocked(getFieldKind).mockReturnValue('builtin');

      const result = validateFields('currentValues');

      expect(result).toBeDefined();
      // Field should be processed (not skipped) because 'string' is in editors
      expect(result.validities.en.supported).toBeDefined();
    });

    it('should process field types in custom registry (line 360 false branch: registered in customFieldTypeRegistry)', () => {
      // Test the false branch of line 360: when field type is registered in customFieldTypeRegistry
      mockEntryDraft.currentValues = {
        en: {
          custom: 'test',
        },
      };

      vi.mocked(getField).mockReturnValue({
        name: 'custom',
        widget: 'custom-registered',
      });

      vi.mocked(getFieldKind).mockReturnValue('custom');

      const result = validateFields('currentValues');

      expect(result).toBeDefined();
      // Field should be processed (not skipped) because 'custom-registered' is in the registry
      expect(result.validities.en.custom).toBeDefined();
    });

    it('should skip unsupported field types (line 360 true branch: not in editors and not in registry)', () => {
      // When a field type is not in editors AND not registered in customFieldTypeRegistry, the
      // field should be skipped entirely (line 360-366 early return). This covers the true branch
      // of: !(fieldType in editors) && !customFieldTypeRegistry.has(fieldType)
      mockEntryDraft.currentValues = {
        en: {
          unsupported: 'value',
        },
      };

      vi.mocked(getField).mockReturnValue({
        name: 'unsupported',
        widget: 'completely-unknown-widget',
      });

      vi.mocked(getFieldKind).mockReturnValue('unknown');

      const result = validateFields('currentValues');

      expect(result).toBeDefined();
      // Unsupported field should be skipped due to early return at line 360
      // 'completely-unknown-widget' is not in editors and not in customFieldTypeRegistry
      expect(result.validities.en.unsupported).toBeUndefined();
      expect(result.validationMessages.en.unsupported).toBeUndefined();
    });

    it('should use default string widget type when widget is undefined (line 360 nullish coalesce branch)', () => {
      // Line 360: const fieldType = fieldConfig.widget ?? 'string';
      // When widget is undefined, fieldType defaults to 'string' which is in editors
      mockEntryDraft.currentValues = {
        en: {
          noWidget: 'value',
        },
      };

      vi.mocked(getField).mockReturnValue({
        name: 'noWidget',
        // widget is intentionally undefined - will use default 'string'
      });

      vi.mocked(getFieldKind).mockReturnValue('builtin');

      const result = validateFields('currentValues');

      expect(result).toBeDefined();
      // Field should be processed because default widget type 'string' is in editors
      expect(result.validities.en.noWidget).toBeDefined();
      expect(result.validities.en.noWidget.valid).toBe(true);
    });
  });

  describe('validateAnyField with an image property', () => {
    it('should skip a property of an image that hasn’t been selected', () => {
      vi.mocked(getField).mockReturnValue({
        name: 'alt',
        widget: 'string',
        required: true,
        _imageProperty: 'alt',
        _imageSrcName: 'src',
      });
      vi.mocked(getFieldKind).mockReturnValue('builtin');
      vi.mocked(isFieldMultiple).mockReturnValue(false);
      vi.mocked(isFieldRequired).mockReturnValue(true);

      const args = {
        draft: { collection: {}, files: {}, collectionName: 'posts', isIndexFile: false },
        validities: { _default: {} },
        locale: '_default',
        keyPath: 'cover.alt',
        value: '',
      };

      expect(validateAnyField({ ...args, valueMap: { 'cover.src': '' } })).toBeUndefined();
      expect(validateAnyField({ ...args, valueMap: { 'cover.src': '/a.jpg' } })).toMatchObject({
        valid: false,
        valueMissing: true,
      });
    });
  });

  describe('validateFields with KeyValue pairs', () => {
    /** @type {any} */
    const metadataField = { name: 'metadata', widget: 'keyvalue', max: 1 };

    /**
     * Mock the field lookups: a pair has no configuration of its own, but belongs to the field.
     * @param {any} [keyValueField] KeyValue field configuration the pairs belong to.
     */
    const mockFields = (keyValueField = metadataField) => {
      vi.mocked(getField).mockImplementation(({ keyPath }) =>
        keyPath === 'metadata' ? metadataField : undefined,
      );
      vi.mocked(getKeyValueField).mockImplementation(({ keyPath }) =>
        keyPath.startsWith('metadata.') ? keyValueField : undefined,
      );
    };

    it('should validate the field through its pairs, recording the result for the field', async () => {
      const { getFieldValidationMessages } =
        await import('$lib/services/contents/draft/validate/messages');

      vi.mocked(getFieldValidationMessages).mockReturnValue(['Too many pairs']);
      mockEntryDraft.currentValues = { en: { 'metadata.a': '1', 'metadata.b': '2', other: 'x' } };
      mockFields();
      vi.mocked(getPairsFromContent).mockReturnValue([
        ['a', '1'],
        ['b', '2'],
      ]);

      const result = validateFields('currentValues');

      expect(result.valid).toBe(false);
      expect(result.validities.en.metadata.rangeOverflow).toBe(true);
      expect(result.validities.en).not.toHaveProperty('metadata.a');
      expect(result.validities.en).not.toHaveProperty('metadata.b');
      expect(result.validationMessages.en.metadata).toEqual(['Too many pairs']);
    });

    it('should validate a field whose keys follow the default locale in another locale', () => {
      // The values of a `duplicate_keys` field can be edited in any locale
      mockEntryDraft.currentValues = {
        en: { 'metadata.a': '1', 'metadata.b': '2' },
        fr: { 'metadata.a': 'un', 'metadata.b': 'deux' },
      };
      mockEntryDraft.currentLocales = { en: true, fr: true };
      mockFields({ ...metadataField, i18n: 'duplicate_keys' });
      vi.mocked(getPairsFromContent).mockReturnValue([
        ['a', 'un'],
        ['b', 'deux'],
      ]);

      const result = validateFields('currentValues');

      expect(result.validities.fr.metadata.rangeOverflow).toBe(true);
    });

    it('should skip a pair of a field that can’t be edited in the locale', () => {
      mockEntryDraft.currentValues = { en: { 'metadata.a': '1' }, fr: { 'metadata.a': '1' } };
      mockEntryDraft.currentLocales = { en: true, fr: true };
      mockFields({ ...metadataField, i18n: false });
      vi.mocked(getPairsFromContent).mockReturnValue([['a', '1']]);

      const result = validateFields('currentValues');

      expect(result.validities.fr).toEqual({});
    });
  });

  describe('validateFields with Code fields', () => {
    /** @type {any} */
    const snippetField = { name: 'snippet', widget: 'code', required: true };

    beforeEach(() => {
      vi.mocked(isFieldRequired).mockReturnValue(true);
    });

    it('should validate a field holding an object through its code and language', async () => {
      const { getFieldValidationMessages } =
        await import('$lib/services/contents/draft/validate/messages');

      // An existing entry has no `{}` placeholder at the field’s own key path
      mockEntryDraft.currentValues = { en: { 'snippet.code': '', 'snippet.lang': 'js' } };
      vi.mocked(getField).mockImplementation(({ keyPath }) =>
        keyPath === 'snippet' ? snippetField : undefined,
      );

      const result = validateFields('currentValues');

      expect(result.valid).toBe(false);
      expect(Object.keys(result.validities.en)).toEqual(['snippet']);
      expect(result.validities.en.snippet.valueMissing).toBe(true);
      expect(Object.keys(result.validationMessages.en)).toEqual(['snippet']);
      // Validated only once
      expect(getFieldValidationMessages).toHaveBeenCalledOnce();

      mockEntryDraft.currentValues = { en: { 'snippet.code': 'x', 'snippet.lang': 'js' } };
      expect(validateFields('currentValues').validities.en.snippet.valueMissing).toBe(false);
    });

    it('should skip a field that can’t be edited in the locale', () => {
      mockEntryDraft.currentValues = {
        en: { 'snippet.code': 'x', 'snippet.lang': 'js' },
        fr: { 'snippet.code': 'x', 'snippet.lang': 'js' },
      };
      mockEntryDraft.currentLocales = { en: true, fr: true };
      vi.mocked(getField).mockImplementation(({ keyPath }) =>
        keyPath === 'snippet' ? { ...snippetField, i18n: false } : undefined,
      );

      const result = validateFields('currentValues');

      expect(result.validities.fr).toEqual({});
      expect(result.validationMessages.fr).toEqual({});
    });

    it('should validate a field with a placeholder only once', () => {
      // A new draft has a `{}` placeholder, which may come after the code and language
      mockEntryDraft.currentValues = {
        en: { 'snippet.code': '', 'snippet.lang': 'js', snippet: {} },
      };
      vi.mocked(getField).mockImplementation(({ keyPath }) =>
        keyPath === 'snippet' ? snippetField : undefined,
      );

      const result = validateFields('currentValues');

      expect(Object.keys(result.validities.en)).toEqual(['snippet']);
      expect(result.validities.en.snippet.valueMissing).toBe(true);
    });

    it('should validate a field named `code` nested in an Object field at its own key path', () => {
      // The Object field is validated first, which mustn’t be taken for the Code field
      mockEntryDraft.currentValues = { en: { obj: {}, 'obj.code': '' } };
      vi.mocked(getField).mockImplementation(
        ({ keyPath }) =>
          ({
            obj: { name: 'obj', widget: 'object', fields: [] },
            'obj.code': { name: 'code', widget: 'code', output_code_only: true },
          })[keyPath],
      );

      const result = validateFields('currentValues');

      expect(Object.keys(result.validities.en)).toEqual(['obj', 'obj.code']);
      expect(result.validities.en['obj.code'].valueMissing).toBe(true);
    });
  });

  describe('validateFields with `enforceRequired: false`', () => {
    it('should leave an empty required field unmarked', () => {
      mockEntryDraft.currentValues = { en: { title: '' } };

      vi.mocked(getField).mockReturnValue({ name: 'title', widget: 'string', required: true });
      vi.mocked(isFieldRequired).mockReturnValue(true);

      const result = validateFields('currentValues', { enforceRequired: false });

      expect(result.valid).toBe(true);
      expect(result.validities.en.title.valueMissing).toBe(false);
      expect(result.validities.en.title.valid).toBe(true);
    });

    it('should not report a pattern, length or type error on an empty required field', async () => {
      const { validateStringField } = await import('$lib/services/contents/fields/string/validate');
      const { getRegex } = await import('$lib/services/utils/regex');

      // An empty value fails a `pattern` and falls short of a `minlength`, neither of which should
      // stop a draft from being saved
      vi.mocked(getRegex).mockReturnValue(/^\d+$/);
      vi.mocked(validateStringField).mockReturnValue({
        validity: { tooShort: true, tooLong: false, typeMismatch: false },
      });

      mockEntryDraft.currentValues = { en: { code: '' } };

      vi.mocked(getField).mockReturnValue({
        name: 'code',
        widget: 'string',
        required: true,
        minlength: 3,
        pattern: ['^\\d+$', 'Digits only'],
      });

      vi.mocked(isFieldRequired).mockReturnValue(true);

      const result = validateFields('currentValues', { enforceRequired: false });

      expect(result.valid).toBe(true);
      expect(result.validities.en.code.valid).toBe(true);
      expect(result.validities.en.code.patternMismatch).toBe(false);
      expect(result.validities.en.code.tooShort).toBe(false);
    });

    it('should not report a pattern error on an empty optional field', async () => {
      // An optional field left empty has no value for a pattern to describe, so it stays valid
      // whether or not required fields are being enforced
      const { getRegex } = await import('$lib/services/utils/regex');

      vi.mocked(getRegex).mockReturnValue(/^\d+$/);

      mockEntryDraft.currentValues = { en: { code: '' } };

      vi.mocked(getField).mockReturnValue({
        name: 'code',
        widget: 'string',
        pattern: ['^\\d+$', 'Digits only'],
      });

      vi.mocked(isFieldRequired).mockReturnValue(false);

      expect(validateFields('currentValues').valid).toBe(true);
      expect(validateFields('currentValues', { enforceRequired: false }).valid).toBe(true);
    });

    it('should not report an empty required list as being under its `min`', async () => {
      const { getListFieldInfo } = await import('$lib/services/contents/fields/list/helpers');

      vi.mocked(getListFieldInfo).mockReturnValue({ hasSubFields: false });

      mockEntryDraft.currentValues = { en: { tags: [] } };

      vi.mocked(getField).mockReturnValue({
        name: 'tags',
        widget: 'list',
        required: true,
        min: 1,
      });

      vi.mocked(isFieldRequired).mockReturnValue(true);

      const result = validateFields('currentValues', { enforceRequired: false });

      expect(result.valid).toBe(true);
      expect(result.validities.en.tags.rangeUnderflow).toBe(false);
    });

    it('should still reject a field with any other error', async () => {
      const { validateStringField } = await import('$lib/services/contents/fields/string/validate');

      vi.mocked(validateStringField).mockReturnValue({
        validity: { tooShort: true, tooLong: false, typeMismatch: false },
      });

      mockEntryDraft.currentValues = { en: { title: 'ab' } };

      vi.mocked(getField).mockReturnValue({
        name: 'title',
        widget: 'string',
        required: true,
        minlength: 5,
      });

      vi.mocked(isFieldRequired).mockReturnValue(true);

      const result = validateFields('currentValues', { enforceRequired: false });

      expect(result.valid).toBe(false);
    });

    it('should keep a valid entry valid', () => {
      mockEntryDraft.currentValues = { en: { title: 'Test Post' } };

      vi.mocked(getField).mockReturnValue({ name: 'title', widget: 'string' });

      const result = validateFields('currentValues', { enforceRequired: false });

      expect(result.valid).toBe(true);
    });
  });

  describe('Internal helpers (exported for testing)', () => {
    describe('validateField', () => {
      it('should validate field and update validities', () => {
        const validities = { en: {} };

        const args = {
          draft: mockEntryDraft,
          validities,
          locale: 'en',
          keyPath: 'title',
          valueMap: { title: 'Test' },
          value: 'Test',
        };

        vi.mocked(getField).mockReturnValue({ name: 'title', widget: 'string' });

        const valid = validateField(args);

        expect(valid).toBe(true);
        expect(validities.en.title).toBeDefined();
        expect(validities.en.title.valid).toBe(true);
      });

      it('should return false when field is invalid', () => {
        const validities = { en: {} };

        const args = {
          draft: mockEntryDraft,
          validities,
          locale: 'en',
          keyPath: 'title',
          valueMap: { title: '' },
          value: '',
        };

        vi.mocked(getField).mockReturnValue({ name: 'title', widget: 'string', required: true });
        vi.mocked(isFieldRequired).mockReturnValue(true);

        const valid = validateField(args);

        expect(valid).toBe(false);
        expect(validities.en.title.valueMissing).toBe(true);
      });
    });

    describe('revalidateField', () => {
      beforeEach(() => {
        mockEntryDraft.validities = { en: {} };
        mockEntryDraft.validationMessages = { en: {} };
      });

      it('should do nothing before the entry has been validated', () => {
        vi.mocked(getField).mockReturnValue({ name: 'title', widget: 'string', required: true });
        vi.mocked(isFieldRequired).mockReturnValue(true);

        revalidateField({
          draft: mockEntryDraft,
          locale: 'en',
          keyPath: 'title',
          value: '',
          valueMap: { title: '' },
        });

        expect(mockEntryDraft.validities.en.title).toBeUndefined();
        expect(mockEntryDraft.validationMessages.en.title).toBeUndefined();
      });

      it('should update the validity and message once the field has been validated', async () => {
        const { getFieldValidationMessages } =
          await import('$lib/services/contents/draft/validate/messages');

        vi.mocked(getFieldValidationMessages).mockReturnValue(['This field is required']);
        vi.mocked(getField).mockReturnValue({ name: 'title', widget: 'string', required: true });
        vi.mocked(isFieldRequired).mockReturnValue(true);

        mockEntryDraft.validities.en.title = { valueMissing: false, valid: true };
        mockEntryDraft.validationMessages.en.title = [];

        revalidateField({
          draft: mockEntryDraft,
          locale: 'en',
          keyPath: 'title',
          value: '',
          valueMap: { title: '' },
        });

        expect(mockEntryDraft.validities.en.title.valueMissing).toBe(true);
        expect(mockEntryDraft.validities.en.title.valid).toBe(false);
        expect(mockEntryDraft.validationMessages.en.title).toEqual(['This field is required']);
      });

      it('should update the state of the KeyValue field a pair belongs to', async () => {
        const { getFieldValidationMessages } =
          await import('$lib/services/contents/draft/validate/messages');

        /** @type {any} */
        const fieldConfig = { name: 'metadata', widget: 'keyvalue', required: true };

        vi.mocked(getFieldValidationMessages).mockReturnValue([]);
        // A pair has no configuration of its own, but belongs to the field
        vi.mocked(getField).mockImplementation(({ keyPath }) =>
          keyPath === 'metadata' ? fieldConfig : undefined,
        );
        vi.mocked(getKeyValueField).mockReturnValue(fieldConfig);
        vi.mocked(isFieldRequired).mockReturnValue(true);
        vi.mocked(getPairsFromContent).mockReturnValue([['size', 'L']]);

        mockEntryDraft.validities.en.metadata = { valueMissing: true, valid: false };
        mockEntryDraft.validationMessages.en.metadata = ['This field is required'];

        // The key of the blank pair has just been filled in
        revalidateField({
          draft: mockEntryDraft,
          locale: 'en',
          keyPath: 'metadata.size',
          value: 'L',
          valueMap: { 'metadata.size': 'L' },
        });

        expect(mockEntryDraft.validities.en.metadata.valid).toBe(true);
        expect(mockEntryDraft.validationMessages.en.metadata).toEqual([]);
        expect(mockEntryDraft.validities.en).not.toHaveProperty('metadata.size');
      });

      it('should perform all the field validations, not just the required check', async () => {
        const { getRegex } = await import('$lib/services/utils/regex');

        const { validateStringField } =
          await import('$lib/services/contents/fields/string/validate');

        vi.mocked(getRegex).mockReturnValue(/^\d+$/);
        vi.mocked(validateStringField).mockReturnValue({
          validity: { tooShort: true, tooLong: false },
        });

        vi.mocked(getField).mockReturnValue({
          name: 'code',
          widget: 'string',
          pattern: ['^\\d+$', 'Numbers only'],
          minlength: 5,
        });

        mockEntryDraft.validities.en.code = { valid: true };

        revalidateField({
          draft: mockEntryDraft,
          locale: 'en',
          keyPath: 'code',
          value: 'abc',
          valueMap: { code: 'abc' },
        });

        expect(mockEntryDraft.validities.en.code).toMatchObject({
          patternMismatch: true,
          tooShort: true,
        });
      });

      it('should revalidate a List field, which the full pass would skip', async () => {
        const { getListFieldInfo } = await import('$lib/services/contents/fields/list/helpers');

        getListFieldInfo.mockReturnValue({ hasSubFields: false });
        vi.mocked(getField).mockReturnValue({ name: 'tags', widget: 'list', min: 2 });
        vi.mocked(isFieldRequired).mockReturnValue(true);

        // The existing state would make `validateListField` bail out if it were passed as is
        mockEntryDraft.validities.en.tags = { valid: true };

        revalidateField({
          draft: mockEntryDraft,
          locale: 'en',
          keyPath: 'tags',
          value: [],
          valueMap: { 'tags.0': 'tag1' },
        });

        expect(mockEntryDraft.validities.en.tags.rangeUnderflow).toBe(true);
      });

      it('should revalidate the parent List field only when a key path is added', async () => {
        const { getListFieldInfo } = await import('$lib/services/contents/fields/list/helpers');

        getListFieldInfo.mockReturnValue({ hasSubFields: true });
        vi.mocked(getField).mockImplementation(({ keyPath }) =>
          keyPath === 'authors'
            ? { name: 'authors', widget: 'list', max: 1, fields: [{ name: 'name' }] }
            : { name: 'name', widget: 'string' },
        );

        const listValidity = { valid: true };
        const valueMap = { 'authors.0.name': 'A', 'authors.1.name': 'B' };

        mockEntryDraft.validities.en.authors = listValidity;

        // A value changed in an existing item leaves the item count as it was
        revalidateField({
          draft: mockEntryDraft,
          locale: 'en',
          keyPath: 'authors.1.name',
          value: 'B',
          valueMap,
          keyAdded: false,
        });

        expect(mockEntryDraft.validities.en.authors).toBe(listValidity);

        // A new item is counted
        revalidateField({
          draft: mockEntryDraft,
          locale: 'en',
          keyPath: 'authors.1.name',
          value: 'B',
          valueMap,
        });

        expect(mockEntryDraft.validities.en.authors.rangeOverflow).toBe(true);
      });

      it('should keep the existing validity if the field is not validated', () => {
        const validity = { valid: true };

        vi.mocked(getField).mockReturnValue(undefined);
        mockEntryDraft.validities.en.title = validity;

        revalidateField({
          draft: mockEntryDraft,
          locale: 'en',
          keyPath: 'title',
          value: 'Title',
          valueMap: { title: 'Title' },
        });

        expect(mockEntryDraft.validities.en.title).toBe(validity);
      });
      it('should update the other keys of a keyed list when a key changes', () => {
        const listField = {
          name: 'references',
          widget: 'list',
          map_key_field: 'key',
          fields: [{ name: 'key', widget: 'string' }],
        };

        vi.mocked(getField).mockImplementation(({ keyPath }) => {
          if (keyPath === 'references') return listField;
          if (keyPath.endsWith('.key')) return listField.fields[0];

          return undefined;
        });

        mockEntryDraft.validities.en['references.0.key'] = { mapKeyDuplicate: false, valid: true };
        mockEntryDraft.validities.en['references.1.key'] = { mapKeyDuplicate: true, valid: false };
        mockEntryDraft.validationMessages.en['references.0.key'] = [];
        mockEntryDraft.validationMessages.en['references.1.key'] = [];

        // The first key, which was the same as the second one, has just been changed
        revalidateField({
          draft: mockEntryDraft,
          locale: 'en',
          keyPath: 'references.0.key',
          value: 'ron',
          valueMap: { 'references.0.key': 'ron', 'references.1.key': 'harry' },
        });

        expect(mockEntryDraft.validities.en['references.0.key'].valid).toBe(true);
        expect(mockEntryDraft.validities.en['references.1.key']).toMatchObject({
          mapKeyDuplicate: false,
          valid: true,
        });

        // The first key has now been changed to the same as the third one, which is marked as a
        // duplicate in turn, while the second one, unaffected, is left alone
        const secondValidity = { mapKeyDuplicate: false, valid: true, untouched: true };

        mockEntryDraft.validities.en['references.1.key'] = secondValidity;
        mockEntryDraft.validities.en['references.2.key'] = { mapKeyDuplicate: false, valid: true };
        mockEntryDraft.validationMessages.en['references.2.key'] = [];

        revalidateField({
          draft: mockEntryDraft,
          locale: 'en',
          keyPath: 'references.0.key',
          value: 'hermione',
          valueMap: {
            'references.0.key': 'hermione',
            'references.1.key': 'harry',
            'references.2.key': 'hermione',
          },
        });

        expect(mockEntryDraft.validities.en['references.0.key'].mapKeyDuplicate).toBe(true);
        expect(mockEntryDraft.validities.en['references.1.key']).toBe(secondValidity);
        expect(mockEntryDraft.validities.en['references.2.key'].mapKeyDuplicate).toBe(true);
      });
    });

    describe('validateList', () => {
      it('should validate simple list without validating items', async () => {
        const validities = { en: {} };
        const fieldConfig = { name: 'tags', widget: 'list', field: { widget: 'string' } };

        const validateArgs = {
          draft: mockEntryDraft,
          validities,
          locale: 'en',
          keyPath: 'tags',
          valueMap: { 'tags.0': 'tag1', 'tags.1': 'tag2' },
          value: '',
        };

        const { getListFieldInfo } = vi.mocked(
          await import('$lib/services/contents/fields/list/helpers'),
        );

        getListFieldInfo.mockReturnValue({ hasSubFields: false });
        vi.mocked(getField).mockReturnValue(fieldConfig);

        const result = validateList({ fieldConfig, validateArgs });

        expect(result.validateItems).toBe(false);
        expect(result.valid).toBe(true);
      });

      it('should validate list with subfields and request item validation', async () => {
        const validities = { en: {} };

        const fieldConfig = {
          name: 'items',
          widget: 'list',
          fields: [{ name: 'title', widget: 'string' }],
        };

        const validateArgs = {
          draft: mockEntryDraft,
          validities,
          locale: 'en',
          keyPath: 'items',
          valueMap: { 'items.0.title': 'Item 1' },
          value: '',
        };

        const { getListFieldInfo } = vi.mocked(
          await import('$lib/services/contents/fields/list/helpers'),
        );

        getListFieldInfo.mockReturnValue({ hasSubFields: true });
        vi.mocked(getField).mockReturnValue(fieldConfig);

        const result = validateList({ fieldConfig, validateArgs });

        expect(result.validateItems).toBe(true);
      });

      it('should handle multiple field without validating items', () => {
        const validities = { en: {} };
        const fieldConfig = { name: 'categories', widget: 'string', multiple: true };

        const validateArgs = {
          draft: mockEntryDraft,
          validities,
          locale: 'en',
          keyPath: 'categories',
          valueMap: { 'categories.0': 'cat1', 'categories.1': 'cat2' },
          value: '',
        };

        vi.mocked(getField).mockReturnValue(fieldConfig);
        vi.mocked(isFieldMultiple).mockReturnValue(true);

        const result = validateList({ fieldConfig, validateArgs });

        expect(result.validateItems).toBe(false);
      });
    });

    describe('validateAnyField', () => {
      it('should skip validation for a field hidden by its condition, or in a hidden one', () => {
        const title = { name: 'title', widget: 'string', required: true };
        const condition = { field: 'on', eq: true };

        mockEntryDraft.fields = [
          { name: 'on' },
          { ...title, condition },
          { name: 'body', widget: 'richtext', condition },
        ];
        mockEntryDraft.currentValues = { en: { on: false } };
        vi.mocked(getField).mockReturnValue(title);
        vi.mocked(isFieldRequired).mockReturnValue(true);

        /**
         * Validate the field, left empty, under the given key path.
         * @param {string} keyPath Field key path.
         * @param {string} [componentName] Name of the rich text editor component.
         * @returns {object | undefined} Validity.
         */
        const validate = (keyPath, componentName) =>
          validateAnyField({
            draft: mockEntryDraft,
            validities: { en: {} },
            locale: 'en',
            keyPath,
            componentName,
            valueMap: { [keyPath]: '', on: false },
            value: '',
          });

        expect(validate('title')).toBeUndefined();
        // A component value goes with the field holding it
        expect(validate('body:c1:title', 'image')).toBeUndefined();
        expect(validate('other:c1:title', 'image')).toMatchObject({ valueMissing: true });
      });

      it('should skip validation for a field in a hidden field group, at any depth', () => {
        const meta = {
          name: 'meta',
          widget: 'object',
          fields: [{ name: 'title', required: true }],
          _fieldGroup: 'internal',
          _fieldGroupHidden: true,
        };

        const title = { name: 'title', widget: 'string', required: true };

        mockEntryDraft.fields = [meta, title, { name: 'body', widget: 'richtext' }];
        vi.mocked(getField).mockReturnValue(title);
        vi.mocked(isFieldRequired).mockReturnValue(true);

        /**
         * Validate the field, left empty, under the given key path.
         * @param {string} keyPath Field key path.
         * @param {string} [componentName] Name of the rich text editor component.
         * @returns {object | undefined} Validity.
         */
        const validate = (keyPath, componentName) =>
          validateAnyField({
            draft: mockEntryDraft,
            validities: { en: {} },
            locale: 'en',
            keyPath,
            componentName,
            valueMap: { [keyPath]: '' },
            value: '',
          });

        expect(validate('meta.title')).toBeUndefined();
        // A top-level field of another group is validated
        expect(validate('title')).toMatchObject({ valueMissing: true, valid: false });
        // A component field goes with the field holding the component
        expect(validate('body:c1:title', 'image')).toMatchObject({ valueMissing: true });
        expect(validate('meta.body:c1:title', 'image')).toBeUndefined();
      });

      it('should skip validation for a Number field numbered automatically on save', () => {
        vi.mocked(getField).mockReturnValue({
          name: 'number',
          widget: 'number',
          required: true,
          auto_increment: true,
        });
        vi.mocked(isFieldRequired).mockReturnValue(true);

        /**
         * Validate the field, left empty, under the given key path.
         * @param {string} keyPath Field key path.
         * @returns {object | undefined} Validity.
         */
        const validate = (keyPath) =>
          validateAnyField({
            draft: mockEntryDraft,
            validities: { en: {} },
            locale: 'en',
            keyPath,
            valueMap: { [keyPath]: null },
            value: null,
          });

        expect(validate('number')).toBeUndefined();
        // The option is ignored in a List field, so the field is validated there
        expect(validate('lines.0.number')).toMatchObject({ valueMissing: true, valid: false });
      });

      describe('unique option', () => {
        /**
         * Validate a field with the given configuration and value.
         * @param {object} fieldConfig Field configuration.
         * @param {any} value Field value.
         * @param {string} [keyPath] Field key path.
         * @returns {object | undefined} Validity.
         */
        const validate = (fieldConfig, value, keyPath = 'title') => {
          vi.mocked(getField).mockReturnValue(fieldConfig);

          return validateAnyField({
            draft: mockEntryDraft,
            validities: { en: {} },
            locale: 'en',
            keyPath,
            valueMap: { [keyPath]: value },
            value,
          });
        };

        it('should mark a value taken by another entry as a duplicate', () => {
          vi.mocked(isValueTaken).mockReturnValue(true);

          const validity = validate({ name: 'title', widget: 'string', unique: true }, 'Hello');

          expect(validity).toMatchObject({ duplicateError: true, valid: false });
          expect(isValueTaken).toHaveBeenCalledWith({
            draft: mockEntryDraft,
            locale: 'en',
            keyPath: 'title',
            value: 'Hello',
            fieldType: 'string',
          });
        });

        it('should accept a value no other entry has', () => {
          vi.mocked(isValueTaken).mockReturnValue(false);

          const validity = validate({ name: 'order', widget: 'number', unique: true }, 3, 'order');

          expect(validity).toMatchObject({ duplicateError: false, valid: true });
          expect(isValueTaken).toHaveBeenCalledOnce();
        });

        it('should not look at other entries for an empty value', () => {
          const validity = validate({ name: 'title', widget: 'text', unique: true }, '  ');

          expect(validity).toMatchObject({ duplicateError: false, valid: true });
          expect(isValueTaken).not.toHaveBeenCalled();
        });

        it('should not look at other entries without the option', () => {
          validate({ name: 'title', widget: 'string' }, 'Hello');

          expect(isValueTaken).not.toHaveBeenCalled();
        });

        it('should compare a file just uploaded by its stored blob URL, not its name', () => {
          mockEntryDraft.files = { 'blob:x': { file: new File([''], 'a.jpg') } };

          validate({ name: 'cover', widget: 'image', unique: true }, 'blob:x', 'cover');

          expect(isValueTaken).toHaveBeenCalledWith(
            expect.objectContaining({ value: 'blob:x', fieldType: 'image' }),
          );
        });

        it('should not look at other entries for a field in a List field', () => {
          validate({ name: 'name', widget: 'string', unique: true }, 'Hello', 'speakers.0.name');

          expect(isValueTaken).not.toHaveBeenCalled();
        });
      });

      describe('map_key_field option', () => {
        const listField = {
          name: 'references',
          widget: 'list',
          map_key_field: 'key',
          fields: [
            { name: 'key', widget: 'string' },
            { name: 'title', widget: 'string' },
          ],
        };

        beforeEach(() => {
          vi.mocked(getField).mockImplementation(({ keyPath }) => {
            if (keyPath === 'references') return listField;
            if (keyPath.endsWith('.key')) return listField.fields[0];
            if (keyPath.endsWith('.title')) return listField.fields[1];

            return undefined;
          });
          // The configuration makes sure the key subfield is required
          vi.mocked(isFieldRequired).mockImplementation(
            ({ fieldConfig }) => fieldConfig === listField.fields[0],
          );
        });

        /**
         * Validate the key of the first item, with the given keys of all the items.
         * @param {any[]} keys Keys.
         * @param {object} [options] Other arguments.
         * @returns {object | undefined} Validity.
         */
        const validate = (keys, options = {}) => {
          const valueMap = Object.fromEntries(
            keys.map((key, index) => [`references.${index}.key`, key]),
          );

          return validateAnyField({
            draft: mockEntryDraft,
            validities: { en: {} },
            locale: 'en',
            keyPath: 'references.0.key',
            valueMap,
            value: keys[0],
            ...options,
          });
        };

        it('should accept a unique key', () => {
          expect(validate(['harry', 'ron', '2024a'])).toMatchObject({
            valueMissing: false,
            mapKeyDuplicate: false,
            mapKeyNumeric: false,
            valid: true,
          });
        });

        it('should require a key', () => {
          expect(validate(['', 'ron'])).toMatchObject({ valueMissing: true, valid: false });
        });

        it('should require a key even in an Editorial Workflow draft', () => {
          expect(validate([''], { enforceRequired: false })).toMatchObject({
            valueMissing: true,
            valid: false,
          });
        });

        it('should mark a key used for another item as a duplicate', () => {
          expect(validate(['harry', 'ron', 'harry'])).toMatchObject({
            mapKeyDuplicate: true,
            valid: false,
          });
        });

        it('should refuse a whole number as a key', () => {
          expect(validate(['2024'])).toMatchObject({ mapKeyNumeric: true, valid: false });
          expect(validate(['01'])).toMatchObject({ mapKeyNumeric: false, valid: true });
        });

        it('should leave another subfield alone', () => {
          const validity = validateAnyField({
            draft: mockEntryDraft,
            validities: { en: {} },
            locale: 'en',
            keyPath: 'references.0.title',
            valueMap: { 'references.0.title': '' },
            value: '',
          });

          expect(validity).toMatchObject({ valueMissing: false, mapKeyDuplicate: false });
        });
      });

      it('should skip validation for non-editable fields in non-default locales', () => {
        const validities = { fr: {} };

        const args = {
          draft: {
            ...mockEntryDraft,
            collection: {
              ...mockEntryDraft.collection,
              _i18n: { i18nEnabled: true, defaultLocale: 'en' },
            },
          },
          validities,
          locale: 'fr',
          keyPath: 'title',
          valueMap: { title: 'Test' },
          value: 'Test',
        };

        vi.mocked(getField).mockReturnValue({ name: 'title', widget: 'string', i18n: 'none' });

        const result = validateAnyField(args);

        expect(result).toBeUndefined();
      });

      it('should validate required string field', () => {
        const validities = { en: {} };

        const args = {
          draft: mockEntryDraft,
          validities,
          locale: 'en',
          keyPath: 'title',
          valueMap: { title: '' },
          value: '',
        };

        vi.mocked(getField).mockReturnValue({ name: 'title', widget: 'string', required: true });
        vi.mocked(isFieldRequired).mockReturnValue(true);

        const result = validateAnyField(args);

        expect(result).toBeDefined();
        expect(result.valueMissing).toBe(true);
        expect(result.valid).toBe(false);
      });

      it('should validate email field with type mismatch', async () => {
        // Override the beforeEach mock for this specific test
        const { validateStringField } =
          await import('$lib/services/contents/fields/string/validate');

        const validateStringFieldMock = vi.mocked(validateStringField);

        validateStringFieldMock.mockReturnValueOnce({
          count: 14,
          hasMin: undefined,
          hasMax: undefined,
          invalid: false,
          validity: {
            tooShort: false,
            tooLong: false,
            typeMismatch: true,
          },
        });

        const validities = { en: {} };

        const args = {
          draft: mockEntryDraft,
          validities,
          locale: 'en',
          keyPath: 'email',
          valueMap: { email: 'invalid-email' },
          value: 'invalid-email',
        };

        vi.mocked(getField).mockReturnValue({
          name: 'email',
          widget: 'string',
          type: 'email',
        });

        const result = validateAnyField(args);

        expect(result).toBeDefined();
        expect(result.typeMismatch).toBe(true);
      });

      it('should validate number field with range constraints', () => {
        const validities = { en: {} };

        const args = {
          draft: mockEntryDraft,
          validities,
          locale: 'en',
          keyPath: 'age',
          valueMap: { age: 5 },
          value: 5,
        };

        vi.mocked(getField).mockReturnValue({
          name: 'age',
          widget: 'number',
          min: 10,
          max: 100,
        });

        const result = validateAnyField(args);

        expect(result).toBeDefined();
        expect(result.rangeUnderflow).toBe(true);
      });

      it('should validate required number field (int) with null value', () => {
        const validities = { en: {} };

        const args = {
          draft: mockEntryDraft,
          validities,
          locale: 'en',
          keyPath: 'count',
          valueMap: { count: null },
          value: null,
        };

        vi.mocked(getField).mockReturnValue({
          name: 'count',
          widget: 'number',
          value_type: 'int',
        });

        vi.mocked(isFieldRequired).mockReturnValue(true);

        const result = validateAnyField(args);

        expect(result).toBeDefined();
        // No number to be the wrong type: an empty required field is simply missing
        expect(result.typeMismatch).toBe(false);
        expect(result.valueMissing).toBe(true);
        expect(result.valid).toBe(false);
      });

      it('should accept `null` and `false` on a required select field offering them', () => {
        const options = [
          { label: 'Yes', value: true },
          { label: 'No', value: false },
          { label: 'Not relevant', value: null },
        ];

        vi.mocked(getField).mockReturnValue({ name: 'fip', widget: 'select', options });
        vi.mocked(isFieldRequired).mockReturnValue(true);

        [true, false, null].forEach((value) => {
          const result = validateAnyField({
            draft: mockEntryDraft,
            validities: { en: {} },
            locale: 'en',
            keyPath: 'fip',
            valueMap: { fip: value },
            value,
          });

          expect(result.valueMissing).toBe(false);
          expect(result.valid).toBe(true);
        });
      });

      it('should reject `null` on a required select field not offering it', () => {
        vi.mocked(getField).mockReturnValue({ name: 'fip', widget: 'select', options: [1, 2] });
        vi.mocked(isFieldRequired).mockReturnValue(true);

        const result = validateAnyField({
          draft: mockEntryDraft,
          validities: { en: {} },
          locale: 'en',
          keyPath: 'fip',
          valueMap: { fip: null },
          value: null,
        });

        expect(result.valueMissing).toBe(true);
        expect(result.valid).toBe(false);
      });

      it('should validate required number field (float) with null value', () => {
        const validities = { en: {} };

        const args = {
          draft: mockEntryDraft,
          validities,
          locale: 'en',
          keyPath: 'price',
          valueMap: { price: null },
          value: null,
        };

        vi.mocked(getField).mockReturnValue({
          name: 'price',
          widget: 'number',
          value_type: 'float',
        });

        vi.mocked(isFieldRequired).mockReturnValue(true);

        const result = validateAnyField(args);

        expect(result).toBeDefined();
        expect(result.typeMismatch).toBe(false);
        expect(result.valueMissing).toBe(true);
        expect(result.valid).toBe(false);
      });

      it('should validate number field with range overflow', () => {
        const validities = { en: {} };

        const args = {
          draft: mockEntryDraft,
          validities,
          locale: 'en',
          keyPath: 'age',
          valueMap: { age: 150 },
          value: 150,
        };

        vi.mocked(getField).mockReturnValue({
          name: 'age',
          widget: 'number',
          min: 10,
          max: 100,
        });

        const result = validateAnyField(args);

        expect(result).toBeDefined();
        expect(result.rangeOverflow).toBe(true);
      });

      it('should validate code field with output_code_only true', () => {
        const validities = { en: {} };

        const args = {
          draft: mockEntryDraft,
          validities,
          locale: 'en',
          keyPath: 'code.code',
          valueMap: { 'code.code': 'console.log("test");', 'code.lang': 'javascript' },
          value: 'console.log("test");',
        };

        vi.mocked(getField).mockReturnValue({
          name: 'code',
          widget: 'code',
          output_code_only: true,
          keys: { code: 'code', lang: 'lang' },
        });

        const result = validateAnyField(args);

        expect(result).toBeDefined();
      });

      it('should validate code field with custom output keys', () => {
        const validities = { en: {} };

        const args = {
          draft: mockEntryDraft,
          validities,
          locale: 'en',
          keyPath: 'editor.source',
          valueMap: { 'editor.source': 'code here', 'editor.language': 'python' },
          value: 'code here',
        };

        vi.mocked(getField).mockReturnValue({
          name: 'editor',
          widget: 'code',
          keys: { code: 'source', lang: 'language' },
        });

        const result = validateAnyField(args);

        expect(result).toBeDefined();
      });

      it('should validate media field with blob URL', () => {
        const validities = { en: {} };

        mockEntryDraft.files = {
          'blob:http://localhost/123': {
            file: { name: 'image.jpg' },
            folder: undefined,
          },
        };

        const args = {
          draft: mockEntryDraft,
          validities,
          locale: 'en',
          keyPath: 'image',
          valueMap: { image: 'blob:http://localhost/123' },
          value: 'blob:http://localhost/123',
        };

        vi.mocked(getField).mockReturnValue({
          name: 'image',
          widget: 'image',
        });

        const result = validateAnyField(args);

        expect(result).toBeDefined();
      });

      it('should validate code field with custom output keys', () => {
        const validities = { en: {} };

        const args = {
          draft: mockEntryDraft,
          validities,
          locale: 'en',
          keyPath: 'editor.source',
          valueMap: { 'editor.source': 'code here', 'editor.language': 'python' },
          value: 'code here',
        };

        vi.mocked(getField).mockReturnValue({
          name: 'editor',
          widget: 'code',
          keys: { code: 'source', lang: 'language' },
        });

        const result = validateAnyField(args);

        expect(result).toBeDefined();
      });

      it('should validate required string field without value', () => {
        const validities = { en: {} };

        const args = {
          draft: mockEntryDraft,
          validities,
          locale: 'en',
          keyPath: 'title',
          valueMap: { title: '' },
          value: '',
        };

        vi.mocked(getField).mockReturnValue({
          name: 'title',
          widget: 'string',
        });

        vi.mocked(isFieldRequired).mockReturnValue(true);

        const result = validateAnyField(args);

        expect(result).toBeDefined();
        expect(result.valueMissing).toBe(true);
      });

      it('should skip validation when field is within rich text and not default locale', () => {
        mockEntryDraft.currentLocales = { en: true, ja: true };
        mockEntryDraft.collection._i18n.defaultLocale = 'en';

        const validities = { en: {}, ja: {} };

        const args = {
          draft: mockEntryDraft,
          validities,
          locale: 'ja',
          keyPath: '_richtext_component.field',
          componentName: '_richtext_component',
          valueMap: { '_richtext_component.field': 'value' },
          value: 'value',
        };

        vi.mocked(getField).mockReturnValue({
          name: 'field',
          widget: 'string',
          i18n: false,
        });

        const result = validateAnyField(args);

        // Component fields skip the i18n check, so result should be defined
        expect(result).toBeDefined();
      });

      it('should skip validation when field config is not found', () => {
        const validities = { en: {} };

        const args = {
          draft: mockEntryDraft,
          validities,
          locale: 'en',
          keyPath: 'unknown',
          valueMap: { unknown: 'value' },
          value: 'value',
        };

        vi.mocked(getField).mockReturnValue(undefined);

        const result = validateAnyField(args);

        expect(result).toBeUndefined();
      });

      it('should handle non-editable i18n fields without default locale', () => {
        mockEntryDraft.currentLocales = { en: true, ja: true };

        const validities = { en: {}, ja: {} };

        const args = {
          draft: mockEntryDraft,
          validities,
          locale: 'ja',
          keyPath: 'title',
          valueMap: { title: '' },
          value: '',
        };

        vi.mocked(getField).mockReturnValue({
          name: 'title',
          widget: 'string',
          i18n: false,
        });

        vi.mocked(isFieldRequired).mockReturnValue(false);

        const result = validateAnyField(args);

        expect(result).toBeUndefined();
      });

      it('should validate field inside rich text component', () => {
        const validities = { en: {} };

        const args = {
          draft: mockEntryDraft,
          validities,
          locale: 'en',
          keyPath: '_component_name.title',
          componentName: '_component_name',
          valueMap: { '_component_name.title': 'Component Title' },
          value: 'Component Title',
        };

        vi.mocked(getField).mockReturnValue({
          name: 'title',
          widget: 'string',
          i18n: false,
        });

        vi.mocked(isFieldRequired).mockReturnValue(false);

        const result = validateAnyField(args);

        expect(result).toBeDefined();
      });

      it('should validate keyvalue field with required validation', () => {
        const validities = { en: {} };
        const pairs = [['key1', 'value1']];

        mockEntryDraft.currentValues = { en: { metadata: { key1: 'value1' } } };

        const args = {
          draft: mockEntryDraft,
          validities,
          locale: 'en',
          keyPath: 'metadata.key1',
          valueMap: { 'metadata.key1': 'value1' },
          value: 'value1',
        };

        vi.mocked(getField).mockReturnValue({
          name: 'metadata',
          widget: 'keyvalue',
          required: true,
        });

        vi.mocked(isFieldRequired).mockReturnValue(true);

        vi.mocked(getPairsFromContent).mockReturnValue(pairs);

        const result = validateAnyField(args);

        expect(result).toBeDefined();
        expect(result?.valueMissing).toBe(false);
      });

      it('should validate empty keyvalue field as required', () => {
        const validities = { en: {} };

        mockEntryDraft.currentValues = { en: { metadata: {} } };

        const args = {
          draft: mockEntryDraft,
          validities,
          locale: 'en',
          keyPath: 'metadata.key1',
          valueMap: { 'metadata.key1': '' },
          value: '',
        };

        vi.mocked(getField).mockReturnValue({
          name: 'metadata',
          widget: 'keyvalue',
          required: true,
        });

        vi.mocked(isFieldRequired).mockReturnValue(true);

        vi.mocked(getPairsFromContent).mockReturnValue([]);

        const result = validateAnyField(args);

        expect(result).toBeDefined();
        expect(result?.valueMissing).toBe(true);
      });

      it('should set rangeUnderflow when keyvalue pairs are below min (line 219)', () => {
        // Covers: `else if (typeof min === 'number' && pairs.length < min)`
        const validities = { en: {} };

        mockEntryDraft.currentValues = { en: { metadata: { key1: 'value1' } } };

        const args = {
          draft: mockEntryDraft,
          validities,
          locale: 'en',
          keyPath: 'metadata.key1',
          valueMap: { 'metadata.key1': 'value1' },
          value: 'value1',
        };

        vi.mocked(getField).mockReturnValue({
          name: 'metadata',
          widget: 'keyvalue',
          required: false,
          min: 3, // need at least 3 pairs
        });

        vi.mocked(isFieldRequired).mockReturnValue(false);

        // Only 1 pair, but min is 3
        vi.mocked(getPairsFromContent).mockReturnValue([['key1', 'value1']]);

        const result = validateAnyField(args);

        expect(result?.rangeUnderflow).toBe(true);
      });

      it('should set rangeOverflow when keyvalue pairs exceed max (line 221)', () => {
        // Covers: `else if (typeof max === 'number' && pairs.length > max)`
        const validities = { en: {} };

        mockEntryDraft.currentValues = {
          en: { metadata: { k1: 'v1', k2: 'v2', k3: 'v3' } },
        };

        const args = {
          draft: mockEntryDraft,
          validities,
          locale: 'en',
          keyPath: 'metadata.k1',
          valueMap: { 'metadata.k1': 'v1' },
          value: 'v1',
        };

        vi.mocked(getField).mockReturnValue({
          name: 'metadata',
          widget: 'keyvalue',
          required: false,
          max: 2, // max 2 pairs allowed
        });

        vi.mocked(isFieldRequired).mockReturnValue(false);

        // 3 pairs but max is 2
        vi.mocked(getPairsFromContent).mockReturnValue([
          ['k1', 'v1'],
          ['k2', 'v2'],
          ['k3', 'v3'],
        ]);

        const result = validateAnyField(args);

        expect(result?.rangeOverflow).toBe(true);
      });

      it('should resolve a KeyValue pair that getField can’t through its KeyValue field', () => {
        const validities = { en: {} };
        /** @type {any} */
        const fieldConfig = { name: 'metadata', widget: 'keyvalue', required: false, max: 2 };

        // A pair is stored under an arbitrary key, which only the KeyValue field lookup resolves
        vi.mocked(getField).mockImplementation(({ keyPath }) =>
          keyPath === 'metadata' ? fieldConfig : undefined,
        );
        vi.mocked(getKeyValueField).mockReturnValue(fieldConfig);
        vi.mocked(isFieldRequired).mockReturnValue(false);
        vi.mocked(getPairsFromContent).mockReturnValue([
          ['k1', 'v1'],
          ['k2', 'v2'],
          ['k3', 'v3'],
        ]);

        const result = validateAnyField({
          draft: mockEntryDraft,
          validities,
          locale: 'en',
          keyPath: 'metadata.k1',
          valueMap: { 'metadata.k1': 'v1', 'metadata.k2': 'v2', 'metadata.k3': 'v3' },
          value: 'v1',
        });

        expect(result?.rangeOverflow).toBe(true);
      });

      it('should validate code field with output_code_only=true', () => {
        const validities = { en: {} };

        const args = {
          draft: mockEntryDraft,
          validities,
          locale: 'en',
          keyPath: 'snippet.code',
          valueMap: { 'snippet.code': 'const x = 1;', 'snippet.lang': 'javascript' },
          value: 'const x = 1;',
        };

        vi.mocked(getField).mockReturnValue({
          name: 'snippet',
          widget: 'code',
          output_code_only: true,
          keys: { code: 'code', lang: 'lang' },
        });

        vi.mocked(isFieldRequired).mockReturnValue(false);

        const result = validateAnyField(args);

        expect(result).toBeDefined();
      });

      it('should validate code field with custom output keys', () => {
        const validities = { en: {} };

        const args = {
          draft: mockEntryDraft,
          validities,
          locale: 'en',
          keyPath: 'snippet.source',
          valueMap: { 'snippet.source': 'console.log("test");', 'snippet.language': 'javascript' },
          value: 'console.log("test");',
        };

        vi.mocked(getField).mockReturnValue({
          name: 'snippet',
          widget: 'code',
          output_code_only: false,
          keys: { code: 'source', lang: 'language' },
        });

        vi.mocked(isFieldRequired).mockReturnValue(false);

        const result = validateAnyField(args);

        expect(result).toBeDefined();
      });

      it('should extract keypath correctly from keyvalue nested fields', () => {
        const validities = { en: {} };

        const args = {
          draft: mockEntryDraft,
          validities,
          locale: 'en',
          keyPath: 'settings.value1',
          valueMap: { 'settings.value1': 'test' },
          value: 'test',
        };

        vi.mocked(getField).mockReturnValue({
          name: 'settings',
          widget: 'keyvalue',
        });

        vi.mocked(isFieldRequired).mockReturnValue(false);

        vi.mocked(getPairsFromContent).mockReturnValue([]);

        // This should skip early return when keyvalue path is already validated
        const result = validateAnyField(args);

        expect(result).toBeDefined();
      });

      it('should handle media field with blob URL for file name extraction', () => {
        const validities = { en: {} };

        mockEntryDraft.files = {
          'blob:http://localhost/image123': {
            file: new File(['image content'], 'test-image.jpg'),
            folder: undefined,
          },
        };

        const args = {
          draft: mockEntryDraft,
          validities,
          locale: 'en',
          keyPath: 'image',
          valueMap: { image: 'blob:http://localhost/image123' },
          value: 'blob:http://localhost/image123',
        };

        vi.mocked(getField).mockReturnValue({
          name: 'image',
          widget: 'image',
        });

        vi.mocked(isFieldRequired).mockReturnValue(false);

        const result = validateAnyField(args);

        expect(result).toBeDefined();
      });

      it('should return undefined for list field when keyPath is already in validities (line 138)', () => {
        // Pre-populate validities with the keyPath so the early-return fires
        const validities = { en: { tags: { rangeOverflow: false } } };

        const args = {
          draft: mockEntryDraft,
          validities,
          locale: 'en',
          keyPath: 'tags',
          valueMap: { 'tags.0': 'a', 'tags.1': 'b' },
          value: '',
        };

        vi.mocked(getField).mockReturnValue({
          name: 'tags',
          widget: 'list',
        });

        vi.mocked(isFieldRequired).mockReturnValue(false);

        const result = validateAnyField(args);

        expect(result).toBeUndefined();
      });

      it('should set valueMissing for required list field with no items (line 154)', () => {
        const validities = { en: {} };

        const args = {
          draft: mockEntryDraft,
          validities,
          locale: 'en',
          keyPath: 'tags',
          valueMap: {},
          value: [],
        };

        vi.mocked(getField).mockReturnValue({
          name: 'tags',
          widget: 'list',
        });

        vi.mocked(isFieldRequired).mockReturnValue(true);

        const result = validateAnyField(args);

        expect(result).toBeDefined();
        expect(result?.valueMissing).toBe(true);
      });

      it('should return undefined for keyvalue field when keyPath already in validities (line 180)', () => {
        // Pre-populate with _keyPath so the early return at the keyvalue branch fires
        const validities = { en: { settings: {} } };

        const args = {
          draft: mockEntryDraft,
          validities,
          locale: 'en',
          keyPath: 'settings.key1',
          valueMap: { 'settings.key1': 'val' },
          value: 'val',
        };

        vi.mocked(getField).mockReturnValue({
          name: 'settings',
          widget: 'keyvalue',
        });

        vi.mocked(isFieldRequired).mockReturnValue(false);

        const result = validateAnyField(args);

        expect(result).toBeUndefined();
      });

      it('should return undefined for code field when keyPath already in validities', () => {
        // Pre-populate with the keyPath so the early return in the code branch fires
        const validities = { en: { snippet: {} } };

        const args = {
          draft: mockEntryDraft,
          validities,
          locale: 'en',
          keyPath: 'snippet',
          valueMap: { snippet: 'const x = 1;' },
          value: 'const x = 1;',
        };

        vi.mocked(getField).mockReturnValue({
          name: 'snippet',
          widget: 'code',
          output_code_only: true,
          keys: { code: 'code', lang: 'lang' },
        });

        vi.mocked(isFieldRequired).mockReturnValue(false);

        const result = validateAnyField(args);

        expect(result).toBeUndefined();
      });

      it('should use array length when value is a non-empty array for list field (line 177 branch 0)', () => {
        // When value is a non-empty array, Array.isArray(value) && !!value.length = true
        // → uses value.length for size instead of Set-based size calculation
        const validities = { en: {} };

        const args = {
          draft: mockEntryDraft,
          validities,
          locale: 'en',
          keyPath: 'tags',
          valueMap: { tags: ['tag1', 'tag2'] },
          value: ['tag1', 'tag2'], // direct array value
        };

        vi.mocked(getField).mockReturnValue({
          name: 'tags',
          widget: 'list',
          max: 1,
        });

        vi.mocked(isFieldRequired).mockReturnValue(false);

        const result = validateAnyField(args);

        // size = value.length = 2, max = 1 → rangeOverflow
        expect(result).toBeDefined();
        expect(result?.rangeOverflow).toBe(true);
      });

      it('should skip object field validity when value is truthy (line 191 else branch)', () => {
        // When required=true but value is truthy, the `if (required && !value)` condition
        // is false → implicit else branch → valueMissing not set (valid)
        const validities = { en: {} };

        const args = {
          draft: mockEntryDraft,
          validities,
          locale: 'en',
          keyPath: 'metadata',
          valueMap: { metadata: { key: 'val' } },
          value: { key: 'val' }, // truthy value for object field
        };

        vi.mocked(getField).mockReturnValue({
          name: 'metadata',
          widget: 'object',
        });

        vi.mocked(isFieldRequired).mockReturnValue(true);

        const result = validateAnyField(args);

        // required=true but value is truthy → valueMissing NOT set
        expect(result?.valueMissing).toBeFalsy();
      });

      it('should skip keypath extraction for code field when keyPath has no output key suffix (lines 231/233)', () => {
        // When keyPath does not end with the code/lang suffix, the regex match fails.
        // _keyPath = '' → if (_keyPath) false branch → returns undefined early.
        const validities = { en: {} };

        const args = {
          draft: mockEntryDraft,
          validities,
          locale: 'en',
          keyPath: 'snippet', // No .code or .lang suffix
          valueMap: { 'snippet.code': 'const x = 1;', 'snippet.lang': 'js' },
          value: 'const x = 1;',
        };

        vi.mocked(getField).mockReturnValue({
          name: 'snippet',
          widget: 'code',
          output_code_only: false,
        });

        vi.mocked(isFieldRequired).mockReturnValue(false);

        const result = validateAnyField(args);

        // _keyPath = '' → if (_keyPath) = false → keyPath stays 'snippet'
        // The function continues and validates the code value normally
        expect(result?.valueMissing).toBeFalsy();
      });

      it('should not set valueMissing when required field has a non-empty value (line 261)', () => {
        // The `if (required && (value === undefined || null || ''))` condition is false
        // when value is a non-empty string → valueMissing is NOT set.
        const validities = { en: {} };

        const args = {
          draft: mockEntryDraft,
          validities,
          locale: 'en',
          keyPath: 'title',
          valueMap: { title: 'My Title' },
          value: 'My Title', // non-empty string, required=true → no valueMissing
        };

        vi.mocked(getField).mockReturnValue({
          name: 'title',
          widget: 'string',
        });

        vi.mocked(isFieldRequired).mockReturnValue(true);

        const result = validateAnyField(args);

        // required=true but value is non-empty → valueMissing NOT set
        expect(result?.valueMissing).toBeFalsy();
      });
    });
  });
});
