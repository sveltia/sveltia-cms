import { describe, expect, test, vi } from 'vitest';

import { forEachNamedItem } from './named-items';

const { mockCheckName } = vi.hoisted(() => ({
  mockCheckName: vi.fn(({ name }) => name !== 'invalid'),
}));

vi.mock('$lib/services/config/parser/utils/validator', () => ({ checkName: mockCheckName }));

const collectors = /** @type {any} */ ({ errors: new Set(), warnings: new Set() });

describe('forEachNamedItem()', () => {
  test('parses each item with a valid name, in its own context', () => {
    const parse = vi.fn();
    const items = [{ name: 'a' }, { name: 'invalid' }, { name: 'b' }];

    forEachNamedItem(
      { items, strKeyBase: 'field_name', collectors },
      ({ name }) => /** @type {any} */ ({ name }),
      parse,
    );

    expect(parse.mock.calls).toEqual([
      [{ name: 'a' }, { name: 'a' }],
      [{ name: 'b' }, { name: 'b' }],
    ]);
    // The name counts are shared by the items of the list, and the index is that of the list
    expect(mockCheckName).toHaveBeenCalledTimes(3);
    expect(mockCheckName).toHaveBeenNthCalledWith(3, {
      name: 'b',
      index: 2,
      nameCounts: mockCheckName.mock.calls[0][0].nameCounts,
      strKeyBase: 'field_name',
      context: { name: 'b' },
      collectors,
    });
  });

  test('skips anything but a list, and the items that aren’t objects', () => {
    const parse = vi.fn();
    const getContext = vi.fn(() => /** @type {any} */ ({}));

    forEachNamedItem({ items: 'a', strKeyBase: 'field_name', collectors }, getContext, parse);
    forEachNamedItem(
      { items: ['a', 1, null, ['b']], strKeyBase: 'field_name', collectors },
      getContext,
      parse,
    );

    expect(getContext).not.toHaveBeenCalled();
    expect(mockCheckName).not.toHaveBeenCalled();
    expect(parse).not.toHaveBeenCalled();
  });

  test('skips the dividers only when asked to', () => {
    const parse = vi.fn();
    const items = [{ divider: true }, { name: 'a' }];
    const getContext = vi.fn(() => /** @type {any} */ ({}));

    forEachNamedItem(
      { items, strKeyBase: 'collection_name', collectors, skipDividers: true },
      getContext,
      parse,
    );

    expect(mockCheckName).toHaveBeenCalledTimes(1);
    expect(parse).toHaveBeenCalledTimes(1);

    forEachNamedItem({ items, strKeyBase: 'field_name', collectors }, getContext, parse);

    expect(mockCheckName).toHaveBeenCalledTimes(3);
  });
});
