/* eslint-disable jsdoc/require-jsdoc */

import { beforeEach, describe, expect, test, vi } from 'vitest';

import { loadImmutable } from '$lib/services/api/immutable';
import { customFieldTypeRegistry } from '$lib/services/api/registries';
import { getDefaultValues } from '$lib/services/contents/draft/defaults';
import { resetField } from '$lib/services/contents/draft/update/reset';

import { getDefaultValueMap, prepareCustomFieldDefaults } from './defaults';

// The library is loaded from the CDN at runtime; hand the real module to the code under test
vi.mock('$lib/services/api/immutable', async () => {
  const immutable = /** @type {typeof import('immutable')} */ (await vi.importActual('immutable'));

  return {
    /**
     * Get the preloaded Immutable module.
     * @returns {typeof import('immutable')} Immutable module.
     */
    getImmutable: () => immutable,
    loadImmutable: vi.fn(async () => immutable),
    preloadImmutable: vi.fn(),
    immutableLoaded: { current: true },
  };
});

/**
 * Control component.
 * @type {any}
 */
const control = () => null;

/**
 * Get the default value map for a field of the given configuration.
 * @param {Record<string, any>} fieldConfig Field configuration, except the name.
 * @param {string} [dynamicValue] Dynamic default value.
 * @returns {Record<string, any>} Default value map.
 */
const getMap = (fieldConfig, dynamicValue) =>
  getDefaultValueMap({
    fieldConfig: /** @type {any} */ ({ name: 'field', ...fieldConfig }),
    keyPath: 'field',
    locale: 'en',
    defaultLocale: 'en',
    dynamicValue,
  });

beforeEach(() => {
  customFieldTypeRegistry.clear();
});

describe('getDefaultValueMap()', () => {
  test.each([5, 0, false, 'text'])('should use the value of the field type (%s)', (value) => {
    customFieldTypeRegistry.set('rating', { control, default: value });

    expect(getMap({ widget: 'rating' })).toEqual({ field: value });
  });

  test('should call a function with the field configuration as an Immutable Map', () => {
    customFieldTypeRegistry.set('rating', {
      control,
      default: (/** @type {any} */ field) => field.get('min', 1),
    });

    expect(getMap({ widget: 'rating' })).toEqual({ field: 1 });
    expect(getMap({ widget: 'rating', min: 3 })).toEqual({ field: 3 });
  });

  test('should prefer the `default` option of the field, even if it’s empty', () => {
    const getDefault = vi.fn(() => 5);

    customFieldTypeRegistry.set('rating', { control, default: getDefault });

    expect(getMap({ widget: 'rating', default: 2 })).toEqual({ field: 2 });
    expect(getMap({ widget: 'rating', default: 0 })).toEqual({ field: 0 });
    expect(getMap({ widget: 'rating', default: null })).toEqual({ field: '' });
    // This is how the editor clears a field
    expect(getMap({ widget: 'rating', default: undefined })).toEqual({ field: '' });
    expect(getDefault).not.toHaveBeenCalled();
  });

  test('should prefer a dynamic value', () => {
    customFieldTypeRegistry.set('rating', { control, default: 5 });

    expect(getMap({ widget: 'rating', default: 2 }, '3')).toEqual({ field: '3' });
  });

  test('should leave the field empty without a default value', () => {
    customFieldTypeRegistry.set('rating', { control });
    customFieldTypeRegistry.set('nothing', { control, default: () => undefined });

    expect(getMap({ widget: 'rating' })).toEqual({ field: '' });
    expect(getMap({ widget: 'nothing' })).toEqual({ field: '' });
  });

  test('should log an error thrown by a function and leave the field empty', () => {
    const error = new Error('Broken');
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

    customFieldTypeRegistry.set('broken', {
      control,
      default: () => {
        throw error;
      },
    });

    expect(getMap({ widget: 'broken' })).toEqual({ field: '' });
    expect(consoleError).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('broken'), error);
    consoleError.mockRestore();
  });

  test('should reject an async function', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

    customFieldTypeRegistry.set('async', {
      control,
      // Vitest fails the run if the rejection is left unhandled
      default: async () => {
        throw new Error('Offline');
      },
    });

    expect(getMap({ widget: 'async' })).toEqual({ field: '' });
    expect(consoleError).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('async'),
      expect.any(TypeError),
    );
    consoleError.mockRestore();
  });

  test('should flatten an object or array', () => {
    customFieldTypeRegistry.set('tags', { control, default: ['a', 'b'] });
    customFieldTypeRegistry.set('empty', { control, default: [] });
    customFieldTypeRegistry.set('photo', { control, default: { size: { width: 10 } } });

    expect(getMap({ widget: 'tags' })).toEqual({ field: [], 'field.0': 'a', 'field.1': 'b' });
    expect(getMap({ widget: 'empty' })).toEqual({ field: [] });
    expect(getMap({ widget: 'photo' })).toEqual({ field: {}, 'field.size.width': 10 });
    expect(getMap({ widget: 'tags', default: ['c'] })).toEqual({ field: [], 'field.0': 'c' });
  });

  test('should not share an object or array between fields', () => {
    const defaultValue = { items: [] };

    customFieldTypeRegistry.set('photo', { control, default: defaultValue });

    const map = getMap({ widget: 'photo' });

    expect(map).toEqual({ field: {}, 'field.items': [] });
    expect(map['field.items']).not.toBe(defaultValue.items);
    expect(map['field.items']).not.toBe(getMap({ widget: 'photo' })['field.items']);
  });

  test('should convert an Immutable collection to a plain one', () => {
    customFieldTypeRegistry.set('tags', {
      control,
      default: (/** @type {any} */ field) => field.get('options'),
    });
    customFieldTypeRegistry.set('nested', {
      control,
      default: (/** @type {any} */ field) => ({ tags: field.get('options') }),
    });

    const options = ['a', 'b'];

    expect(getMap({ widget: 'tags', options })).toEqual({
      field: [],
      'field.0': 'a',
      'field.1': 'b',
    });
    expect(getMap({ widget: 'nested', options })).toEqual({
      field: {},
      'field.tags.0': 'a',
      'field.tags.1': 'b',
    });
  });

  test('should use the default value of the field type whose control is reused', () => {
    customFieldTypeRegistry.set('rating', { control, default: 5 });
    customFieldTypeRegistry.set('stars', { control: 'rating' });
    customFieldTypeRegistry.set('hearts', { control: 'stars', default: 3 });
    customFieldTypeRegistry.set('blank', { control: 'stars', default: null });
    customFieldTypeRegistry.set('unknown', { control: 'missing' });

    expect(getMap({ widget: 'stars' })).toEqual({ field: 5 });
    expect(getMap({ widget: 'hearts' })).toEqual({ field: 3 });
    expect(getMap({ widget: 'blank' })).toEqual({ field: '' });
    expect(getMap({ widget: 'unknown' })).toEqual({ field: '' });
  });

  test('should handle field types referencing each other', () => {
    customFieldTypeRegistry.set('a', { control: 'b' });
    customFieldTypeRegistry.set('b', { control: 'a' });

    expect(getMap({ widget: 'a' })).toEqual({ field: '' });
  });

  test('should apply to new entries, including the subfields of an object', () => {
    customFieldTypeRegistry.set('rating', { control, default: 5 });

    expect(
      getDefaultValues({
        fields: /** @type {any[]} */ ([
          { name: 'score', widget: 'rating' },
          { name: 'meta', widget: 'object', fields: [{ name: 'score', widget: 'rating' }] },
          {
            name: 'extra',
            widget: 'object',
            required: false,
            fields: [{ name: 'score', widget: 'rating' }],
          },
        ]),
        locale: 'en',
        defaultLocale: 'en',
      }),
    ).toEqual({ score: 5, 'meta.score': 5, extra: null });
  });
});

describe('with the rest of the draft functions', () => {
  test('should use the localized default value of the field over that of the field type', () => {
    customFieldTypeRegistry.set('rating', { control, default: 5 });

    const fields = /** @type {any[]} */ ([
      { name: 'score', widget: 'rating', i18n: true, default_localized: { de: 3 } },
    ]);

    expect(getDefaultValues({ fields, locale: 'de', defaultLocale: 'en' })).toEqual({ score: 3 });
    expect(getDefaultValues({ fields, locale: 'en', defaultLocale: 'en' })).toEqual({ score: 5 });
  });

  test('should clear a field, or restore the default value of the field type', () => {
    customFieldTypeRegistry.set('tags', { control, default: ['a', 'b'] });

    const currentValues = { en: { tags: [], 'tags.0': 'c' } };

    const draft = /** @type {any} */ ({
      collectionName: 'posts',
      defaultLocale: 'en',
      currentValues,
    });

    const fieldConfig = /** @type {any} */ ({ name: 'tags', widget: 'tags' });
    const args = { draft, fieldConfig, keyPath: 'tags', locale: 'en' };

    resetField(args);
    expect(currentValues.en).toEqual({ tags: '' });

    resetField({ ...args, restore: true });
    expect(currentValues.en).toEqual({ tags: [], 'tags.0': 'a', 'tags.1': 'b' });
  });
});

describe('prepareCustomFieldDefaults()', () => {
  test('should load Immutable.js only if there is a function', async () => {
    customFieldTypeRegistry.set('rating', { control, default: 5 });
    await prepareCustomFieldDefaults();
    expect(loadImmutable).not.toHaveBeenCalled();

    customFieldTypeRegistry.set('stars', { control, default: () => 5 });
    await prepareCustomFieldDefaults();
    expect(loadImmutable).toHaveBeenCalledOnce();
  });

  test('should not fail if Immutable.js can’t be loaded', async () => {
    customFieldTypeRegistry.set('stars', { control, default: () => 5 });
    vi.mocked(loadImmutable).mockRejectedValueOnce(new Error('Offline'));

    await expect(prepareCustomFieldDefaults()).resolves.toBeUndefined();
  });

  test('should stop waiting if the CDN doesn’t respond', async () => {
    vi.useFakeTimers();
    customFieldTypeRegistry.set('stars', { control, default: () => 5 });
    vi.mocked(loadImmutable).mockReturnValueOnce(new Promise(() => {}));

    const promise = prepareCustomFieldDefaults();

    await vi.advanceTimersByTimeAsync(5000);
    await expect(promise).resolves.toBeUndefined();
    vi.useRealTimers();
  });
});
