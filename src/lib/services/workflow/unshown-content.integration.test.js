// @vitest-environment happy-dom
/**
 * Content of an entry file that makes no part of an entry can’t be shown to a reviewer, so a pull
 * request holding it isn’t published, while what a save of the CMS writes still is.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { customFileFormatRegistry } from '$lib/services/api/registries';
import { createFileList } from '$lib/services/backends/process';
import { cmsConfigErrors, cmsConfigVersion } from '$lib/services/config';
import { allEntries } from '$lib/services/contents';
import { getCollection } from '$lib/services/contents/collection';
import { _resetEntriesByCollectionCache } from '$lib/services/contents/collection/entries';
import { createDraft } from '$lib/services/contents/draft/create';
import { formatEntryData } from '$lib/services/contents/draft/save/entry-file';
import { EntryDraftState } from '$lib/services/contents/draft/state.svelte';
import { getLocaleDiffs } from '$lib/services/contents/entry/revisions/view';
import { combineArrayFileChanges } from '$lib/services/contents/file/array';
import { arrayFileItems, prepareEntries } from '$lib/services/contents/file/process';
import { allUnpublishedEntries, getPublishedVersion } from '$lib/services/workflow';
import { convertPullRequest } from '$lib/services/workflow/entries';
import { findUnexpectedChanges } from '$lib/services/workflow/merge-checks';
import { getReviewFiles } from '$lib/services/workflow/reviews/files';
import { findUnshownContentPaths } from '$lib/services/workflow/unshown-content';
import { initTestConfig, setEntries } from '$lib/test/config';

vi.mock('$lib/services/api/immutable', () => import('$lib/test/immutable'));

const fields = [
  { name: 'title', widget: 'string', i18n: true },
  { name: 'body', widget: 'markdown', i18n: true },
];

const CONFIG = {
  publish_mode: /** @type {const} */ ('editorial_workflow'),
  i18n: { structure: /** @type {const} */ ('single_file'), locales: ['en', 'fr'] },
  collections: [
    {
      name: 'posts',
      folder: 'content/posts',
      create: true,
      i18n: true,
      fields,
      companion_files: [
        {
          name: 'meta',
          path: '{{slug}}/meta',
          extension: 'yaml',
          format: 'yaml',
          i18n: true,
          fields: [{ name: 'title', widget: 'string', i18n: true }],
        },
      ],
    },
    { name: 'pages', folder: 'content/pages', create: true, i18n: true, fields },
    {
      name: 'records',
      folder: 'content/records',
      create: true,
      extension: 'yml',
      fields,
    },
    {
      name: 'notes',
      folder: 'content/notes',
      create: true,
      i18n: { structure: /** @type {const} */ ('single_file_default_root') },
      fields,
    },
    {
      name: 'links',
      file: 'data/links.json',
      publish_mode: /** @type {const} */ ('simple'),
      create: true,
      fields: [{ name: 'title', widget: 'string' }],
    },
    {
      name: 'extra',
      file: 'data/extra.json',
      publish_mode: /** @type {const} */ ('simple'),
      create: true,
      fields: [{ name: 'title', widget: 'string' }],
    },
    {
      name: 'terms',
      file: 'data/new-terms.json',
      publish_mode: /** @type {const} */ ('simple'),
      create: true,
      i18n: true,
      fields: [{ name: 'title', widget: 'string', i18n: true }],
    },
  ],
};

/**
 * Get the text of a Markdown file holding every locale.
 * @param {string} title Title.
 * @param {string} [more] Text added to the front matter.
 * @param {string} [below] Text below the front matter.
 * @returns {string} Text.
 */
const md = (title, more = '', below = '') => {
  const en = `en:\n  title: ${title}\n  body: Body\n`;
  const fr = `fr:\n  title: ${title} FR\n  body: Corps\n`;

  return `---\n${en}${fr}${more}---\n${below}`;
};

/** @type {Record<string, string>} */
const PUBLISHED = {
  'content/posts/hello.md': md('Hello'),
  'content/posts/hello/meta.yaml': 'en:\n  title: Meta\nfr:\n  title: Méta\n',
  'content/pages/about.md': md('About'),
  'content/records/first.yml': 'title: First\n',
  'content/notes/first.md':
    '---\nlang:\n  - en\n  - fr\ntitle: First\nfr:\n  title: Premier\n---\n',
};

/**
 * Make a file list item as a backend does.
 * @param {string} path Path.
 * @param {string} text Text.
 * @returns {any} Item.
 */
const toItem = (path, text) => ({
  path,
  name: path.split('/').pop(),
  sha: `${path}:${text}`,
  size: text.length,
});

/**
 * Open a pull request for the post, changing the given files, and check what it can’t publish.
 * @param {Record<string, string>} files Text of each file.
 * @returns {Promise<string[]>} Paths of the files that aren’t accounted for.
 */
const check = async (files) => {
  const { entries } = await convertPullRequest(
    /** @type {any} */ ({
      number: 1,
      branch: 'cms/posts/hello',
      headSHA: 'head',
      status: 'draft',
      files: Object.entries(files).map(([path, text]) => ({ ...toItem(path, text), text })),
    }),
  );

  allUnpublishedEntries.current = entries;

  return findUnexpectedChanges(
    entries[0],
    Object.keys(files).map((path) => ({
      path,
      status: path in PUBLISHED ? 'modified' : 'added',
      mode: '100644',
    })),
  );
};

/**
 * Write an entry the way a save of the CMS does.
 * @param {string} collectionName Collection name.
 * @param {string} path Path of the published file.
 * @param {string} title New title in the default locale.
 * @returns {Promise<string>} File content.
 */
const save = async (collectionName, path, title) => {
  const collection = /** @type {any} */ (getCollection(collectionName));

  const published = /** @type {any} */ (
    allEntries.current.find((e) => Object.values(e.locales).some((l) => l.path === path))
  );

  const entry = structuredClone(published);

  entry.locales.en.content.title = title;

  return formatEntryData({
    draft: {
      collection,
      collectionName,
      collectionFile: undefined,
      fields: collection.fields,
      isIndexFile: false,
    },
    config: collection,
    _file: collection._file,
    entry,
  });
};

describe('content the CMS can’t show', () => {
  beforeEach(async () => {
    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
    await initTestConfig(/** @type {any} */ (CONFIG));
    expect(cmsConfigErrors.current).toEqual([]);
    cmsConfigVersion.current = 'x';
    allUnpublishedEntries.current = [];
    // A pull request converted by another test leaves its items behind
    arrayFileItems.clear();

    const { entryFiles } = createFileList(
      Object.entries(PUBLISHED).map(([path, text]) => toItem(path, text)),
    );

    const { entries } = await prepareEntries(
      entryFiles.map((file) => ({ ...file, text: PUBLISHED[file.path] })),
    );

    setEntries(entries);
    _resetEntriesByCollectionCache();
  });

  describe.each([
    ['the main entry', 'content/posts/hello.md'],
    ['a companion entry', 'content/pages/about.md'],
  ])('in %s, with the single_file structure', (_name, path) => {
    test.each([
      ['an unconfigured locale', md('New', 'de:\n  title: Hidden\n')],
      ['another property', md('New', 'redirect: https://example.com/\n')],
      ['text below the front matter', md('New', '', 'Hidden text\n')],
      ['a locale that isn’t an object', '---\nen:\n  title: New\nfr: Hidden\n---\n'],
      ['a locale holding a list', '---\nen:\n  title: New\nfr:\n  - Hidden\n---\n'],
    ])('isn’t published with %s', async (_label, text) => {
      expect(await check({ 'content/posts/hello.md': md('Hello 2'), [path]: text })).toEqual([
        path,
      ]);
    });

    test('is published as a save writes it', async () => {
      const text = await save(path.includes('posts') ? 'posts' : 'pages', path, 'Changed');

      expect(text).toContain('title: Changed');
      expect(await check({ 'content/posts/hello.md': md('Hello 2'), [path]: text })).toEqual([]);
    });

    test('is published with empty stubs, which hold nothing', async () => {
      expect(
        await check({
          'content/posts/hello.md': md('Hello 2'),
          [path]: '---\nen:\n  title: New\nfr:\nde:\n---\n',
        }),
      ).toEqual([]);
    });
  });

  test('a property named like one internal to the editor is shown in the Review dialog', async () => {
    const path = 'content/posts/hello.md';

    const text = md('Hello').replace(
      '  body: Body\n',
      '  body: Body\n  meta:\n    __sc_x: Hidden\n',
    );

    await check({ [path]: text });

    const entry = allUnpublishedEntries.current[0];
    const entryDraft = new EntryDraftState();

    createDraft({
      entryDraft,
      collection: /** @type {any} */ (getCollection('posts')),
      originalEntry: entry,
    });

    const [{ draft, from, to }] = getReviewFiles({
      draft: /** @type {any} */ (entryDraft.current),
      entry,
      publishedEntry: getPublishedVersion(entry),
    });

    const [diff] = getLocaleDiffs({ draft, from, to });

    expect(diff.others.map(({ keyPath }) => keyPath)).toEqual(['meta.__sc_x']);
  });

  test('is found in a file that can’t be parsed or has no text, not in one unknown', async () => {
    const path = 'content/posts/hello.md';
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});

    await check({ [path]: md('New') });

    const entry = allUnpublishedEntries.current[0];
    const [file] = entry.workflow.pullRequest.files;

    file.text = '---\nen: [\n---\n';
    expect(await findUnshownContentPaths(entry, [path])).toEqual([path]);

    file.text = undefined;
    expect(await findUnshownContentPaths(entry, [path])).toEqual([path]);

    entry.workflow.pullRequest.files = [];
    expect(await findUnshownContentPaths(entry, [path])).toEqual([]);
    expect(await findUnshownContentPaths(entry, ['static/a.png'])).toEqual([]);

    log.mockRestore();
  });

  test('isn’t looked for in what a custom parser reads', async () => {
    const path = 'content/posts/hello.md';
    const text = md('New', 'added: true\n');

    await check({ [path]: text });
    customFileFormatRegistry.set('frontmatter', {
      extension: 'md',
      /**
       * Read nothing of the file.
       * @returns {Promise<object>} Content.
       */
      parser: async () => ({}),
    });

    expect(await findUnshownContentPaths(allUnpublishedEntries.current[0], [path])).toEqual([]);

    customFileFormatRegistry.delete('frontmatter');
  });

  test('isn’t published in a companion file', async () => {
    const path = 'content/posts/hello/meta.yaml';
    const text = 'en:\n  title: Meta 2\nde:\n  title: Hidden\n';

    expect(await check({ 'content/posts/hello.md': md('Hello 2'), [path]: text })).toEqual([path]);
    expect(
      await check({
        'content/posts/hello.md': md('Hello 2'),
        [path]: 'en:\n  title: Meta 2\nfr:\n  title: Méta\n',
      }),
    ).toEqual([]);
  });

  test('isn’t published in a new single_file_default_root file', async () => {
    const path = 'content/notes/new.md';

    expect(
      await check({
        'content/posts/hello.md': md('Hello 2'),
        [path]: '---\ntitle: New\nfr: Hidden\n---\n',
      }),
    ).toEqual([path]);
  });

  test('isn’t needed to publish a single_file_default_root file as a save writes it', async () => {
    const path = 'content/notes/first.md';
    const text = await save('notes', path, 'Changed');

    expect(await check({ 'content/posts/hello.md': md('Hello 2'), [path]: text })).toEqual([]);
  });

  describe('in a file holding all the entries of its collection', () => {
    test.each([
      ['a string', '[{"title": "New"}, "Hidden"]'],
      ['a number', '[{"title": "New"}, 5]'],
      ['a list', '[{"title": "New"}, ["Hidden"]]'],
    ])('isn’t published with a new item that is %s', async (_label, text) => {
      const path = 'data/extra.json';

      expect(await check({ 'content/posts/hello.md': md('Hello 2'), [path]: text })).toEqual([
        path,
      ]);
    });

    test('is published as a save writes a new one', async () => {
      const path = 'data/extra.json';

      const { changes } = await combineArrayFileChanges([
        { action: 'create', path, slug: '0', data: '{"title": "New"}' },
      ]);

      const text = /** @type {string} */ (changes[0].data);

      expect(await check({ 'content/posts/hello.md': md('Hello 2'), [path]: text })).toEqual([]);
    });

    test('isn’t published when it isn’t an array', async () => {
      const path = 'data/extra.json';

      expect(
        await check({ 'content/posts/hello.md': md('Hello 2'), [path]: '{"title": "New"}' }),
      ).toEqual([path]);
    });

    test('with i18n, isn’t published with content outside the locales', async () => {
      const path = 'data/new-terms.json';

      expect(
        await check({
          'content/posts/hello.md': md('Hello 2'),
          [path]: '[{"en": {"title": "Two"}, "de": {"title": "Hidden"}}]',
        }),
      ).toEqual([path]);
      expect(
        await check({
          'content/posts/hello.md': md('Hello 2'),
          [path]: '[{"en": {"title": "Two"}}]',
        }),
      ).toEqual([]);
    });
  });

  describe.each([
    ['a new', 'content/records/new.yml'],
    ['an edited', 'content/records/first.yml'],
  ])('in %s YAML file without i18n', (_name, path) => {
    test.each([
      ['an ordered map', '--- !!omap\n- title: Hidden\n'],
      ['a set', '--- !!set\n? Hidden\n'],
    ])('isn’t published as %s', async (_label, text) => {
      expect(await check({ 'content/posts/hello.md': md('Hello 2'), [path]: text })).toEqual([
        path,
      ]);
    });

    test('is published as an object', async () => {
      const files = { 'content/posts/hello.md': md('Hello 2'), [path]: 'title: Shown\n' };

      expect(await check(files)).toEqual([]);
    });
  });
});
