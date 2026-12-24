import { describe, expect, test } from 'vitest';

import { readTemplateValues } from './values';

/**
 * @import { Field } from '$lib/types/public';
 */

/** @type {Field[]} */
const fields = [
  { name: 'title', widget: 'string' },
  { name: 'tags', widget: 'list' },
  { name: 'seo', widget: 'object', fields: [{ name: 'image', widget: 'image' }] },
];

describe('readTemplateValues()', () => {
  test('flattens the values of the collection fields only', () => {
    expect(
      readTemplateValues({ seo: { image: 'a.jpg' }, title: 'Hello', unknown: 'x' }, fields),
    ).toEqual({ names: ['title', 'seo'], values: { title: 'Hello', 'seo.image': 'a.jpg' } });
  });

  test('doesn’t share objects with the template', () => {
    /** @type {any} */
    const rawContent = { tags: [] };
    const { values } = readTemplateValues(rawContent, fields);

    expect(values.tags).toEqual([]);
    expect(values.tags).not.toBe(rawContent.tags);
  });

  test('gives nothing without valid content', () => {
    const empty = { names: [], values: {} };

    expect(readTemplateValues(undefined, fields)).toEqual(empty);
    expect(readTemplateValues(/** @type {any} */ (['a']), fields)).toEqual(empty);
  });
});
