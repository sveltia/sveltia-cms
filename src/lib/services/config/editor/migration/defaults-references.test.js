import { describe, expect, test } from 'vitest';

import { cloneConfig } from '$lib/services/config/editor/session';

import { markOrigins } from './origins';
import { updateFieldReferences } from './references';

/**
 * Edit a configuration, then update the references in it.
 * @param {Record<string, any>} original Configuration.
 * @param {(config: any) => void} edit Edit.
 * @returns {{ config: any, references: any[] }} Result.
 */
const update = (original, edit) => {
  markOrigins(original);

  const edited = cloneConfig(original);

  edit(edited);

  return updateFieldReferences({ original, config: edited });
};

/**
 * Build a configuration with one entry collection.
 * @param {any[]} fields Fields.
 * @returns {Record<string, any>} Configuration.
 */
const posts = (fields) => ({ collections: [{ name: 'posts', folder: 'p', fields }] });

const object = {
  name: 'o',
  widget: 'object',
  default: { a: '1', b: { c: 'z' }, extra: 2 },
  fields: [{ name: 'a' }, { name: 'b', widget: 'object', fields: [{ name: 'c' }] }],
};

/**
 * Get the first field of the first collection.
 * @param {any} config Configuration.
 * @returns {any} Field.
 */
const first = (config) => config.collections[0].fields[0];

describe('updateFieldReferences(): default values', () => {
  test('renames the keys of an object default at any depth, keeping the order', () => {
    const { config, references } = update(posts([object]), (c) => {
      first(c).fields[0].name = 'x';
      first(c).fields[1].fields[0].name = 'y';
    });

    expect(Object.entries(first(config).default)).toEqual([
      ['x', '1'],
      ['b', { y: 'z' }],
      ['extra', 2],
    ]);
    expect(references).toEqual([
      { option: 'collections.posts.fields.o.default', from: 'c', to: 'y' },
      { option: 'collections.posts.fields.o.default', from: 'a', to: 'x' },
    ]);
  });

  test('follows swapped names, and the renamed one wins over a removed one', () => {
    const field = { name: 'o', widget: 'object', default: { a: 1, b: 2 }, fields: [] };
    const fields = [{ name: 'a' }, { name: 'b' }];

    const swapped = update(posts([{ ...field, fields }]), (c) => {
      first(c).fields[0].name = 'b';
      first(c).fields[1].name = 'a';
    });

    expect(first(swapped.config).default).toEqual({ b: 1, a: 2 });

    const replaced = update(posts([{ ...field, fields }]), (c) => {
      first(c).fields.splice(0, 1);
      first(c).fields[0].name = 'a';
    });

    expect(first(replaced.config).default).toEqual({ a: 2 });
  });

  test('leaves the key of a removed field, and of one that would hide an unknown key', () => {
    const removed = update(posts([object]), (c) => {
      first(c).fields.splice(0, 1);
    });

    expect(first(removed.config).default).toEqual(object.default);

    const clash = update(posts([object]), (c) => {
      first(c).fields[0].name = 'extra';
    });

    expect(first(clash.config).default).toEqual(object.default);
  });

  test('renames in lists of objects, single fields and localized defaults', () => {
    const { config } = update(
      posts([
        {
          name: 'l',
          widget: 'list',
          default: [{ a: 1 }, 'not an object'],
          default_localized: { fr: [{ a: 2 }] },
          fields: [{ name: 'a' }],
        },
        {
          name: 's',
          widget: 'list',
          default: [{ a: 1 }],
          field: { name: 'o', widget: 'object', fields: [{ name: 'a' }] },
        },
        { name: 'n', widget: 'list', default: ['a'] },
      ]),
      (c) => {
        const [l, s] = c.collections[0].fields;

        l.fields[0].name = 'b';
        s.field.fields[0].name = 'b';
      },
    );

    const [l, s, n] = config.collections[0].fields;

    expect(l.default).toEqual([{ b: 1 }, 'not an object']);
    expect(l.default_localized).toEqual({ fr: [{ b: 2 }] });
    expect(s.default).toEqual([{ b: 1 }]);
    expect(n.default).toEqual(['a']);
  });

  test('renames variable types, their subfields and the type key', () => {
    const types = [{ name: 't', fields: [{ name: 'a' }] }, { name: 'u' }];

    const { config } = update(
      posts([
        { name: 'l', widget: 'list', default: [{ type: 't', a: 1 }, { type: 'gone' }], types },
        { name: 'o', widget: 'object', default: { type: 't', a: 1 }, types: cloneConfig(types) },
        { name: 'k', widget: 'list', typeKey: 'kind', default: [{ kind: 't', a: 1 }], types },
      ]),
      (c) => {
        const [l, o, k] = c.collections[0].fields;

        [l, o, k].forEach((field) => {
          field.types[0].name = 'v';
          field.types[0].fields[0].name = 'b';
        });
        k.typeKey = 'sort';
      },
    );

    const [l, o, k] = config.collections[0].fields;

    expect(l.default).toEqual([{ type: 'v', b: 1 }, { type: 'gone' }]);
    expect(o.default).toEqual({ type: 'v', b: 1 });
    expect(k.default).toEqual([{ sort: 'v', b: 1 }]);
  });

  test('leaves what it can’t follow in typed and single field lists', () => {
    const { config } = update(
      posts([
        {
          name: 'l',
          widget: 'list',
          default: ['x', { type: 't', a: 1 }],
          types: [{ name: 't', fields: [{ name: 'a' }] }],
        },
        { name: 's', widget: 'list', default: ['x'], field: { widget: 'string' } },
      ]),
      (c) => {
        const [l] = c.collections[0].fields;

        l.typeKey = 'kind';
        l.default = ['x', { kind: 't', a: 1 }];
        l.types[0].fields[0].name = 'b';
      },
    );

    const [l, s] = config.collections[0].fields;

    expect(l.default).toEqual(['x', { kind: 't', b: 1 }]);
    expect(s.default).toEqual(['x']);
  });

  test('keeps a new name the user wrote, but updates a name that refers to nothing', () => {
    const { config } = update(posts([object]), (c) => {
      first(c).fields[0].name = 'x';
      first(c).default = { x: 'new', b: { c: 'z' } };
      first(c).fields[1].fields[0].name = 'y';
    });

    expect(first(config).default).toEqual({ x: 'new', b: { y: 'z' } });
  });

  test('updates the default of a shared fieldset once, with includes and groups', () => {
    const { config, references } = update(
      {
        fieldsets: {
          f: [
            {
              name: 'o',
              widget: 'object',
              default: { a: 1, b: 2 },
              field_groups: [{ name: 'g', fields: [{ include: 'g' }] }],
            },
          ],
          g: [{ name: 'a' }, { name: 'b' }],
        },
        collections: [
          { name: 'x', folder: 'x', fields: [{ include: 'f' }] },
          { name: 'y', folder: 'y', fields: [{ include: 'f' }] },
        ],
      },
      (c) => {
        c.fieldsets.g[0].name = 'b';
        c.fieldsets.g[1].name = 'a';
      },
    );

    expect(config.fieldsets.f[0].default).toEqual({ b: 1, a: 2 });
    expect(references).toHaveLength(2);
  });

  test('leaves the default of a field whose shape has changed, or that’s new', () => {
    const { config } = update(posts([object]), (c) => {
      first(c).widget = 'list';
      c.collections[0].fields.push({ name: 'n', widget: 'object', default: { a: 1 }, fields: [] });
    });

    expect(first(config).default).toEqual(object.default);
  });
});
