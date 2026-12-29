import { describe, expect, test, vi } from 'vitest';

import { getSidebarSections } from './sidebar';

vi.mock('@sveltia/i18n', () => ({
  /**
   * Translate a message as its key.
   * @param {string} key Message key.
   * @returns {string} Key.
   */
  _: (key) => key,
}));

/**
 * Get the sections as a compact list of headings and item IDs.
 * @param {any} config Configuration.
 * @param {object} [options] Options.
 * @returns {[string, string[]][]} Result.
 */
const summarize = (config, options = {}) =>
  getSidebarSections({ config, singletonListShown: false, ...options }).map(({ label, items }) => [
    label,
    items.map(({ id }) => id),
  ]);

const config = {
  _collectionGroups: [
    { name: 'about', label: 'About' },
    { name: 'empty', label: 'Empty' },
  ],
  collections: [
    { name: 'posts' },
    { divider: true },
    { name: 'team', _group: 'about' },
    { divider: false, _group: 'about' },
    { name: 'secret', hide: true, _group: 'about' },
    { name: 'hidden', hide: true, _group: 'empty' },
    { divider: true, _group: 'empty' },
    { name: 'stray', _group: 'unknown' },
  ],
  singletons: [{ name: 'site' }, { name: 'intro', _group: 'about' }],
};

describe('getSidebarSections()', () => {
  test('lists ungrouped collections, then each group, then ungrouped singletons', () => {
    expect(summarize(config)).toEqual([
      ['collections', ['collection:posts', 'divider:collection:1', 'collection:stray']],
      ['About', ['collection:team', 'divider:collection:3', 'file:intro']],
      ['files', ['file:site']],
    ]);
  });

  test('keeps the collections and files with the same name apart', () => {
    const { items } = getSidebarSections({
      config: /** @type {any} */ ({
        _collectionGroups: [{ name: 'a', label: 'A' }],
        collections: [{ name: 'x', _group: 'a' }],
        singletons: [{ name: 'x', _group: 'a' }],
      }),
      singletonListShown: false,
    })[0];

    expect(new Set(items.map(({ id }) => id)).size).toBe(2);
  });

  test('leaves out an empty section', () => {
    expect(
      summarize({ collections: [{ name: 'a', hide: true }, { divider: true }], singletons: [] }),
    ).toEqual([]);
    expect(summarize(undefined)).toEqual([]);
    expect(summarize({ singletons: [{ divider: true }] })).toEqual([]);
  });

  test('can leave singletons out', () => {
    const isSingletonListed = vi.fn(({ name }) => name !== 'intro');

    expect(summarize(config, { isSingletonListed })).toEqual([
      ['collections', expect.any(Array)],
      ['About', ['collection:team', 'divider:collection:3']],
      ['files', ['file:site']],
    ]);
  });

  test('lists the singletons as one item when they have a list of their own', () => {
    const sections = getSidebarSections({
      config: /** @type {any} */ ({
        collections: [],
        singletons: [{ name: 'a' }, { divider: true }, { name: 'b' }],
      }),
      singletonListShown: true,
    });

    expect(sections).toEqual([
      {
        id: 'collections',
        label: 'collections',
        items: [{ id: 'singleton-list', type: 'singleton-list', count: 2 }],
      },
    ]);
    expect(
      getSidebarSections({
        config: /** @type {any} */ ({ singletons: [{ divider: true }] }),
        singletonListShown: true,
      }),
    ).toEqual([]);
  });

  test('shows the groups anyway if one holds a singleton', () => {
    expect(
      summarize(
        {
          _collectionGroups: [{ name: 'about', label: 'About' }],
          singletons: [{ name: 'intro', _group: 'about' }, { name: 'site' }],
        },
        { singletonListShown: true },
      ),
    ).toEqual([
      ['About', ['file:intro']],
      ['files', ['file:site']],
    ]);
  });

  test('tells an item without a name apart by its position', () => {
    expect(summarize({ collections: [{}], singletons: [{}] })).toEqual([
      ['collections', ['collection:0']],
      ['files', ['file:0']],
    ]);
  });
});
