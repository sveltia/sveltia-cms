import { describe, expect, test, vi } from 'vitest';

import { flattenConfigFieldGroups, flattenFieldGroups, getIncludeGroupProps } from './field-groups';

const { mockAddMessage } = vi.hoisted(() => ({ mockAddMessage: vi.fn() }));

vi.mock('$lib/services/config/parser/utils/validator', async (importOriginal) => ({
  ...(await importOriginal()),
  addMessage: mockAddMessage,
}));

/**
 * Create empty collectors.
 * @returns {any} Collectors.
 */
const createCollectors = () => ({ errors: new Set(), warnings: new Set() });

describe('flattenFieldGroups()', () => {
  test('moves the fields of the groups to the `fields` option, in order', () => {
    const collectors = createCollectors();
    const context = { collectionFile: { name: 'home' } };

    /** @type {any} */
    const holder = {
      name: 'home',
      field_groups: [
        { name: 'content', label: 'Content', fields: [{ name: 'title' }, { name: 'body' }] },
        { name: 'meta', fields: [{ name: 'description', readonly: false }] },
      ],
    };

    flattenFieldGroups(holder, /** @type {any} */ (context), collectors);

    expect(holder).not.toHaveProperty('field_groups');
    expect(holder.fields).toEqual([
      { name: 'title', _fieldGroup: 'content' },
      { name: 'body', _fieldGroup: 'content' },
      { name: 'description', readonly: false, _fieldGroup: 'meta' },
    ]);
    // The label falls back to the name
    expect(holder._fieldGroups).toEqual([
      { name: 'content', label: 'Content', hidden: false, readonly: false },
      { name: 'meta', label: 'meta', hidden: false, readonly: false },
    ]);
    expect(mockAddMessage).not.toHaveBeenCalled();
  });

  test('makes the fields of a read-only group read-only, which they can’t opt out of', () => {
    /** @type {any} */
    const holder = {
      field_groups: [
        {
          name: 'meta',
          readonly: true,
          fields: [{ name: 'author' }, { name: 'date', readonly: false }],
        },
      ],
    };

    flattenFieldGroups(holder, {}, createCollectors());

    expect(holder.fields).toEqual([
      { name: 'author', readonly: true, _fieldGroup: 'meta' },
      { name: 'date', readonly: true, _fieldGroup: 'meta' },
    ]);
    expect(holder._fieldGroups[0]).toMatchObject({ readonly: true });
  });

  test('leaves a field shared with another list, as with a YAML alias, unmarked there', () => {
    const author = { name: 'author' };

    /** @type {any} */
    const holder = {
      field_groups: [
        { name: 'meta', readonly: true, fields: [author] },
        { name: 'internal', hidden: true, fields: [author] },
      ],
    };

    /** @type {any} */
    const other = { fields: [author] };

    flattenFieldGroups(holder, {}, createCollectors());

    expect(holder.fields).toEqual([
      { name: 'author', readonly: true, _fieldGroup: 'meta' },
      { name: 'author', _fieldGroup: 'internal', _fieldGroupHidden: true },
    ]);
    expect(other.fields[0]).toEqual({ name: 'author' });
  });

  test('marks the fields of a hidden group', () => {
    /** @type {any} */
    const holder = {
      field_groups: [
        { name: 'content', fields: [{ name: 'title' }] },
        { name: 'internal', label: '', hidden: true, fields: [{ name: 'legacy_id' }] },
      ],
    };

    flattenFieldGroups(holder, {}, createCollectors());

    expect(holder.fields).toEqual([
      { name: 'title', _fieldGroup: 'content' },
      { name: 'legacy_id', _fieldGroup: 'internal', _fieldGroupHidden: true },
    ]);
    // An empty label is as good as none
    expect(holder._fieldGroups[1]).toEqual({
      name: 'internal',
      label: 'internal',
      hidden: true,
      readonly: false,
    });
  });

  test('keeps the `fields` option when both are given, and reports the groups', () => {
    const collectors = createCollectors();
    const context = { collection: { name: 'posts' } };
    const fields = [{ name: 'title' }];
    /** @type {any} */
    const holder = { fields, field_groups: [{ name: 'meta', fields: [{ name: 'date' }] }] };

    flattenFieldGroups(holder, /** @type {any} */ (context), collectors);

    expect(holder).toEqual({ fields });
    expect(mockAddMessage).toHaveBeenCalledWith({
      strKey: 'field_groups_with_fields',
      context,
      collectors,
    });
  });

  test('leaves out a group with an invalid or duplicate name, along with its fields', () => {
    const collectors = createCollectors();

    /** @type {any} */
    const holder = {
      field_groups: [
        { name: 'content', fields: [{ name: 'title' }] },
        { name: 'content', fields: [{ name: 'body' }] },
        { name: 'm e t a', fields: [{ name: 'date' }] },
        { name: '', fields: [{ name: 'author' }] },
      ],
    };

    flattenFieldGroups(holder, {}, collectors);

    expect(holder.fields).toEqual([{ name: 'title', _fieldGroup: 'content' }]);
    expect(holder._fieldGroups).toHaveLength(1);
    // The names are checked like those of the fields: a duplicate, an invalid and a missing one
    expect(collectors.errors.size).toBe(3);
  });

  test('skips what the JSON schema has reported', () => {
    /** @type {any} */
    const holder = {
      field_groups: [null, 'meta', { name: 'empty' }, { name: 'list', fields: [null, 'date'] }],
    };

    flattenFieldGroups(holder, {}, createCollectors());

    // The items that aren’t fields are left for the parser, as with the `fields` option
    expect(holder.fields).toEqual([null, 'date']);
    expect(holder._fieldGroups.map((/** @type {{ name: string }} */ { name }) => name)).toEqual([
      'empty',
      'list',
    ]);

    const collectors = createCollectors();
    /** @type {any} */
    const invalid = { field_groups: 'meta' };
    /** @type {any} */
    const empty = { fields: [{ name: 'title' }], field_groups: null };

    flattenFieldGroups(invalid, {}, collectors);
    flattenFieldGroups(empty, {}, collectors);
    expect(invalid).toEqual({});
    // An empty option isn’t taken for groups given along with the fields
    expect(empty).toEqual({ fields: [{ name: 'title' }] });
    expect(mockAddMessage).not.toHaveBeenCalled();
  });

  test('leaves a holder without groups alone', () => {
    const holder = { fields: [{ name: 'title' }] };

    flattenFieldGroups(holder, {}, createCollectors());
    expect(holder).toEqual({ fields: [{ name: 'title' }] });
  });
});

describe('flattenConfigFieldGroups()', () => {
  test('flattens the groups of every holder, but not the groups of a group', () => {
    const collectors = createCollectors();

    /** @type {any} */
    const config = {
      collections: [
        {
          name: 'posts',
          folder: 'content/posts',
          field_groups: [{ name: 'content', fields: [{ name: 'title' }] }],
          index_file: {
            field_groups: [
              // A group can’t have groups, which the JSON schema has reported
              {
                name: 'intro',
                fields: [{ name: 'heading' }],
                field_groups: [{ name: 'nested', fields: [] }],
              },
            ],
          },
        },
      ],
      singletons: [
        { name: 'home', file: 'home.yml', field_groups: [{ name: 'hero', fields: [] }] },
      ],
    };

    flattenConfigFieldGroups(config, collectors);

    const [posts] = config.collections;

    expect(posts.fields).toEqual([{ name: 'title', _fieldGroup: 'content' }]);
    expect(posts.index_file.fields).toEqual([{ name: 'heading', _fieldGroup: 'intro' }]);
    expect(posts.index_file._fieldGroups).toHaveLength(1);
    expect(config.singletons[0].fields).toEqual([]);
    expect(config.singletons[0]._fieldGroups).toHaveLength(1);
  });
});

describe('getIncludeGroupProps()', () => {
  test('gets the properties an include in a group has been marked with', () => {
    expect(getIncludeGroupProps({ include: 'a' })).toBeUndefined();
    expect(getIncludeGroupProps({ include: 'a', _fieldGroup: 'g' })).toEqual({ _fieldGroup: 'g' });
    expect(
      getIncludeGroupProps({
        include: 'a',
        readonly: true,
        _fieldGroup: 'g',
        _fieldGroupHidden: true,
      }),
    ).toEqual({ readonly: true, _fieldGroup: 'g', _fieldGroupHidden: true });
  });
});
