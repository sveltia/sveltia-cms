import { describe, expect, test, vi } from 'vitest';

import { expandSeoField } from '$lib/services/config/seo-fields';

import { checkSeoProperties } from './seo';

const mockAddMessage = vi.hoisted(() => vi.fn());

vi.mock('$lib/services/config/parser/utils/validator', () => ({ addMessage: mockAddMessage }));

/**
 * Check a field.
 * @param {any} config Expanded field.
 * @returns {[string, string][]} Key and property name of each error.
 */
const check = (config) => {
  const collectors = /** @type {any} */ ({});

  mockAddMessage.mockClear();
  checkSeoProperties({ config, context: {}, collectors });

  return mockAddMessage.mock.calls.map(([{ strKey, values }]) => [strKey, values.name]);
};

/**
 * Check the `fields` option.
 * @param {any[]} fields Option.
 * @returns {[string, string][]} Errors.
 */
const checkFields = (fields) => check(expandSeoField({ name: 'seo', widget: 'seo', fields }));

describe('checkSeoProperties()', () => {
  test('accepts valid properties, ordinary fields and any other field', () => {
    expect(
      checkFields([
        { name: 'metaTitle', property: 'title', length: [0, 60] },
        { name: 'description', length: false },
        { name: 'title', widget: 'string' },
      ]),
    ).toEqual([]);
    expect(check({ name: 'title' })).toEqual([]);
  });

  test('reports an unknown name, but not what the JSON schema reports', () => {
    expect(checkFields([{ name: 'foo' }])).toEqual([['seo_unknown_property', 'foo']]);
    expect(checkFields(['foo', {}, 1, { name: 'foo', property: 'bar' }])).toEqual([]);
  });

  test('reports a repeated property', () => {
    expect(checkFields(['title', { name: 'metaTitle', property: 'title' }])).toEqual([
      ['seo_duplicate_property', 'title'],
    ]);
  });

  test('reports an invalid range, but not what the JSON schema reports', () => {
    expect(
      checkFields([
        { name: 'title', length: [60, 50] },
        { name: 'description', length: 'long' },
      ]),
    ).toEqual([['seo_invalid_length', 'title']]);
  });

  test('warns of the `use_ai` option of a property that can’t be written by an AI model', () => {
    expect(
      checkFields([
        { name: 'title', use_ai: true },
        { name: 'canonical', use_ai: true },
        { name: 'keywords', use_ai: false },
      ]),
    ).toEqual([['seo_ai_unsupported_property', 'canonical']]);
    expect(mockAddMessage.mock.calls[0][0].type).toBe('warning');
  });
});
