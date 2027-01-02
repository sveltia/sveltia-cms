// @vitest-environment happy-dom
/**
 * Publishing must be refused when files are linked to a published entry by a canonical slug or sub
 * path, so that the Review dialog would show them in place of files that stay published.
 */
import { beforeEach, describe, expect, test } from 'vitest';

import { createFileList } from '$lib/services/backends/process';
import { cmsConfigErrors, cmsConfigVersion } from '$lib/services/config';
import { allEntries } from '$lib/services/contents';
import { getCollection, selectedCollection } from '$lib/services/contents/collection';
import { _resetEntriesByCollectionCache } from '$lib/services/contents/collection/entries';
import { prepareEntries } from '$lib/services/contents/file/process';
import { user } from '$lib/services/user/account.svelte';
import { allUnpublishedEntries } from '$lib/services/workflow';
import { convertPullRequest } from '$lib/services/workflow/entries';
import { findUnexpectedChanges, verifyMergeState } from '$lib/services/workflow/merge-checks';
import { initTestConfig, setEntries } from '$lib/test/config';

const CONFIG = {
  publish_mode: /** @type {const} */ ('editorial_workflow'),
  i18n: { structure: /** @type {const} */ ('multiple_files'), locales: ['en', 'fr'] },
  collections: ['posts', 'authors'].map((name) => ({
    name,
    folder: `content/${name}`,
    create: true,
    i18n: true,
    fields: [
      { name: 'title', widget: 'string', i18n: true },
      { name: 'body', widget: 'markdown', i18n: true },
    ],
  })),
};

/**
 * Make the text of a file.
 * @param {string} title Title.
 * @param {string} [key] Canonical slug.
 * @returns {string} Text.
 */
const doc = (title, key) =>
  `---\ntitle: ${title}\n${key ? `translationKey: ${key}\n` : ''}---\nBody`;

const EN = 'content/posts/alpha.en.md';
const FR = 'content/posts/alpha.fr.md';
const JO_EN = 'content/authors/jo.en.md';
const JO_FR = 'content/authors/jo.fr.md';
/** @type {Record<string, string>} */
let published;

/**
 * Make a pull request.
 * @param {Record<string, { text?: string, deleted?: boolean, previousPath?: string }>} files Files.
 * @param {string} [branch] Branch name.
 * @returns {any} Pull request.
 */
const toPullRequest = (files, branch = 'cms/posts/alpha') => ({
  number: 1,
  branch,
  headSHA: 'head',
  status: 'draft',
  files: Object.entries(files).map(([path, file]) => ({
    path,
    name: path.split('/').pop(),
    sha: file.deleted ? '' : `sha:${path}`,
    size: file.text?.length ?? 0,
    ...file,
  })),
});

/**
 * Get what the Git service reports as changed by a pull request.
 * @param {any} pullRequest Pull request.
 * @returns {any[]} Changed files.
 */
const getChanges = (pullRequest) =>
  pullRequest.files.map((/** @type {any} */ { path, deleted, previousPath }) => ({
    path,
    previousPath,
    status: deleted
      ? 'removed'
      : previousPath
        ? 'renamed'
        : path in published
          ? 'modified'
          : 'added',
    mode: '100644',
  }));

/**
 * Convert a pull request and check it the way it’s checked before publishing.
 * @param {Parameters<typeof toPullRequest>[0]} files Files.
 * @param {string} [branch] Branch name.
 * @returns {Promise<{ entry: any, refused: string[] }>} Entry and refused paths.
 */
const check = async (files, branch) => {
  const pullRequest = toPullRequest(files, branch);
  const { entries } = await convertPullRequest(pullRequest);
  const [entry] = entries;

  allUnpublishedEntries.current = entries;

  const refused = await findUnexpectedChanges(entry, getChanges(pullRequest));

  const verified = verifyMergeState(
    entry,
    {
      onConfiguredBranches: true,
      complete: true,
      headSHA: 'head',
      files: getChanges(pullRequest),
    },
    async () => ({ identical: [], missing: [] }),
  );

  if (refused.length) {
    await expect(verified).rejects.toThrow();
  } else {
    await expect(verified).resolves.toBeUndefined();
  }

  return { entry, refused };
};

/**
 * Load the published files.
 * @param {Record<string, string>} files Files.
 */
const load = async (files) => {
  published = files;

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

beforeEach(async () => {
  Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
  await initTestConfig(/** @type {any} */ (CONFIG));
  expect(cmsConfigErrors.current).toEqual([]);
  cmsConfigVersion.current = 'x';
  user.account = /** @type {any} */ ({ name: 'Tester' });
  selectedCollection.current = getCollection('posts');
  allUnpublishedEntries.current = [];
});

const GAMMA = 'content/posts/gamma.en.md';
const BETA_EN = 'content/posts/beta.en.md';
const BETA_FR = 'content/posts/beta.fr.md';
const AL_EN = 'content/authors/al.en.md';
const NEW = 'cms/posts/gamma';

const PUBLISHED = {
  [EN]: doc('Alpha'),
  [FR]: doc('Alfa'),
  [JO_EN]: doc('Jo'),
  [JO_FR]: doc('Jo'),
};

const KEYED = { ...PUBLISHED, [EN]: doc('Alpha', 'alpha'), [FR]: doc('Alfa', 'alpha') };

/**
 * Get the paths of the files an entry is shown with.
 * @param {any} entry Entry.
 * @returns {string[]} Paths.
 */
const getPaths = (entry) =>
  Object.values(entry.locales)
    .map((/** @type {any} */ { path }) => path)
    .sort();

describe('a new file claiming a published entry', () => {
  test.each([
    ['its sub path', PUBLISHED],
    ['its canonical slug', KEYED],
  ])('is refused by %s, as it would stand in for the published file', async (_, files) => {
    await load(files);

    const { entry, refused } = await check({ [GAMMA]: { text: doc('Gamma', 'alpha') } }, NEW);

    expect(getPaths(entry)).toEqual([FR, GAMMA].sort());
    expect(refused).toEqual([GAMMA]);
  });

  test('is refused when another collection sharing the folder has the entry', async () => {
    const [posts, ...others] = CONFIG.collections;
    const fields = [...posts.fields, { name: 'kind', widget: 'string', required: false }];
    /**
     * Make the text of an entry of one of the collections.
     * @param {string} kind Value of the field the collections are filtered with.
     * @param {string} [key] Canonical slug.
     * @returns {string} Text.
     */
    const text = (kind, key) => doc('A', key).replace('title:', `kind: ${kind}\ntitle:`);

    await initTestConfig(
      /** @type {any} */ ({
        ...CONFIG,
        collections: [
          { ...posts, fields, filter: { field: 'kind', value: 'post' } },
          { ...posts, name: 'pages', fields, filter: { field: 'kind', value: 'page' } },
          ...others,
        ],
      }),
    );
    await load({
      [EN]: text('post'),
      [FR]: text('post'),
      [BETA_EN]: text('page'),
      [BETA_FR]: text('page'),
    });

    const { refused } = await check(
      { [BETA_EN]: { text: text('page', 'alpha') } },
      'cms/pages/beta',
    );

    expect(refused).toEqual([BETA_EN]);
  });

  test.each([
    ['changed', { text: doc('Alfa!') }],
    ['deleted', { deleted: true }],
  ])('is refused when the other files of the entry are %s', async (_, file) => {
    await load(PUBLISHED);

    const { refused } = await check({ [GAMMA]: { text: doc('Gamma', 'alpha') }, [FR]: file });

    expect(refused).toEqual([GAMMA]);
  });

  test('is refused with fewer locales than the entry (known issue)', async () => {
    const path = 'content/posts/2025-hello.en.md';

    // The CMS can write such a file if the path doesn’t have the slug. The dialog fills in the
    // French file of the other entry, and the two would be merged into one on the entry list
    await load({ [EN]: doc('Alpha', 'hello'), [FR]: doc('Alfa', 'hello') });

    const { entry, refused } = await check(
      { [path]: { text: doc('New', 'hello') } },
      'cms/posts/2025-hello',
    );

    expect(getPaths(entry)).toEqual([path, FR].sort());
    expect(refused).toEqual([path]);
  });

  test('is let through when shown with nothing but files of the pull request', async () => {
    const path = 'content/posts/2025-hello.en.md';

    // What the CMS can write if the path doesn’t have the slug
    await load({ [EN]: doc('Alpha', 'hello'), [FR]: doc('Alfa', 'hello') });

    const { refused } = await check(
      {
        [path]: { text: doc('New', 'hello') },
        'content/posts/2025-bonjour.fr.md': { text: doc('Nouveau', 'hello') },
      },
      'cms/posts/2025-hello',
    );

    expect(refused).toEqual([]);
  });

  test('is refused for an entry of another collection', async () => {
    await load(PUBLISHED);

    const { entry, refused } = await check({
      [EN]: { text: doc('Alpha!') },
      [AL_EN]: { text: doc('Al', 'jo') },
    });

    expect(getPaths(entry.workflow.companions[0].entry)).toEqual([AL_EN, JO_FR]);
    expect(refused).toEqual([AL_EN]);
  });
});

describe('a published file moved to another entry’s canonical slug', () => {
  const beta = { [BETA_FR]: doc('Beta', 'beta') };

  test('is refused when the entry keeps other files', async () => {
    await load({ ...PUBLISHED, ...beta });

    const { entry, refused } = await check({ [EN]: { text: doc('Alpha!', 'beta') } });

    // Shown with the French file it would no longer be linked to
    expect(getPaths(entry)).toEqual([EN, FR]);
    expect(refused).toEqual([EN]);
  });

  test.each([
    ['canonical slug', GAMMA, doc('Gamma', 'beta')],
    ['sub path', BETA_EN, doc('Beta')],
  ])('is refused when deleted and added with the %s', async (_, path, text) => {
    await load({ ...PUBLISHED, ...beta });

    const { entry, refused } = await check({ [EN]: { deleted: true }, [path]: { text } });

    expect(getPaths(entry)).toEqual([FR, path].sort());
    expect(refused).toEqual([path]);
  });

  test('is refused when renamed', async () => {
    await load({ ...PUBLISHED, ...beta });

    const { refused } = await check({
      [GAMMA]: { text: doc('Alpha', 'beta'), previousPath: EN },
    });

    expect(refused).toEqual([GAMMA]);
  });
});

describe('files of the same locale sharing a canonical slug in a pull request', () => {
  test.each([
    ['two new files', { [GAMMA]: 'k', 'content/posts/delta.en.md': 'k' }, GAMMA],
    ['an edit and a new file', { [EN]: '', [GAMMA]: 'alpha' }, EN],
    ['a new file and an edit', { [GAMMA]: 'alpha', [EN]: '' }, GAMMA],
  ])('are refused: %s', async (_, keys, path) => {
    await load(PUBLISHED);

    const { refused } = await check(
      Object.fromEntries(
        Object.entries(keys).map(([file, key]) => [file, { text: doc('New', key) }]),
      ),
    );

    expect(refused).toContain(path);
  });

  test('are refused in an entry of another collection', async () => {
    await load(PUBLISHED);

    const { refused } = await check({
      [EN]: { text: doc('Alpha!') },
      [JO_EN]: { text: doc('Jo!') },
      [AL_EN]: { text: doc('Al', 'jo') },
    });

    expect(refused).toEqual([JO_EN]);
  });
});

describe('legitimate changes', () => {
  test('lets a translation with another slug be added', async () => {
    const path = 'content/posts/alfa.fr.md';

    await load({ [EN]: doc('Alpha', 'alpha') });

    const { entry, refused } = await check({ [path]: { text: doc('Alfa', 'alpha') } });

    expect(getPaths(entry)).toEqual([path, EN].sort());
    expect(refused).toEqual([]);
  });

  test('lets a new entry with translations of different slugs through', async () => {
    await load(PUBLISHED);

    const { refused } = await check(
      {
        [GAMMA]: { text: doc('Gamma', 'gamma') },
        'content/posts/gamme.fr.md': { text: doc('Gamme', 'gamma') },
      },
      NEW,
    );

    expect(refused).toEqual([]);
  });

  test('lets two published translations be linked', async () => {
    await load({ [EN]: doc('Alpha'), [BETA_FR]: doc('Beta') });

    const { refused } = await check({ [BETA_FR]: { text: doc('Beta', 'alpha') } }, NEW);

    expect(refused).toEqual([]);
  });

  test('lets a rename with a new canonical slug through', async () => {
    const moved = 'content/posts/beta.fr.md';

    await load(KEYED);

    const { refused } = await check({
      [BETA_EN]: { text: doc('Beta', 'beta'), previousPath: EN },
      [moved]: { text: doc('Bêta', 'beta'), previousPath: FR },
    });

    expect(refused).toEqual([]);
  });

  test('lets a rename keeping the canonical slug through', async () => {
    await load(KEYED);

    const { refused } = await check({
      [EN]: { deleted: true },
      [FR]: { deleted: true },
      [BETA_EN]: { text: doc('Alpha', 'alpha') },
    });

    expect(refused).toEqual([]);
  });

  test.each([
    ['an edit', { [EN]: { text: doc('Alpha!', 'alpha') } }],
    ['a locale removed', { [EN]: { text: doc('Alpha!', 'alpha') }, [FR]: { deleted: true } }],
  ])('lets %s through', async (_, files) => {
    await load(KEYED);

    expect((await check(files)).refused).toEqual([]);
  });

  test.each([
    ['page', 'content/zeta.en.md', 'cms/pages/zeta', false],
    ['page, with the folders the other way around', 'content/zeta.fr.md', 'cms/pages/zeta', true],
    ['post', 'content/posts/zeta.en.md', 'cms/posts/zeta', false],
  ])(
    'lets one locale of a %s be edited with overlapping folders',
    async (_, path, branch, swap) => {
      const [posts] = CONFIG.collections;
      const pages = { ...posts, name: 'pages', folder: 'content', nested: { depth: 9 } };
      const collections = swap ? [posts, pages] : [pages, posts];

      await initTestConfig(/** @type {any} */ ({ ...CONFIG, collections }));
      // The sub path is the same in each collection’s own folder
      await load({
        'content/posts/zeta.en.md': doc('Post'),
        'content/posts/zeta.fr.md': doc('Article'),
        'content/zeta.en.md': doc('Page'),
        'content/zeta.fr.md': doc('Page'),
      });

      const { entry, refused } = await check({ [path]: { text: doc('New') } }, branch);

      expect(getPaths(entry)).toHaveLength(2);
      expect(refused).toEqual([]);
    },
  );

  test('ignores the canonical slug of an entry in a folder below', async () => {
    const [posts] = CONFIG.collections;
    const pages = { ...posts, name: 'pages', folder: 'content', nested: { depth: 9 } };
    const path = 'content/zeta.en.md';

    await initTestConfig(/** @type {any} */ ({ ...CONFIG, collections: [pages, posts] }));
    await load({ [EN]: doc('Post', 'k'), [path]: doc('Page'), 'content/zeta.fr.md': doc('Page') });

    // Entries of different collections are never linked, so no entry has the slug
    const { refused } = await check({ [path]: { text: doc('Page', 'k') } }, 'cms/pages/zeta');

    expect(refused).toEqual([]);
  });

  test('lets either of two entries listed with the same canonical slug be edited', async () => {
    await load(KEYED);

    const [alpha] = allEntries.current;

    // As after publishing a new entry, before the files are loaded again
    const { entries } = await prepareEntries(
      createFileList(
        [{ path: BETA_EN }, { path: BETA_FR }].map((file) => ({
          ...file,
          name: /** @type {string} */ (file.path.split('/').pop()),
          sha: file.path,
          size: 1,
        })),
      ).entryFiles.map((file) => ({ ...file, text: doc('Beta', 'alpha') })),
    );

    setEntries([alpha, ...entries]);
    _resetEntriesByCollectionCache();
    published = { ...KEYED, [BETA_EN]: '', [BETA_FR]: '' };

    const { refused } = await check(
      { [BETA_EN]: { text: doc('Beta!', 'alpha') } },
      'cms/posts/beta',
    );

    expect(refused).toEqual([]);
  });

  test('is not blocked by published entries sharing a canonical slug by mistake', async () => {
    await load({
      [EN]: doc('Alpha', 'same'),
      [BETA_EN]: doc('Beta', 'same'),
      [JO_EN]: doc('Jo'),
    });

    // The entry list holds only the second file of the two
    expect((await check({ [BETA_EN]: { text: doc('Beta!', 'same') } })).refused).toEqual([]);
    expect((await check({ [GAMMA]: { text: doc('Gamma', 'gamma') } }, NEW)).refused).toEqual([]);
    expect(
      (await check({ 'content/authors/al.en.md': { text: doc('Al') } }, 'cms/authors/al')).refused,
    ).toEqual([]);
    expect((await check({ [EN]: { text: doc('Alpha!', 'same') } })).refused).toEqual([]);
  });
});
