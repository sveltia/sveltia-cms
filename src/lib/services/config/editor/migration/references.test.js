import { describe, expect, test } from 'vitest';

import { cloneConfig } from '$lib/services/config/editor/session';

import { markOrigins } from './origins';
import { updateFieldReferences } from './references';

/**
 * Edit a configuration, then update the references in it.
 * @param {Record<string, any>} original Configuration.
 * @param {(config: any) => void} edit Edit.
 * @returns {{ config: any, references: any[], original: any, edited: any }} Result.
 */
const update = (original, edit) => {
  markOrigins(original);

  const edited = cloneConfig(original);

  edit(edited);

  return { ...updateFieldReferences({ original, config: edited }), original, edited };
};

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
 * Rename a field in the first collection.
 * @param {number} index Position of the field.
 * @param {string} name New name.
 * @returns {(config: any) => void} Edit.
 */
const renameField = (index, name) => (config) => {
  config.collections[0].fields[index].name = name;
};

describe('updateFieldReferences()', () => {
  test('updates the options of a collection', () => {
    const { config, references, original, edited } = update(
      posts([{ name: 'title' }], {
        identifier_field: 'title',
        aliases_field: 'title',
        permalink_field: 'title',
        summary: '{{title}} ({{ year }}) {{fields.title | upper}}',
        slug: '{{year}}-{{title}}',
        path: '{{title}}/index',
        preview_path: 'p/{{title}}',
        link_path: 'l/{{title}}',
        preview_path_date_field: 'title',
        filter: { field: 'title', value: 'a' },
        sortable_fields: ['title', 'commit_date', { field: 'title' }],
        view_filters: [{ label: 'A', field: 'title', pattern: 'a' }],
        view_groups: { groups: [{ label: 'A', field: 'title' }] },
        table_columns: ['title'],
        summary_fields: ['title', 'summary'],
        search_fields: ['title'],
        thumbnail: ['title', '/images/{{fields.title}}.jpg'],
        bulk_edit: { fields: ['title'] },
        reorder: { key: 'title' },
        commit_messages: { create: 'Add {{fields.title}} {{slug}}' },
        nested: {
          summary: '{{title}}',
          folders: [{ path: 'a', summary: '{{title}}', table_columns: ['title'] }],
        },
        media_folder: '{{title}}',
      }),
      renameField(0, 'heading'),
    );

    expect(config.collections[0]).toMatchObject({
      name: 'posts',
      folder: 'content/posts',
      fields: [{ name: 'heading' }],
      identifier_field: 'heading',
      aliases_field: 'heading',
      permalink_field: 'heading',
      summary: '{{heading}} ({{ year }}) {{fields.heading | upper}}',
      slug: '{{year}}-{{heading}}',
      path: '{{heading}}/index',
      preview_path: 'p/{{heading}}',
      link_path: 'l/{{heading}}',
      preview_path_date_field: 'heading',
      filter: { field: 'heading', value: 'a' },
      sortable_fields: ['heading', 'commit_date', { field: 'heading' }],
      view_filters: [{ label: 'A', field: 'heading', pattern: 'a' }],
      view_groups: { groups: [{ label: 'A', field: 'heading' }] },
      table_columns: ['heading'],
      summary_fields: ['heading', 'summary'],
      search_fields: ['heading'],
      thumbnail: ['heading', '/images/{{fields.heading}}.jpg'],
      bulk_edit: { fields: ['heading'] },
      reorder: { key: 'heading' },
      commit_messages: { create: 'Add {{fields.heading}} {{slug}}' },
      nested: {
        summary: '{{heading}}',
        folders: [{ path: 'a', summary: '{{heading}}', table_columns: ['heading'] }],
      },
      media_folder: '{{title}}',
    });
    expect(references).toContainEqual({
      option: 'collections.posts.identifier_field',
      from: 'title',
      to: 'heading',
    });
    // The input is left as is
    expect(edited.collections[0].identifier_field).toBe('title');
    expect(original.collections[0].identifier_field).toBe('title');
  });

  test('updates a slug template object, a sort default and a single thumbnail', () => {
    const { config } = update(
      posts([{ name: 'title' }], {
        slug: { template: '{{title}}' },
        sortable_fields: { fields: ['title'], default: { field: 'title' } },
        view_filters: { filters: [{ field: '{{fields.title}}' }] },
        thumbnail: 'title',
      }),
      renameField(0, 'heading'),
    );

    expect(config.collections[0]).toMatchObject({
      slug: { template: '{{heading}}' },
      sortable_fields: { fields: ['heading'], default: { field: 'heading' } },
      view_filters: { filters: [{ field: '{{fields.heading}}' }] },
      thumbnail: 'heading',
    });
  });

  test('follows swapped names', () => {
    const { config } = update(
      posts([{ name: 'title' }, { name: 'name' }], {
        identifier_field: 'title',
        summary: '{{title}}-{{name}}',
      }),
      (edited) => {
        const [title, name] = edited.collections[0].fields;

        title.name = 'name';
        name.name = 'title';
      },
    );

    expect(config.collections[0]).toMatchObject({
      identifier_field: 'name',
      summary: '{{name}}-{{title}}',
    });
  });

  test('only fixes what’s broken in an option the user has changed', () => {
    const { config } = update(
      posts([{ name: 'title' }], { summary: '{{title}}', identifier_field: 'title' }),
      (edited) => {
        const [collection] = edited.collections;

        collection.fields[0].name = 'heading';
        collection.summary = '{{title}} - {{heading}} - {{nope}}';
        collection.identifier_field = 'heading';
      },
    );

    expect(config.collections[0]).toMatchObject({
      summary: '{{heading}} - {{heading}} - {{nope}}',
      identifier_field: 'heading',
    });
  });

  test('leaves the references to deleted fields', () => {
    const { config, references } = update(
      posts([{ name: 'title' }, { name: 'a' }], { identifier_field: 'a' }),
      (edited) => {
        edited.collections[0].fields.splice(1, 1);
      },
    );

    expect(config.collections[0].identifier_field).toBe('a');
    expect(references).toEqual([]);
  });

  test('follows nested, moved and typed fields', () => {
    const { config } = update(
      posts(
        [
          { name: 'author', widget: 'object', fields: [{ name: 'name' }] },
          { name: 'note' },
          { name: 'meta', widget: 'object', fields: [] },
          { name: 'blocks', widget: 'list', types: [{ name: 'text', fields: [{ name: 'body' }] }] },
          {
            name: 'tags',
            widget: 'list',
            field: { name: 'item', widget: 'object', fields: [{ name: 'label' }] },
          },
          { name: 'cover', widget: 'image' },
          { name: 'clip', widget: 'video' },
        ],
        {
          sortable_fields: [
            'author.name',
            'note',
            'blocks.*.type',
            'blocks.*<text>.body',
            'blocks.body',
            'tags.*.label',
            'tags.item.label',
            'cover.alt',
            'clip.title',
          ],
        },
      ),
      (edited) => {
        const { fields } = edited.collections[0];
        const [author, note, meta, blocks, tags, cover, clip] = fields;

        author.name = 'writer';
        author.fields[0].name = 'fullName';
        fields.splice(1, 1);
        meta.fields.push(note);
        blocks.name = 'sections';
        blocks.types[0].name = 'paragraph';
        blocks.types[0].fields[0].name = 'content';
        tags.name = 'labels';
        tags.field.fields[0].name = 'text';
        cover.name = 'photo';
        clip.name = 'movie';
      },
    );

    expect(config.collections[0].sortable_fields).toEqual([
      'writer.fullName',
      'meta.note',
      'sections.*.type',
      'sections.*<paragraph>.content',
      'sections.content',
      'labels.*.text',
      'labels.item.text',
      'photo.alt',
      'movie.title',
    ]);
  });

  test('follows a reference through a Relation field', () => {
    const { config } = update(
      {
        collections: [
          {
            name: 'posts',
            fields: [{ name: 'author', widget: 'relation', collection: 'authors' }],
            summary: '{{author.@name}} {{author.@slug}}',
          },
          { name: 'authors', fields: [{ name: 'name' }] },
        ],
      },
      (edited) => {
        edited.collections[0].fields[0].name = 'writer';
        edited.collections[1].fields[0].name = 'fullName';
      },
    );

    expect(config.collections[0].summary).toBe('{{writer.@fullName}} {{writer.@slug}}');
  });

  test('keeps a changed reference through a Relation field that works', () => {
    const { config } = update(
      {
        collections: [
          {
            name: 'posts',
            fields: [{ name: 'author', widget: 'relation', collection: 'authors' }],
          },
          { name: 'authors', fields: [{ name: 'name' }] },
        ],
      },
      (edited) => {
        edited.collections[0].fields[0].name = 'writer';
        edited.collections[0].summary = '{{writer.@name}} {{author.@name}}';
      },
    );

    expect(config.collections[0].summary).toBe('{{writer.@name}} {{writer.@name}}');
  });

  test('updates the options of a Relation field referring to another collection', () => {
    const { config, references } = update(
      {
        collections: [
          {
            name: 'posts',
            fields: [
              { name: 'title' },
              {
                name: 'author',
                widget: 'relation',
                collection: 'authors',
                value_field: '{{fields.name}}',
                display_fields: ['name', '{{name}} ({{slug}})'],
                search_fields: ['name', 'slug'],
                filters: [{ field: 'name', values: ['{{fields.title}}', 'x'] }],
                sort_by: { field: 'name' },
              },
              { name: 'other', widget: 'relation', collection: 'nope', value_field: 'name' },
            ],
          },
          { name: 'authors', fields: [{ name: 'name' }] },
        ],
      },
      (edited) => {
        edited.collections[0].fields[0].name = 'heading';
        edited.collections[1].fields[0].name = 'fullName';
      },
    );

    const [, author, other] = config.collections[0].fields;

    expect(author).toMatchObject({
      value_field: '{{fields.fullName}}',
      display_fields: ['fullName', '{{fullName}} ({{slug}})'],
      search_fields: ['fullName', 'slug'],
      filters: [{ field: 'fullName', values: ['{{fields.heading}}', 'x'] }],
      sort_by: { field: 'fullName' },
    });
    expect(other.value_field).toBe('name');
    expect(references).toContainEqual({
      option: 'collections.posts.fields.author.value_field',
      from: '{{fields.name}}',
      to: '{{fields.fullName}}',
    });
  });

  test('follows a renamed target collection', () => {
    ['people', 'authors'].forEach((name) => {
      const { config } = update(
        {
          collections: [
            {
              name: 'posts',
              fields: [{ name: 'a', widget: 'relation', collection: 'authors', value_field: 'n' }],
            },
            { name: 'authors', fields: [{ name: 'n' }] },
          ],
        },
        (edited) => {
          edited.collections[0].fields[0].collection = name;
          edited.collections[1].name = 'people';
          edited.collections[1].fields[0].name = 'fullName';
        },
      );

      expect(config.collections[0].fields[0].value_field).toBe('fullName');
    });
  });

  test('updates a shared option of several collections only if they agree', () => {
    /**
     * Build the configuration.
     * @returns {Record<string, any>} Configuration.
     */
    const build = () => ({
      collections: [
        {
          name: 'posts',
          fields: [
            {
              name: 'by',
              widget: 'relation',
              collections: [
                'authors',
                {
                  collection: 'editors',
                  value_field: 'name',
                  display_fields: ['name'],
                  search_fields: ['name'],
                  filters: [{ field: 'name', values: [] }],
                  sort_by: { field: 'name' },
                },
                null,
              ],
              display_fields: ['name'],
              filters: [{ field: 'name', values: [] }],
              sort_by: { field: 'name' },
              search_fields: ['name'],
              value_field: 'name',
            },
          ],
        },
        { name: 'authors', fields: [{ name: 'name' }] },
        { name: 'editors', fields: [{ name: 'name' }] },
      ],
    });

    const one = update(build(), (edited) => {
      edited.collections[1].fields[0].name = 'fullName';
    });

    const both = update(build(), (edited) => {
      edited.collections[1].fields[0].name = 'fullName';
      edited.collections[2].fields[0].name = 'fullName';
    });

    // The options of the field only apply to `authors`
    expect(one.config.collections[0].fields[0]).toMatchObject({
      value_field: 'fullName',
      display_fields: ['fullName'],
      sort_by: { field: 'fullName' },
    });
    expect(one.config.collections[0].fields[0].collections[1]).toMatchObject({
      value_field: 'name',
    });
    expect(both.config.collections[0].fields[0].collections[1]).toMatchObject({
      value_field: 'fullName',
      display_fields: ['fullName'],
      search_fields: ['fullName'],
      filters: [{ field: 'fullName', values: [] }],
      sort_by: { field: 'fullName' },
    });
  });

  test('leaves a shared option as is if the collections disagree', () => {
    const { config } = update(
      {
        collections: [
          {
            name: 'posts',
            fields: [
              {
                name: 'by',
                widget: 'relation',
                collections: ['authors', 'editors'],
                display_fields: ['name'],
              },
            ],
          },
          { name: 'authors', fields: [{ name: 'name' }] },
          { name: 'editors', fields: [{ name: 'name' }] },
        ],
      },
      (edited) => {
        edited.collections[1].fields[0].name = 'fullName';
      },
    );

    expect(config.collections[0].fields[0].display_fields).toEqual(['name']);
  });

  test('updates the field options relative to the subfields and other fields', () => {
    const { config } = update(
      posts([
        { name: 'title' },
        {
          name: 'items',
          widget: 'list',
          summary: '{{label}}',
          thumbnail: 'label',
          map_key_field: 'label',
          sort_by: { field: 'label' },
          fields: [
            { name: 'label' },
            { name: 'total', widget: 'compute', value: '{{fields.title}}-{{title}}' },
          ],
        },
        {
          name: 'blocks',
          widget: 'list',
          types: [{ name: 'a', summary: '{{text}}', fields: [{ name: 'text' }] }],
        },
      ]),
      (edited) => {
        const [title, items, blocks] = edited.collections[0].fields;

        title.name = 'heading';
        items.fields[0].name = 'caption';
        blocks.types[0].fields[0].name = 'body';
      },
    );

    const [, items, blocks] = config.collections[0].fields;

    expect(items).toMatchObject({
      summary: '{{caption}}',
      thumbnail: 'caption',
      map_key_field: 'caption',
      sort_by: { field: 'caption' },
    });
    expect(items.fields[1].value).toBe('{{fields.heading}}-{{title}}');
    expect(blocks.types[0].summary).toBe('{{body}}');
  });

  test('updates conditions, looking outward for the field', () => {
    const { config, references } = update(
      posts([
        { name: 'kind' },
        {
          name: 'link',
          condition: { all: [{ field: 'kind', value: 'x' }, { any: [{ field: 'nope' }] }] },
        },
        {
          name: 'meta',
          widget: 'object',
          fields: [{ name: 'note', condition: { field: 'kind' } }],
        },
        { name: 'url', condition: { field: 'kind' } },
      ]),
      (edited) => {
        const { fields } = edited.collections[0];
        const [kind, , meta] = fields;
        const [url] = fields.splice(3, 1);

        kind.name = 'type';
        meta.fields.push(url);
        meta.fields.push({ name: 'new', condition: { field: 'type' } });
        meta.fields.push({ name: 'list', widget: 'list', summary: '{{x}}', fields: [] });
        meta.fields.push({ name: 'broken', condition: { field: 'gone' } });
      },
    );

    const [, link, meta] = config.collections[0].fields;

    expect(link.condition.all[0].field).toBe('type');
    expect(link.condition.all[1].any[0].field).toBe('nope');
    expect(meta.fields[0].condition.field).toBe('type');
    expect(meta.fields[1].condition.field).toBe('type');
    expect(meta.fields[2].condition.field).toBe('type');
    expect(meta.fields[4].condition.field).toBe('gone');
    expect(references).toContainEqual({
      option: 'collections.posts.fields.meta.note.condition.field',
      from: 'kind',
      to: 'type',
    });
  });

  test('leaves a condition whose field stays behind when moved out', () => {
    const { config } = update(
      posts([
        {
          name: 'meta',
          widget: 'object',
          fields: [{ name: 'kind' }, { name: 'url', condition: { field: 'kind' } }],
        },
      ]),
      (edited) => {
        const { fields } = edited.collections[0];

        fields.push(...fields[0].fields.splice(1, 1));
        fields[0].fields[0].name = 'type';
      },
    );

    expect(config.collections[0].fields[1].condition.field).toBe('kind');
  });

  test('updates a fieldset only if all its includes agree', () => {
    /**
     * Build the configuration.
     * @returns {Record<string, any>} Configuration.
     */
    const build = () => ({
      fieldsets: { cond: [{ name: 'url', condition: { field: 'kind' } }] },
      collections: ['posts', 'pages'].map((name) => ({
        name,
        fields: [{ name: 'kind' }, { include: 'cond' }],
      })),
    });

    const one = update(build(), renameField(0, 'type'));

    const both = update(build(), (edited) => {
      edited.collections[0].fields[0].name = 'type';
      edited.collections[1].fields[0].name = 'type';
    });

    expect(one.config.fieldsets.cond[0].condition.field).toBe('kind');
    expect(both.config.fieldsets.cond[0].condition.field).toBe('type');
  });

  test('updates the index file with its own fields apart', () => {
    const { config } = update(
      posts([{ name: 'title' }], {
        summary: '{{title}}',
        index_file: { summary: '{{title}}', fields: [{ name: 'title' }] },
      }),
      (edited) => {
        edited.collections[0].index_file.fields[0].name = 'heading';
      },
    );

    expect(config.collections[0].summary).toBe('{{title}}');
    expect(config.collections[0].index_file.summary).toBe('{{heading}}');
  });

  test('updates an index file sharing the fields of the collection', () => {
    const { config } = update(
      posts([{ name: 'title' }], { index_file: { summary: '{{title}}' } }),
      renameField(0, 'heading'),
    );

    expect(config.collections[0].index_file.summary).toBe('{{heading}}');
  });

  test('updates collection files and singletons', () => {
    /**
     * Build a file.
     * @returns {Record<string, any>} File.
     */
    const file = () => ({
      name: 'a',
      file: 'data/a.yml',
      summary: '{{title}}',
      preview_path: '/{{title}}',
      thumbnail: 'title',
      fields: [{ name: 'title' }],
    });

    const { config, references } = update(
      {
        collections: [{ name: 'data', summary: '{{title}}', files: [file()] }],
        singletons: [{ divider: true }, { ...file(), name: 'home' }],
      },
      (edited) => {
        edited.collections[0].files[0].fields[0].name = 'heading';
        edited.singletons[1].fields[0].name = 'heading';
      },
    );

    const expected = {
      summary: '{{heading}}',
      preview_path: '/{{heading}}',
      thumbnail: 'heading',
    };

    expect(config.collections[0].files[0]).toMatchObject(expected);
    expect(config.singletons[1]).toMatchObject(expected);
    expect(config.collections[0].summary).toBe('{{heading}}');
    expect(references.map(({ option }) => option)).toEqual(
      expect.arrayContaining([
        'collections.data.files.a.summary',
        'singletons.home.summary',
        'collections.data.summary',
      ]),
    );
  });

  test('updates the media library options', () => {
    const { config, references } = update(
      {
        media_libraries: {
          default: { config: { tags: { collection: 'tags', value_field: 'name' } } },
          cloudinary: { filename_template: '{{fields.title}}' },
        },
        asset_collections: [
          {
            name: 'x',
            media_library: { config: { filename_template: '{{fields.title}}' } },
            tags: { collection: 'tags', display_fields: ['name'] },
          },
        ],
        collections: [
          {
            name: 'posts',
            media_library: { config: { prefix: '{{fields.title}}' } },
            fields: [
              { name: 'title' },
              { name: 'f', widget: 'file', media_libraries: { s3: { prefix: '{{title}}' } } },
            ],
          },
          { name: 'tags', fields: [{ name: 'name' }] },
        ],
      },
      (edited) => {
        edited.collections[0].fields[0].name = 'heading';
        edited.collections[1].fields[0].name = 'label';
      },
    );

    expect(config.media_libraries).toEqual({
      default: { config: { tags: { collection: 'tags', value_field: 'label' } } },
      cloudinary: { filename_template: '{{fields.heading}}' },
    });
    expect(config.asset_collections[0]).toMatchObject({
      media_library: { config: { filename_template: '{{fields.heading}}' } },
      tags: { display_fields: ['label'] },
    });
    expect(config.collections[0].media_library.config.prefix).toBe('{{fields.heading}}');
    expect(config.collections[0].fields[1].media_libraries.s3.prefix).toBe('{{heading}}');
    expect(references.map(({ option }) => option)).toEqual(
      expect.arrayContaining([
        'media_libraries.cloudinary.filename_template',
        'asset_collections.x.tags.display_fields',
      ]),
    );
  });

  test('updates the fallbacks of the properties of an SEO field', () => {
    const { config, references } = update(
      posts([
        { name: 'excerpt' },
        {
          name: 'seo',
          widget: 'seo',
          fields: [
            'image',
            { name: 'title', fallback: ['excerpt', 'other'] },
            { name: 'description', fallback: 'excerpt' },
            { name: 'extra', widget: 'string', fallback: 'excerpt' },
          ],
        },
        { name: 'plain', widget: 'seo' },
      ]),
      renameField(0, 'summary'),
    );

    // The IDs of the fields don’t matter here
    expect(JSON.parse(JSON.stringify(config.collections[0].fields[1].fields))).toEqual([
      'image',
      { name: 'title', fallback: ['summary', 'other'] },
      { name: 'description', fallback: 'summary' },
      { name: 'extra', widget: 'string', fallback: 'excerpt' },
    ]);
    expect(references).toContainEqual({
      option: 'collections.posts.fields.seo.fields.description.fallback',
      from: 'excerpt',
      to: 'summary',
    });
  });

  test('names a renamed title or order field in the options relying on the name', () => {
    const { config, references } = update(
      posts([{ name: 'title' }, { name: 'order' }], { reorder: true }),
      (edited) => {
        renameField(0, 'heading')(edited);
        renameField(1, 'weight')(edited);
      },
    );

    expect(config.collections[0]).toMatchObject({
      identifier_field: 'heading',
      reorder: { key: 'weight' },
    });
    expect(references).toEqual([
      { option: 'collections.posts.identifier_field', from: 'title', to: 'heading' },
      { option: 'collections.posts.reorder.key', from: 'order', to: 'weight' },
    ]);
    expect(
      update(posts([{ name: 'order' }], { reorder: { group: 'a' } }), renameField(0, 'weight'))
        .config.collections[0].reorder,
    ).toEqual({ group: 'a', key: 'weight' });
  });

  test('leaves the options out when the fields they rely on are still there or gone', () => {
    const fields = [{ name: 'title' }, { name: 'order' }, { name: 'a' }];

    [
      // Another field takes over the name
      (/** @type {any} */ edited) => {
        renameField(0, 'heading')(edited);
        renameField(2, 'title')(edited);
      },
      // The fields are deleted
      (/** @type {any} */ edited) => {
        edited.collections[0].fields.splice(0, 2);
      },
    ].forEach((edit) => {
      const { config, references } = update(posts(fields, { reorder: true }), edit);

      expect(config.collections[0].reorder).toBe(true);
      expect(config.collections[0]).not.toHaveProperty('identifier_field');
      expect(references).toEqual([]);
    });
  });

  test('leaves companion files out of the commit messages, but not of media options', () => {
    const { config, references } = update(
      {
        backend: { commit_messages: { update: 'Update {{fields.title}}' } },
        media_libraries: { default: { config: { prefix: '{{fields.title}}-' } } },
        ...posts([{ name: 'title' }], {
          path: '{{slug}}/index',
          companion_files: [{ name: 'a', path: '{{slug}}/a', fields: [{ name: 'title' }] }],
        }),
      },
      renameField(0, 'heading'),
    );

    // The commit messages are of entries, which have the fields of the main file alone
    expect(config.backend.commit_messages.update).toBe('Update {{fields.heading}}');
    // The media options apply to every file, and the two disagree
    expect(config.media_libraries.default.config.prefix).toBe('{{fields.title}}-');
    expect(references.map(({ option }) => option)).not.toContain(
      'media_libraries.default.config.prefix',
    );
  });

  test('updates the global commit messages if every collection agrees', () => {
    const original = {
      backend: {
        commit_messages: { update: 'Update {{fields.title}}', delete: 'Delete {{title}}' },
      },
      collections: ['a', 'b'].map((name) => ({ name, fields: [{ name: 'title' }] })),
    };

    expect(
      update(original, (edited) => {
        edited.collections.forEach((/** @type {any} */ collection) => {
          collection.fields[0].name = 'heading';
        });
      }),
    ).toMatchObject({
      config: {
        backend: {
          commit_messages: { update: 'Update {{fields.heading}}', delete: 'Delete {{title}}' },
        },
      },
      references: expect.arrayContaining([
        {
          option: 'backend.commit_messages.update',
          from: 'Update {{fields.title}}',
          to: 'Update {{fields.heading}}',
        },
      ]),
    });
    expect(update(original, renameField(0, 'heading')).config.backend).toEqual(original.backend);
  });

  test('updates the options in collection groups', () => {
    const { config, references } = update(
      {
        collection_groups: [
          {
            name: 'site',
            collections: [
              { name: 'posts', summary: '{{title}}', fields: [{ name: 'title' }] },
              {
                name: 'pages',
                fields: [
                  {
                    name: 'post',
                    widget: 'relation',
                    collection: 'posts',
                    value_field: 'title',
                  },
                ],
              },
            ],
            singletons: [{ name: 'home', summary: '{{intro}}', fields: [{ name: 'intro' }] }],
          },
        ],
      },
      (edited) => {
        const [{ collections, singletons }] = edited.collection_groups;

        collections[0].fields[0].name = 'heading';
        singletons[0].fields[0].name = 'lead';
      },
    );

    const [{ collections, singletons }] = config.collection_groups;

    expect(collections[0]).toMatchObject({ summary: '{{heading}}', identifier_field: 'heading' });
    expect(collections[1].fields[0].value_field).toBe('heading');
    expect(singletons[0].summary).toBe('{{lead}}');
    expect(references.map(({ option }) => option)).toEqual(
      expect.arrayContaining(['collections.posts.summary', 'singletons.home.summary']),
    );
  });

  test('copes with things added since the configuration was read', () => {
    const { config } = update(posts([{ name: 'title' }]), (edited) => {
      edited.collections.push({ name: 'new', summary: '{{a}}', fields: [{ name: 'a' }] });
      edited.asset_collections = [{ name: 'x' }];
      edited.singletons = [{ name: 'home', summary: '{{b}}', fields: [{ name: 'b' }] }];
      edited.collections[0].index_file = { summary: '{{heading}}' };
      edited.collections[0].fields[0].name = 'heading';
    });

    expect(config.collections[1].summary).toBe('{{a}}');
    expect(config.singletons[0].summary).toBe('{{b}}');
    expect(config.collections[0].index_file.summary).toBe('{{heading}}');
  });

  test('keeps a reference through a Relation field to an unknown collection', () => {
    const { config } = update(
      posts([{ name: 'author', widget: 'relation', collection: 'gone' }], {
        summary: '{{author.@name}}',
      }),
      renameField(0, 'writer'),
    );

    expect(config.collections[0].summary).toBe('{{writer.@name}}');
  });

  test('copes with a fieldset included twice', () => {
    const { config } = update(
      {
        fieldsets: { link: [{ name: 'url' }, { name: 'text', condition: { field: 'url' } }] },
        ...posts([
          { name: 'a', widget: 'object', fields: [{ include: 'link' }] },
          { name: 'b', widget: 'object', fields: [{ include: 'link' }] },
        ]),
      },
      (edited) => {
        edited.fieldsets.link[0].name = 'href';
      },
    );

    expect(config.fieldsets.link[1].condition.field).toBe('href');
  });
});
