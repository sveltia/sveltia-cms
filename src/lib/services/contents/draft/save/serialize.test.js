import { beforeAll, describe, expect, test, vi } from 'vitest';

import { cmsConfig } from '$lib/services/config';
import { copyProperty, serializeContent } from '$lib/services/contents/draft/save/serialize';
import { formatEntryFile } from '$lib/services/contents/file/format';
import { tomlLibrary } from '$lib/services/contents/file/toml';

vi.mock('$lib/services/assets');
vi.mock('$lib/services/config', () => ({
  cmsConfig: { current: {} },
}));
vi.mock('$lib/services/contents/draft/save/key-path', () => ({
  createKeyPathList: vi.fn((fields) => fields.map((/** @type {any} */ f) => f.name)),
}));

const { isFieldRequired, getField } = vi.hoisted(() => ({
  isFieldRequired: vi.fn(),
  getField: vi.fn((args) => {
    const { keyPath } = args;

    return { name: keyPath, widget: 'string' };
  }),
}));

const { getFieldKind } = vi.hoisted(() => ({
  // Field types named `custom-*` stand for the ones registered with `CMS.registerFieldType()`
  getFieldKind: vi.fn((field) => (field.widget?.startsWith('custom-') ? 'custom' : 'builtin')),
}));

const { hasRootField } = vi.hoisted(() => ({
  hasRootField: vi.fn(
    (fields, fieldType) =>
      fields.length === 1 &&
      fields[0].widget === fieldType &&
      'root' in fields[0] &&
      fields[0].root === true,
  ),
}));

const { parseDateTimeConfig } = vi.hoisted(() => ({
  parseDateTimeConfig: vi.fn(
    /**
     * Mock parseDateTimeConfig that returns format config.
     * @returns {any} Config object with format property.
     */
    () => ({ format: null }),
  ),
}));

vi.mock('$lib/services/contents/entry/fields', () => ({
  isFieldRequired,
  getField,
  getFieldKind,
  hasRootField,
}));

vi.mock('$lib/services/contents/fields/date-time/config', () => ({
  parseDateTimeConfig,
}));

/**
 * @import { FlattenedEntryContent } from '$lib/types/private';
 * @import { Field } from '$lib/types/public';
 */

// The TOML library is loaded before a TOML file is parsed or saved
beforeAll(async () => {
  await tomlLibrary.load();
});

describe('Test copyProperty() with a property of an SEO field', () => {
  /**
   * Copy an empty value with the `omit_empty_optional_fields` option disabled.
   * @param {Record<string, any>} options Field options.
   * @returns {FlattenedEntryContent} Copied content.
   */
  const copy = (options) => {
    isFieldRequired.mockImplementation(({ fieldConfig }) => fieldConfig.required === true);

    /** @type {FlattenedEntryContent} */
    const sortedMap = {};

    copyProperty({
      key: 'seo.title',
      field: /** @type {any} */ ({ name: 'title', widget: 'string', ...options }),
      locale: 'en',
      unsortedMap: { 'seo.title': '' },
      sortedMap,
      isTomlOutput: false,
      omitEmptyOptionalFields: false,
    });

    return sortedMap;
  };

  test('omits an empty optional value whatever the output option is', () => {
    expect(copy({ required: false, _omitEmpty: true })).toEqual({});
    expect(copy({ required: true, _omitEmpty: true })).toEqual({ 'seo.title': '' });
    expect(copy({ required: false })).toEqual({ 'seo.title': '' });
  });

  test('keeps every empty value if asked to', () => {
    /** @type {FlattenedEntryContent} */
    const sortedMap = {};

    isFieldRequired.mockReturnValue(false);
    copyProperty({
      key: 'seo.title',
      field: /** @type {any} */ ({ name: 'title', widget: 'string', _omitEmpty: true }),
      locale: 'en',
      unsortedMap: { 'seo.title': '' },
      sortedMap,
      isTomlOutput: false,
      omitEmptyOptionalFields: true,
      keepEmptyValues: true,
    });

    expect(sortedMap).toEqual({ 'seo.title': '' });
  });
});

describe('Test copyProperty()', () => {
  /** @type {Field[]} */
  const fields = [
    { name: 'title', widget: 'string', required: true },
    { name: 'description', widget: 'string', required: false },
    { name: 'image', widget: 'image', required: false },
    { name: 'hidden', widget: 'boolean', required: false },
    { name: 'threshold', widget: 'number', required: false },
    { name: 'organizers', widget: 'list', required: false },
    { name: 'program', widget: 'object', required: false },
    { name: 'address', widget: 'object', required: false },
    { name: 'variables', widget: 'keyvalue', required: false },
  ];

  /** @type {FlattenedEntryContent} */
  const content = {
    title: 'My Post',
    description: '',
    image: '',
    hidden: false,
    threshold: null,
    organizers: [],
    program: null,
    address: {},
    variables: {},
  };

  /**
   * Wrapper for {@link copyProperty}.
   * @param {boolean} [omitEmptyOptionalFields] The omit option.
   * @returns {FlattenedEntryContent} Copied content. Note: It’s not sorted here because sorting is
   * done in `finalizeContent`.
   */
  const copy = (omitEmptyOptionalFields = false) => {
    // Setup mock for existing tests - fields with required: true should return true, others false
    isFieldRequired.mockImplementation(({ fieldConfig }) => fieldConfig.required === true);

    /** @type {FlattenedEntryContent} */
    const sortedMap = {};

    /** @type {FlattenedEntryContent} */
    const unsortedMap = {
      ...structuredClone(content),
      'variables.foo': 'foo',
      'variables.bar': 'bar',
    };

    const args = {
      locale: 'en',
      unsortedMap,
      sortedMap,
      isTomlOutput: false,
      omitEmptyOptionalFields,
    };

    fields.forEach((field) => {
      copyProperty({ ...args, key: field.name, field });
    });

    return sortedMap;
  };

  test('omit option unspecified', () => {
    expect(copy()).toEqual(content);
  });

  test('omit option disabled', () => {
    expect(copy(false)).toEqual(content);
  });

  test('omit option enabled', () => {
    // Here `variables.X` are not included but that’s fine; it’s done is `finalizeContent`
    // Note: false and 0 are preserved as valid values, empty strings, null, undefined, [], {} are
    // omitted
    expect(copy(true)).toEqual({ title: 'My Post', hidden: false, variables: {} });
  });

  test('skips internal UUIDs added to list items', () => {
    /** @type {FlattenedEntryContent} */
    const sortedMap = {};

    /** @type {FlattenedEntryContent} */
    const unsortedMap = {
      title: 'My Post',
      'organizers.0.__sc_item_id': 'uuid-123',
      'organizers.0.name': 'John Doe',
      'organizers.1.__sc_item_id': 'uuid-456',
      'organizers.1.name': 'Jane Smith',
      'program.speakers.0.__sc_item_id': 'uuid-789',
      'program.speakers.0.bio': 'Speaker bio',
    };

    const args = {
      locale: 'en',
      unsortedMap,
      sortedMap,
      isTomlOutput: false,
      omitEmptyOptionalFields: false,
    };

    // Test copying properties that should be kept
    copyProperty({ ...args, key: 'title' });
    copyProperty({ ...args, key: 'organizers.0.name' });
    copyProperty({ ...args, key: 'organizers.1.name' });
    copyProperty({ ...args, key: 'program.speakers.0.bio' });

    // Test copying properties that should be skipped (internal UUIDs)
    copyProperty({ ...args, key: 'organizers.0.__sc_item_id' });
    copyProperty({ ...args, key: 'organizers.1.__sc_item_id' });
    copyProperty({ ...args, key: 'program.speakers.0.__sc_item_id' });

    // Check that UUID keys are not in the sorted map
    expect(sortedMap).toEqual({
      title: 'My Post',
      'organizers.0.name': 'John Doe',
      'organizers.1.name': 'Jane Smith',
      'program.speakers.0.bio': 'Speaker bio',
    });

    // Check that UUID keys are removed from the unsorted map
    expect(unsortedMap).not.toHaveProperty('organizers.0.__sc_item_id');
    expect(unsortedMap).not.toHaveProperty('organizers.1.__sc_item_id');
    expect(unsortedMap).not.toHaveProperty('program.speakers.0.__sc_item_id');

    // Check that non-UUID keys are still removed from unsorted map after copying
    expect(unsortedMap).not.toHaveProperty('title');
    expect(unsortedMap).not.toHaveProperty('organizers.0.name');
    expect(unsortedMap).not.toHaveProperty('organizers.1.name');
    expect(unsortedMap).not.toHaveProperty('program.speakers.0.bio');
  });

  test('skips internal original key path tracking added to list items', () => {
    /** @type {FlattenedEntryContent} */
    const sortedMap = {};

    /** @type {FlattenedEntryContent} */
    const unsortedMap = {
      title: 'My Post',
      'organizers.0.__sc_item_original_key_path': 'organizers.1',
      'organizers.0.name': 'Jane Smith',
      'organizers.1.__sc_item_original_key_path': 'organizers.0',
      'organizers.1.name': 'John Doe',
    };

    const args = {
      locale: 'en',
      unsortedMap,
      sortedMap,
      isTomlOutput: false,
      omitEmptyOptionalFields: false,
    };

    copyProperty({ ...args, key: 'title' });
    copyProperty({ ...args, key: 'organizers.0.name' });
    copyProperty({ ...args, key: 'organizers.1.name' });
    copyProperty({ ...args, key: 'organizers.0.__sc_item_original_key_path' });
    copyProperty({ ...args, key: 'organizers.1.__sc_item_original_key_path' });

    expect(sortedMap).toEqual({
      title: 'My Post',
      'organizers.0.name': 'Jane Smith',
      'organizers.1.name': 'John Doe',
    });

    expect(unsortedMap).not.toHaveProperty('organizers.0.__sc_item_original_key_path');
    expect(unsortedMap).not.toHaveProperty('organizers.1.__sc_item_original_key_path');
  });

  describe('empty value handling with omitEmptyOptionalFields', () => {
    test('preserves valid falsy values (false and 0) even when omitEmptyOptionalFields is true', () => {
      // Mock isFieldRequired to return false for optional fields
      isFieldRequired.mockReturnValue(false);

      /** @type {FlattenedEntryContent} */
      const sortedMap = {};

      /** @type {FlattenedEntryContent} */
      const unsortedMap = {
        booleanFalse: false,
        numberZero: 0,
      };

      const args = {
        locale: 'en',
        unsortedMap,
        sortedMap,
        isTomlOutput: false,
        omitEmptyOptionalFields: true,
      };

      copyProperty({
        ...args,
        key: 'booleanFalse',
        field: { name: 'booleanFalse', widget: 'boolean', required: false },
      });

      copyProperty({
        ...args,
        key: 'numberZero',
        field: { name: 'numberZero', widget: 'number', required: false },
      });

      // Both false and 0 should be preserved as they are valid values
      expect(sortedMap).toEqual({
        booleanFalse: false,
        numberZero: 0,
      });
    });

    test('omits undefined values for optional fields when omitEmptyOptionalFields is true', () => {
      isFieldRequired.mockReturnValue(false);

      /** @type {FlattenedEntryContent} */
      const sortedMap = {};

      /** @type {FlattenedEntryContent} */
      const unsortedMap = {
        undefinedValue: undefined,
      };

      const args = {
        locale: 'en',
        unsortedMap,
        sortedMap,
        isTomlOutput: false,
        omitEmptyOptionalFields: true,
      };

      copyProperty({
        ...args,
        key: 'undefinedValue',
        field: { name: 'undefinedValue', widget: 'string', required: false },
      });

      // undefined should be omitted
      expect(sortedMap).toEqual({});
    });

    test('omits null values for optional fields when omitEmptyOptionalFields is true', () => {
      isFieldRequired.mockReturnValue(false);

      /** @type {FlattenedEntryContent} */
      const sortedMap = {};

      /** @type {FlattenedEntryContent} */
      const unsortedMap = {
        nullValue: null,
      };

      const args = {
        locale: 'en',
        unsortedMap,
        sortedMap,
        isTomlOutput: false,
        omitEmptyOptionalFields: true,
      };

      copyProperty({
        ...args,
        key: 'nullValue',
        field: { name: 'nullValue', widget: 'string', required: false },
      });

      // null should be omitted
      expect(sortedMap).toEqual({});
    });

    test('omits empty strings for optional fields when omitEmptyOptionalFields is true', () => {
      isFieldRequired.mockReturnValue(false);

      /** @type {FlattenedEntryContent} */
      const sortedMap = {};

      /** @type {FlattenedEntryContent} */
      const unsortedMap = {
        emptyString: '',
      };

      const args = {
        locale: 'en',
        unsortedMap,
        sortedMap,
        isTomlOutput: false,
        omitEmptyOptionalFields: true,
      };

      copyProperty({
        ...args,
        key: 'emptyString',
        field: { name: 'emptyString', widget: 'string', required: false },
      });

      // empty string should be omitted
      expect(sortedMap).toEqual({});
    });

    test('omits empty arrays for optional fields when omitEmptyOptionalFields is true', () => {
      isFieldRequired.mockReturnValue(false);

      /** @type {FlattenedEntryContent} */
      const sortedMap = {};

      /** @type {FlattenedEntryContent} */
      const unsortedMap = {
        emptyArray: [],
      };

      const args = {
        locale: 'en',
        unsortedMap,
        sortedMap,
        isTomlOutput: false,
        omitEmptyOptionalFields: true,
      };

      copyProperty({
        ...args,
        key: 'emptyArray',
        field: { name: 'emptyArray', widget: 'list', required: false },
      });

      // empty array should be omitted
      expect(sortedMap).toEqual({});
    });

    test('omits empty objects for optional fields when omitEmptyOptionalFields is true', () => {
      isFieldRequired.mockReturnValue(false);

      /** @type {FlattenedEntryContent} */
      const sortedMap = {};

      /** @type {FlattenedEntryContent} */
      const unsortedMap = {
        emptyObject: {},
      };

      const args = {
        locale: 'en',
        unsortedMap,
        sortedMap,
        isTomlOutput: false,
        omitEmptyOptionalFields: true,
      };

      copyProperty({
        ...args,
        key: 'emptyObject',
        field: { name: 'emptyObject', widget: 'object', required: false },
      });

      // empty object should be omitted
      expect(sortedMap).toEqual({});
    });

    test('preserves empty values for required fields even when omitEmptyOptionalFields is true', () => {
      // Mock isFieldRequired to return true for required fields
      isFieldRequired.mockReturnValue(true);

      /** @type {FlattenedEntryContent} */
      const sortedMap = {};

      /** @type {FlattenedEntryContent} */
      const unsortedMap = {
        requiredEmpty: '',
        requiredNull: null,
        requiredUndefined: undefined,
        requiredEmptyArray: [],
        requiredEmptyObject: {},
      };

      const args = {
        locale: 'en',
        unsortedMap,
        sortedMap,
        isTomlOutput: false,
        omitEmptyOptionalFields: true,
      };

      copyProperty({
        ...args,
        key: 'requiredEmpty',
        field: { name: 'requiredEmpty', widget: 'string', required: true },
      });

      copyProperty({
        ...args,
        key: 'requiredNull',
        field: { name: 'requiredNull', widget: 'string', required: true },
      });

      copyProperty({
        ...args,
        key: 'requiredUndefined',
        field: { name: 'requiredUndefined', widget: 'string', required: true },
      });

      copyProperty({
        ...args,
        key: 'requiredEmptyArray',
        field: { name: 'requiredEmptyArray', widget: 'list', required: true },
      });

      copyProperty({
        ...args,
        key: 'requiredEmptyObject',
        field: { name: 'requiredEmptyObject', widget: 'object', required: true },
      });

      // All values should be preserved for required fields
      expect(sortedMap).toEqual({
        requiredEmpty: '',
        requiredNull: null,
        requiredUndefined: undefined,
        requiredEmptyArray: [],
        requiredEmptyObject: {},
      });
    });

    test('preserves empty values when omitEmptyOptionalFields is false', () => {
      isFieldRequired.mockReturnValue(false);

      /** @type {FlattenedEntryContent} */
      const sortedMap = {};

      /** @type {FlattenedEntryContent} */
      const unsortedMap = {
        emptyString: '',
        nullValue: null,
        undefinedValue: undefined,
        emptyArray: [],
        emptyObject: {},
        booleanFalse: false,
        numberZero: 0,
      };

      const args = {
        locale: 'en',
        unsortedMap,
        sortedMap,
        isTomlOutput: false,
        omitEmptyOptionalFields: false,
      };

      Object.keys(unsortedMap).forEach((key) => {
        copyProperty({
          ...args,
          key,
          field: { name: key, widget: 'string', required: false },
        });
      });

      // All values should be preserved when omitEmptyOptionalFields is false
      expect(sortedMap).toEqual({
        emptyString: '',
        nullValue: null,
        undefinedValue: undefined,
        emptyArray: [],
        emptyObject: {},
        booleanFalse: false,
        numberZero: 0,
      });
    });

    test('does not omit fields that have nested properties', () => {
      isFieldRequired.mockReturnValue(false);

      /** @type {FlattenedEntryContent} */
      const sortedMap = {};

      /** @type {FlattenedEntryContent} */
      const unsortedMap = {
        parent: {},
        'parent.child': 'value',
      };

      const args = {
        locale: 'en',
        unsortedMap,
        sortedMap,
        isTomlOutput: false,
        omitEmptyOptionalFields: true,
      };

      copyProperty({
        ...args,
        key: 'parent',
        field: { name: 'parent', widget: 'object', required: false },
      });

      // Even though parent is empty object, it should be preserved because it has nested properties
      expect(sortedMap).toEqual({
        parent: {},
      });
    });

    test('omits optional object with only empty children (typed list item scenario)', () => {
      isFieldRequired.mockReturnValue(false);

      /** @type {FlattenedEntryContent} */
      const sortedMap = {};

      /** @type {FlattenedEntryContent} */
      const unsortedMap = {
        'list.0.optionalObject': null,
        'list.0.optionalObject.foo': '',
      };

      const args = {
        locale: 'en',
        unsortedMap,
        sortedMap,
        isTomlOutput: false,
        omitEmptyOptionalFields: true,
      };

      copyProperty({
        ...args,
        key: 'list.0.optionalObject',
        field: { name: 'optionalObject', widget: 'object', required: false },
      });

      // Parent and its empty children should all be omitted, while the list item they belong to
      // is kept as an empty object, so it doesn’t leave a hole in the list
      expect(sortedMap).toEqual({ 'list.0': {} });
      // Children should also be removed from unsortedMap
      expect(unsortedMap).not.toHaveProperty('list.0.optionalObject.foo');
    });

    test('keeps an empty list item while omitting its empty properties', () => {
      isFieldRequired.mockReturnValue(false);

      const field = { name: 'note', widget: 'string', required: false };
      const args = { locale: 'en', isTomlOutput: false, omitEmptyOptionalFields: true };
      // A simple list item is kept even if it’s empty, or it’d leave a hole in the list
      /** @type {FlattenedEntryContent} */
      let sortedMap = { list: [] };

      copyProperty({ ...args, sortedMap, unsortedMap: { 'list.0': '' }, key: 'list.0', field });
      expect(sortedMap).toEqual({ list: [], 'list.0': '' });

      // An item that already has another property doesn’t need a placeholder
      sortedMap = { 'list.0.title': 'Title' };
      copyProperty({
        ...args,
        sortedMap,
        unsortedMap: { 'list.0.note': '' },
        key: 'list.0.note',
        field,
      });
      expect(sortedMap).toEqual({ 'list.0.title': 'Title' });

      // Nor does an item with a value of its own
      sortedMap = { 'list.0': {} };
      copyProperty({
        ...args,
        sortedMap,
        unsortedMap: { 'list.0.note': '' },
        key: 'list.0.note',
        field,
      });
      expect(sortedMap).toEqual({ 'list.0': {} });

      // An object property named like an index, e.g. in a KeyValue field or an Object field with
      // a placeholder, isn’t a list item, so it’s omitted, and so is a property below it
      sortedMap = { stats: {} };
      copyProperty({
        ...args,
        sortedMap,
        unsortedMap: { 'stats.2024': '', 'stats.2025.note': '' },
        key: 'stats.2024',
        field,
      });
      copyProperty({
        ...args,
        sortedMap,
        unsortedMap: { 'stats.2025.note': '' },
        key: 'stats.2025.note',
        field,
      });
      expect(sortedMap).toEqual({ stats: {} });
    });

    test('preserves optional object when at least one child is non-empty', () => {
      isFieldRequired.mockReturnValue(false);

      /** @type {FlattenedEntryContent} */
      const sortedMap = {};

      /** @type {FlattenedEntryContent} */
      const unsortedMap = {
        'list.0.optionalObject': null,
        'list.0.optionalObject.foo': 'has value',
      };

      const args = {
        locale: 'en',
        unsortedMap,
        sortedMap,
        isTomlOutput: false,
        omitEmptyOptionalFields: true,
      };

      copyProperty({
        ...args,
        key: 'list.0.optionalObject',
        field: { name: 'optionalObject', widget: 'object', required: false },
      });

      // Parent should be preserved because child has a non-empty value
      expect(sortedMap).toEqual({
        'list.0.optionalObject': null,
      });
    });
  });

  describe('TOML date conversion', () => {
    test('converts ISO 8601 datetime string to TomlDate when isTomlOutput is true and field type is datetime with no format', async () => {
      const { TomlDate: TomlDateClass } = await vi.importActual('smol-toml');
      /** @type {FlattenedEntryContent} */
      const sortedMap = {};

      /** @type {FlattenedEntryContent} */
      const unsortedMap = {
        publishDate: '2024-01-15T10:30:00Z',
      };

      const args = {
        locale: 'en',
        unsortedMap,
        sortedMap,
        isTomlOutput: true,
        omitEmptyOptionalFields: false,
      };

      copyProperty({
        ...args,
        key: 'publishDate',
        field: { name: 'publishDate', widget: 'datetime', required: false },
      });

      // The date should be converted to a TomlDate object
      expect(sortedMap.publishDate).toBeInstanceOf(TomlDateClass);
      expect(sortedMap).toHaveProperty('publishDate');
    });

    test('keeps an optional date when empty optional fields are omitted', async () => {
      const { TomlDate: TomlDateClass } = await vi.importActual('smol-toml');
      /** @type {FlattenedEntryContent} */
      const sortedMap = {};

      /** @type {FlattenedEntryContent} */
      const unsortedMap = {
        publishDate: '2024-01-15T10:30:00Z',
      };

      isFieldRequired.mockReturnValue(false);

      copyProperty({
        locale: 'en',
        unsortedMap,
        sortedMap,
        isTomlOutput: true,
        omitEmptyOptionalFields: true,
        key: 'publishDate',
        field: { name: 'publishDate', widget: 'datetime', required: false },
      });

      // A `TomlDate` is an object without any keys, but it’s not empty
      expect(sortedMap.publishDate).toBeInstanceOf(TomlDateClass);
    });

    test('does not convert date when isTomlOutput is false even if field is datetime', () => {
      /** @type {FlattenedEntryContent} */
      const sortedMap = {};

      /** @type {FlattenedEntryContent} */
      const unsortedMap = {
        publishDate: '2024-01-15T10:30:00Z',
      };

      const args = {
        locale: 'en',
        unsortedMap,
        sortedMap,
        isTomlOutput: false,
        omitEmptyOptionalFields: false,
      };

      copyProperty({
        ...args,
        key: 'publishDate',
        field: { name: 'publishDate', widget: 'datetime', required: false },
      });

      // The date should remain as a string
      expect(sortedMap.publishDate).toBe('2024-01-15T10:30:00Z');
      expect(typeof sortedMap.publishDate).toBe('string');
    });

    test('does not convert non-datetime value to TomlDate even if isTomlOutput is true', () => {
      /** @type {FlattenedEntryContent} */
      const sortedMap = {};

      /** @type {FlattenedEntryContent} */
      const unsortedMap = {
        publishDate: '2024-01-15T10:30:00Z',
      };

      const args = {
        locale: 'en',
        unsortedMap,
        sortedMap,
        isTomlOutput: true,
        omitEmptyOptionalFields: false,
      };

      copyProperty({
        ...args,
        key: 'publishDate',
        field: { name: 'publishDate', widget: 'string', required: false },
      });

      // The date should remain as a string because field type is not 'datetime'
      expect(sortedMap.publishDate).toBe('2024-01-15T10:30:00Z');
      expect(typeof sortedMap.publishDate).toBe('string');
    });

    test('keeps a string that is not a date as it is', async () => {
      const { TomlDate: TomlDateClass } = await vi.importActual('smol-toml');

      /** @type {FlattenedEntryContent} */
      const unsortedMap = {
        a: 'TBD',
        b: '2024-01',
        c: '3:04 PM',
        d: '2024-01-02',
        e: '03:04:05',
      };

      /** @type {FlattenedEntryContent} */
      const sortedMap = {};

      Object.keys(unsortedMap).forEach((key) => {
        copyProperty({
          locale: 'en',
          unsortedMap,
          sortedMap,
          isTomlOutput: true,
          omitEmptyOptionalFields: false,
          key,
          field: { name: key, widget: 'datetime', required: false },
        });
      });

      // Previously, any string `TomlDate` couldn’t parse was dropped
      expect(sortedMap.a).toBe('TBD');
      expect(sortedMap.b).toBe('2024-01');
      expect(sortedMap.c).toBe('3:04 PM');
      // A date or a time alone becomes a native TOML local date or time
      expect(sortedMap.d).toBeInstanceOf(TomlDateClass);
      expect(sortedMap.d.toISOString()).toBe('2024-01-02');
      expect(sortedMap.e).toBeInstanceOf(TomlDateClass);
      expect(sortedMap.e.toISOString()).toBe('03:04:05.000');
    });

    test('saves nothing for an empty value', () => {
      /** @type {FlattenedEntryContent} */
      const unsortedMap = { a: '', b: null, c: undefined };
      /** @type {FlattenedEntryContent} */
      const sortedMap = {};

      Object.keys(unsortedMap).forEach((key) => {
        copyProperty({
          locale: 'en',
          unsortedMap,
          sortedMap,
          isTomlOutput: true,
          omitEmptyOptionalFields: false,
          key,
          field: { name: key, widget: 'datetime', required: false },
        });
      });

      // `null` would otherwise become the Unix epoch
      expect(sortedMap).toEqual({ a: undefined, b: undefined, c: undefined });
    });

    test('does not convert date when datetime format is configured', () => {
      // Reset mock to return a format object
      /** @type {any} */
      parseDateTimeConfig.mockReturnValueOnce({ format: 'YYYY-MM-DD' });

      /** @type {FlattenedEntryContent} */
      const sortedMap = {};

      /** @type {FlattenedEntryContent} */
      const unsortedMap = {
        publishDate: '2024-01-15T10:30:00Z',
      };

      const args = {
        locale: 'en',
        unsortedMap,
        sortedMap,
        isTomlOutput: true,
        omitEmptyOptionalFields: false,
      };

      copyProperty({
        ...args,
        key: 'publishDate',
        field: { name: 'publishDate', widget: 'datetime', required: false },
      });

      // The date should remain as a string because a custom format is defined
      expect(sortedMap.publishDate).toBe('2024-01-15T10:30:00Z');
      expect(typeof sortedMap.publishDate).toBe('string');

      // Reset the mock for other tests
      parseDateTimeConfig.mockReturnValueOnce({ format: null });
    });

    test('handles exception when TomlDate constructor throws', async () => {
      // eslint-disable-next-line no-unused-vars
      const _tomlDateModule = await vi.importActual('smol-toml');

      // Mock TomlDate to throw an error
      /**
       * Mock TomlDate class that throws an error.
       */
      class MockTomlDateThrows {
        /**
         * Constructor that throws.
         * @throws {Error} Always throws an error to simulate invalid date format.
         */
        constructor() {
          throw new Error('Invalid date format');
        }
      }

      vi.stubGlobal('TomlDate', MockTomlDateThrows);

      /** @type {FlattenedEntryContent} */
      const sortedMap = {};

      /** @type {FlattenedEntryContent} */
      const unsortedMap = {
        publishDate: '2024-01-15T10:30:00Z',
      };

      const args = {
        locale: 'en',
        unsortedMap,
        sortedMap,
        isTomlOutput: true,
        omitEmptyOptionalFields: false,
      };

      // This should not throw and instead keep the original value
      copyProperty({
        ...args,
        key: 'publishDate',
        field: { name: 'publishDate', widget: 'datetime', required: false },
      });

      // The catch block should prevent the error from propagating
      // and the value should be stored in sortedMap
      expect(sortedMap).toHaveProperty('publishDate');
      // The copy function does not throw when TomlDate constructor fails
      // The value will be stored as whatever the original type was
      expect(sortedMap.publishDate).toBeDefined();

      // Restore the original TomlDate
      vi.unstubAllGlobals();
    });
  });
});

describe('Test serializeContent()', () => {
  test('serializes content with standard fields', () => {
    /** @type {any} */
    const draft = {
      collectionName: 'posts',
      collection: {
        _file: { format: 'json' },
        _i18n: {
          canonicalSlug: { key: 'slug' },
        },
      },
      fields: [
        { name: 'title', widget: 'string' },
        { name: 'body', widget: 'markdown' },
      ],
      isIndexFile: false,
    };

    const valueMap = {
      title: 'Test Post',
      body: 'Content here',
    };

    const result = serializeContent({ draft, locale: 'en', valueMap });

    expect(result).toEqual({
      title: 'Test Post',
      body: 'Content here',
    });
  });

  test('places the order field right after the canonical slug', () => {
    /** @type {any} */
    const draft = {
      collectionName: 'posts',
      collection: {
        reorder: true,
        _file: { format: 'json' },
        _i18n: {
          canonicalSlug: { key: 'translationKey' },
        },
      },
      fields: [
        { name: 'title', widget: 'string' },
        { name: 'body', widget: 'markdown' },
      ],
      isIndexFile: false,
    };

    const valueMap = {
      title: 'Test',
      body: 'Body',
      translationKey: 'abc',
      order: 3,
    };

    const result = serializeContent({ draft, locale: 'en', valueMap });

    // The output property order should be: canonical slug, then order, then declared fields.
    expect(Object.keys(result)).toEqual(['translationKey', 'order', 'title', 'body']);
    expect(result.order).toBe(3);
  });

  test('places the aliases between the canonical slug and the order field', () => {
    /** @type {any} */
    const draft = {
      collectionName: 'posts',
      collection: {
        _type: 'entry',
        reorder: true,
        _file: { format: 'json' },
        _i18n: {
          canonicalSlug: { key: 'translationKey' },
        },
      },
      fields: [
        { name: 'title', widget: 'string' },
        { name: 'body', widget: 'markdown' },
      ],
      isIndexFile: false,
    };

    const valueMap = {
      title: 'Test',
      body: 'Body',
      translationKey: 'abc',
      order: 3,
      'aliases.1': '/posts/older',
      'aliases.0': '/posts/old',
    };

    const result = serializeContent({ draft, locale: 'en', valueMap });

    expect(Object.keys(result)).toEqual(['translationKey', 'aliases', 'order', 'title', 'body']);
    expect(result.aliases).toEqual(['/posts/old', '/posts/older']);
  });

  test('places the permalink between the canonical slug and the aliases', () => {
    /** @type {any} */
    const draft = {
      collectionName: 'posts',
      collection: {
        _type: 'entry',
        reorder: true,
        permalink_field: true,
        _file: { format: 'json' },
        _i18n: {
          canonicalSlug: { key: 'translationKey' },
        },
      },
      fields: [{ name: 'title', widget: 'string' }],
      isIndexFile: false,
    };

    const valueMap = {
      title: 'Test',
      order: 3,
      'aliases.0': '/posts/old',
      permalink: '/posts/test/',
      translationKey: 'abc',
    };

    const result = serializeContent({ draft, locale: 'en', valueMap });

    expect(Object.keys(result)).toEqual([
      'translationKey',
      'permalink',
      'aliases',
      'order',
      'title',
    ]);
    expect(result.permalink).toBe('/posts/test/');
  });

  test('places the aliases stored under the `aliases_field` property name', () => {
    /** @type {any} */
    const draft = {
      collectionName: 'posts',
      collection: {
        _type: 'entry',
        aliases_field: 'redirect_from',
        _file: { format: 'json' },
        _i18n: {
          canonicalSlug: { key: '' },
        },
      },
      fields: [{ name: 'title', widget: 'string' }],
      isIndexFile: false,
    };

    const valueMap = { title: 'Test', 'redirect_from.0': '/posts/old' };
    const result = serializeContent({ draft, locale: 'en', valueMap });

    expect(Object.keys(result)).toEqual(['redirect_from', 'title']);
  });

  test('places a non-list alias value as is', () => {
    /** @type {any} */
    const draft = {
      collectionName: 'posts',
      collection: {
        _type: 'entry',
        _file: { format: 'json' },
        _i18n: {
          canonicalSlug: { key: '' },
        },
      },
      fields: [{ name: 'title', widget: 'string' }],
      isIndexFile: false,
    };

    const valueMap = { title: 'Test', aliases: '/posts/old' };
    const result = serializeContent({ draft, locale: 'en', valueMap });

    expect(Object.keys(result)).toEqual(['aliases', 'title']);
    expect(result.aliases).toBe('/posts/old');
  });

  test('leaves the aliases in place when a field with the same name is configured', () => {
    /** @type {any} */
    const draft = {
      collectionName: 'posts',
      collection: {
        _type: 'entry',
        _file: { format: 'json' },
        _i18n: {
          canonicalSlug: { key: '' },
        },
      },
      fields: [
        { name: 'title', widget: 'string' },
        { name: 'aliases', widget: 'list' },
      ],
      isIndexFile: false,
    };

    const valueMap = { title: 'Test', 'aliases.0': '/posts/old' };
    const result = serializeContent({ draft, locale: 'en', valueMap });

    // The field keeps its configured position instead of being hoisted to the top
    expect(Object.keys(result)).toEqual(['title', 'aliases']);
  });

  test('leaves the aliases in place when the `aliases_field` option is `false`', () => {
    /** @type {any} */
    const draft = {
      collectionName: 'posts',
      collection: {
        _type: 'entry',
        aliases_field: false,
        _file: { format: 'json' },
        _i18n: {
          canonicalSlug: { key: '' },
        },
      },
      fields: [{ name: 'title', widget: 'string' }],
      isIndexFile: false,
    };

    const valueMap = { title: 'Test', 'aliases.0': '/posts/old' };
    const result = serializeContent({ draft, locale: 'en', valueMap });

    // Unconfigured properties are moved to the end of the output
    expect(Object.keys(result)).toEqual(['title', 'aliases']);
  });

  test('omits the order field when the value is missing', () => {
    /** @type {any} */
    const draft = {
      collectionName: 'posts',
      collection: {
        reorder: true,
        _file: { format: 'json' },
        _i18n: {
          canonicalSlug: { key: 'translationKey' },
        },
      },
      fields: [{ name: 'title', widget: 'string' }],
      isIndexFile: false,
    };

    const valueMap = { title: 'Test', translationKey: 'abc' };
    const result = serializeContent({ draft, locale: 'en', valueMap });

    expect(Object.keys(result)).toEqual(['translationKey', 'title']);
    expect('order' in result).toBe(false);
  });

  test('uses the configured custom order key', () => {
    /** @type {any} */
    const draft = {
      collectionName: 'posts',
      collection: {
        reorder: { key: 'priority' },
        _file: { format: 'json' },
        _i18n: {
          canonicalSlug: { key: '' },
        },
      },
      fields: [{ name: 'title', widget: 'string' }],
      isIndexFile: false,
    };

    const valueMap = { title: 'Test', priority: 7 };
    const result = serializeContent({ draft, locale: 'en', valueMap });

    expect(Object.keys(result)).toEqual(['priority', 'title']);
    expect(result.priority).toBe(7);
  });

  test('keeps a configured order field where it is defined in the field list', () => {
    /** @type {any} */
    const draft = {
      collectionName: 'faq',
      collection: {
        reorder: { key: 'weight' },
        _file: { format: 'json' },
        _i18n: {
          canonicalSlug: { key: 'translationKey' },
        },
      },
      fields: [
        { name: 'title', widget: 'string' },
        { name: 'weight', widget: 'number' },
      ],
      isIndexFile: false,
    };

    const valueMap = { weight: 1, title: 'Test', translationKey: 'abc' };
    const result = serializeContent({ draft, locale: 'en', valueMap });

    // @see https://github.com/sveltia/sveltia-cms/issues/1169
    expect(Object.keys(result)).toEqual(['translationKey', 'title', 'weight']);
    expect(result.weight).toBe(1);
  });

  test('serializes content with root list field', () => {
    /** @type {any} */
    const draft = {
      collectionName: 'tags',
      collection: {
        _file: { format: 'json' },
        _i18n: {
          canonicalSlug: { key: '' },
        },
      },
      fields: [
        {
          name: 'tags',
          widget: 'list',
          root: true,
          fields: [{ name: 'name', widget: 'string' }],
        },
      ],
      isIndexFile: false,
    };

    const valueMap = {
      'tags.0.name': 'JavaScript',
      'tags.1.name': 'TypeScript',
    };

    const result = serializeContent({ draft, locale: 'en', valueMap });

    // When there's a root list field, should return the array directly
    expect(result).toEqual([{ name: 'JavaScript' }, { name: 'TypeScript' }]);
  });

  test('serializes content with TOML format', () => {
    /** @type {any} */
    const draft = {
      collectionName: 'posts',
      collection: {
        _file: { format: 'toml' },
        _i18n: {
          canonicalSlug: { key: 'slug' },
        },
      },
      fields: [
        { name: 'title', widget: 'string' },
        { name: 'date', widget: 'datetime' },
      ],
      isIndexFile: false,
    };

    const valueMap = {
      title: 'Test Post',
      date: '2023-01-15T10:30:00Z',
    };

    const result = serializeContent({ draft, locale: 'en', valueMap });

    expect(result).toHaveProperty('title', 'Test Post');
    expect(result).toHaveProperty('date');
  });

  test('writes native TOML dates for the front matter format detected in the file', async () => {
    const { TomlDate: TomlDateClass } = await vi.importActual('smol-toml');

    getField.mockImplementation(({ keyPath }) => ({
      name: keyPath,
      widget: keyPath === 'date' ? 'datetime' : 'string',
    }));

    /** @type {any} */
    const draft = {
      collectionName: 'posts',
      // A Markdown collection reads YAML, TOML and JSON front matter alike
      collection: { _file: { format: 'frontmatter' }, _i18n: { canonicalSlug: { key: 'slug' } } },
      fields: [
        { name: 'title', widget: 'string' },
        { name: 'date', widget: 'datetime' },
      ],
      isIndexFile: false,
    };

    const valueMap = { title: 'Test Post', date: '2024-01-02T03:04:05+09:00' };

    // An existing file with TOML front matter
    expect(
      serializeContent({
        draft,
        locale: 'en',
        valueMap: { ...valueMap },
        format: 'toml-frontmatter',
      }).date,
    ).toBeInstanceOf(TomlDateClass);
    // An existing file with YAML front matter, or a new file, which gets YAML front matter
    expect(
      serializeContent({
        draft,
        locale: 'en',
        valueMap: { ...valueMap },
        format: 'yaml-frontmatter',
      }).date,
    ).toBe('2024-01-02T03:04:05+09:00');
    expect(serializeContent({ draft, locale: 'en', valueMap: { ...valueMap } }).date).toBe(
      '2024-01-02T03:04:05+09:00',
    );

    getField.mockImplementation(({ keyPath }) => ({ name: keyPath, widget: 'string' }));
  });

  test('keeps object keys with a dot as they are', () => {
    getField.mockImplementation(
      ({ keyPath }) =>
        /** @type {any} */ (
          keyPath === 'redirects' ? { name: 'redirects', widget: 'keyvalue' } : undefined
        ),
    );

    /** @type {any} */
    const draft = {
      collectionName: 'posts',
      collection: { _file: { format: 'json' }, _i18n: { canonicalSlug: { key: 'slug' } } },
      fields: [{ name: 'redirects', widget: 'keyvalue' }],
      isIndexFile: false,
    };

    // Content flattened with `flattenKeys()`, which escapes the dots in the keys: a KeyValue pair,
    // and a property no field configuration describes, nested or not
    const valueMap = {
      'redirects.example\uE000com': 'a',
      'redirects.v1\uE0002': 'b',
      'nav\uE000home': 'Home',
      'meta.og\uE000title': 'Title',
    };

    expect(serializeContent({ draft, locale: 'en', valueMap })).toEqual({
      redirects: { 'example.com': 'a', 'v1.2': 'b' },
      meta: { 'og.title': 'Title' },
      'nav.home': 'Home',
    });

    getField.mockImplementation(({ keyPath }) => ({ name: keyPath, widget: 'string' }));
  });

  test('serializes content with collectionFile', () => {
    /** @type {any} */
    const draft = {
      collectionName: 'settings',
      collectionFile: {
        name: 'general',
        _file: { format: 'yaml' },
        _i18n: {
          canonicalSlug: { key: '' },
        },
      },
      fields: [
        { name: 'siteName', widget: 'string' },
        { name: 'description', widget: 'text' },
      ],
      isIndexFile: false,
    };

    const valueMap = {
      siteName: 'My Site',
      description: 'A great website',
    };

    const result = serializeContent({ draft, locale: 'en', valueMap });

    expect(result).toEqual({
      siteName: 'My Site',
      description: 'A great website',
    });
  });

  test('serializes content with index file', () => {
    /** @type {any} */
    const draft = {
      collectionName: 'posts',
      collection: {
        _file: { format: 'yaml' },
        _i18n: {
          canonicalSlug: { key: 'slug' },
        },
      },
      fields: [{ name: 'title', widget: 'string' }],
      isIndexFile: true,
    };

    const valueMap = {
      title: 'Index Post',
    };

    const result = serializeContent({ draft, locale: 'en', valueMap });

    expect(result).toEqual({
      title: 'Index Post',
    });
  });

  test('handles empty root list field', () => {
    /** @type {any} */
    const draft = {
      collectionName: 'tags',
      collection: {
        _file: { format: 'json' },
        _i18n: {
          canonicalSlug: { key: '' },
        },
      },
      fields: [
        {
          name: 'tags',
          widget: 'list',
          root: true,
          fields: [{ name: 'name', widget: 'string' }],
        },
      ],
      isIndexFile: false,
    };

    const valueMap = {};
    const result = serializeContent({ draft, locale: 'en', valueMap });

    // Should return empty array for root list field with no content
    expect(result).toEqual([]);
  });

  test('serializes content with nested objects', () => {
    /** @type {any} */
    const draft = {
      collectionName: 'posts',
      collection: {
        _file: { format: 'json' },
        _i18n: {
          canonicalSlug: { key: 'slug' },
        },
      },
      fields: [
        { name: 'title', widget: 'string' },
        {
          name: 'author',
          widget: 'object',
          fields: [
            { name: 'name', widget: 'string' },
            { name: 'email', widget: 'string' },
          ],
        },
      ],
      isIndexFile: false,
    };

    const valueMap = {
      title: 'Test Post',
      'author.name': 'John Doe',
      'author.email': 'john@example.com',
    };

    const result = serializeContent({ draft, locale: 'en', valueMap });

    expect(result).toEqual({
      title: 'Test Post',
      author: {
        name: 'John Doe',
        email: 'john@example.com',
      },
    });
  });

  test('serializes content with canonical slug key present', () => {
    /** @type {any} */
    const draft = {
      collectionName: 'posts',
      collection: {
        _file: { format: 'json' },
        _i18n: {
          canonicalSlug: { key: 'slug' },
        },
      },
      fields: [
        { name: 'title', widget: 'string' },
        { name: 'slug', widget: 'string' },
        { name: 'body', widget: 'markdown' },
      ],
      isIndexFile: false,
    };

    const valueMap = {
      title: 'Test Post',
      slug: 'test-post-slug',
      body: 'Content here',
    };

    const result = serializeContent({ draft, locale: 'en', valueMap });

    // The slug should be present in the result
    expect(result).toEqual({
      title: 'Test Post',
      slug: 'test-post-slug',
      body: 'Content here',
    });
  });

  test('serializes content with keyvalue field', () => {
    getField.mockImplementation((args) => {
      const { keyPath } = args;

      if (keyPath === 'metadata') {
        return { name: 'metadata', widget: 'keyvalue' };
      }

      return { name: keyPath, widget: 'string' };
    });

    /** @type {any} */
    const draft = {
      collectionName: 'posts',
      collection: {
        _file: { format: 'json' },
        _i18n: {
          canonicalSlug: { key: '' },
        },
      },
      fields: [
        { name: 'title', widget: 'string' },
        { name: 'metadata', widget: 'keyvalue' },
      ],
      isIndexFile: false,
    };

    const valueMap = {
      title: 'Test Post',
      'metadata.author': 'John Doe',
      'metadata.version': '1.0',
      'metadata.category': 'tech',
    };

    const result = serializeContent({ draft, locale: 'en', valueMap });

    expect(result).toEqual({
      title: 'Test Post',
      metadata: {
        author: 'John Doe',
        version: '1.0',
        category: 'tech',
      },
    });
  });

  describe('custom field', () => {
    /** @type {any} */
    const draft = {
      collectionName: 'posts',
      collection: {
        _file: { format: 'json' },
        _i18n: {
          canonicalSlug: { key: '' },
        },
      },
      fields: [],
      isIndexFile: false,
    };

    test('keeps an object value in place and in the order the control gave the properties', async () => {
      const { createKeyPathList } = await import('$lib/services/contents/draft/save/key-path');

      vi.mocked(createKeyPathList).mockReturnValueOnce(['title', 'photo', 'body']);
      getField.mockImplementation(({ keyPath }) => ({
        name: keyPath,
        widget: keyPath === 'photo' ? 'custom-photo' : 'string',
      }));

      const result = serializeContent({
        draft,
        locale: 'en',
        valueMap: {
          body: 'Text',
          title: 'Title',
          'photo.original': '/a.jpg',
          'photo.thumbnail': '/a-thumb.webp',
          'photo.aspectRatio': 1.5,
        },
      });

      expect(JSON.stringify(result)).toBe(
        JSON.stringify({
          title: 'Title',
          photo: { original: '/a.jpg', thumbnail: '/a-thumb.webp', aspectRatio: 1.5 },
          body: 'Text',
        }),
      );
    });

    test('keeps a primitive or array value in place', async () => {
      const { createKeyPathList } = await import('$lib/services/contents/draft/save/key-path');

      vi.mocked(createKeyPathList).mockReturnValueOnce(['color', 'tags', 'body']);
      getField.mockImplementation(({ keyPath }) => ({
        name: keyPath,
        widget: keyPath === 'body' ? 'string' : 'custom-field',
      }));

      const result = serializeContent({
        draft,
        locale: 'en',
        valueMap: { body: 'Text', 'tags.0': 'b', 'tags.1': 'a', color: '#fff' },
      });

      expect(JSON.stringify(result)).toBe(
        JSON.stringify({ color: '#fff', tags: ['b', 'a'], body: 'Text' }),
      );
    });

    test('keeps an object value of a field in a list item in place', async () => {
      const { createKeyPathList } = await import('$lib/services/contents/draft/save/key-path');

      vi.mocked(createKeyPathList).mockReturnValueOnce([
        'items',
        'items.*.photo',
        'items.*.caption',
      ]);
      getField.mockImplementation(({ keyPath }) => ({
        name: keyPath,
        widget: keyPath.endsWith('.photo') ? 'custom-photo' : 'string',
      }));

      const result = serializeContent({
        draft,
        locale: 'en',
        valueMap: {
          'items.0.caption': 'First',
          'items.0.photo.src': '/a.jpg',
          'items.0.photo.alt': 'A',
          'items.1.caption': 'Second',
        },
      });

      expect(JSON.stringify(result)).toBe(
        JSON.stringify({
          items: [{ photo: { src: '/a.jpg', alt: 'A' }, caption: 'First' }, { caption: 'Second' }],
        }),
      );
    });
  });

  describe('hidden field', () => {
    /** @type {any} */
    const draft = {
      collectionName: 'posts',
      collection: {
        _file: { format: 'json' },
        _i18n: {
          canonicalSlug: { key: '' },
        },
      },
      fields: [],
      isIndexFile: false,
    };

    test('keeps a list value read from a file in place', async () => {
      const { createKeyPathList } = await import('$lib/services/contents/draft/save/key-path');

      vi.mocked(createKeyPathList).mockReturnValueOnce(['title', 'tags', 'body']);
      getField.mockImplementation(({ keyPath }) => ({
        name: keyPath,
        widget: keyPath === 'tags' ? 'hidden' : 'string',
      }));

      const result = serializeContent({
        draft,
        locale: 'en',
        valueMap: { title: 'Title', 'tags.0': 'b', 'tags.1': 'a', body: 'Text' },
      });

      expect(JSON.stringify(result)).toBe(
        JSON.stringify({ title: 'Title', tags: ['b', 'a'], body: 'Text' }),
      );
    });

    test('keeps an object value of a field in a list item in place', async () => {
      const { createKeyPathList } = await import('$lib/services/contents/draft/save/key-path');

      vi.mocked(createKeyPathList).mockReturnValueOnce(['items', 'items.*.meta', 'items.*.name']);
      getField.mockImplementation(({ keyPath }) => ({
        name: keyPath,
        widget: keyPath.endsWith('.meta') ? 'hidden' : 'string',
      }));

      const result = serializeContent({
        draft,
        locale: 'en',
        valueMap: { 'items.0.name': 'First', 'items.0.meta.id': 1, 'items.0.meta.kind': 'a' },
      });

      expect(JSON.stringify(result)).toBe(
        JSON.stringify({ items: [{ meta: { id: 1, kind: 'a' }, name: 'First' }] }),
      );
    });
  });

  describe('object field', () => {
    /** @type {any} */
    const draft = {
      collectionName: 'posts',
      collection: {
        _file: { format: 'json' },
        _i18n: {
          canonicalSlug: { key: '' },
        },
      },
      fields: [],
      isIndexFile: false,
    };

    test('keeps subfields named like list indexes in an object without a placeholder', async () => {
      const { createKeyPathList } = await import('$lib/services/contents/draft/save/key-path');

      vi.mocked(createKeyPathList).mockReturnValueOnce([
        'stats',
        'stats.2024',
        'stats.2025',
        'items',
        'items.*.meta',
        'items.*.meta.0',
        'other',
        'other.a',
      ]);
      getField.mockImplementation(({ keyPath }) => ({
        name: keyPath,
        widget: /^(?:stats|items\.\d+\.meta|items\.\*\.meta|other)$/.test(keyPath)
          ? 'object'
          : 'string',
      }));

      // A new entry or a newly added object has no placeholder, unlike the value read from a file
      const result = serializeContent({
        draft,
        locale: 'en',
        valueMap: {
          'stats.2024': 'a',
          'stats.2025': 'b',
          'items.0.meta.0': 'c',
          'other.a': 'd',
        },
      });

      expect(result).toEqual({
        stats: { 2024: 'a', 2025: 'b' },
        items: [{ meta: { 0: 'c' } }],
        other: { a: 'd' },
      });
      expect(Array.isArray(result.stats)).toBe(false);
      expect(Array.isArray(result.items[0].meta)).toBe(false);
    });
  });

  describe('list item placeholder', () => {
    /** @type {any} */
    const draft = {
      collectionName: 'posts',
      collection: { _file: { format: 'json' }, _i18n: { canonicalSlug: { key: '' } } },
      fields: [],
      isIndexFile: false,
    };

    // @see https://github.com/sveltia/sveltia-cms/issues/1247
    test('keeps subfield values entered in a list item read from a file as empty', async () => {
      const { createKeyPathList } = await import('$lib/services/contents/draft/save/key-path');

      vi.mocked(createKeyPathList).mockReturnValueOnce([
        'strings',
        'strings.*.title',
        'groups',
        'groups.*.items',
        'groups.*.items.*.label',
      ]);
      getField.mockImplementation(({ keyPath }) => ({
        name: keyPath,
        widget: /^(?:strings|groups|groups\.\d+\.items)$/.test(keyPath) ? 'list' : 'string',
      }));

      // The empty item or list read from the file comes after the values below it, as no field
      // lists its key path
      const result = serializeContent({
        draft,
        locale: 'en',
        valueMap: {
          'strings.0.title': 'a',
          'strings.1.title': 'b',
          'groups.0.items.0.label': 'c',
          'strings.0': {},
          'groups.0': {},
          'groups.0.items': [],
          'strings.2': {},
        },
      });

      expect(result).toEqual({
        strings: [{ title: 'a' }, { title: 'b' }, {}],
        groups: [{ items: [{ label: 'c' }] }],
      });
    });
  });

  describe('code field', () => {
    /** @type {any} */
    const draft = {
      collectionName: 'posts',
      collection: {
        _file: { format: 'json' },
        _i18n: {
          canonicalSlug: { key: '' },
        },
      },
      fields: [],
      isIndexFile: false,
    };

    test('keeps the code and the language in the order of the custom keys', async () => {
      const { createKeyPathList } = await import('$lib/services/contents/draft/save/key-path');

      vi.mocked(createKeyPathList).mockReturnValueOnce(['script', 'body']);
      getField.mockImplementation(({ keyPath }) => ({
        name: keyPath,
        widget: keyPath === 'script' ? 'code' : 'string',
      }));

      const result = serializeContent({
        draft,
        locale: 'en',
        valueMap: {
          body: 'Text',
          'script.source': 'print(1)',
          'script.language': 'python',
          script: {},
        },
      });

      expect(JSON.stringify(result)).toBe(
        JSON.stringify({ script: { source: 'print(1)', language: 'python' }, body: 'Text' }),
      );
    });
  });

  describe('keyvalue field in list field', () => {
    /** @type {any} */
    const draft = {
      collectionName: 'posts',
      collection: {
        _file: { format: 'json' },
        _i18n: {
          defaultLocale: 'en',
          canonicalSlug: { key: '' },
        },
      },
      fields: [{ name: 'test_list', widget: 'list' }],
      isIndexFile: false,
    };

    test('serializes list with `fields` containing a keyvalue subfield as array', async () => {
      const { createKeyPathList } = await import('$lib/services/contents/draft/save/key-path');

      vi.mocked(createKeyPathList).mockReturnValueOnce([
        'test_list',
        'test_list.*.title',
        'test_list.*.pairs',
      ]);

      getField.mockImplementation(({ keyPath }) =>
        keyPath === 'test_list.*.pairs'
          ? { name: 'pairs', widget: 'keyvalue' }
          : { name: keyPath, widget: 'string' },
      );

      const valueMap = {
        'test_list.0.title': 'First',
        'test_list.0.pairs.foo': 'bar',
        'test_list.1.title': 'Second',
        'test_list.1.pairs.0': 'zero',
        'test_list.1.pairs.1': 'one',
        'test_list.1.pairs.': 'empty',
        'test_list.2.title': 'Third',
        'test_list.2.pairs': {},
      };

      const result = serializeContent({ draft, locale: 'en', valueMap });

      expect(result).toEqual({
        test_list: [
          { title: 'First', pairs: { foo: 'bar' } },
          { title: 'Second', pairs: { 0: 'zero', 1: 'one', '': 'empty' } },
          { title: 'Third', pairs: {} },
        ],
      });
      expect(Array.isArray(result.test_list)).toBe(true);
      expect(Array.isArray(result.test_list[1].pairs)).toBe(false);
      expect(JSON.stringify(result)).not.toContain('*');
    });

    test('saves a field without pairs as an empty object, whether it holds the placeholder', async () => {
      const { createKeyPathList } = await import('$lib/services/contents/draft/save/key-path');

      vi.mocked(createKeyPathList).mockReturnValueOnce(['shown', 'unrendered']);
      getField.mockImplementation(({ keyPath }) => ({ name: keyPath, widget: 'keyvalue' }));

      // The editor stores the placeholder once it has been shown, which the other one never was
      expect(serializeContent({ draft, locale: 'en', valueMap: { shown: null } })).toEqual({
        shown: {},
        unrendered: {},
      });

      // A value the file holds where an object is expected is left alone
      vi.mocked(createKeyPathList).mockReturnValueOnce(['shown']);
      expect(serializeContent({ draft, locale: 'en', valueMap: { shown: 'text' } })).toEqual({
        shown: 'text',
      });
    });

    test('doesn’t add an empty object for a field that may have been hidden', async () => {
      const { createKeyPathList } = await import('$lib/services/contents/draft/save/key-path');

      /** @type {Record<string, any>} */
      const fieldMap = {
        kv: { name: 'kv', widget: 'keyvalue', condition: { field: 'a', eq: 1 } },
        o: { name: 'o', widget: 'object', condition: { field: 'a', eq: 1 } },
        'o.kv': { name: 'kv', widget: 'keyvalue' },
      };

      getField.mockImplementation(({ keyPath }) => fieldMap[keyPath]);
      vi.mocked(createKeyPathList).mockReturnValueOnce(['kv', 'o.kv']);

      expect(serializeContent({ draft, locale: 'en', valueMap: {} })).toEqual({});
    });

    test('adds an empty object to another locale only for a localized field', async () => {
      const { createKeyPathList } = await import('$lib/services/contents/draft/save/key-path');

      /** @type {Record<string, any>} */
      const fieldMap = {
        kv: { name: 'kv', widget: 'keyvalue' },
        kvt: { name: 'kvt', widget: 'keyvalue', i18n: true },
        o: { name: 'o', widget: 'object', i18n: true },
        'o.kv': { name: 'kv', widget: 'keyvalue' },
        'o.on': { name: 'on', widget: 'keyvalue', i18n: true },
        'o.off': { name: 'off', widget: 'keyvalue', i18n: false },
        p: { name: 'p', widget: 'object' },
        'p.kv': { name: 'kv', widget: 'keyvalue', i18n: true },
        items: { name: 'items', widget: 'list', i18n: 'duplicate' },
        'items.*.kv': { name: 'kv', widget: 'keyvalue' },
        'items.0.kv': { name: 'kv', widget: 'keyvalue' },
      };

      const keyPaths = ['kv', 'kvt', 'o.kv', 'o.on', 'o.off', 'p.kv', 'items.*.kv'];

      getField.mockImplementation(({ keyPath }) => fieldMap[keyPath]);

      // A list item holding nothing but a blank pair
      const valueMap = { 'items.0.kv.': '' };

      // Every field belongs in the default locale
      vi.mocked(createKeyPathList).mockReturnValueOnce(keyPaths);
      expect(serializeContent({ draft, locale: 'en', valueMap: { ...valueMap } })).toEqual({
        kv: {},
        kvt: {},
        o: { kv: {}, on: {}, off: {} },
        p: { kv: {} },
        items: [{ kv: {} }],
      });

      // A field that isn’t translatable, or whose ancestor isn’t, is left out of another locale.
      // It got an empty object, which also added the file’s value of the Object field
      vi.mocked(createKeyPathList).mockReturnValueOnce(keyPaths);
      expect(serializeContent({ draft, locale: 'fr', valueMap: { ...valueMap } })).toEqual({
        kvt: {},
        o: { on: {} },
        items: [{ kv: {} }],
      });

      // A value the locale already holds is kept
      vi.mocked(createKeyPathList).mockReturnValueOnce(['kv']);
      expect(serializeContent({ draft, locale: 'fr', valueMap: { kv: 'text' } })).toEqual({
        kv: 'text',
      });
    });

    test('leaves out a blank pair, keeping a pair with an empty key and a value', async () => {
      const { createKeyPathList } = await import('$lib/services/contents/draft/save/key-path');

      vi.mocked(createKeyPathList).mockReturnValueOnce(['blank', 'labelled']);
      getField.mockImplementation(({ keyPath }) => ({ name: keyPath, widget: 'keyvalue' }));

      const result = serializeContent({
        draft,
        locale: 'en',
        // The blank pair of a required field’s default value, next to the one a file can hold
        valueMap: { 'blank.': '', 'labelled.': 'value', 'labelled.a': '1' },
      });

      expect(result).toEqual({ blank: {}, labelled: { '': 'value', a: '1' } });
    });

    test('serializes list with a keyvalue `field` as array', async () => {
      const { createKeyPathList } = await import('$lib/services/contents/draft/save/key-path');

      vi.mocked(createKeyPathList).mockReturnValueOnce(['test_list', 'test_list.*']);

      getField.mockImplementation(({ keyPath }) =>
        keyPath === 'test_list.*'
          ? { name: 'test_keyvalue', widget: 'keyvalue' }
          : { name: keyPath, widget: 'string' },
      );

      const valueMap = {
        'test_list.0.foo': 'bar',
        'test_list.1.0': 'zero',
      };

      const result = serializeContent({ draft, locale: 'en', valueMap });

      expect(result).toEqual({ test_list: [{ foo: 'bar' }, { 0: 'zero' }] });
      expect(Array.isArray(result.test_list)).toBe(true);
      expect(Array.isArray(result.test_list[1])).toBe(false);
    });

    test('serializes keyvalue subfields of a list with variable types as objects', async () => {
      const { createKeyPathList } = await import('$lib/services/contents/draft/save/key-path');

      vi.mocked(createKeyPathList).mockReturnValueOnce([
        'test_list',
        'test_list.*.type',
        'test_list.*.pairs',
      ]);

      // The wildcard key path can’t be resolved without knowing the item type, so the field is
      // only found with a concrete key path
      getField.mockImplementation(({ keyPath }) => {
        if (keyPath === 'test_list.0.pairs') {
          return { name: 'pairs', widget: 'keyvalue' };
        }

        if (keyPath === 'test_list.1.pairs') {
          return { name: 'pairs', widget: 'string' };
        }

        return keyPath === 'test_list.*.pairs'
          ? /** @type {any} */ (undefined)
          : { name: keyPath, widget: 'string' };
      });

      const valueMap = {
        'test_list.0.type': 'a',
        'test_list.0.pairs.0': 'zero',
        'test_list.0.pairs.1': 'one',
        'test_list.1.type': 'b',
        'test_list.1.pairs': 'text',
      };

      const result = serializeContent({ draft, locale: 'en', valueMap });

      expect(result).toEqual({
        test_list: [
          { type: 'a', pairs: { 0: 'zero', 1: 'one' } },
          { type: 'b', pairs: 'text' },
        ],
      });
      expect(Array.isArray(result.test_list[0].pairs)).toBe(false);
    });

    test('handles an empty keyvalue subfield like a top-level keyvalue field', async () => {
      const { createKeyPathList } = await import('$lib/services/contents/draft/save/key-path');
      /** @type {any} */
      const config = cmsConfig;

      getField.mockImplementation(({ keyPath }) =>
        keyPath === 'test_list.*.pairs'
          ? { name: 'pairs', widget: 'keyvalue', required: false }
          : { name: keyPath, widget: 'string' },
      );
      isFieldRequired.mockImplementation(({ fieldConfig }) => fieldConfig.required !== false);

      // The editor stores `null` at the field’s own key path while it holds no pairs
      const valueMap = {
        'test_list.0.title': 'First',
        'test_list.0.pairs': null,
        'test_list.1.title': 'Second',
        'test_list.1.pairs.foo': 'bar',
      };

      vi.mocked(createKeyPathList).mockReturnValueOnce([
        'test_list',
        'test_list.*.title',
        'test_list.*.pairs',
      ]);

      expect(serializeContent({ draft, locale: 'en', valueMap: { ...valueMap } })).toEqual({
        // The placeholder is saved as an empty object, like a field without one
        test_list: [
          { title: 'First', pairs: {} },
          { title: 'Second', pairs: { foo: 'bar' } },
        ],
      });

      vi.mocked(createKeyPathList).mockReturnValueOnce([
        'test_list',
        'test_list.*.title',
        'test_list.*.pairs',
      ]);

      config.current = { output: { omit_empty_optional_fields: true } };

      try {
        expect(serializeContent({ draft, locale: 'en', valueMap: { ...valueMap } })).toEqual({
          test_list: [{ title: 'First' }, { title: 'Second', pairs: { foo: 'bar' } }],
        });
      } finally {
        config.current = {};
        isFieldRequired.mockReset();
      }
    });

    test('serializes empty list with a keyvalue subfield without wildcard keys', async () => {
      const { createKeyPathList } = await import('$lib/services/contents/draft/save/key-path');

      vi.mocked(createKeyPathList).mockReturnValueOnce(['test_list', 'test_list.*.pairs']);

      getField.mockImplementation(({ keyPath }) =>
        keyPath === 'test_list.*.pairs'
          ? { name: 'pairs', widget: 'keyvalue' }
          : { name: keyPath, widget: 'list' },
      );

      const result = serializeContent({ draft, locale: 'en', valueMap: { test_list: [] } });

      expect(result).toEqual({ test_list: [] });
    });

    test('keeps the empty items of optional lists when omitting empty optional fields', async () => {
      const { createKeyPathList } = await import('$lib/services/contents/draft/save/key-path');
      /** @type {any} */
      const config = cmsConfig;

      vi.mocked(createKeyPathList).mockReturnValueOnce([
        'tags',
        'tags.*',
        'links',
        'links.*.label',
        'links.*.url',
        'groups',
        'groups.*.links',
        'groups.*.links.*.label',
      ]);

      getField.mockImplementation(({ keyPath }) =>
        ['tags', 'links', 'groups', 'groups.*.links'].includes(keyPath)
          ? { name: keyPath, widget: 'list', required: false }
          : { name: keyPath.split('.').pop(), widget: 'string', required: false },
      );
      isFieldRequired.mockImplementation(({ fieldConfig }) => fieldConfig.required !== false);
      config.current = { output: { omit_empty_optional_fields: true } };

      const valueMap = {
        tags: [],
        'tags.0': '',
        'tags.1': 'b',
        links: [],
        'links.0.label': '',
        'links.0.url': '',
        'links.1.label': 'L',
        'links.1.url': '',
        'groups.0.links.0.label': '',
        'groups.0.links.1.label': 'G',
      };

      try {
        expect(serializeContent({ draft, locale: 'en', valueMap })).toEqual({
          // An item left empty is an item all the same, which mustn’t become `null`
          tags: ['', 'b'],
          // An object item keeps its place, while its empty properties are still omitted
          links: [{}, { label: 'L' }],
          groups: [{ links: [{}, { label: 'G' }] }],
        });
      } finally {
        config.current = {};
        isFieldRequired.mockReset();
      }
    });
  });

  test('serializes content with remainder properties not in field list', () => {
    /** @type {any} */
    const draft = {
      collectionName: 'posts',
      collection: {
        _file: { format: 'json' },
        _i18n: {
          canonicalSlug: { key: '' },
        },
      },
      fields: [{ name: 'title', widget: 'string' }],
      isIndexFile: false,
    };

    // Use flattened format since that's what the function expects
    const valueMap = {
      title: 'Test Post',
      customField1: 'value1',
      customField2: 'value2',
      'nested.prop': 'value',
    };

    const result = serializeContent({ draft, locale: 'en', valueMap });

    // All properties should be present, including those not in the field list
    expect(result).toEqual({
      title: 'Test Post',
      customField1: 'value1',
      customField2: 'value2',
      nested: { prop: 'value' },
    });
  });

  test('serializes content with list field using wildcard pattern matching', async () => {
    // Mock createKeyPathList to return a wildcard pattern for list items
    const { createKeyPathList } = await import('$lib/services/contents/draft/save/key-path');

    vi.mocked(createKeyPathList).mockReturnValueOnce(['title', 'items.*']);

    getField.mockImplementation((args) => {
      const { keyPath } = args;

      if (keyPath === 'items.*') {
        return { name: 'items', widget: 'list' };
      }

      return { name: keyPath, widget: 'string' };
    });

    /** @type {any} */
    const draft = {
      collectionName: 'posts',
      collection: {
        _file: { format: 'json' },
        _i18n: {
          canonicalSlug: { key: '' },
        },
      },
      fields: [
        { name: 'title', widget: 'string' },
        { name: 'items', widget: 'list' },
      ],
      isIndexFile: false,
    };

    const valueMap = {
      title: 'Test Post',
      'items.0': 'First',
      'items.1': 'Second',
      'items.2': 'Third',
    };

    const result = serializeContent({ draft, locale: 'en', valueMap });

    expect(result).toEqual({
      title: 'Test Post',
      items: ['First', 'Second', 'Third'],
    });
  });

  describe('root list field with TOML handling (lines 215-218)', () => {
    test('returns root list field array when isTomlOutput is false and hasRootListField is true', () => {
      /** @type {any} */
      const draft = {
        collectionName: 'items',
        collection: {
          _file: { format: 'json' },
          _i18n: {
            canonicalSlug: { key: '' },
          },
        },
        fields: [
          {
            name: 'items',
            widget: 'list',
            root: true,
            fields: [{ name: 'title', widget: 'string' }],
          },
        ],
        isIndexFile: false,
      };

      const valueMap = {
        'items.0.title': 'Item 1',
        'items.1.title': 'Item 2',
      };

      const result = serializeContent({ draft, locale: 'en', valueMap });

      // With non-TOML format and root list field, should return the array directly (lines 215-218)
      expect(result).toEqual([{ title: 'Item 1' }, { title: 'Item 2' }]);
    });

    test('returns root list field array with empty fallback when array is undefined', () => {
      /** @type {any} */
      const draft = {
        collectionName: 'items',
        collection: {
          _file: { format: 'json' },
          _i18n: {
            canonicalSlug: { key: '' },
          },
        },
        fields: [
          {
            name: 'items',
            widget: 'list',
            root: true,
            fields: [{ name: 'title', widget: 'string' }],
          },
        ],
        isIndexFile: false,
      };

      const valueMap = {};
      const result = serializeContent({ draft, locale: 'en', valueMap });

      // With no content, should return empty array via the ?? [] fallback
      expect(result).toEqual([]);
    });

    test('returns full object when isTomlOutput is true even if hasRootListField is true', () => {
      /** @type {any} */
      const draft = {
        collectionName: 'items',
        collection: {
          _file: { format: 'toml' },
          _i18n: {
            canonicalSlug: { key: '' },
          },
        },
        fields: [
          {
            name: 'items',
            widget: 'list',
            fields: [{ name: 'title', widget: 'string' }],
          },
        ],
        isIndexFile: false,
      };

      const valueMap = {
        'items.0.title': 'Item 1',
        'items.1.title': 'Item 2',
      };

      const result = serializeContent({ draft, locale: 'en', valueMap });

      // With TOML format, should not apply the root list field special case (line 217 condition)
      // Instead, should return the full object structure
      expect(Array.isArray(result)).toBe(false);
      expect(result).toEqual({
        items: [{ title: 'Item 1' }, { title: 'Item 2' }],
      });
    });

    test('returns full object when isTomlOutput is true with toml-frontmatter format and root list field', () => {
      /** @type {any} */
      const draft = {
        collectionName: 'items',
        collection: {
          _file: { format: 'toml-frontmatter' },
          _i18n: {
            canonicalSlug: { key: '' },
          },
        },
        fields: [
          {
            name: 'items',
            widget: 'list',
            fields: [{ name: 'title', widget: 'string' }],
          },
        ],
        isIndexFile: false,
      };

      const valueMap = {
        'items.0.title': 'Item 1',
        'items.1.title': 'Item 2',
      };

      const result = serializeContent({ draft, locale: 'en', valueMap });

      // With TOML-frontmatter format, should not apply the root list field special case
      // because TOML doesn't support top-level arrays (see comment on lines 216-217)
      expect(Array.isArray(result)).toBe(false);
      expect(result).toEqual({
        items: [{ title: 'Item 1' }, { title: 'Item 2' }],
      });
    });

    test('applies special root list handling only for non-TOML formats', () => {
      /** @type {any} */
      const draft = {
        collectionName: 'tags',
        collection: {
          _file: { format: 'yaml' },
          _i18n: {
            canonicalSlug: { key: '' },
          },
        },
        fields: [
          {
            name: 'tags',
            widget: 'list',
            root: true,
            fields: [{ name: 'name', widget: 'string' }],
          },
        ],
        isIndexFile: false,
      };

      const valueMap = {
        'tags.0.name': 'yaml-tag',
        'tags.1.name': 'another-tag',
      };

      const result = serializeContent({ draft, locale: 'en', valueMap });

      // YAML is not TOML, so the special case should apply
      expect(Array.isArray(result)).toBe(true);
      expect(result).toEqual([{ name: 'yaml-tag' }, { name: 'another-tag' }]);
    });

    test('respects root list field when content has first field value undefined but with nested items', () => {
      /** @type {any} */
      const draft = {
        collectionName: 'items',
        collection: {
          _file: { format: 'json' },
          _i18n: {
            canonicalSlug: { key: '' },
          },
        },
        fields: [
          {
            name: 'items',
            widget: 'list',
            root: true,
            fields: [{ name: 'title', widget: 'string' }],
          },
        ],
        isIndexFile: false,
      };

      const valueMap = {
        'items.0.title': 'Item 1',
      };

      const result = serializeContent({ draft, locale: 'en', valueMap });

      // Should return array extracted from first field (items) due to root list special case
      expect(result).toEqual([{ title: 'Item 1' }]);
    });
  });

  describe('root keyvalue field with TOML handling', () => {
    test('returns root keyvalue field object when hasRootKeyValueField is true', () => {
      /** @type {any} */
      const draft = {
        collectionName: 'pages',
        collection: {
          _file: { format: 'json' },
          _i18n: {
            canonicalSlug: { key: '' },
          },
        },
        fields: [
          {
            name: 'pairs',
            widget: 'keyvalue',
            root: true,
          },
        ],
        isIndexFile: false,
      };

      const valueMap = {
        'pairs.key1': 'value1',
        'pairs.key2': 'value2',
      };

      const result = serializeContent({ draft, locale: 'en', valueMap });

      // With root keyvalue field, should return the object directly
      expect(result).toEqual({
        key1: 'value1',
        key2: 'value2',
      });
    });

    test('returns root keyvalue field object with empty fallback when object is undefined', () => {
      /** @type {any} */
      const draft = {
        collectionName: 'pages',
        collection: {
          _file: { format: 'json' },
          _i18n: {
            canonicalSlug: { key: '' },
          },
        },
        fields: [
          {
            name: 'pairs',
            widget: 'keyvalue',
            root: true,
          },
        ],
        isIndexFile: false,
      };

      const valueMap = {};
      const result = serializeContent({ draft, locale: 'en', valueMap });

      // Should return empty object for root keyvalue field with no content
      expect(result).toEqual({});
    });
  });

  test('omits empty optional object fields inside typed list items', async () => {
    cmsConfig.current = /** @type {any} */ ({
      output: { omit_empty_optional_fields: true },
    });

    const { createKeyPathList } = await import('$lib/services/contents/draft/save/key-path');

    vi.mocked(createKeyPathList).mockReturnValueOnce([
      'list',
      'list.*.type',
      'list.*.title',
      'list.*.optionalObject',
      'list.*.optionalObject.foo',
    ]);

    // Simulate real getField behavior: wildcard paths into typed lists return undefined because
    // the type cannot be resolved from valueMap when the index is `*`.
    const optionalObjectField = {
      name: 'optionalObject',
      widget: 'object',
      required: false,
      fields: [{ name: 'foo', widget: 'string' }],
    };

    getField.mockImplementation(
      // @ts-ignore — mock intentionally returns undefined for wildcard paths
      (/** @type {any} */ { keyPath }) => {
        if (keyPath === 'list') {
          return { name: 'list', widget: 'list' };
        }

        // Wildcard paths cannot resolve the type → return undefined (matches real behavior)
        if (keyPath.includes('*')) {
          return undefined;
        }

        // Concrete paths resolve fine
        if (/^list\.\d+\.type$/.test(keyPath)) {
          return { name: 'type', widget: 'string' };
        }

        if (/^list\.\d+\.title$/.test(keyPath)) {
          return { name: 'title', widget: 'string' };
        }

        if (/^list\.\d+\.optionalObject\.foo$/.test(keyPath)) {
          return { name: 'foo', widget: 'string' };
        }

        if (/^list\.\d+\.optionalObject$/.test(keyPath)) {
          return optionalObjectField;
        }

        return { name: keyPath, widget: 'string' };
      },
    );

    isFieldRequired.mockImplementation(
      (/** @type {any} */ { fieldConfig }) => fieldConfig.required !== false,
    );

    /** @type {any} */
    const draft = {
      collectionName: 'posts',
      collection: {
        _file: { format: 'json' },
        _i18n: { canonicalSlug: { key: '' } },
      },
      fields: [
        {
          name: 'list',
          widget: 'list',
          types: [
            {
              name: 'my-type',
              fields: [{ name: 'title', widget: 'string' }, optionalObjectField],
            },
          ],
        },
      ],
      isIndexFile: false,
    };

    const valueMap = {
      'list.0.type': 'my-type',
      'list.0.title': 'Item without optional object',
      'list.0.optionalObject': null,
      'list.0.optionalObject.foo': '',
    };

    const result = serializeContent({ draft, locale: 'en', valueMap });

    // The empty optional object and its empty children should be omitted
    expect(result).toEqual({
      list: [{ type: 'my-type', title: 'Item without optional object' }],
    });
  });
});

describe('wildcardKeyPathRegexCache (within serializeContent)', () => {
  test('should produce consistent ordering across two serialize calls for the same wildcard field', () => {
    // serializeContent calls finalizeContent which builds and caches the wildcard regex.
    // Running it twice exercises the cache-hit path.
    const draft = /** @type {any} */ ({
      collection: {
        _file: { format: 'yaml-frontmatter' },
        _i18n: { canonicalSlug: { key: 'slug' } },
      },
      collectionName: 'blog',
      collectionFile: null,
      fields: [
        // A list field whose keyPath ends up containing a wildcard after createKeyPathList
        // expansion
        { name: 'tags.*', widget: 'string' },
      ],
      isIndexFile: false,
    });

    const valueMap = { 'tags.0': 'js', 'tags.1': 'svelte' };
    const result1 = serializeContent({ draft, locale: 'en', valueMap: { ...valueMap } });
    const result2 = serializeContent({ draft, locale: 'en', valueMap: { ...valueMap } });

    expect(result1).toEqual(result2);
  });
});

describe('List field stored as a map (within serializeContent)', () => {
  /**
   * Create a draft with the given fields.
   * @param {any[]} fields Fields.
   * @param {string} [format] File format.
   * @returns {any} Draft.
   */
  const createDraft = (fields, format = 'yaml') => ({
    collectionName: 'references',
    collection: { _file: { format }, _i18n: { canonicalSlug: { key: '' } } },
    fields,
    isIndexFile: false,
  });

  const listField = {
    name: 'references',
    widget: 'list',
    map_key_field: 'key',
    fields: [
      { name: 'key', widget: 'string' },
      { name: 'title', widget: 'string' },
    ],
  };

  const valueMap = {
    'references.0.key': 'harry',
    'references.0.title': 'Harry',
    'references.1.key': 'ron',
    'references.1.title': 'Ron',
  };

  test('saves the items as a map in the list order', () => {
    const result = serializeContent({
      draft: createDraft([{ name: 'title', widget: 'string' }, listField]),
      locale: 'en',
      valueMap: { title: 'Hello', ...valueMap },
    });

    expect(result).toEqual({
      title: 'Hello',
      references: { harry: { title: 'Harry' }, ron: { title: 'Ron' } },
    });
    expect(Object.keys(result.references)).toEqual(['harry', 'ron']);
  });

  test('saves a top-level list as a map, even in a TOML file', () => {
    const fields = [{ ...listField, root: true }];
    const expected = { harry: { title: 'Harry' }, ron: { title: 'Ron' } };

    expect(serializeContent({ draft: createDraft(fields), locale: 'en', valueMap })).toEqual(
      expected,
    );
    expect(
      serializeContent({ draft: createDraft(fields, 'toml'), locale: 'en', valueMap }),
    ).toEqual(expected);
  });

  test('still ignores the `root` option of a list not stored as a map in a TOML file', () => {
    const { map_key_field: _, ...arrayListField } = listField;
    const fields = [{ ...arrayListField, root: true }];

    expect(
      serializeContent({ draft: createDraft(fields, 'toml'), locale: 'en', valueMap }),
    ).toEqual({
      references: [
        { key: 'harry', title: 'Harry' },
        { key: 'ron', title: 'Ron' },
      ],
    });
  });

  test('saves an empty top-level list as an empty map', () => {
    const fields = [{ ...listField, root: true }];

    expect(serializeContent({ draft: createDraft(fields), locale: 'en', valueMap: {} })).toEqual(
      {},
    );
  });
});

describe('Null values in TOML output (within serializeContent)', () => {
  /**
   * Create a draft with the given fields.
   * @param {any[]} fields Fields.
   * @param {string} format File format.
   * @returns {any} Draft.
   */
  const createDraft = (fields, format) => ({
    collectionName: 'posts',
    collection: { _file: { format }, _i18n: { canonicalSlug: { key: '' } } },
    fields,
    isIndexFile: false,
  });

  /**
   * Serialize the given content and format it as the file is saved.
   * @param {any[]} fields Fields.
   * @param {Record<string, any>} valueMap Flattened entry content.
   * @param {string} format File format.
   * @returns {Promise<string>} File data.
   */
  const save = (fields, valueMap, format) =>
    formatEntryFile({
      content: serializeContent({ draft: createDraft(fields, format), locale: 'en', valueMap }),
      _file: /** @type {any} */ ({
        format,
        fmDelimiters: format === 'toml-frontmatter' ? ['+++', '+++'] : undefined,
      }),
    });

  const fields = [
    { name: 'title', widget: 'string' },
    // An empty optional integer field stores `null`
    { name: 'numbers', widget: 'list', field: { widget: 'number', value_type: 'int' } },
  ];

  const valueMap = { title: 'Hello', 'numbers.0': 1, 'numbers.1': null, 'numbers.2': 3 };

  test('drops a null list item in a TOML file', async () => {
    expect(
      serializeContent({ draft: createDraft(fields, 'toml'), locale: 'en', valueMap }),
    ).toEqual({ title: 'Hello', numbers: [1, 3] });
    await expect(save(fields, valueMap, 'toml')).resolves.toBe(
      'title = "Hello"\nnumbers = [ 1, 3 ]\n',
    );
  });

  test('drops a null list item in TOML front matter', async () => {
    await expect(save(fields, valueMap, 'toml-frontmatter')).resolves.toBe(
      '+++\ntitle = "Hello"\nnumbers = [ 1, 3 ]\n+++\n',
    );
  });

  test('keeps a null list item in YAML and JSON', async () => {
    await expect(save(fields, valueMap, 'yaml')).resolves.toBe(
      'title: Hello\nnumbers:\n  - 1\n  - null\n  - 3\n',
    );
    await expect(save(fields, valueMap, 'json')).resolves.toBe(
      '{\n  "title": "Hello",\n  "numbers": [\n    1,\n    null,\n    3\n  ]\n}\n',
    );
  });

  test('drops a null object property in TOML as before', async () => {
    await expect(save(fields, { title: null, 'numbers.0': 1 }, 'toml')).resolves.toBe(
      'numbers = [ 1 ]\n',
    );
  });

  test('drops null values in nested lists and in objects in a list', async () => {
    const nestedFields = [{ name: 'items', widget: 'list' }];

    await expect(
      save(
        nestedFields,
        {
          'items.0.tags.0': 'a',
          'items.0.tags.1': null,
          'items.0.tags.2': 'b',
          // An object in a nested list is written as an inline table
          'items.0.grid.0.0.x': null,
          'items.0.grid.0.0.y': 1,
          'items.0.grid.0.1': undefined,
          'items.0.note': null,
          'items.1': null,
        },
        'toml',
      ),
    ).resolves.toBe('[[items]]\ngrid = [ [ { y = 1 } ] ]\ntags = [ "a", "b" ]\n');
  });

  test('drops an empty item of a list of dates in TOML', async () => {
    const { TomlDate: TomlDateClass } = await vi.importActual('smol-toml');

    getField.mockImplementation(({ keyPath }) => ({
      name: keyPath,
      widget: keyPath.startsWith('dates.') ? 'datetime' : 'string',
    }));

    // A wildcard key path stands for the list items, which an empty date field saves as nothing
    const dateFields = [{ name: 'dates.*', widget: 'datetime', required: false }];
    const dateValueMap = { 'dates.0': '2024-01-02', 'dates.1': '', 'dates.2': '2024-03-04' };

    try {
      const content = serializeContent({
        draft: createDraft(dateFields, 'toml'),
        locale: 'en',
        valueMap: { ...dateValueMap },
      });

      // A date is still a native TOML date
      expect(content.dates).toHaveLength(2);
      expect(content.dates[0]).toBeInstanceOf(TomlDateClass);
      await expect(save(dateFields, { ...dateValueMap }, 'toml')).resolves.toBe(
        'dates = [ 2024-01-02, 2024-03-04 ]\n',
      );
    } finally {
      getField.mockImplementation(({ keyPath }) => ({ name: keyPath, widget: 'string' }));
    }
  });
});
