import { describe, expect, test } from 'vitest';

import { expandImageField } from '$lib/services/config/image-fields';

import { checkImageProperties } from './image';

/**
 * Check a field.
 * @param {any} config Expanded field.
 * @returns {string[]} Errors.
 */
const check = (config) => {
  const collectors = /** @type {any} */ ({ errors: new Set(), warnings: new Set() });

  checkImageProperties({ config, context: {}, collectors });

  return [...collectors.errors];
};

/**
 * Check the `fields` option.
 * @param {any[]} fields Option.
 * @returns {string[]} Errors.
 */
const checkFields = (fields) => check(expandImageField({ name: 'cover', widget: 'image', fields }));

describe('checkImageProperties()', () => {
  test('accepts valid properties, and any other field', () => {
    expect(checkFields(['src', { name: 'text', property: 'alt' }])).toEqual([]);
    expect(check({ name: 'title' })).toEqual([]);
  });

  test('reports an unknown name, but not what the JSON schema reports', () => {
    expect(checkFields(['src', { name: 'foo' }])).toHaveLength(1);
    expect(checkFields(['src', 'foo', {}, 1, { name: 'foo', property: 'bar' }])).toEqual([]);
  });

  test('checks the properties of a video', () => {
    /**
     * Check the `fields` option of a Video field.
     * @param {any[]} fields Option.
     * @returns {string[]} Errors.
     */
    const checkVideo = (fields) =>
      check(expandImageField({ name: 'clip', widget: 'video', fields }));

    expect(checkVideo(['src', 'title', { name: 'length', property: 'duration' }])).toEqual([]);
    expect(checkVideo(['src', { name: 'alt' }])).toEqual([
      expect.stringContaining('video_unknown_property'),
    ]);
    expect(checkVideo(['title'])).toHaveLength(1);
  });

  test('warns about a property AI can’t generate', () => {
    /**
     * Get the warnings.
     * @param {any[]} fields `fields` option.
     * @returns {string[]} Warnings.
     */
    const getWarnings = (fields) => {
      const collectors = /** @type {any} */ ({ errors: new Set(), warnings: new Set() });
      const config = expandImageField({ name: 'cover', widget: 'image', fields });

      checkImageProperties({ config, context: {}, collectors });

      return [...collectors.warnings];
    };

    expect(
      getWarnings(['src', { name: 'alt', use_ai: true }, { name: 'focus', use_ai: true }]),
    ).toEqual([]);
    expect(
      getWarnings(['src', { name: 'title', use_ai: true }, { name: 'width', use_ai: false }]),
    ).toHaveLength(1);
  });

  test('reports a repeated property and a missing source', () => {
    expect(checkFields(['src', { name: 'url', property: 'src' }])).toHaveLength(1);
    expect(checkFields(['alt'])).toHaveLength(1);
    expect(checkFields([])).toHaveLength(1);
  });

  test('reports a default value of the wrong shape', () => {
    /**
     * Check the `default` option.
     * @param {Record<string, any>} options Options.
     * @returns {string[]} Errors.
     */
    const checkDefault = (options) =>
      check(expandImageField({ name: 'cover', widget: 'image', fields: ['src'], ...options }));

    expect(checkDefault({ default: '/a.jpg' })).toEqual([]);
    expect(checkDefault({ multiple: true, default: ['/a.jpg'] })).toEqual([]);
    expect(checkDefault({ default: ['/a.jpg'] })).toHaveLength(1);
    expect(checkDefault({ multiple: true, default: '/a.jpg' })).toHaveLength(1);
  });
});
