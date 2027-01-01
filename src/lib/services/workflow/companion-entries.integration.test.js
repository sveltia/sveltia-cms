// @vitest-environment happy-dom
/**
 * Entries of other collections riding along in the pull request of an entry, which nothing requires
 * the entry to refer to, have to be shown before they’re published.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { createFileList } from '$lib/services/backends/process';
import { cmsConfigErrors, cmsConfigVersion } from '$lib/services/config';
import { getCollection } from '$lib/services/contents/collection';
import { _resetEntriesByCollectionCache } from '$lib/services/contents/collection/entries';
import { createDraft } from '$lib/services/contents/draft/create';
import { EntryDraftState } from '$lib/services/contents/draft/state.svelte';
import { getLocaleDiffs } from '$lib/services/contents/entry/revisions/view';
import { prepareEntries } from '$lib/services/contents/file/process';
import { allUnpublishedEntries, getPublishedVersion } from '$lib/services/workflow';
import { getCompanionEntryItems } from '$lib/services/workflow/companion-entries';
import { convertPullRequest } from '$lib/services/workflow/entries';
import { findUnexpectedChanges } from '$lib/services/workflow/merge-checks';
import { getReviewFiles } from '$lib/services/workflow/reviews/files';
import { buildReviewBody, parseBody } from '$lib/services/workflow/reviews/records';
import { getFieldTarget } from '$lib/services/workflow/reviews/view';
import { initTestConfig, setEntries } from '$lib/test/config';

vi.mock('$lib/services/api/immutable', () => import('$lib/test/immutable'));

const fields = [
  { name: 'title', widget: 'string', i18n: true },
  { name: 'body', widget: 'markdown', i18n: true },
];

const CONFIG = {
  publish_mode: /** @type {const} */ ('editorial_workflow'),
  i18n: { structure: /** @type {const} */ ('multiple_files'), locales: ['en', 'fr', 'de'] },
  collections: [
    { name: 'posts', folder: 'content/posts', create: true, i18n: true, fields },
    {
      name: 'pages',
      label_singular: 'Page',
      folder: 'content/pages',
      create: true,
      i18n: true,
      fields,
    },
    {
      name: 'links',
      file: 'data/links.json',
      publish_mode: /** @type {const} */ ('simple'),
      create: true,
      fields: [{ name: 'title', widget: 'string' }],
    },
  ],
};

/**
 * Get the text of a Markdown file.
 * @param {string} title Title.
 * @param {string} body Body.
 * @returns {string} Text.
 */
const md = (title, body) => `---\ntitle: ${title}\n---\n${body}\n`;

/** @type {Record<string, string>} */
const PUBLISHED = {
  'content/posts/hello.en.md': md('Hello', 'Hi'),
  'content/pages/about.en.md': md('About', 'Old body'),
  'content/pages/about.fr.md': md('À propos', 'Ancien texte'),
  'content/pages/team.en.md': md('Team', 'Us'),
  'content/pages/team.fr.md': md('Équipe', 'Nous'),
  'content/pages/team.de.md': md('Das Team', 'Wir'),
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
 * Open a pull request for the post, changing the given files.
 * @param {Record<string, string | null>} files Text of each file, or `null` for a deleted one.
 * @returns {Promise<any>} Entry of the pull request.
 */
const open = async (files) => {
  const { entries } = await convertPullRequest(
    /** @type {any} */ ({
      number: 1,
      branch: 'cms/posts/hello',
      headSHA: 'head',
      status: 'draft',
      files: Object.entries(files).map(([path, text]) =>
        text === null
          ? { path, name: path.split('/').pop(), sha: '', size: 0, deleted: true }
          : { ...toItem(path, text), text },
      ),
    }),
  );

  allUnpublishedEntries.current = entries;

  return entries[0];
};

/**
 * Get what the Review dialog shows for the entry.
 * @param {any} entry Entry.
 * @returns {any[]} Files.
 */
const review = (entry) => {
  const entryDraft = new EntryDraftState();

  createDraft({
    entryDraft,
    collection: /** @type {any} */ (getCollection('posts')),
    originalEntry: entry,
  });

  return getReviewFiles({
    draft: /** @type {any} */ (entryDraft.current),
    entry,
    publishedEntry: getPublishedVersion(entry),
  });
};

/**
 * Get the values of the changed fields of a file, by locale.
 * @param {any} file File.
 * @returns {Record<string, string[]>} Text of each side, e.g. `body: Old > New`.
 */
const getChanges = ({ draft, from, to }) =>
  Object.fromEntries(
    getLocaleDiffs({ draft, from, to }).map(({ locale, values, others }) => [
      locale,
      [...values, ...others].map(({ keyPath, rows }) => {
        const [before, after] = /** @type {const} */ (['left', 'right']).map((side) =>
          rows.map((row) => row[side].segments.map(({ text }) => text).join('')).join(''),
        );

        return `${keyPath}: ${before} > ${after}`;
      }),
    ]),
  );

const changes = {
  'content/posts/hello.en.md': md('Hello', 'Hi there'),
  // Nothing in the post refers to either page
  'content/pages/about.en.md': md('About', 'Sneaky body'),
  'content/pages/about.fr.md': null,
  'content/pages/new.en.md': md('New', 'Surprise body'),
};

describe('companion entries the main entry does not refer to', () => {
  beforeEach(async () => {
    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
    await initTestConfig(/** @type {any} */ (CONFIG));
    expect(cmsConfigErrors.current).toEqual([]);
    cmsConfigVersion.current = 'x';
    allUnpublishedEntries.current = [];

    const { entryFiles } = createFileList(
      Object.entries(PUBLISHED).map(([path, text]) => toItem(path, text)),
    );

    const { entries } = await prepareEntries(
      entryFiles.map((file) => ({ ...file, text: PUBLISHED[file.path] })),
    );

    setEntries(entries);
    _resetEntriesByCollectionCache();
  });

  test('are published, and shown with their changes', async () => {
    const entry = await open(changes);

    expect(
      await findUnexpectedChanges(entry, [
        { path: 'content/posts/hello.en.md', status: 'modified', mode: '100644' },
        { path: 'content/pages/about.en.md', status: 'modified', mode: '100644' },
        { path: 'content/pages/about.fr.md', status: 'removed' },
        { path: 'content/pages/new.en.md', status: 'added', mode: '100644' },
      ]),
    ).toEqual([]);

    const [main, about, added, ...others] = review(entry);

    expect(others).toEqual([]);
    expect(main.name).toBe('');
    expect(about).toMatchObject({
      name: 'entry:content%2Fpages%2Fabout.en.md%23about',
      label: 'workflow.companion_entry',
      paths: ['content/pages/about.en.md', 'content/pages/about.fr.md'],
      deleted: false,
    });
    expect(getChanges(about)).toEqual({
      en: ['body: Old body > Sneaky body'],
      fr: ['title: À propos > ', 'body: Ancien texte > '],
    });
    expect(added).toMatchObject({
      label: 'workflow.companion_entry',
      paths: ['content/pages/new.en.md'],
      from: undefined,
    });
    expect(getChanges(added)).toEqual({ en: ['title:  > New', 'body:  > Surprise body'] });
  });

  test('can be commented on, without a field to jump to in the editor', async () => {
    const entry = await open(changes);

    const draft = /** @type {any} */ ({
      originalEntry: entry,
      currentLocales: { en: true },
      currentValues: { en: { body: 'Hi there' } },
    });

    const comment = {
      id: 'c1',
      path: 'content/pages/about.en.md',
      locale: 'en',
      field: 'body',
      label: 'Page: About › body',
    };

    const body = buildReviewBody({ verdict: 'commented', comments: [{ ...comment, body: 'No' }] });

    expect(parseBody(body).comments).toEqual([{ ...comment, body: 'No' }]);
    expect(getFieldTarget(draft, comment)).toBeUndefined();
  });

  test('are listed as new once the published version is gone', async () => {
    const entry = await open(changes);

    setEntries([]);

    const [, about] = review(entry);

    expect(about.from).toBeUndefined();
    expect(getCompanionEntryItems(entry.workflow.companions)[0].publishedEntry).toBeUndefined();
  });

  test('are shown even if their collection can’t be resolved', async () => {
    const entry = await open(changes);

    entry.workflow.companions = entry.workflow.companions.map((/** @type {any} */ companion) => ({
      ...companion,
      collectionName: 'gone',
    }));

    const [, about, added] = review(entry);

    expect([about.label, added.label]).toEqual(['about', 'new']);
    expect(getChanges(about)).toEqual({
      en: ['body: Old body > Sneaky body'],
      fr: ['title: À propos > ', 'body: Ancien texte > '],
    });
    expect(getChanges(added)).toEqual({ en: ['title:  > New', 'body:  > Surprise body'] });
  });

  test('are told apart if they share a file', async () => {
    const entry = await open({
      'content/posts/hello.en.md': md('Hello', 'Hi there'),
      'data/links.json': '[{"title":"Same"},{"title":"Same"}]',
    });

    const files = review(entry);

    expect(files).toHaveLength(3);
    expect(new Set(files.map(({ name }) => name)).size).toBe(3);
  });

  test('are told apart if they pass for the same published entry', async () => {
    const entry = await open({
      'content/posts/hello.en.md': md('Hello', 'Hi there'),
      'content/pages/about.en.md': md('About', 'Sneaky body'),
      // Linked to another entry, so it’s parsed as one of its own
      'content/pages/about.fr.md': '---\ntitle: À propos\ntranslationKey: other\n---\nTexte\n',
    });

    const [, ...companions] = review(entry);

    expect(companions).toHaveLength(2);
    expect(new Set(companions.map(({ name }) => name)).size).toBe(2);
    expect(companions.map(getChanges)).toEqual([
      expect.objectContaining({ en: ['body: Old body > Sneaky body'] }),
      expect.objectContaining({ fr: expect.arrayContaining(['body: Ancien texte > Texte']) }),
    ]);
  });

  test('are told apart if they also share a file the pull request leaves as it is', async () => {
    const entry = await open({
      'content/posts/hello.en.md': md('Hello', 'Hi there'),
      // Each linked to another entry, so both are completed with the published English file
      'content/pages/team.fr.md': '---\ntitle: Équipe\ntranslationKey: x\n---\nVous\n',
      'content/pages/team.de.md': '---\ntitle: Das Team\ntranslationKey: y\n---\nIhr\n',
    });

    const [, ...companions] = review(entry);

    expect(companions.map(({ paths }) => paths[0])).toEqual([
      'content/pages/team.en.md',
      'content/pages/team.en.md',
    ]);
    expect(new Set(companions.map(({ name }) => name)).size).toBe(2);
    expect(companions.map(getChanges)).toEqual([
      expect.objectContaining({ fr: expect.arrayContaining(['body: Nous > Vous']) }),
      expect.objectContaining({ de: expect.arrayContaining(['body: Wir > Ihr']) }),
    ]);
  });
});
