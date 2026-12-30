// @vitest-environment happy-dom
/**
 * Updating the links in bodies by site URL when a save changes the URL of a page.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { createFileList } from '$lib/services/backends/process';
import { saveChanges } from '$lib/services/backends/save';
import { cmsConfigErrors } from '$lib/services/config';
import { allEntries } from '$lib/services/contents';
import { getCollection } from '$lib/services/contents/collection';
import { _resetEntriesByCollectionCache } from '$lib/services/contents/collection/entries';
import { createDraft } from '$lib/services/contents/draft/create';
import { saveEntry } from '$lib/services/contents/draft/save';
import { EntryDraftState } from '$lib/services/contents/draft/state.svelte';
import { updateSlugs } from '$lib/services/contents/editor/slug';
import {
  addPendingEntries,
  createPendingEntry,
} from '$lib/services/contents/fields/relation/quick-add/create';
import { prepareEntries } from '$lib/services/contents/file/process';
import { user } from '$lib/services/user/account.svelte';
import { initTestConfig, setEntries } from '$lib/test/config';

/**
 * @import { EntryDraft } from '$lib/types/private';
 */

vi.mock('$lib/services/api/immutable', () => import('$lib/test/immutable'));

vi.mock('$lib/services/backends/save', () => ({
  saveChanges: vi.fn(async ({ savingEntries }) => ({
    savedEntries: savingEntries,
    commit: { sha: 'x', files: {} },
  })),
}));

/**
 * Load files the way a backend does.
 * @param {Record<string, string>} files File contents keyed by path.
 */
const load = async (files) => {
  const { entryFiles } = createFileList(
    Object.entries(files).map(([path, text]) => ({
      path,
      name: /** @type {string} */ (path.split('/').pop()),
      sha: path,
      size: text.length,
    })),
  );

  const { entries } = await prepareEntries(
    entryFiles.map((file) => ({ ...file, text: files[file.path] })),
  );

  setEntries(entries);
  _resetEntriesByCollectionCache();
};

const body = { name: 'body', widget: 'richtext', required: false, i18n: true };
const title = { name: 'title', i18n: true };

/**
 * Get an entry collection.
 * @param {string} name Name.
 * @param {Record<string, any>} [options] Options.
 * @returns {Record<string, any>} Collection.
 */
const createCollection = (name, options = {}) => ({
  name,
  folder: name,
  create: true,
  i18n: true,
  fields: [title, body],
  ...options,
});

/**
 * Load a configuration.
 * @param {Record<string, any>[]} collections Collections.
 * @param {string[]} [locales] Locales, the first being the default.
 */
const init = async (collections, locales = ['en', 'uk']) => {
  await initTestConfig(
    /** @type {any} */ ({
      i18n: { structure: 'multiple_files', locales, default_locale: locales[0] },
      collections,
    }),
  );
  expect(cmsConfigErrors.current).toEqual([]);
};

/**
 * Create a draft.
 * @param {string} collectionName Collection name.
 * @param {string} [path] Path of a file of the entry to edit. A new entry by default.
 * @returns {EntryDraft} Draft.
 */
const createTestDraft = (collectionName, path) => {
  const originalEntry = path
    ? allEntries.current.find(({ locales }) =>
        Object.values(locales).some((locale) => locale.path === path),
      )
    : undefined;

  expect(!!originalEntry).toBe(!!path);

  const draft = /** @type {EntryDraft} */ (
    createDraft({
      entryDraft: new EntryDraftState(),
      collection: /** @type {any} */ (getCollection(collectionName)),
      originalEntry,
    })
  );

  draft.interacted = true;

  return draft;
};

/**
 * Save an entry and get the changes made to the files.
 * @param {EntryDraft} draft Draft.
 * @returns {Promise<{ list: string[], text: (path: string) => string }>} Summary of the changes,
 * and a function getting the new text of a file, which has to be written only once.
 */
const save = async (draft) => {
  await saveEntry({ draft });

  const [args] = /** @type {any} */ (vi.mocked(saveChanges).mock.calls.at(-1));
  const { changes } = args;

  return {
    list: changes
      .map((/** @type {any} */ { action, path, previousPath }) =>
        [action, previousPath, path].filter(Boolean).join(' '),
      )
      .sort(),
    /**
     * Get the new text of a file.
     * @param {string} path Path.
     * @returns {string} Text.
     */
    text: (path) => {
      const written = changes.filter((/** @type {any} */ change) => change.path === path);

      expect(written).toHaveLength(1);

      return written[0].data;
    },
  };
};

/**
 * Get the text of a file.
 * @param {string[]} frontMatter Front matter lines.
 * @param {string} [content] Body.
 * @returns {string} Text.
 */
const file = (frontMatter, content) =>
  `---\n${frontMatter.join('\n')}\n---\n${content ? `\n${content}\n` : ''}`;

describe('updating links to a page whose URL changes', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
    user.account = /** @type {any} */ ({ login: 'a', name: 'A' });
    vi.mocked(saveChanges).mockClear();
  });

  describe('in other collections', () => {
    const fields = [
      title,
      body,
      {
        name: 'sections',
        widget: 'list',
        required: false,
        i18n: true,
        fields: [{ name: 'text', widget: 'markdown', i18n: true }],
      },
      {
        name: 'intro',
        widget: 'object',
        required: false,
        i18n: true,
        fields: [{ name: 'summary', widget: 'markdown', i18n: true }],
      },
      { name: 'note', required: false, i18n: true },
    ];

    beforeEach(async () => {
      await init(
        [
          createCollection('pages', { preview_path: '{{locale}}/pages/{{slug}}' }),
          createCollection('posts', { fields }),
        ],
        ['en', 'uk', 'fr'],
      );
      await load({
        'pages/drill.en.md': file(
          ['title: Drill'],
          'I am [here](/en/pages/drill) and [there](/en/pages/saw)',
        ),
        'pages/drill.uk.md': file(['title: Дриль'], '[Я](/uk/pages/drill)'),
        'pages/saw.en.md': file(['title: Saw'], 'Saw'),
        'posts/a.en.md': file(
          [
            'title: A',
            'sections:',
            '  - text: "[One](/en/pages/drill)"',
            '  - text: "[Two](/en/pages/saw)"',
            'intro:',
            '  summary: "[Three](/en/pages/drill#top)"',
            'note: "[Not](/en/pages/drill)"',
          ],
          '[Drill](/en/pages/drill/?q=1 "Title")',
        ),
        'posts/a.uk.md': file(['title: А'], '[Дриль](/uk/pages/drill) [English](/en/pages/drill)'),
        // The page has no French version, so the link is to another one
        'posts/a.fr.md': file(['title: A'], '[Perceuse](/en/pages/drill)'),
        'posts/b.en.md': file(['title: B'], '[Saw](/en/pages/saw)'),
      });
    });

    test('rewrites bodies, nested fields and the entry itself, in each locale', async () => {
      const draft = createTestDraft('pages', 'pages/drill.en.md');

      updateSlugs({ draft, slugs: { _: 'power-drill' } });

      const { list, text } = await save(draft);

      expect(list).toEqual([
        'move pages/drill.en.md pages/power-drill.en.md',
        'move pages/drill.uk.md pages/power-drill.uk.md',
        'update posts/a.en.md',
        'update posts/a.fr.md',
        'update posts/a.uk.md',
      ]);

      expect(text('pages/power-drill.en.md')).toContain(
        'I am [here](/en/pages/power-drill) and [there](/en/pages/saw)',
      );
      expect(text('pages/power-drill.uk.md')).toContain('[Я](/uk/pages/power-drill)');

      const en = text('posts/a.en.md');

      expect(en).toContain('[One](/en/pages/power-drill)');
      expect(en).toContain('[Two](/en/pages/saw)');
      expect(en).toContain('[Three](/en/pages/power-drill#top)');
      expect(en).toContain('[Drill](/en/pages/power-drill/?q=1 "Title")');
      // A String field is not looked into
      expect(en).toContain('[Not](/en/pages/drill)');
      expect(text('posts/a.uk.md')).toContain(
        '[Дриль](/uk/pages/power-drill) [English](/en/pages/power-drill)',
      );
      expect(text('posts/a.fr.md')).toContain('[Perceuse](/en/pages/power-drill)');
    });
  });

  test('matches a slug in its encoded and plain forms, keeping each form', async () => {
    await init(
      [createCollection('pages', { preview_path: 'pages/{{slug}}' }), createCollection('posts')],
      ['en'],
    );

    const encoded = encodeURI('/pages/привіт');

    await load({
      'pages/привіт.en.md': file(['title: Hi'], 'Hi'),
      'posts/a.en.md': file(['title: A'], `[Encoded](${encoded}) [Plain](/pages/привіт)`),
    });

    const draft = createTestDraft('pages', 'pages/привіт.en.md');

    updateSlugs({ draft, slugs: { _: 'вітаю' } });

    const { text } = await save(draft);

    expect(text('posts/a.en.md')).toContain(
      `[Encoded](${encodeURI('/pages/вітаю')}) [Plain](/pages/вітаю)`,
    );
  });

  test('matches both the `link_path` and `preview_path` URLs', async () => {
    await init(
      [
        createCollection('docs', { link_path: '@/docs/{{slug}}.md', preview_path: 'd/{{slug}}' }),
        createCollection('posts'),
      ],
      ['en'],
    );
    await load({
      'docs/drill.en.md': file(['title: Drill'], 'Drill'),
      'posts/a.en.md': file(['title: A'], '[Zola](@/docs/drill.md) [Site](/d/drill)'),
    });

    const draft = createTestDraft('docs', 'docs/drill.en.md');

    updateSlugs({ draft, slugs: { _: 'saw' } });

    const { text } = await save(draft);

    expect(text('posts/a.en.md')).toContain('[Zola](@/docs/saw.md) [Site](/d/saw)');
  });

  test.each([
    {
      kind: 'date',
      field: { name: 'date', widget: 'datetime', format: 'YYYY-MM-DD' },
      template: '{{year}}/{{slug}}',
      values: ['2020-05-01', '2021-05-01'],
      urls: ['/2020/drill', '/2021/drill'],
    },
    {
      kind: 'category',
      field: { name: 'category' },
      template: '{{fields.category}}/{{slug}}',
      values: ['tools', 'garden'],
      urls: ['/tools/drill', '/garden/drill'],
    },
  ])('follows a URL changed by a $kind field without a slug change', async (args) => {
    const { field, template, values, urls } = args;

    await init(
      [
        createCollection('news', { preview_path: template, fields: [title, field, body] }),
        createCollection('posts'),
      ],
      ['en'],
    );
    await load({
      'news/drill.en.md': file(['title: Drill', `${field.name}: ${values[0]}`], 'Drill'),
      'posts/a.en.md': file(['title: A'], `[Drill](${urls[0]})`),
    });

    const draft = createTestDraft('news', 'news/drill.en.md');

    [, draft.currentValues.en[field.name]] = values;

    const { list, text } = await save(draft);

    expect(list).toEqual(['update news/drill.en.md', 'update posts/a.en.md']);
    expect(text('posts/a.en.md')).toBe(file(['title: A'], `[Drill](${urls[1]})`));
  });

  test('writes no other file when a slug change leaves the URL as it is', async () => {
    await init(
      [
        createCollection('news', {
          preview_path: 'news/{{fields.category}}',
          fields: [title, { name: 'category' }, body],
        }),
        createCollection('posts'),
      ],
      ['en'],
    );
    await load({
      'news/drill.en.md': file(['title: Drill', 'category: tools']),
      'posts/a.en.md': file(['title: A'], '[Drill](/news/tools)'),
    });

    const draft = createTestDraft('news', 'news/drill.en.md');

    updateSlugs({ draft, slugs: { _: 'saw' } });

    expect((await save(draft)).list).toEqual(['move news/drill.en.md news/saw.en.md']);
  });

  test('leaves links to a URL another page has as well', async () => {
    await init(
      [
        createCollection('news', {
          preview_path: 'news/{{fields.category}}',
          fields: [title, { name: 'category' }, body],
        }),
        createCollection('posts'),
      ],
      ['en'],
    );
    await load({
      'news/drill.en.md': file(['title: Drill', 'category: tools']),
      'news/saw.en.md': file(['title: Saw', 'category: tools']),
      'posts/a.en.md': file(['title: A'], '[Tools](/news/tools)'),
    });

    const draft = createTestDraft('news', 'news/drill.en.md');

    draft.currentValues.en.category = 'garden';

    expect((await save(draft)).list).toEqual(['update news/drill.en.md']);
  });

  test('skips a read-only entry while the rename goes through', async () => {
    await init(
      [
        createCollection('pages', { preview_path: 'pages/{{slug}}' }),
        createCollection('posts'),
        createCollection('locked', { readonly: true }),
      ],
      ['en'],
    );
    await load({
      'pages/drill.en.md': file(['title: Drill']),
      'posts/a.en.md': file(['title: A'], '[Drill](/pages/drill)'),
      'locked/b.en.md': file(['title: B'], '[Drill](/pages/drill)'),
    });

    const draft = createTestDraft('pages', 'pages/drill.en.md');

    updateSlugs({ draft, slugs: { _: 'saw' } });

    expect((await save(draft)).list).toEqual([
      'move pages/drill.en.md pages/saw.en.md',
      'update posts/a.en.md',
    ]);
  });

  test('writes an entry with both a reference and a link once, with both', async () => {
    const related = {
      name: 'related',
      widget: 'relation',
      collection: 'pages',
      value_field: '{{slug}}',
      required: false,
    };

    await init([
      createCollection('pages', { preview_path: 'pages/{{slug}}' }),
      createCollection('posts', { fields: [title, related, body] }),
    ]);
    await load({
      'pages/drill.en.md': file(['title: Drill']),
      'pages/drill.uk.md': file(['title: Дриль']),
      'posts/a.en.md': file(['title: A', 'related: drill'], '[Drill](/pages/drill)'),
      'posts/a.uk.md': file(['title: А', 'related: drill'], '[Дриль](/pages/drill)'),
    });

    const draft = createTestDraft('pages', 'pages/drill.en.md');

    updateSlugs({ draft, slugs: { _: 'saw' } });

    const { list, text } = await save(draft);

    expect(list).toEqual([
      'move pages/drill.en.md pages/saw.en.md',
      'move pages/drill.uk.md pages/saw.uk.md',
      'update posts/a.en.md',
      'update posts/a.uk.md',
    ]);
    expect(text('posts/a.en.md')).toBe(file(['title: A', 'related: saw'], '[Drill](/pages/saw)'));
    expect(text('posts/a.uk.md')).toBe(file(['title: А', 'related: saw'], '[Дриль](/pages/saw)'));
  });

  test('doesn’t chain when a page takes the old URL of another in the same save', async () => {
    const ref = { name: 'ref', widget: 'relation', collection: 'pages', value_field: '{{slug}}' };

    await init(
      [
        createCollection('pages', { preview_path: 'p/{{slug}}' }),
        // The URL follows the reference, so it changes with the page referred to
        createCollection('subs', {
          preview_path: 'p/{{fields.ref}}-x',
          fields: [title, ref, body],
        }),
        createCollection('posts'),
      ],
      ['en'],
    );
    await load({
      'pages/a.en.md': file(['title: A']),
      'subs/s.en.md': file(['title: S', 'ref: a']),
      'posts/one.en.md': file(['title: One'], '[Page](/p/a) [Sub](/p/a-x)'),
    });

    const draft = createTestDraft('pages', 'pages/a.en.md');

    updateSlugs({ draft, slugs: { _: 'a-x' } });

    const { text } = await save(draft);

    expect(text('posts/one.en.md')).toBe(file(['title: One'], '[Page](/p/a-x) [Sub](/p/a-x-x)'));
  });

  test('leaves everything but links to the page byte for byte', async () => {
    await init(
      [createCollection('pages', { preview_path: 'pages/{{slug}}' }), createCollection('posts')],
      ['en'],
    );

    const untouched = [
      'Code `[Drill](/pages/drill)` and /pages/drill in text.',
      '',
      '```',
      '[Drill](/pages/drill)',
      '```',
      '',
      '<!-- [Drill](/pages/drill) -->',
      '',
      '![Image](/pages/drill)',
      '',
      '[File](./drill.en.md) [Sibling](drill) [Up](../pages/drill)',
      '',
      '[Absolute](https://example.com/pages/drill) [Other](//example.com/pages/drill)',
      '',
      '[Longer](/pages/drilling)   *  odd   spacing  ',
      '',
      '* list',
      '',
    ].join('\n');

    await load({
      'pages/drill.en.md': file(['title: Drill']),
      'posts/a.en.md': file(['title: "A"'], `${untouched}\n[Drill](/pages/drill)`),
      'posts/b.en.md': file(['title: B'], untouched),
    });

    const draft = createTestDraft('pages', 'pages/drill.en.md');

    updateSlugs({ draft, slugs: { _: 'saw' } });

    const { list, text } = await save(draft);

    expect(list).toEqual(['move pages/drill.en.md pages/saw.en.md', 'update posts/a.en.md']);
    expect(text('posts/a.en.md')).toBe(file(['title: A'], `${untouched}\n[Drill](/pages/saw)`));
  });

  describe('with pages moving along in `subfolders` mode', () => {
    beforeEach(async () => {
      await init(
        [
          createCollection('docs', {
            preview_path: 'docs/{{dirname}}',
            nested: { depth: 10 },
            meta: { path: { widget: 'string', index_file: '_index' } },
          }),
          createCollection('posts'),
        ],
        ['en'],
      );
      await load({
        'docs/about/_index.en.md': file(['title: About'], '[Team](/docs/about/team)'),
        'docs/about/team/_index.en.md': file(
          ['title: Team'],
          '[Up](/docs/about) [Lead](/docs/about/team/lead) [Self](/docs/about/team)',
        ),
        'docs/about/team/lead/_index.en.md': file(['title: Lead'], '[Team](/docs/about/team)'),
        'docs/contact/_index.en.md': file(['title: Contact'], '[Lead](/docs/about/team/lead)'),
        'posts/a.en.md': file(['title: A'], '[Lead](/docs/about/team/lead)'),
      });
    });

    test('updates links to them, their own links and links among them', async () => {
      const draft = createTestDraft('docs', 'docs/about/_index.en.md');

      draft.currentPath = 'contact/about';

      const { list, text } = await save(draft);
      const moved = 'docs/contact/about';

      expect(list).toEqual(
        [
          `move docs/about/_index.en.md ${moved}/_index.en.md`,
          `move docs/about/team/_index.en.md ${moved}/team/_index.en.md`,
          `move docs/about/team/lead/_index.en.md ${moved}/team/lead/_index.en.md`,
          'update docs/contact/_index.en.md',
          'update posts/a.en.md',
        ].sort(),
      );
      expect(text(`${moved}/_index.en.md`)).toContain('[Team](/docs/contact/about/team)');
      expect(text(`${moved}/team/_index.en.md`)).toContain(
        '[Up](/docs/contact/about) [Lead](/docs/contact/about/team/lead) ' +
          '[Self](/docs/contact/about/team)',
      );
      expect(text(`${moved}/team/lead/_index.en.md`)).toContain('[Team](/docs/contact/about/team)');
      expect(text('docs/contact/_index.en.md')).toContain('[Lead](/docs/contact/about/team/lead)');
      expect(text('posts/a.en.md')).toContain('[Lead](/docs/contact/about/team/lead)');
    });
  });

  describe('with entries saved from a Relation field', () => {
    const relation = {
      name: 'post',
      widget: 'relation',
      collection: 'posts',
      value_field: '{{slug}}',
      required: false,
    };

    beforeEach(async () => {
      await init(
        [
          createCollection('pages', {
            preview_path: 'pages/{{slug}}',
            fields: [title, relation, body],
          }),
          createCollection('posts', { slug: '{{title}}' }),
        ],
        ['en'],
      );
      await load({
        'pages/drill.en.md': file(['title: Drill']),
        'posts/old.en.md': file(['title: Old'], '[Drill](/pages/drill)'),
      });
    });

    test.each([
      { kind: 'new', path: undefined, savedPath: 'posts/fresh.en.md', action: 'create' },
      {
        kind: 'edited',
        path: 'posts/old.en.md',
        savedPath: 'posts/old.en.md',
        action: 'update',
      },
    ])('updates the links of a $kind entry, written once', async (args) => {
      const { path, savedPath, action } = args;
      const draft = createTestDraft('pages', 'pages/drill.en.md');
      const postDraft = createTestDraft('posts', path);

      if (!path) {
        postDraft.currentValues.en.title = 'Fresh';
      }

      postDraft.currentValues.en.body = 'Added [Drill](/pages/drill)';

      const pendingEntry = await createPendingEntry({
        draft: postDraft,
        parentDraft: draft,
        fieldConfig: /** @type {any} */ (relation),
      });

      addPendingEntries(draft, [pendingEntry]);
      [draft.currentValues.en.post] = pendingEntry.values;
      updateSlugs({ draft, slugs: { _: 'saw' } });

      const { list, text } = await save(draft);

      expect(list).toContain(`${action} ${savedPath}`);
      expect(text(savedPath)).toContain('Added [Drill](/pages/saw)');

      if (!path) {
        // The stored entry linking to the page is written as well
        expect(text('posts/old.en.md')).toContain('[Drill](/pages/saw)');
      }
    });
  });
});
