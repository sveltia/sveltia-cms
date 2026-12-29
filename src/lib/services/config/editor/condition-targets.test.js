import { describe, expect, test } from 'vitest';

import { getConditionTargets, getTargetField, MAX_NAMES } from './condition-targets';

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

  test('lists the properties of a DateTime field with the `fields` option', () => {
    const self = { name: 'self' };
    const fields = ['datetime', { name: 'tz', property: 'timezone' }];

    const holder = {
      fields: [
        self,
        { name: 'start', widget: 'datetime', fields },
        { name: 'end', widget: 'datetime' },
      ],
    };

    expect(getNames(holder, self)).toEqual(['start', 'start.datetime', 'start.tz', 'end']);
  });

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

describe('getConditionTargets() with fieldsets including themselves', () => {
  test('lists the names of one level of the recursion', () => {
    const config = {
      fieldsets: {
        node: [
          { name: 'title' },
          { name: 'child', widget: 'object', fields: [{ include: 'node', max_depth: 5 }] },
        ],
      },
    };

    const holder = { fields: [{ include: 'node' }, { name: 'note' }] };
    const names = getConditionTargets(config, holder, holder.fields[1]);

    expect([...names.keys()]).toEqual(['title', 'child', 'child.title', 'child.child']);
  });

  test('leaves out the deepest names of Object fields holding each other', () => {
    const blocks = Array.from({ length: 16 }, (_, i) => ({
      name: `c${i}`,
      widget: 'object',
      fields: [{ include: 'blocks', max_depth: 3 }],
    }));

    const config = { fieldsets: { blocks } };
    const note = { name: 'note' };
    const holder = { fields: [{ include: 'blocks' }, note] };
    const names = [...getConditionTargets(config, holder, note).keys()];

    // 16 fields and the 16 fields in each of them, but not another level
    expect(names).toHaveLength(16 + 16 * 16);
    expect(names.length).toBeLessThanOrEqual(MAX_NAMES);
    expect(names).toContain('c0.c15');
  });

  test('doesn’t follow every path through many containers', () => {
    const types = Array.from({ length: 16 }, (_, i) => ({
      name: `t${i}`,
      widget: 'object',
      fields: [{ name: 'blocks', widget: 'list', types: [{ include: 'blocks', max_depth: 3 }] }],
    }));

    const config = { fieldsets: { blocks: types } };
    const note = { name: 'note' };
    const body = { name: 'body', widget: 'list', types: [{ include: 'blocks' }] };
    const holder = { fields: [body, note] };

    expect([...getConditionTargets(config, holder, note).keys()]).toEqual(['body']);
  });
});

describe('getConditionTargets() with field groups', () => {
  test('takes the fields of the groups of a holder as one level', () => {
    const self = { name: 'self' };

    const holder = {
      field_groups: [
        {
          name: 'main',
          fields: [
            { name: 'title' },
            {
              name: 'meta',
              widget: 'object',
              field_groups: [
                { name: 'a', fields: [self] },
                { name: 'b', fields: [{ name: 'other' }] },
              ],
            },
            {
              name: 'blocks',
              widget: 'list',
              types: [{ name: 't', field_groups: [{ name: 'a', fields: [{ name: 'x' }] }] }],
            },
          ],
        },
      ],
    };

    expect([...getConditionTargets({}, holder, self).keys()]).toEqual(['other', 'title', 'blocks']);
  });

  test('looks into the subfields of a grouped Object field', () => {
    const self = { name: 'self' };

    const holder = {
      fields: [
        self,
        {
          name: 'meta',
          widget: 'object',
          field_groups: [{ name: 'a', fields: [{ name: 'x' }] }],
        },
      ],
    };

    expect([...getConditionTargets({}, holder, self).keys()]).toEqual(['meta', 'meta.x']);
  });

  test('looks into the variable types with groups', () => {
    const self = { name: 'self' };

    const holder = {
      fields: [
        {
          name: 'blocks',
          widget: 'list',
          types: [
            { name: 't', field_groups: [{ name: 'a', fields: [{ name: 'y' }, self] }] },
            { name: 'none' },
          ],
        },
      ],
    };

    expect([...getConditionTargets({}, holder, self).keys()]).toEqual(['y']);
  });
});

describe('getConditionTargets() in an index file', () => {
  test('lists the fields of the index file, not those of the collection', () => {
    const self = { name: 'self' };
    const holder = { fields: [self, { name: 'heading' }] };

    const config = {
      collections: [{ name: 'posts', fields: [{ name: 'title' }], index_file: holder }],
    };

    expect([...getConditionTargets(config, holder, self).keys()]).toEqual(['heading']);
  });
});
