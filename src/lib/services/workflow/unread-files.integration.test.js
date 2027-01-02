// @vitest-environment happy-dom
/**
 * Publishing must never take along content the Review dialog doesn’t show: a file the CMS can’t
 * read, or text it leaves out of a file it reads.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { customFileFormatRegistry } from '$lib/services/api/registries';
import { backend } from '$lib/services/backends';
import { setLoadedFiles } from '$lib/services/backends/git/shared/loaded-files';
import { createFileList } from '$lib/services/backends/process';
import { cmsConfigErrors, cmsConfigVersion } from '$lib/services/config';
import { allEntries } from '$lib/services/contents';
import { getCollection, selectedCollection } from '$lib/services/contents/collection';
import { _resetEntriesByCollectionCache } from '$lib/services/contents/collection/entries';
import { createDraft } from '$lib/services/contents/draft/create';
import { saveEntry } from '$lib/services/contents/draft/save';
import { EntryDraftState } from '$lib/services/contents/draft/state.svelte';
import { prepareEntries } from '$lib/services/contents/file/process';
import { user } from '$lib/services/user/account.svelte';
import { allUnpublishedEntries } from '$lib/services/workflow';
import { findBranchEdits } from '$lib/services/workflow/branch-edits';
import { convertPullRequest } from '$lib/services/workflow/entries';
import { findUnexpectedChanges, verifyMergeState } from '$lib/services/workflow/merge-checks';
import { deleteWorkflowEntry } from '$lib/services/workflow/removal';
import { saveWorkflowChanges } from '$lib/services/workflow/save';
import { initTestConfig, setEntries } from '$lib/test/config';

const { service, cache } = vi.hoisted(() => ({
  service: { savePullRequest: vi.fn(), updateStatus: vi.fn() },
  /** @type {Map<string, { sha: string, text: string }>} */
  cache: new Map(),
}));

vi.mock('$lib/services/workflow/service', () => ({
  // eslint-disable-next-line jsdoc/require-jsdoc
  getWorkflowService: () => service,
}));
vi.mock('$lib/services/contents/draft/save/file-changes', async (importOriginal) => ({
  .../** @type {object} */ (await importOriginal()),
  // eslint-disable-next-line jsdoc/require-jsdoc
  resolveCacheDB: () => ({ get: async (/** @type {string} */ path) => cache.get(path) }),
}));

const CONFIG = {
  publish_mode: /** @type {const} */ ('editorial_workflow'),
  i18n: { structure: /** @type {const} */ ('multiple_files'), locales: ['en', 'fr'] },
  collections: [
    {
      name: 'posts',
      folder: 'content/posts',
      create: true,
      delete: true,
      i18n: true,
      fields: [
        { name: 'title', widget: 'string', i18n: true },
        { name: 'body', widget: 'markdown', i18n: true },
      ],
      companion_files: [
        {
          name: 'notes',
          path: '{{slug}}.notes',
          fields: [
            { name: 'memo', widget: 'string', required: false },
            { name: 'body', widget: 'markdown', required: false },
          ],
        },
      ],
    },
    {
      name: 'authors',
      folder: 'content/authors',
      create: true,
      i18n: true,
      fields: [
        { name: 'title', widget: 'string', i18n: true },
        { name: 'body', widget: 'markdown', i18n: true },
      ],
    },
    {
      name: 'pages',
      folder: 'content/pages',
      create: true,
      fields: [
        { name: 'title', widget: 'string' },
        { name: 'body', widget: 'markdown' },
      ],
    },
  ],
};

const EN = 'content/posts/alpha.en.md';
const FR = 'content/posts/alpha.fr.md';
const NOTES = 'content/posts/alpha.notes.md';
const JO_EN = 'content/authors/jo.en.md';
const JO_FR = 'content/authors/jo.fr.md';
const PAGE = 'content/pages/about.md';
/**
 * Make the text of a file with front matter.
 * @param {string} head Front matter.
 * @param {string} [body] Text below it.
 * @returns {string} Text.
 */
const doc = (head, body = '') => `---\n${head}\n---\n${body}`;

/** @type {Record<string, string>} */
const PUBLISHED = {
  [EN]: doc('title: Alpha', 'Body'),
  [FR]: doc('title: Alfa', 'Corps'),
  [JO_EN]: doc('title: Jo', 'Bio'),
  [JO_FR]: doc('title: Jo', 'Biographie'),
  [PAGE]: doc('title: About', 'Text'),
};

/** Files a site can still render, which the CMS can’t read. */
const UNREADABLE = /** @type {[string, string | undefined][]} */ ([
  ['a duplicate key', doc('title: A\ntitle: Hidden', 'Hidden')],
  ['invalid YAML', doc('title: [', 'Hidden')],
  ['binary content', undefined],
]);

/** A file whose text below the front matter the CMS leaves out. */
const HIDDEN = doc('title: Alpha\nbody: Body', 'Hidden');

/**
 * Make a pull request.
 * @param {Record<string, { text?: string, deleted?: boolean, previousPath?: string }>} files Files.
 * @returns {any} Pull request.
 */
const toPullRequest = (files) => ({
  number: 1,
  branch: 'cms/posts/alpha',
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
        : path in PUBLISHED
          ? 'modified'
          : 'added',
    mode: '100644',
  }));

/**
 * Convert a pull request and check it the way it’s checked before publishing.
 * @param {Parameters<typeof toPullRequest>[0]} files Files.
 * @returns {Promise<{ entry: any, refused: string[] }>} Entry and refused paths.
 */
const check = async (files) => {
  const pullRequest = toPullRequest(files);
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
 * Get the locales an entry is shown in.
 * @param {any} entry Entry.
 * @returns {string[]} Locales.
 */
const getLocales = (entry) => Object.keys(entry.locales).sort();

/**
 * Load the published files.
 * @param {Record<string, string>} files Files.
 */
const load = async (files) => {
  const fileList = Object.entries(files).map(([path, text]) => ({
    path,
    name: /** @type {string} */ (path.split('/').pop()),
    sha: path,
    size: text.length,
  }));

  const { entryFiles } = createFileList(fileList);

  const { entries } = await prepareEntries(
    entryFiles.map((file) => ({ ...file, text: files[file.path] })),
  );

  setEntries(entries);
  _resetEntriesByCollectionCache();
  cache.clear();
  // The cache is only read for the versions of the files that are loaded
  fileList.forEach(({ path, sha }) => cache.set(path, { sha, text: files[path] }));
  setLoadedFiles(fileList);
};

beforeEach(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(backend, 'current', 'get').mockReturnValue(/** @type {any} */ ({ isGit: true }));
  service.savePullRequest.mockImplementation(async ({ branch, pullRequest }) => ({
    commit: { sha: 'commit', date: new Date(), files: {} },
    pullRequest: pullRequest ?? { number: 1, branch, status: 'draft', files: [], headSHA: '' },
  }));
  service.updateStatus.mockImplementation(async (pr) => ({ ...pr, status: 'pending_deletion' }));
  Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
  await initTestConfig(/** @type {any} */ (CONFIG));
  expect(cmsConfigErrors.current).toEqual([]);
  cmsConfigVersion.current = 'x';
  user.account = /** @type {any} */ ({ name: 'Tester' });
  selectedCollection.current = getCollection('posts');
  allUnpublishedEntries.current = [];
  await load(PUBLISHED);
});

describe('a file that can’t be read', () => {
  test.each(UNREADABLE)('is refused with %s, and isn’t shown as published', async (_, text) => {
    const { entry, refused } = await check({
      [EN]: { text: doc('title: Alpha!', 'Body') },
      [FR]: { text },
    });

    expect(getLocales(entry)).toEqual(['en']);
    expect(refused).toEqual([FR]);
  });

  test.each(UNREADABLE)('is refused with %s in an edited companion', async (_, text) => {
    const { entry, refused } = await check({
      [EN]: { text: doc('title: Alpha!', 'Body') },
      [JO_EN]: { text: doc('title: Jo!', 'Bio') },
      [JO_FR]: { text },
    });

    const [companion] = entry.workflow.companions;

    expect(getLocales(companion.entry)).toEqual(['en']);
    expect(refused).toEqual([JO_FR]);
  });

  test('is not presented as published when the rest of the entry is deleted', async () => {
    const { entry, refused } = await check({
      [EN]: { deleted: true },
      [FR]: { text: UNREADABLE[0][1] },
    });

    // It stays on the board, and publishing it is refused
    expect(entry.workflow.status).toBe('pending_deletion');
    expect(refused).toEqual([FR]);
  });

  test('is not presented as published when the rest of the entry is renamed', async () => {
    const moved = 'content/posts/beta.en.md';

    const { refused } = await check({
      [moved]: { text: UNREADABLE[0][1], previousPath: EN },
      [FR]: { deleted: true },
    });

    expect(refused).toEqual([moved]);
  });

  test('is not written back by a rename of another entry', async () => {
    const id = allEntries.current.find((e) => e.locales.en?.path === JO_EN)?.id ?? '';

    const branchFiles = new Map(
      toPullRequest({
        [JO_EN]: { text: doc('title: Jo!', 'Bio') },
        [JO_FR]: { text: UNREADABLE[0][1] },
      }).files.map((/** @type {any} */ file) => [file.path, file]),
    );

    const args = {
      branchFiles,
      rewrites: new Map(),
      movedEntries: new Map(),
      excludeIds: new Set(),
    };

    await expect(
      findBranchEdits({
        ...args,
        writtenEntries: new Map([[id, /** @type {any} */ (getCollection('authors'))]]),
      }),
    ).rejects.toThrow('could not be read');
    expect((await findBranchEdits({ ...args, writtenEntries: new Map() })).edits).toEqual([]);
  });

  test.each(UNREADABLE)(
    'is refused with %s once the entry has been edited along with another',
    async (_, text) => {
      // Nothing of the author can be read, so it isn’t listed in the pull request
      const files = { [EN]: { text: doc('title: Alpha!', 'Body') }, [JO_FR]: { text } };
      const { entry } = await check(files);

      const author = /** @type {any} */ (
        allEntries.current.find((e) => e.locales.en?.path === JO_EN)
      );

      const data = doc('title: Jo!', 'Bio');

      expect(entry.workflow.companions).toBeUndefined();

      // Edited from a Relation field, starting from the published version
      await saveWorkflowChanges({
        changes: [{ action: 'update', slug: 'jo', path: JO_EN, data }],
        savingEntry: entry,
        originalEntry: entry,
        options: /** @type {any} */ ({}),
        collectionName: 'posts',
        slug: 'alpha',
        companions: [{ collectionName: 'authors', entry: author, edited: true }],
      });

      expect(
        await findUnexpectedChanges(
          allUnpublishedEntries.current[0],
          getChanges(toPullRequest({ ...files, [JO_EN]: { text: data } })),
        ),
      ).toEqual([JO_FR]);
    },
  );

  test('is updated rather than created when its locale is turned on again', async () => {
    const { entry } = await check({
      [EN]: { text: doc('title: Alpha!', 'Body') },
      [FR]: { text: UNREADABLE[0][1] },
    });

    const data = doc('title: Alfa!', 'Corps');

    await saveWorkflowChanges({
      changes: [{ action: 'create', slug: 'alpha', path: FR, data }],
      savingEntry: {
        ...entry,
        locales: { ...entry.locales, fr: { slug: 'alpha', path: FR, content: { title: 'Alfa!' } } },
      },
      originalEntry: entry,
      options: /** @type {any} */ ({}),
      collectionName: 'posts',
      slug: 'alpha',
    });

    expect(service.savePullRequest.mock.lastCall?.[0].changes).toEqual([
      { action: 'update', slug: 'alpha', path: FR, data },
    ]);
    expect(
      await findUnexpectedChanges(
        allUnpublishedEntries.current[0],
        getChanges(toPullRequest({ [EN]: {}, [FR]: {} })),
      ),
    ).toEqual([]);
  });

  test('is removed along with the entry', async () => {
    await check({
      [EN]: { text: doc('title: Alpha!', 'Body') },
      [FR]: { text: UNREADABLE[0][1] },
      [JO_EN]: { text: doc('title: Jo!', 'Bio') },
      [JO_FR]: { text: UNREADABLE[0][1] },
    });

    await deleteWorkflowEntry(
      allUnpublishedEntries.current[0],
      /** @type {any} */ (getCollection('posts')),
    );

    const changes = service.savePullRequest.mock.lastCall?.[0].changes.map(
      (/** @type {any} */ { action, path }) => `${action} ${path}`,
    );

    expect(changes).toEqual(expect.arrayContaining([`delete ${EN}`, `delete ${FR}`]));
    // The companion’s file is still on the branch, so it’s updated rather than created
    expect(changes).toEqual(expect.arrayContaining([`update ${JO_FR}`]));
  });
});

describe('removing an entry', () => {
  test('takes no published file along for one that was never published', async () => {
    const path = 'content/posts/gamma.en.md';
    const pullRequest = toPullRequest({ [path]: { text: doc('title: Gamma') } });

    pullRequest.branch = 'cms/posts/gamma';

    const { entries } = await convertPullRequest(pullRequest);

    allUnpublishedEntries.current = entries;
    await deleteWorkflowEntry(entries[0], /** @type {any} */ (getCollection('posts')));

    expect(
      service.savePullRequest.mock.lastCall?.[0].changes.map(
        (/** @type {any} */ change) => change.path,
      ),
    ).toEqual([path]);
  });
});

describe('text left out of a file', () => {
  test.each([
    ['the entry', { [EN]: { text: HIDDEN } }, EN],
    ['another locale', { [EN]: { text: doc('title: A', 'Body') }, [FR]: { text: HIDDEN } }, FR],
    ['an edited companion', { [EN]: { text: doc('title: A') }, [JO_EN]: { text: HIDDEN } }, JO_EN],
    [
      'a new companion',
      { [EN]: { text: doc('title: A') }, 'content/authors/al.en.md': { text: HIDDEN } },
      'content/authors/al.en.md',
    ],
    ['a companion file', { [NOTES]: { text: doc('memo: A\nbody: B', 'Hidden') } }, NOTES],
  ])('refuses %s', async (_, files, path) => {
    const { refused } = await check(files);

    expect(refused).toEqual([path]);
  });

  test.each([
    ['a comment', 'title: Alfa\n# a\u2028permalink: /hidden/', [FR]],
    ['an anchor', 'title: &a\u2028permalink: Alfa', [FR]],
    // The comment is the value to a YAML 1.1 parser
    ['a value', 'title: \u2028|1 #\n  # Hidden', [FR]],
    ['an escape sequence', 'title: "Alfa\\Lpermalink"', []],
  ])('handles a YAML 1.1 line break in %s', async (_, head, expected) => {
    const { refused } = await check({
      [EN]: { text: doc('title: A', 'Body') },
      [FR]: { text: doc(head, '# Corps\u2028') },
    });

    expect(refused).toEqual(expected);
  });

  test('refuses a YAML 1.1 line break in a comment of a YAML file', async () => {
    const [posts] = CONFIG.collections;
    const path = 'content/posts/alpha.en.yml';

    await initTestConfig(
      /** @type {any} */ ({
        ...CONFIG,
        collections: [{ ...posts, format: 'yaml', extension: 'yml', companion_files: undefined }],
      }),
    );
    await load({ [path]: 'title: Alpha\n' });

    const { refused } = await check({ [path]: { text: '# a\u2028evil: 1\ntitle: Alpha\n' } });

    expect(refused).toEqual([path]);
  });

  test.each([
    ['comments', 'title: Alfa\n...\n# Hidden heading'],
    ['nothing else', 'title: Alfa\n...'],
    ['trailing spaces', 'title: Alfa\n...  \n# Hidden'],
    ['a comment on the same line', 'title: Alfa\n... # Hidden'],
    ['comments only', '# a\n...\n# Hidden'],
    ['a comment, then a delimiter with a form feed', '# c\n---\f\nHidden'],
    ['a comment, then a delimiter with other text', '# c\n---x Hidden'],
    ['a key starting with a delimiter', 'title: Alfa\n---x: 1 # Hidden'],
    ['nothing but text', 'Hidden'],
    ['a list', '- title: Hidden'],
  ])('refuses front matter another parser can read differently: %s', async (_, head) => {
    const { refused } = await check({ [FR]: { text: doc(head, 'Corps') } });

    expect(refused).toEqual([FR]);
  });

  test.each([
    ['front matter below a blank line', '\n---\ntitle: Alfa\n# Hidden\n---\nCorps', [FR]],
    [
      'a list with ambiguous lines after a byte order mark',
      '\uFEFF---\n# c\u2028tags:\n- a\n# d\u2028layout: hidden\n---\nCorps',
      [FR],
    ],
    ['front matter below a byte order mark left', '\uFEFF---\ntitle: Alfa\n---\nCorps', [FR]],
    ['a thematic break below a blank line', '\n---\nAlfa\n---\nCorps', []],
  ])('handles %s', async (_, text, expected) => {
    expect((await check({ [FR]: { text } })).refused).toEqual(expected);
  });

  test.each([
    ['in the text below', 'title: Alfa', 'Corps\n...\nSuite'],
    ['indented in a block scalar', 'title: |\n  Alfa\n  ...', 'Corps'],
    ['within a value', 'title: Alfa ...\n# ...', 'Corps'],
    ['as the start of a longer word', 'title: Alfa\n...a: b', 'Corps'],
  ])('lets through dots %s', async (_, head, body) => {
    const { refused } = await check({ [FR]: { text: doc(head, body) } });

    expect(refused).toEqual([]);
  });

  test('lets through a document end marker in a YAML file', async () => {
    const [posts] = CONFIG.collections;
    const path = 'content/posts/alpha.en.yml';

    await initTestConfig(
      /** @type {any} */ ({
        ...CONFIG,
        collections: [{ ...posts, format: 'yaml', extension: 'yml', companion_files: undefined }],
      }),
    );
    await load({ [path]: 'title: Alpha\n' });

    const { refused } = await check({ [path]: { text: 'title: Alpha!\n...\n# End\n' } });

    expect(refused).toEqual([]);
  });

  test.each([
    ['an object', 'title: Alfa\nauthor:\n  __sc_x: evil'],
    ['a deeper object', 'title: Alfa\na:\n  b:\n    __sc_x: evil'],
    ['an object in a list', 'title: Alfa\nlist:\n  - __sc_x: evil'],
    ['a list in a list', 'title: Alfa\nlist:\n  - [{ __sc_x: evil }]'],
    ['a name with other characters', 'title: Alfa\nauthor:\n  __sc_a-b: evil'],
    ['an object under such a property', 'title: Alfa\n__sc_x:\n  __sc_y: evil'],
    ['an object referred to twice', 'title: Alfa\na: &a\n  __sc_x: evil\nb: *a'],
  ])('refuses an internal property nested in %s', async (_, head) => {
    const { refused } = await check({ [FR]: { text: doc(head, 'Corps') } });

    expect(refused).toEqual([FR]);
  });

  test.each([
    ['at the top level', 'title: Alfa\n__sc_x: shown'],
    ['as a value', 'title: Alfa\nauthor:\n  name: __sc_x'],
    ['in a key with a dot', 'title: Alfa\nauthor.__sc_x: shown'],
    ['in the middle of a name', 'title: Alfa\nauthor:\n  a__sc_x: shown'],
    ['nowhere, with a date', 'title: Alfa\ndate: 2026-01-01\nauthor:\n  list: [a]'],
  ])('lets through the prefix %s', async (_, head) => {
    const { refused } = await check({ [FR]: { text: doc(head, 'Corps') } });

    expect(refused).toEqual([]);
  });

  test('refuses a value referring back to itself', async () => {
    const { refused } = await check({
      [EN]: { text: doc('title: A', 'Body') },
      [FR]: { text: doc('title: Alfa\nmeta: &m\n  self: *m', 'Corps') },
    });

    expect(refused).toEqual([FR]);
  });

  test('refuses an internal property of a top-level key-value field', async () => {
    const path = 'content/posts/alpha.en.yml';

    await initTestConfig(
      /** @type {any} */ ({
        ...CONFIG,
        collections: [
          {
            ...CONFIG.collections[0],
            format: 'yaml',
            extension: 'yml',
            companion_files: undefined,
            fields: [{ name: 'strings', widget: 'keyvalue', root: true, i18n: true }],
          },
        ],
      }),
    );
    await load({ [path]: 'a: b\n' });

    expect((await check({ [path]: { text: '__sc_x: evil\n' } })).refused).toEqual([path]);
  });

  test('refuses a file of a collection without i18n', async () => {
    const pullRequest = { ...toPullRequest({ [PAGE]: { text: HIDDEN } }) };

    pullRequest.branch = 'cms/pages/about';

    const { entries } = await convertPullRequest(pullRequest);

    expect(await findUnexpectedChanges(entries[0], getChanges(pullRequest))).toEqual([PAGE]);
  });

  test.each([
    ['a property named as the body with nothing below', doc('title: A\nbody: Body')],
    ['a body below the front matter', doc('title: A', 'Body')],
  ])('lets through %s', async (_, text) => {
    const { refused } = await check({
      [EN]: { text },
      [NOTES]: { text },
      [JO_EN]: { text },
    });

    expect(refused).toEqual([]);
  });
});

describe('a single file for all the locales', () => {
  const path = 'content/posts/alpha.md';
  const head = 'en:\n  title: A\nfr:\n  title: B';

  beforeEach(async () => {
    await initTestConfig(
      /** @type {any} */ ({ ...CONFIG, i18n: { structure: 'single_file', locales: ['en', 'fr'] } }),
    );
    await load({ [path]: doc(head) });
  });

  test.each([
    ['text below the front matter', doc(`${head}!`, 'Hidden')],
    ['a property outside the locales', doc(`${head}!\nlayout: hidden`)],
    ['a property named as the body', doc(`${head}!\nbody: Hidden`, 'Hidden')],
  ])('is refused with %s', async (_, text) => {
    expect((await check({ [path]: { text } })).refused).toEqual([path]);
  });

  test.each([['a nested internal property', doc(`${head}\n  author:\n    __sc_x: evil`)]])(
    'is refused with %s in a locale',
    async (_, text) => {
      expect((await check({ [path]: { text } })).refused).toEqual([path]);
    },
  );

  test.each([
    ['text', 'Hidden'],
    ['a list', '[Hidden]'],
    ['a number', '0'],
    ['a boolean', 'false'],
  ])('is refused with a locale holding %s', async (_, value) => {
    const { entry, refused } = await check({
      [path]: { text: doc(`en:\n  title: A!\nfr: ${value}`) },
    });

    expect(getLocales(entry)).toEqual(['en']);
    expect(refused).toEqual([path]);
  });

  test.each([
    ['an empty locale', doc('en:\n  title: A!\nfr:')],
    ['an empty text locale', doc("en:\n  title: A!\nfr: ''")],
    ['an empty list locale', doc('en:\n  title: A!\nfr: []')],
    ['an empty locale object', doc('en:\n  title: A!\nfr: {}')],
    ['an empty stub of another locale', doc('en:\n  title: A!\nde:')],
  ])('lets %s through', async (_, text) => {
    expect((await check({ [path]: { text } })).refused).toEqual([]);
  });

  test('lets through the locales of a top-level List field', async () => {
    const [posts] = CONFIG.collections;
    const fields = [{ name: 'tags', widget: 'list', root: true, i18n: true }];

    await initTestConfig(
      /** @type {any} */ ({
        ...CONFIG,
        i18n: { structure: 'single_file', locales: ['en', 'fr'] },
        collections: [{ ...posts, format: 'yaml', fields, companion_files: undefined }],
      }),
    );

    const listPath = 'content/posts/alpha.yml';

    await load({ [listPath]: 'en: [a]\nfr: [b]\n' });

    const { entry, refused } = await check({ [listPath]: { text: 'en: [a]\nfr: [c]\n' } });

    expect(getLocales(entry)).toEqual(['en', 'fr']);
    expect(refused).toEqual([]);
  });

  test('lets through a top-level internal property of a locale', async () => {
    const text = doc(`${head}\n  __sc_x: shown`);

    expect((await check({ [path]: { text } })).refused).toEqual([]);
  });

  test.each([
    ['an edit', doc(`${head}!`)],
    ['a locale turned off', doc('en:\n  title: A!')],
  ])('is let through with %s', async (_, text) => {
    expect((await check({ [path]: { text } })).refused).toEqual([]);
  });

  test('lets through what a custom parser adds', async () => {
    customFileFormatRegistry.set('custom', {
      extension: 'md',
      // eslint-disable-next-line jsdoc/require-jsdoc
      parser: () => ({ en: { title: 'A!' }, fr: { title: 'B' }, meta: 'x' }),
    });

    const [posts] = CONFIG.collections;

    await initTestConfig(
      /** @type {any} */ ({
        ...CONFIG,
        i18n: { structure: 'single_file', locales: ['en', 'fr'] },
        collections: [{ ...posts, format: 'custom', extension: 'md', companion_files: undefined }],
      }),
    );
    await load({ [path]: 'x' });

    expect((await check({ [path]: { text: 'y' } })).refused).toEqual([]);
    customFileFormatRegistry.delete('custom');
  });

  test.each([
    ['binary data', '!!binary SGlkZGVu'],
    ['a set', '!!set {Hidden}'],
    ['an ordered map', '!!omap [title: Hidden]'],
    ['a prototype', '{__proto__: Hidden}'],
  ])('is refused with %s, in place of a locale or in a field', async (_, value) => {
    const texts = [`en:\n  title: A!\nfr: ${value}`, `${head}\n  extra: [{ x: ${value} }]`];

    expect((await check({ [path]: { text: doc(texts[0]) } })).refused).toEqual([path]);
    expect((await check({ [path]: { text: doc(texts[1]) } })).refused).toEqual([path]);
  });

  test('is refused with a date in place of a locale', async () => {
    const text = doc('en:\n  title: A!\nfr: !!timestamp 2024-01-01');

    expect((await check({ [path]: { text } })).refused).toEqual([path]);
  });

  test('lets through a date in a field, and data repeated with an alias', async () => {
    const text = doc(`${head}\n  at: !!timestamp 2024-01-01\n  a: &a { x: 1 }\n  b: *a`);

    expect((await check({ [path]: { text } })).refused).toEqual([]);
  });

  test('is let through with the default locale at the root', async () => {
    await initTestConfig(
      /** @type {any} */ ({
        ...CONFIG,
        i18n: { structure: 'single_file_default_root', locales: ['en', 'fr'] },
      }),
    );
    await load({ [path]: doc('title: A\nfr:\n  title: B', 'Body') });

    const text = doc('lang: [en, fr]\ntitle: A!\nfr:\n  title: B\n  __sc_x: shown', 'Body');

    expect((await check({ [path]: { text } })).refused).toEqual([]);

    const nested = doc('title: A!\nfr:\n  author:\n    __sc_x: evil', 'Body');

    expect((await check({ [path]: { text: nested } })).refused).toEqual([path]);

    const scalar = doc('title: A!\nfr: Hidden', 'Body');

    expect((await check({ [path]: { text: scalar } })).refused).toEqual([path]);
  });
});

describe('text lost while a value is converted', () => {
  const path = 'content/posts/alpha.yml';

  const image = {
    widget: 'image',
    fields: [
      { name: 'url', property: 'src' },
      { name: 'alt', required: false },
    ],
  };

  const video = {
    widget: 'video',
    fields: [
      { name: 'url', property: 'src' },
      { name: 'title', required: false },
    ],
  };

  const keyed = { widget: 'list', map_key_field: 'key' };

  const subfields = [
    { name: 'key', widget: 'string', i18n: true },
    { name: 'text', widget: 'string', i18n: true },
  ];

  const fields = [
    { name: 'title', widget: 'string' },
    {
      ...keyed,
      name: 'refs',
      fields: [...subfields, { ...keyed, name: 'subs', required: false, fields: subfields }],
    },
    {
      ...keyed,
      name: 'blocks',
      types: [{ name: 'card', fields: [...subfields, { ...image, name: 'pic' }] }],
    },
    { ...image, name: 'cover' },
    { ...video, name: 'clip' },
    { ...image, name: 'gallery', multiple: true },
  ].map((field) => ({ ...field, required: false, i18n: true }));

  /**
   * Load a file, then check a pull request changing it.
   * @param {string} text Text of the changed file.
   * @param {object} [options] Options.
   * @param {any} [options.i18n] I18n configuration.
   * @param {any[]} [options.fields] Fields of the collection.
   * @returns {Promise<string[]>} Refused paths.
   */
  const checkText = async (text, { i18n, fields: postFields = fields } = {}) => {
    await initTestConfig(
      /** @type {any} */ ({
        publish_mode: 'editorial_workflow',
        i18n,
        collections: [
          {
            name: 'posts',
            folder: 'content/posts',
            create: true,
            format: 'yaml',
            i18n: !!i18n,
            fields: postFields,
          },
        ],
      }),
    );
    expect(cmsConfigErrors.current).toEqual([]);
    await load({ [path]: text });

    return (await check({ [path]: { text } })).refused;
  };

  test.each([
    ['a keyed list', 'refs: { a: { key: Hidden, text: x } }'],
    ['a keyed list, without a value', 'refs: { a: { key:, text: x } }'],
    ['a keyed list, as an object', 'refs: { "[object Object]": { key: { x: Hidden } } }'],
    ['a keyed list, as a date', 'refs: { a: !!timestamp 2024-01-01 }'],
    ['place of a keyed list, as a date', 'refs: !!timestamp 2024-01-01'],
    ['a nested keyed list', 'refs: { a: { subs: { b: { key: Hidden } } } }'],
    ['a keyed list with types', 'blocks: { a: { type: card, key: Hidden } }'],
    ['an image', 'cover: [/a.jpg, Hidden]'],
    ['an image saved as an object', 'cover: [{ url: /a.jpg }, { alt: Hidden }]'],
    ['an unknown property of an empty image', "cover: [/a.jpg, { Hidden: '' }]"],
    ['an image after an empty one', "cover: ['', Hidden]"],
    ['a video', 'clip: [/a.mp4, Hidden]'],
    ['an image in a keyed list', 'blocks: { a: { type: card, pic: [/a.jpg, Hidden] } }'],
  ])('is refused in %s', async (_, text) => {
    expect(await checkText(`title: A\n${text}\n`)).toEqual([path]);
  });

  test.each(['single_file', 'single_file_default_root'])(
    'is refused in a locale with the %s structure',
    async (structure) => {
      const options = { i18n: { structure, locales: ['en', 'fr'], default_locale: 'en' } };
      const root = structure === 'single_file' ? 'en: { title: A }' : 'title: A';
      /**
       * Check a file with the given value of the other locale.
       * @param {string} fr Value.
       * @returns {Promise<string[]>} Refused paths.
       */
      const checkLocale = (fr) => checkText(`${root}\nfr: ${fr}\n`, options);

      expect(await checkLocale('{ cover: [/a.jpg, Hidden] }')).toEqual([path]);
      expect(await checkLocale('{ refs: { a: { key: B } } }')).toEqual([path]);
      expect(await checkLocale('{ refs: { a: { text: B } } }')).toEqual([]);
    },
  );

  test('is refused in a top-level keyed list', async () => {
    const options = { fields: [{ ...keyed, name: 'refs', root: true, fields: subfields }] };

    expect(await checkText('a: { key: Hidden, text: x }\n', options)).toEqual([path]);
    expect(await checkText('a: { text: x }\n', options)).toEqual([]);
  });

  test('is gone once the entry is saved again', async () => {
    const text = 'title: A\nrefs: { a: { key: Hidden, text: x } }\ncover: [/a.jpg, Hidden]\n';

    expect(await checkText(text)).toEqual([path]);

    allUnpublishedEntries.current = [];

    const collection = /** @type {any} */ (getCollection('posts'));
    const [originalEntry] = allEntries.current;
    const draft = createDraft({ entryDraft: new EntryDraftState(), collection, originalEntry });
    const commitChanges = vi.fn(async () => ({ sha: 'commit', date: new Date(), files: {} }));

    const spy = vi
      .spyOn(backend, 'current', 'get')
      .mockReturnValue(/** @type {any} */ ({ name: 'github', isGit: true, commitChanges }));

    draft.currentValues._default.title = 'B';
    await saveEntry({ draft }).finally(() => spy.mockRestore());

    const [changes] = /** @type {any[]} */ (commitChanges.mock.calls[0]);
    const { data } = changes.find((/** @type {any} */ change) => change.path === path);

    expect(data).toContain('title: B');
    expect(data).not.toContain('Hidden');
    expect((await check({ [path]: { text: data } })).refused).toEqual([]);
  });

  test.each([
    ['a keyed list', 'refs: { a: { text: x, subs: { b: { text: y } } }, c: }'],
    ['an item repeating its key', 'refs: { a: { key: a, text: x } }'],
    ['an item repeating a numeric key', 'refs: { 1: { key: 1, text: x } }'],
    ['a keyed list saved as an array', 'refs: [{ key: a, text: x }]'],
    ['an image saved as a string', 'cover: /a.jpg'],
    ['the only one of several images', 'cover: [/a.jpg]'],
    ['an image followed by empty ones', "cover: [/a.jpg, '', null]"],
    ['an image followed by an unfilled one', "cover: [/a.jpg, { url: '', alt: null }, {}]"],
    ['no image', 'cover: []'],
    ['several images', "gallery: [/a.jpg, { url: /b.jpg, alt: B }, '']"],
  ])('doesn’t concern %s', async (_, text) => {
    expect(await checkText(`title: A\n${text}\n`)).toEqual([]);
  });
});

describe('legitimate changes', () => {
  test('lets a visible edit of another locale through', async () => {
    const { entry, refused } = await check({ [FR]: { text: doc('title: Alfa!', 'Corps') } });

    expect(entry.locales.fr.content.title).toBe('Alfa!');
    expect(getLocales(entry)).toEqual(['en', 'fr']);
    expect(refused).toEqual([]);
  });

  test('lets a locale turned off through', async () => {
    const { entry, refused } = await check({
      [EN]: { text: doc('title: Alpha!', 'Body') },
      [FR]: { deleted: true },
    });

    expect(getLocales(entry)).toEqual(['en']);
    expect(refused).toEqual([]);
  });

  test('lets a plain edit through, filling in the other locale', async () => {
    const { entry, refused } = await check({ [EN]: { text: doc('title: Alpha!', 'Body') } });

    expect(getLocales(entry)).toEqual(['en', 'fr']);
    expect(refused).toEqual([]);
  });

  test('shows a locale removed from a single file as turned off', async () => {
    await initTestConfig(
      /** @type {any} */ ({ ...CONFIG, i18n: { structure: 'single_file', locales: ['en', 'fr'] } }),
    );
    await load({ 'content/posts/alpha.md': doc('en:\n  title: A\nfr:\n  title: B') });

    const { entry } = await check({ 'content/posts/alpha.md': { text: doc('en:\n  title: A!') } });

    expect(getLocales(entry)).toEqual(['en']);
  });
});
