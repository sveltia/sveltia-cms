import { describe, expect, test, vi } from 'vitest';

import { checkFieldConditions } from './condition';

vi.mock('@sveltia/i18n', () => ({
  _: vi.fn((key, options) => `${key}${JSON.stringify(options?.values ?? {})}`),
  locale: { current: 'en-US' },
}));

/**
 * Check a configuration with a singleton of the given fields.
 * @param {any[]} fields Fields.
 * @returns {string[]} Errors.
 */
const check = (fields) => {
  const collectors = /** @type {any} */ ({ errors: new Set(), warnings: new Set() });

  checkFieldConditions(
    /** @type {any} */ ({ singletons: [{ name: 's', file: 's.yml', fields }] }),
    collectors,
  );

  return [...collectors.errors];
};

/**
 * @param field
 */
/**
 * Make a rule.
 * @param {string} field Field name.
 * @returns {any} Rule.
 */
const eq = (field) => ({ field, eq: 1 });

describe('checkFieldConditions', () => {
  test('accepts valid conditions', () => {
    expect(
      check([
        { name: 'type' },
        { name: 'o', widget: 'object', fields: [{ name: 'a' }] },
        { name: 'b', condition: eq('o.a') },
        { name: 'c', condition: { any: [eq('type'), eq('o')] } },
        {
          name: 'items',
          widget: 'list',
          fields: [{ name: 'kind' }, { name: 'd', condition: eq('kind') }],
        },
        {
          name: 'blocks',
          widget: 'list',
          types: [
            { name: 't', fields: [{ name: 'e', condition: eq('type') }] },
            { name: 'u' },
            null,
          ],
        },
        { name: 'tags', widget: 'list', field: { name: 'tag', condition: eq('type') } },
        { name: 'whole', condition: eq('items') },
        {
          name: 'hero',
          widget: 'object',
          types: [
            { name: 'x', fields: [{ name: 'size' }] },
            { name: 'y', fields: [{ name: 'size' }] },
          ],
        },
        { name: 'f', condition: eq('hero.size') },
        { name: 'plain', widget: 'object', types: 'bad' },
        null,
        { widget: 'string' },
      ]),
    ).toEqual([]);
  });

  test('skips holders without fields or conditions', () => {
    expect(check(/** @type {any} */ ('a'))).toEqual([]);
    expect(check([{ name: 'a' }])).toEqual([]);
  });

  test.each([
    [{ field: 'nope', eq: 1 }, 'condition_unknown_field'],
    [{ field: 'o.nope', eq: 1 }, 'condition_unknown_field'],
    [{ field: 'o.nope.deeper', eq: 1 }, 'condition_unknown_field'],
    [{ field: 'a.b', eq: 1 }, 'condition_unknown_field'],
    [{ field: 'o.*', eq: 1 }, 'condition_wildcard'],
    [{ field: 'items.a', eq: 1 }, 'condition_list_path'],
    [{ field: 'a', pattern: '(' }, 'invalid_regex'],
    [{ field: 'a' }, 'condition_no_operator'],
    [[], 'condition_list'],
  ])('reports %j', (condition, strKey) => {
    const errors = check([
      { name: 'a' },
      { name: 'o', widget: 'object', fields: [{ name: 'p' }] },
      { name: 'items', widget: 'list', fields: [{ name: 'a' }] },
      { name: 'x', condition },
    ]);

    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain(strKey);
  });

  test('leaves mistakes the schema reports to it', () => {
    expect(check([{ name: 'x', condition: 'a' }])).toEqual([]);
    expect(check([{ name: 'x', condition: { field: 1, eq: 1 } }])).toHaveLength(1);
  });

  /**
   * Get the chains of the circular references reported.
   * @param {any[]} fields Fields.
   * @returns {string[]} Chains.
   */
  const chains = (fields) =>
    check(fields)
      .filter((error) => error.includes('circular_condition'))
      .map((error) => /"path":"(.*?)"/.exec(error)?.[1] ?? '');

  test('reports a field depending on itself', () => {
    expect(chains([{ name: 'x', condition: eq('x') }])).toEqual(['x → x']);
  });

  test('reports mutually exclusive and longer cycles once', () => {
    expect(
      chains([
        { name: 'columns', condition: eq('display') },
        { name: 'display', condition: eq('columns') },
      ]),
    ).toEqual(['columns → display → columns']);
    expect(
      chains([
        { name: 'a', condition: eq('b') },
        { name: 'b', condition: eq('c') },
        { name: 'c', condition: eq('a') },
        { name: 'd', condition: eq('a') },
      ]),
    ).toEqual(['a → b → c → a']);
  });

  test('reports a dependency on a subfield or a parent', () => {
    expect(
      chains([
        {
          name: 'o',
          widget: 'object',
          condition: eq('o.p'),
          fields: [{ name: 'p' }],
        },
      ]),
    ).toEqual(['o → o.p → o']);
    expect(
      chains([
        {
          name: 'p',
          widget: 'object',
          condition: eq('a'),
          fields: [{ name: 'q' }],
        },
        { name: 'a', condition: eq('p.q') },
      ]),
    ).toEqual(['p → a → p.q → p']);
    expect(
      chains([
        {
          name: 'p',
          widget: 'object',
          condition: eq('a'),
          fields: [{ name: 'q', condition: eq('p') }],
        },
        { name: 'a' },
      ]),
    ).toEqual(['p.q → p → p.q']);
  });

  test('walks each variable type and list item separately', () => {
    expect(
      chains([
        {
          name: 'blocks',
          widget: 'list',
          types: [{ name: 'big', fields: [{ name: 'x', condition: eq('x') }] }],
        },
        { name: 'tags', widget: 'list', field: { name: 'tag', condition: eq('tag') } },
      ]),
    ).toEqual(['blocks.*<big>.x → blocks.*<big>.x', 'tags.* → tags.*']);
  });
});
