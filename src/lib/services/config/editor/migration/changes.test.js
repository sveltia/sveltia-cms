import { describe, expect, test } from 'vitest';

import { cloneConfig } from '$lib/services/config/editor/session';

import { getContentChanges } from './changes';
import { markOrigins } from './origins';

/**
 * Get the changes made by an edit of a configuration.
 * @param {Record<string, any>} original Configuration.
 * @param {(config: any) => void} edit Edit.
 * @returns {Record<string, any>[]} Changes.
 */
const getChanges = (original, edit) => {
  markOrigins(original);

  const config = cloneConfig(original);

  edit(config);

  return getContentChanges({ original, config });
};

/**
 * Leave out the properties telling which file a change is in.
 * @param {Record<string, any>[]} changes Changes.
 * @returns {Record<string, any>[]} Changes.
 */
const strip = (changes) => changes.map(({ id: _id, collectionName: _name, ...rest }) => rest);

/**
 * Build a configuration with one entry collection.
 * @param {any[]} fields Fields.
 * @param {Record<string, any>} [options] Other options of the collection.
 * @returns {Record<string, any>} Configuration.
 */
const posts = (fields, options = {}) => ({
  collections: [{ name: 'posts', folder: 'content/posts', fields, ...options }],
});

/**
 * Build the basic configuration.
 * @returns {Record<string, any>} Configuration.
 */
const basic = () =>
  posts([{ name: 'title' }, { name: 'summary' }, { name: 'body', widget: 'markdown' }]);

/**
 * Get a rename change.
 * @param {any[]} path Path.
 * @param {string} key Old name.
 * @param {string} newKey New name.
 * @param {string} [label] Old label.
 * @param {string} [newLabel] New label.
 * @returns {Record<string, any>} Change.
 */
const rename = (path, key, newKey, label = key, newLabel = newKey) => ({
  type: 'rename',
  path,
  key,
  newKey,
  label,
  newLabel,
});

describe('getContentChanges()', () => {
  test('finds nothing without an edit', () => {
    expect(getChanges(basic(), () => {})).toEqual([]);
  });

  test('tells a renamed field from a removed one', () => {
    const changes = getChanges(basic(), (config) => {
      config.collections[0].fields[1].name = 'description';
    });

    expect(changes).toEqual([
      {
        id: expect.any(String),
        collectionName: 'posts',
        ...rename([], 'summary', 'description'),
      },
    ]);
  });

  test('handles a swap', () => {
    const changes = getChanges(basic(), (config) => {
      const [title, summary] = config.collections[0].fields;

      title.name = 'summary';
      summary.name = 'title';
    });

    expect(strip(changes)).toEqual([
      rename([], 'title', 'summary'),
      rename([], 'summary', 'title'),
    ]);
  });

  test('handles a chain', () => {
    const changes = getChanges(basic(), (config) => {
      const [title, summary] = config.collections[0].fields;

      title.name = 'summary';
      summary.name = 'excerpt';
    });

    expect(strip(changes)).toEqual([
      rename([], 'title', 'summary'),
      rename([], 'summary', 'excerpt'),
    ]);
  });

  test('finds a removed field', () => {
    const changes = getChanges(basic(), (config) => {
      config.collections[0].fields.splice(1, 1);
    });

    expect(strip(changes)).toEqual([
      { type: 'remove', path: [], key: 'summary', label: 'summary' },
    ]);
  });

  test('keeps the values of a field replaced by one with the same name', () => {
    const changes = getChanges(basic(), (config) => {
      config.collections[0].fields.splice(1, 1, { name: 'summary', default: 'x' });
    });

    expect(changes).toEqual([]);
  });

  test('removes the values of a field whose name is taken over', () => {
    const changes = getChanges(basic(), (config) => {
      const { fields } = config.collections[0];

      fields.splice(1, 1);
      fields[0].name = 'summary';
    });

    expect(strip(changes)).toEqual([
      rename([], 'title', 'summary'),
      { type: 'remove', path: [], key: 'summary', label: 'summary' },
    ]);
  });

  test('fills a new field with a default value', () => {
    const changes = getChanges(basic(), (config) => {
      config.collections[0].fields.push({ name: 'draft', widget: 'boolean', default: false });
      config.collections[0].fields.push({ name: 'note' });
    });

    expect(strip(changes)).toMatchObject([
      {
        type: 'fill',
        path: [],
        key: 'draft',
        label: 'draft',
        field: { name: 'draft', widget: 'boolean', default: false },
        siblingKeys: ['title', 'summary', 'body', 'draft', 'note'],
      },
    ]);
  });

  test('fills a field added to a new or existing object', () => {
    const changes = getChanges(
      posts([{ name: 'author', widget: 'object', fields: [{ name: 'name' }] }]),
      (config) => {
        config.collections[0].fields[0].fields.push({ name: 'role', default: 'x' });
        config.collections[0].fields.push({
          name: 'meta',
          widget: 'object',
          fields: [{ name: 'a', default: 'b' }],
        });
      },
    );

    expect(strip(changes)).toMatchObject([
      { type: 'fill', path: [{ key: 'author', kind: 'object' }], key: 'role' },
      { type: 'fill', path: [], key: 'meta' },
    ]);
    expect(changes).toHaveLength(2);
  });

  test('ignores a renamed body field along with the body_field option', () => {
    const changes = getChanges(basic(), (config) => {
      config.collections[0].fields[2].name = 'content';
      config.collections[0].body_field = { key: 'content' };
    });

    expect(changes).toEqual([]);
  });

  test('renames the body field if the body_field option is left as is', () => {
    const changes = getChanges(basic(), (config) => {
      config.collections[0].fields[2].name = 'content';
    });

    expect(strip(changes)).toEqual([rename([], 'body', 'content')]);
  });

  test('gives the nested changes the old names in their paths', () => {
    const changes = getChanges(
      posts([{ name: 'author', widget: 'object', fields: [{ name: 'name' }] }]),
      (config) => {
        const [author] = config.collections[0].fields;

        author.name = 'writer';
        author.fields[0].name = 'fullName';
      },
    );

    expect(strip(changes)).toEqual([
      rename([], 'author', 'writer'),
      rename(
        [{ key: 'author', kind: 'object' }],
        'name',
        'fullName',
        'author.name',
        'writer.fullName',
      ),
    ]);
  });

  test('ignores field groups', () => {
    const config = {
      collections: [
        {
          name: 'posts',
          field_groups: [
            { name: 'a', fields: [{ name: 'title' }] },
            { name: 'b', fields: [{ name: 'summary' }] },
          ],
        },
      ],
    };

    const changes = getChanges(config, (edited) => {
      const [a, b] = edited.collections[0].field_groups;
      const [summary] = b.fields.splice(0, 1);

      summary.name = 'excerpt';
      a.fields.push(summary);
    });

    expect(strip(changes)).toEqual([rename([], 'summary', 'excerpt')]);
  });

  test('ignores a field moved to another parent', () => {
    const changes = getChanges(
      posts([
        { name: 'summary', default: 'x' },
        { name: 'meta', widget: 'object', fields: [{ name: 'note', default: 'y' }] },
      ]),
      (config) => {
        const { fields } = config.collections[0];
        const [summary] = fields.splice(0, 1);
        const [note] = fields[0].fields.splice(0, 1);

        fields[0].fields.push(summary);
        fields.push(note);
      },
    );

    expect(changes).toEqual([]);
  });

  test('gives a change for each include of a fieldset', () => {
    const config = {
      fieldsets: { link: [{ name: 'url' }] },
      ...posts([
        { name: 'a', widget: 'object', fields: [{ include: 'link' }] },
        { name: 'b', widget: 'object', fields: [{ include: 'link' }] },
      ]),
    };

    const changes = getChanges(config, (edited) => {
      edited.fieldsets.link[0].name = 'href';
    });

    expect(strip(changes)).toEqual([
      rename([{ key: 'a', kind: 'object' }], 'url', 'href', 'a.url', 'a.href'),
      rename([{ key: 'b', kind: 'object' }], 'url', 'href', 'b.url', 'b.href'),
    ]);
  });

  test('removes the values of an include taken out', () => {
    const config = {
      fieldsets: { link: [{ name: 'url' }] },
      ...posts([
        { name: 'a', widget: 'object', fields: [{ include: 'link' }] },
        { name: 'b', widget: 'object', fields: [{ include: 'link' }] },
      ]),
    };

    const changes = getChanges(config, (edited) => {
      edited.collections[0].fields[1].fields = [];
    });

    expect(strip(changes)).toEqual([
      { type: 'remove', path: [{ key: 'b', kind: 'object' }], key: 'url', label: 'b.url' },
    ]);
  });

  test('follows a fieldset including itself up to its max_depth', () => {
    const config = {
      fieldsets: {
        tree: [
          { name: 'label' },
          { name: 'children', widget: 'list', fields: [{ include: 'tree', max_depth: 2 }] },
        ],
      },
      ...posts([{ include: 'tree', max_depth: 2 }]),
    };

    const changes = getChanges(config, (edited) => {
      edited.fieldsets.tree[0].name = 'title';
    });

    expect(changes.map(({ path }) => path)).toEqual([[], [{ key: 'children', kind: 'list' }]]);
  });

  test('gives one change for a fieldset included twice in the same list', () => {
    const config = {
      fieldsets: { link: [{ name: 'url' }] },
      ...posts([{ include: 'link' }, { include: 'link' }]),
    };

    const changes = getChanges(config, (edited) => {
      edited.fieldsets.link[0].name = 'href';
    });

    expect(strip(changes)).toEqual([rename([], 'url', 'href')]);
  });

  test('looks into the single subfield of a list', () => {
    const changes = getChanges(
      posts([
        {
          name: 'tags',
          widget: 'list',
          field: { name: 'tag', widget: 'object', fields: [{ name: 'label' }] },
        },
      ]),
      (config) => {
        const [tags] = config.collections[0].fields;

        tags.name = 'labels';
        tags.field.name = 'entry';
        tags.field.fields[0].name = 'text';
      },
    );

    expect(strip(changes)).toEqual([
      rename([], 'tags', 'labels'),
      rename([{ key: 'tags', kind: 'list' }], 'label', 'text', 'tags.label', 'labels.text'),
    ]);
  });

  test('looks into the variable types of the single subfield of a list', () => {
    const changes = getChanges(
      posts([
        {
          name: 'tags',
          widget: 'list',
          field: {
            name: 'tag',
            widget: 'object',
            types: [{ name: 'a', fields: [{ name: 'x' }] }],
          },
        },
      ]),
      (config) => {
        config.collections[0].fields[0].field.types[0].fields[0].name = 'y';
      },
    );

    expect(strip(changes)).toMatchObject([
      {
        type: 'rename',
        path: [{ key: 'tags', kind: 'list', typeKey: 'type', typeName: 'a' }],
        key: 'x',
        newKey: 'y',
      },
    ]);
  });

  test('finds nothing below a single subfield that doesn’t hold the same', () => {
    /**
     * Build a list with a single subfield.
     * @param {any} field Subfield.
     * @returns {Record<string, any>} Result.
     */
    const list = (field) => posts([{ name: 'tags', widget: 'list', field }]);

    expect(
      getChanges(list({ name: 'tag' }), (config) => {
        config.collections[0].fields[0].field = { name: 'other' };
      }),
    ).toEqual([]);
    expect(
      getChanges(list({ name: 'tag' }), (config) => {
        config.collections[0].fields[0].field.widget = 'object';
      }),
    ).toEqual([]);
    expect(
      getChanges(list({ name: 'tag' }), (config) => {
        config.collections[0].fields[0].field.name = 'other';
      }),
    ).toEqual([]);
    expect(getChanges(list({ widget: 'object' }), () => {})).toEqual([]);
  });

  describe('list with the map_key_field option', () => {
    /**
     * Build the configuration.
     * @returns {Record<string, any>} Configuration.
     */
    const build = () =>
      posts([
        {
          name: 'items',
          widget: 'list',
          map_key_field: 'id',
          fields: [{ name: 'id' }, { name: 'value' }],
        },
      ]);

    const expected = [
      rename([{ key: 'items', kind: 'map' }], 'value', 'amount', 'items.value', 'items.amount'),
    ];

    test('leaves the key out, whether or not the option has been updated', () => {
      ['key', 'id'].forEach((mapKey) => {
        const changes = getChanges(build(), (config) => {
          const [items] = config.collections[0].fields;

          items.map_key_field = mapKey;
          items.fields[0].name = 'key';
          items.fields[1].name = 'amount';
        });

        expect(strip(changes)).toEqual(expected);
      });
    });

    test('finds nothing below if the key is another field', () => {
      const changes = getChanges(build(), (config) => {
        const [items] = config.collections[0].fields;

        items.map_key_field = 'value';
        items.fields[0].name = 'key';
      });

      expect(changes).toEqual([]);
    });

    test('finds nothing below if the option is removed', () => {
      const changes = getChanges(build(), (config) => {
        const [items] = config.collections[0].fields;

        delete items.map_key_field;
        items.fields[1].name = 'amount';
      });

      expect(changes).toEqual([]);
    });
  });

  describe('variable types', () => {
    /**
     * Build the configuration.
     * @param {string} [widget] Field type.
     * @returns {Record<string, any>} Configuration.
     */
    const build = (widget = 'list') =>
      posts([
        {
          name: 'blocks',
          widget,
          types: [
            { name: 'text', fields: [{ name: 'body' }] },
            { name: 'image', widget: 'object', fields: [{ name: 'src' }] },
          ],
        },
      ]);

    test('finds a renamed type and the changes in it', () => {
      const changes = getChanges(build(), (config) => {
        const [type] = config.collections[0].fields[0].types;

        type.name = 'paragraph';
        type.fields[0].name = 'content';
      });

      expect(strip(changes)).toEqual([
        {
          type: 'rename_type',
          path: [{ key: 'blocks', kind: 'list' }],
          key: 'type',
          newKey: 'paragraph',
          typeName: 'text',
          label: 'blocks<text>',
          newLabel: 'blocks<paragraph>',
        },
        rename(
          [{ key: 'blocks', kind: 'list', typeKey: 'type', typeName: 'text' }],
          'body',
          'content',
          'blocks<text>.body',
          'blocks<paragraph>.content',
        ),
      ]);
    });

    test('works with an Object field and its own type key', () => {
      const config = build('object');

      config.collections[0].fields[0].typeKey = 'kind';

      const changes = getChanges(config, (edited) => {
        edited.collections[0].fields[0].types[1].name = 'photo';
      });

      expect(strip(changes)).toMatchObject([
        { type: 'rename_type', path: [{ key: 'blocks', kind: 'object' }], key: 'kind' },
      ]);
    });

    test('finds nothing below if the type key is changed', () => {
      const changes = getChanges(build(), (config) => {
        const [blocks] = config.collections[0].fields;

        blocks.typeKey = 'kind';
        blocks.types[0].name = 'paragraph';
      });

      expect(changes).toEqual([]);
    });

    test('looks into the types of a list stored as a map', () => {
      const types = [{ name: 'text', fields: [{ name: 'id' }, { name: 'body' }] }];

      const changes = getChanges(
        posts([{ name: 'blocks', widget: 'list', map_key_field: 'id', types }]),
        (config) => {
          config.collections[0].fields[0].types[0].fields[1].name = 'text';
        },
      );

      expect(changes).toMatchObject([
        {
          type: 'rename',
          path: [{ key: 'blocks', kind: 'map', typeKey: 'type', typeName: 'text' }],
          key: 'body',
          newKey: 'text',
        },
      ]);
    });

    test('ignores removed and new types', () => {
      const changes = getChanges(build(), (config) => {
        config.collections[0].fields[0].types.splice(0, 1, { name: 'quote' });
      });

      expect(changes).toEqual([]);
    });
  });

  test('finds nothing below a field stored differently', () => {
    const changes = getChanges(
      posts([{ name: 'a', widget: 'list', fields: [{ name: 'x' }] }, { name: 'b' }]),
      (config) => {
        const [a, b] = config.collections[0].fields;

        a.widget = 'object';
        a.fields[0].name = 'y';
        b.widget = 'number';
      },
    );

    expect(changes).toEqual([]);
  });

  describe('root list', () => {
    /**
     * Build the configuration.
     * @param {Record<string, any>} [file] Options of the file.
     * @param {Record<string, any>} [field] Options of the list.
     * @returns {Record<string, any>} Configuration.
     */
    const build = (file = {}, field = {}) => ({
      collections: [
        {
          name: 'data',
          files: [
            {
              name: 'menu',
              file: 'data/menu.yml',
              fields: [
                {
                  name: 'items',
                  widget: 'list',
                  root: true,
                  fields: [{ name: 'label' }],
                  ...field,
                },
              ],
              ...file,
            },
          ],
        },
      ],
    });

    /**
     * Rename the subfield.
     * @param {any} config Configuration.
     */
    const edit = (config) => {
      const [items] = config.collections[0].files[0].fields;

      items.name = 'entries';
      items.fields[0].name = 'text';
    };

    test('takes a root list with variable types as the file itself', () => {
      const changes = getChanges(
        posts([
          {
            name: 'items',
            widget: 'list',
            root: true,
            types: [{ name: 'a', fields: [{ name: 'x' }] }],
          },
        ]),
        (config) => {
          config.collections[0].fields[0].types[0].fields[0].name = 'y';
        },
      );

      expect(changes).toMatchObject([
        { path: [{ key: 'items', kind: 'list', root: true, typeName: 'a' }] },
      ]);
    });

    test('takes the file as the list itself', () => {
      const changes = getChanges(build(), edit);

      expect(changes).toMatchObject([
        {
          collectionName: 'data',
          fileName: 'menu',
          path: [{ key: 'items', kind: 'list', root: true }],
          key: 'label',
        },
      ]);
      expect(changes).toHaveLength(1);
    });

    test('takes it as a property in a TOML file', () => {
      [{ file: 'data/menu.toml' }, { format: 'toml' }, { extension: 'toml' }].forEach((options) => {
        const changes = getChanges(build(options), edit);

        expect(changes).toMatchObject([
          { type: 'rename', path: [], key: 'items', newKey: 'entries' },
          { type: 'rename', path: [{ key: 'items', kind: 'list' }], key: 'label' },
        ]);
      });
    });

    test('takes a map as the file itself even in TOML', () => {
      const changes = getChanges(build({ format: 'toml' }, { map_key_field: 'id' }), edit);

      expect(changes).toMatchObject([{ path: [{ key: 'items', kind: 'map', root: true }] }]);
    });

    test('has nothing to change in the file of a key-value field', () => {
      const changes = getChanges(build({}, { widget: 'keyvalue' }), edit);

      expect(changes).toEqual([]);
    });

    test('finds nothing if only one side is a root list', () => {
      const changes = getChanges(build(), (config) => {
        config.collections[0].files[0].fields.push({ name: 'more', default: 'x' });
      });

      expect(changes).toEqual([]);
    });
  });

  test('gives an index file with its own fields its own changes', () => {
    const changes = getChanges(
      posts([{ name: 'title' }], { index_file: { fields: [{ name: 'intro' }] } }),
      (config) => {
        config.collections[0].index_file.fields[0].name = 'lead';
      },
    );

    expect(changes).toMatchObject([
      { collectionName: 'posts', isIndexFile: true, key: 'intro', newKey: 'lead' },
    ]);
    expect(changes).toHaveLength(1);
  });

  test('gives an index file without its own fields the changes of the collection', () => {
    const changes = getChanges(posts([{ name: 'title' }], { index_file: true }), (config) => {
      config.collections[0].fields[0].name = 'heading';
    });

    expect(changes).toHaveLength(1);
    expect(changes[0]).not.toHaveProperty('isIndexFile');
  });

  test('uses the original names of singletons and collections', () => {
    const changes = getChanges(
      {
        ...posts([{ name: 'a' }]),
        singletons: [{ divider: true }, { name: 'home', fields: [{ name: 'b' }] }],
      },
      (config) => {
        config.collections[0].name = 'articles';
        config.collections[0].fields[0].name = 'c';
        config.singletons[1].name = 'start';
        config.singletons[1].fields[0].name = 'd';
      },
    );

    expect(changes).toMatchObject([
      { collectionName: 'posts', key: 'a' },
      { collectionName: '_singletons', fileName: 'home', key: 'b' },
    ]);
  });

  test('follows collections and singletons in collection groups, even when moved', () => {
    const changes = getChanges(
      {
        collections: [{ name: 'posts', folder: 'posts', fields: [{ name: 'title' }] }],
        collection_groups: [
          {
            name: 'site',
            collections: [{ name: 'pages', folder: 'pages', fields: [{ name: 'title' }] }],
            singletons: [{ name: 'home', file: 'home.yml', fields: [{ name: 'title' }] }],
          },
        ],
      },
      (config) => {
        const [group] = config.collection_groups;

        // Swap the two collections between the root and the group
        [config.collections, group.collections] = [group.collections, config.collections];
        config.collections[0].fields[0].name = 'heading';
        group.collections[0].fields[0].name = 'name';
        group.singletons[0].fields[0].name = 'label';
      },
    );

    expect(changes).toMatchObject([
      { collectionName: 'posts', type: 'rename', key: 'title', newKey: 'name' },
      { collectionName: 'pages', type: 'rename', key: 'title', newKey: 'heading' },
      { collectionName: '_singletons', fileName: 'home', key: 'title', newKey: 'label' },
    ]);
  });

  test('ignores removed and new collections', () => {
    const changes = getChanges(basic(), (config) => {
      config.collections = [{ name: 'posts', fields: [{ name: 'x', default: 'y' }] }];
    });

    expect(changes).toEqual([]);
  });
});
