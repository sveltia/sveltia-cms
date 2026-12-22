import { describe, expect, test } from 'vitest';

import { getConditionTargets, getTargetField } from './condition-targets';

describe('getConditionTargets', () => {
  /**
   * Get the names offered to a field.
   * @param {Record<string, any>} holder Holder.
   * @param {Record<string, any>} field Field.
   * @param {Record<string, any>} [config] Configuration.
   * @returns {string[]} Names.
   */
  const getNames = (holder, field, config = {}) => [
    ...getConditionTargets(config, holder, field).keys(),
  ];

  test('lists the siblings first, then the fields of the enclosing levels', () => {
    const self = { name: 'self' };

    const holder = {
      fields: [
        { name: 'title' },
        {
          name: 'meta',
          widget: 'object',
          fields: [{ name: 'a' }, self, { name: 'title' }],
        },
        { name: 'other', widget: 'object', fields: [{ name: 'x', widget: 'number' }] },
      ],
    };

    // `meta` holds the field, and the inner `title` hides the outer one
    expect(getNames(holder, self)).toEqual(['a', 'title', 'other', 'other.x']);
  });

  test('leaves out the field itself and what shadows outer names', () => {
    const self = { name: 'title' };

    const holder = {
      fields: [{ name: 'title' }, { name: 'box', widget: 'object', fields: [self, { name: 'b' }] }],
    };

    expect(getNames(holder, self)).toEqual(['b']);
  });

  test('never goes through a List field', () => {
    const self = { name: 'self' };

    const holder = {
      fields: [
        self,
        { name: 'list', widget: 'list', fields: [{ name: 'a' }] },
        { name: 'simple', widget: 'list' },
        { name: 'object', widget: 'object', fields: [{ name: 'deep', widget: 'list' }] },
      ],
    };

    expect(getNames(holder, self)).toEqual(['list', 'simple', 'object', 'object.deep']);
  });

  test('lets a field in a list item refer to its siblings and the fields outside', () => {
    const self = { name: 'self' };
    const single = { name: 'single' };
    const typed = { name: 'typed' };

    const holder = {
      fields: [
        { name: 'title' },
        { name: 'items', widget: 'list', fields: [self, { name: 'a' }] },
        { name: 'tags', widget: 'list', field: single },
        {
          name: 'blocks',
          widget: 'list',
          types: [
            { name: 'hero', fields: [typed, { name: 'b' }] },
            { name: 'quote', fields: [{ name: 'c' }] },
            { name: 'empty' },
          ],
        },
      ],
    };

    expect(getNames(holder, self)).toEqual(['a', 'title', 'tags', 'blocks']);
    expect(getNames(holder, single)).toEqual(['title', 'items', 'blocks']);
    // Variable types aren’t levels, and the fields of the other ones aren’t siblings
    expect(getNames(holder, typed)).toEqual(['b', 'title', 'items', 'tags']);
  });

  test('refers to the subfields of every variable type of an Object field', () => {
    const self = { name: 'self' };

    const holder = {
      fields: [
        self,
        {
          name: 'link',
          widget: 'object',
          types: [
            { name: 'page', fields: [{ name: 'url', widget: 'string' }] },
            {
              name: 'file',
              fields: [
                { name: 'url', widget: 'file' },
                { name: 'n', widget: 'number' },
              ],
            },
          ],
        },
      ],
    };

    const targets = getConditionTargets({}, holder, self);

    expect([...targets.keys()]).toEqual(['link', 'link.url', 'link.n']);
    expect(targets.get('link.url')).toHaveLength(2);
    expect(getTargetField(targets, 'link.n')).toEqual({ name: 'n', widget: 'number' });
    // The types differ
    expect(getTargetField(targets, 'link.url')).toBeUndefined();
    expect(getTargetField(targets, 'nope')).toBeUndefined();
  });

  test('refers to the properties and fields of an SEO field', () => {
    const self = { name: 'self' };
    const inside = { name: 'creator', widget: 'string' };

    const holder = {
      fields: [
        self,
        {
          name: 'seo',
          widget: 'seo',
          fields: ['title', { name: 'noindex' }, inside, { include: 'extra' }, null, 5],
        },
        { name: 'seo2', widget: 'seo' },
      ],
    };

    const config = { fieldsets: { extra: [{ name: 'note' }] } };
    const targets = getConditionTargets(config, holder, self);

    expect([...targets.keys()]).toEqual([
      'seo',
      'seo.title',
      'seo.noindex',
      'seo.creator',
      'seo.note',
      'seo2',
      'seo2.title',
      'seo2.description',
    ]);
    expect(getTargetField(targets, 'seo.noindex')?.widget).toBe('boolean');
    expect(getTargetField(targets, 'seo.note')?.widget).toBe('string');
    expect(getNames(holder, inside, config)).toEqual([
      'title',
      'noindex',
      'note',
      'self',
      'seo2',
      'seo2.title',
      'seo2.description',
    ]);
  });

  test('looks across field groups and fieldsets, tolerating a malformed list', () => {
    const self = { name: 'self' };

    const holder = {
      field_groups: [
        { name: 'g1', fields: [null, { widget: 'string' }, { include: 'set' }] },
        { name: 'g2', fields: [self] },
      ],
    };

    const config = { fieldsets: { set: [{ name: 'a' }, { name: 'o', widget: 'object' }] } };

    expect(getNames(holder, self, config)).toEqual(['a', 'o']);
  });

  test('stops at a fieldset including itself', () => {
    const self = { name: 'self' };
    const holder = { fields: [{ include: 'loop' }, self] };

    const config = {
      fieldsets: { loop: [{ name: 'x', widget: 'object', fields: [{ include: 'loop' }] }] },
    };

    expect(getNames(holder, self, config)).toEqual(['x', 'x.x']);
  });

  test('offers the fields of a fieldset, and nothing for a field that isn’t found', () => {
    const self = { name: 'self' };

    expect(getNames({ fields: [self, { name: 'a' }] }, self)).toEqual(['a']);
    expect(getNames({ fields: [{ name: 'a' }] }, self)).toEqual([]);
  });
});
