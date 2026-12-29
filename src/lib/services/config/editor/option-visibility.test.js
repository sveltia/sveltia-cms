import { beforeEach, describe, expect, test, vi } from 'vitest';

import { canNestForm, canShowOption } from './option-visibility';

const { mockGetRawConfigSchema } = vi.hoisted(() => ({ mockGetRawConfigSchema: vi.fn() }));

vi.mock('$lib/services/config/schema/loader', () => ({
  getRawConfigSchema: mockGetRawConfigSchema,
}));

beforeEach(() => {
  mockGetRawConfigSchema.mockReturnValue({
    definitions: {
      Item: { type: 'object', properties: { name: { type: 'string' } } },
      Wrapper: { type: 'object', properties: { default: { type: 'string' } } },
      Empty: { type: 'object', properties: {} },
    },
  });
});

/**
 * Check whether an option can be shown with the given value.
 * @param {Record<string, any>} input Input of the option.
 * @param {any} [value] Value.
 * @param {string[]} [chain] Definitions of the forms the option is in.
 * @returns {boolean} Result.
 */
const canShow = (input, value, chain = ['Form']) =>
  canShowOption(/** @type {any} */ ({ key: 'option', required: false, ...input }), {
    definitionName: 'Form',
    values: { option: value },
    chain,
  });

describe('canNestForm()', () => {
  test('takes a definition with something to show that isn’t one of the forms it’s in', () => {
    expect(canNestForm('Item', ['Form'])).toBe(true);
    expect(canNestForm('Item', ['Form', 'Item'])).toBe(false);
    expect(canNestForm('Empty', ['Form'])).toBe(false);
    expect(canNestForm(undefined, ['Form'])).toBe(false);
  });
});

describe('canShowOption()', () => {
  test('leaves out an option superseded by another one', () => {
    const option = /** @type {any} */ ({ key: 'collection', required: false, kind: 'string' });
    const context = { definitionName: 'RelationField', chain: ['RelationField'] };

    expect(canShowOption(option, { ...context, values: {} })).toBe(true);
    expect(canShowOption(option, { ...context, values: { collections: ['a'] } })).toBe(false);
  });

  test('shows any option left out of the configuration', () => {
    [
      { kind: 'string' },
      { kind: 'strings' },
      { kind: 'value' },
      { kind: 'values' },
      { kind: 'wrapped', definition: 'Wrapper', item: { kind: 'items', definition: 'Item' } },
      { kind: 'properties' },
      { kind: 'items', definition: 'Item' },
      { kind: 'pair' },
      { kind: 'number' },
      { kind: 'object', definition: 'Item' },
      { kind: 'choice', values: ['true'] },
    ].forEach((input) => {
      expect(canShow(input)).toBe(true);
    });
  });

  test('leaves out a value the input would change', () => {
    const wrapped = {
      kind: 'wrapped',
      definition: 'Wrapper',
      item: { kind: 'items', definition: 'Item' },
    };

    /** @type {[Record<string, any>, any, any][]} */
    const cases = [
      [{ kind: 'strings' }, ['a'], [{}]],
      [{ kind: 'value' }, 1, null],
      [{ kind: 'values' }, [1, 'a'], [null]],
      [{ kind: 'values', single: true }, 1, null],
      [wrapped, [{}], ['a']],
      [wrapped, { default: 'a' }, 'a'],
      [{ ...wrapped, item: { ...wrapped.item, text: true } }, ['a'], [1]],
      [{ kind: 'properties' }, ['a', {}], [1]],
      [{ kind: 'items', definition: 'Item' }, [{}], ['a']],
      [{ kind: 'items', definition: 'Item', text: true }, ['a', {}], [1]],
      [{ kind: 'pair' }, [1, 2], [1]],
      [{ kind: 'number' }, 1, '1'],
      [{ kind: 'object', definition: 'Item' }, {}, true],
      [{ kind: 'choice', values: ['true'], definition: 'Item' }, {}, 1],
    ];

    cases.forEach(([input, shown, hidden]) => {
      expect(canShow(input, shown)).toBe(true);
      expect(canShow(input, hidden)).toBe(false);
    });
  });

  test('leaves out an object that can’t get a form of its own', () => {
    const items = { kind: 'items', definition: 'Item' };
    const chain = ['Form', 'Item'];

    expect(canShow({ kind: 'object', definition: 'Item' }, {}, chain)).toBe(false);
    expect(canShow(items, [], chain)).toBe(false);
    expect(canShow({ kind: 'wrapped', definition: 'Wrapper', item: items }, [], chain)).toBe(false);
    expect(canShow({ kind: 'wrapped', definition: 'Empty', item: items }, [])).toBe(false);
    expect(canShow({ kind: 'wrapped', definition: 'Wrapper' }, [])).toBe(false);

    const choice = { kind: 'choice', values: ['true'], definition: 'Item' };

    expect(canShow(choice, {}, chain)).toBe(false);
    // Another value doesn’t need the form
    expect(canShow(choice, true, chain)).toBe(true);
  });
});
