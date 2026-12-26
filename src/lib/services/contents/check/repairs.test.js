// @vitest-environment happy-dom
import { describe, expect, test } from 'vitest';

import { setUpCheck } from '$lib/test/content-check';

import { reportRepairs } from './repairs';

/** @type {any[]} */
const fields = [
  { name: 'title' },
  { name: 'draft', widget: 'boolean', default: false },
  { name: 'optional', required: false, default: 'x' },
  { name: 'secret', widget: 'hidden', default: 'x' },
  { name: 'count', widget: 'number' },
  { name: 'author', widget: 'object', fields: [{ name: 'name' }] },
  { name: 'items', widget: 'list', fields: [{ name: 'name' }] },
  { name: 'kind' },
  { name: 'url', condition: { field: 'kind', value: 'link' } },
];

describe('reportRepairs()', () => {
  test('reports missing, converted and discarded values', async () => {
    const data = { title: 1, count: 'abc', items: ['x'], kind: 'text', url: 2 };
    const { context, content, collector } = await setUpCheck(fields, data);
    const before = structuredClone(content);
    const replaced = reportRepairs({ context, content, collector });

    collector.add('author.name', 'valueMissing', 'below a missing object');
    collector.add('items.0.name', 'valueMissing', 'below a discarded item');

    expect(content).toEqual(before);
    expect([...replaced].sort()).toEqual([
      'author',
      'count',
      'draft',
      'items.0',
      'optional',
      'secret',
    ]);
    expect(collector.getErrors(context.draft.fields)).toEqual([
      expect.objectContaining({ keyPath: 'title', type: 'typeMismatch' }),
      { keyPath: 'draft', type: 'valueMissing', message: 'This field is required.' },
      expect.objectContaining({ keyPath: 'count', type: 'typeMismatch' }),
      expect.objectContaining({ keyPath: 'author', type: 'valueMissing' }),
      expect.objectContaining({ keyPath: 'items.0', type: 'typeMismatch' }),
    ]);
  });

  test('accepts what the CMS leaves out or computes on save', async () => {
    const { context, content, collector } = await setUpCheck(
      [
        { name: 'title' },
        { name: 'seo', widget: 'seo' },
        { name: 'meta', widget: 'object', fields: [{ name: 'note', required: false }] },
        {
          name: 'outer',
          widget: 'object',
          fields: [{ name: 'inner', widget: 'object', fields: [{ name: 'name' }] }],
        },
        {
          name: 'block',
          widget: 'object',
          types: [{ name: 'text', widget: 'object', fields: [{ name: 'body' }] }],
        },
        {
          name: 'items',
          widget: 'list',
          fields: [{ name: 'position', widget: 'compute', value: '{{index}}' }],
        },
      ],
      { title: 'x', items: [{ position: 0 }] },
    );

    reportRepairs({ context, content, collector });

    // An object holding a required field, or whose type has to be chosen, can’t be left out
    expect(
      collector
        .getErrors(context.draft.fields)
        .map((/** @type {any} */ { keyPath, type }) => `${keyPath}:${type}`),
    ).toEqual(['outer:valueMissing', 'block:valueMissing']);
  });
});
