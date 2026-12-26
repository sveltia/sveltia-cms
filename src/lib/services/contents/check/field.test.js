// @vitest-environment happy-dom
import { describe, expect, test } from 'vitest';

import { setUpCheck } from '$lib/test/content-check';

import { getFlagMessage, isFieldExpected, isShown, isValueExpected } from './field';

/** @type {any[]} */
const fields = [
  { name: 'kind', widget: 'string' },
  { name: 'url', widget: 'string', condition: { field: 'kind', value: 'link' } },
  { name: 'secret', widget: 'hidden' },
  { name: 'total', widget: 'compute', value: '{{fields.kind}}' },
  { name: 'note', widget: 'string', required: false },
  { name: 'plain' },
];

describe('field', () => {
  test('getFlagMessage() returns the localized message', async () => {
    await setUpCheck(fields, {});

    expect(getFlagMessage('valueMissing', fields[0])).toBe('This field is required.');
  });

  test('isShown() follows the condition option', async () => {
    const { context } = await setUpCheck(fields, { kind: 'text' });

    expect(isShown(context, 'kind')).toBe(true);
    expect(isShown(context, 'url')).toBe(false);
  });

  test('isValueExpected()', async () => {
    const { context } = await setUpCheck(fields, { kind: 'link' });

    /**
     * Check a field by its position.
     * @param {number} index Position.
     * @returns {boolean} Result.
     */
    const check = (index) =>
      isValueExpected(context, { fieldConfig: fields[index], keyPath: fields[index].name });

    expect([0, 1, 2, 3, 4, 5].map(check)).toEqual([true, true, false, false, false, true]);
  });

  test('isFieldExpected() looks into objects', async () => {
    const { context } = await setUpCheck(fields, { kind: 'link' });

    /**
     * Check an Object field.
     * @param {Record<string, any>} options Field options.
     * @returns {boolean} Result.
     */
    const check = (options) =>
      isFieldExpected(context, {
        fieldConfig: /** @type {any} */ ({ name: 'o', widget: 'object', ...options }),
        keyPath: 'o',
      });

    expect(check({ fields: [{ name: 'a' }] })).toBe(true);
    expect(check({ fields: [{ name: 'a', required: false }] })).toBe(false);
    expect(check({ required: false, fields: [{ name: 'a' }] })).toBe(false);
    expect(check({ types: [{ name: 'a' }] })).toBe(true);
    expect(isFieldExpected(context, { fieldConfig: fields[0], keyPath: 'kind' })).toBe(true);
  });
});
