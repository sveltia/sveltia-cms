// @vitest-environment happy-dom
/**
 * Updating the links to a page whose URL changes in a pull request, through the real save and
 * publish check. Only the backend’s workflow service and the file cache are faked.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { createFileList } from '$lib/services/backends/process';
import { cmsConfigErrors } from '$lib/services/config';
import { allEntries } from '$lib/services/contents';
import { getCollection } from '$lib/services/contents/collection';
import { _resetEntriesByCollectionCache } from '$lib/services/contents/collection/entries';
import { createDraft } from '$lib/services/contents/draft/create';
import { saveEntry } from '$lib/services/contents/draft/save';
import { EntryDraftState } from '$lib/services/contents/draft/state.svelte';
import { updateSlugs } from '$lib/services/contents/editor/slug';
import { prepareEntries } from '$lib/services/contents/file/process';
import { user } from '$lib/services/user/account.svelte';
import { allUnpublishedEntries } from '$lib/services/workflow';
import { findUnexpectedChanges } from '$lib/services/workflow/merge-checks';
import { initTestConfig, setEntries } from '$lib/test/config';

/**
 * @import { EntryDraft, UnpublishedEntry } from '$lib/types/private';
 */

/** Published content of the files, as the file cache has it. */
const cache = vi.hoisted(() => new Map());
/** Commits made to the workflow branch. */
const commits = vi.hoisted(() => /** @type {any[]} */ ([]));

vi.mock('$lib/services/api/immutable', () => import('$lib/test/immutable'));

// There’s no IndexedDB to keep the draft backups in
vi.mock('$lib/services/contents/draft/backup/storage', async (importOriginal) => ({
  .../** @type {object} */ (await importOriginal()),
  getBackup: vi.fn(async () => undefined),
  deleteBackup: vi.fn(),
}));

vi.mock('$lib/services/contents/draft/save/file-changes', async (importOriginal) => ({
  .../** @type {object} */ (await importOriginal()),
  /**
   * Get the fake file cache.
   * @returns {any} Cache.
   */
  resolveCacheDB: () => ({
    /**
     * Get a cached file.
     * @param {string} path Path.
     * @returns {Promise<any>} File.
     */
    get: async (path) => cache.get(path),
  }),
}));

// The chunk also has the components of the workflow, which are of no use here
vi.mock('$lib/chunks/workflow', async () => ({
  ...(await import('$lib/services/workflow/rename-changes')),
  ...(await import('$lib/services/workflow/save')),
}));

vi.mock('$lib/services/backends', () => {
  const workflow = {
    /**
     * Get the head commit of the branch.
     * @returns {Promise<string>} SHA.
     */
    fetchBranchHead: async () => `sha-${commits.length}`,
    /**
     * Commit to the branch.
     * @param {any} args Arguments.
     * @returns {Promise<any>} Commit and pull request.
     */
    savePullRequest: async ({ changes, branch, pullRequest, status }) => {
      commits.push(changes);

      return {
        commit: { sha: `sha-${commits.length}`, date: new Date(), files: {} },
        pullRequest: pullRequest ?? { number: 1, branch, status, files: [] },
      };
    },
  };

  return {
    backendName: { current: 'test-repo' },
    validBackendNames: ['test-repo'],
    unsupportedBackends: {},
    backend: { current: { name: 'test-repo', isGit: true, workflow } },
  };
});

const body = { name: 'body', widget: 'richtext', required: false };
const title = { name: 'title' };

const related = {
  name: 'related',
  widget: 'relation',
  collection: 'pages',
  value_field: '{{slug}}',
  required: false,
};

const CONFIG = {
  publish_mode: 'editorial_workflow',
  collections: [
    {
      name: 'pages',
      folder: 'pages',
      create: true,
      preview_path: 'pages/{{year}}/{{slug}}',
      preview_path_date_field: 'date',
      fields: [title, { name: 'date', widget: 'datetime', format: 'YYYY-MM-DD' }, related, body],
    },
    { name: 'posts', folder: 'posts', create: true, fields: [title, related, body] },
    {
      name: 'docs',
      folder: 'docs',
      create: true,
      preview_path: 'docs/{{dirname}}',
      nested: { depth: 10 },
      meta: { path: { widget: 'string', index_file: '_index' } },
      fields: [title, body],
    },
  ],
};

/**
 * Get the text of a file as the CMS writes it.
 * @param {string[]} frontMatter Front matter lines.
 * @param {string} [content] Body.
 * @returns {string} Text.
 */
const file = (frontMatter, content) =>
  `---\n${frontMatter.join('\n')}\n---\n${content ? `\n${content}\n` : ''}`;

/**
 * Get the URL of the page.
 * @param {string} slug Slug.
 * @param {number} [year] Year.
 * @returns {string} URL.
 */
const url = (slug, year = 2020) => `/pages/${year}/${slug}`;
const PAGE = 'pages/drill.md';
const LINKER = 'posts/a.md';
const REFERRER = 'posts/b.md';
// In the same collection as the page, so the pull request doesn’t list them among the entries
// edited along with it, and publishing it takes nothing but the exact rewrite of them
const PAGE_LINKER = 'pages/other.md';
const PAGE_REFERRER = 'pages/ref.md';
const DATE = 'date: 2019-01-01';

const FILES = {
  [PAGE]: file(['title: Drill', 'date: 2020-05-01']),
  [LINKER]: file(['title: A'], `[Drill](${url('drill')})`),
  [REFERRER]: file(['title: B', 'related: drill'], `[Drill](${url('drill')})`),
  [PAGE_LINKER]: file(['title: Other', DATE], `[Drill](${url('drill')})`),
  [PAGE_REFERRER]: file(['title: Ref', DATE, 'related: drill'], `[Drill](${url('drill')})`),
};

/**
 * Load published files the way a backend does.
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
    entryFiles.map((entryFile) => ({ ...entryFile, text: files[entryFile.path] })),
  );

  setEntries(entries);
  _resetEntriesByCollectionCache();
  cache.clear();
  Object.entries(files).forEach(([path, text]) => {
    cache.set(path, { text, sha: path });
  });
};

/**
 * Get the entry in the pull request.
 * @returns {UnpublishedEntry} Entry.
 */
const getUnpublished = () => {
  expect(allUnpublishedEntries.current).toHaveLength(1);

  return allUnpublishedEntries.current[0];
};

/**
 * Open the page: the version in the pull request if there is one, or a new one.
 * @param {object} [options] Options.
 * @param {boolean} [options.isNew] Whether to create an entry.
 * @returns {EntryDraft} Draft.
 */
const open = ({ isNew = false } = {}) => {
  const originalEntry = isNew
    ? undefined
    : (allUnpublishedEntries.current[0] ?? allEntries.current.find(({ slug }) => slug === 'drill'));

  const draft = /** @type {EntryDraft} */ (
    createDraft({
      entryDraft: new EntryDraftState(),
      collection: /** @type {any} */ (getCollection('pages')),
      originalEntry,
    })
  );

  draft.interacted = true;

  return draft;
};

/**
 * Save the page to the pull request.
 * @param {object} changes Changes to make.
 * @param {string} [changes.slug] New slug.
 * @param {Record<string, string>} [changes.values] Field values.
 * @returns {Promise<Map<string, string>>} Text of the files written by the commit.
 */
const save = async ({ slug, values = {} }) => {
  const draft = open();

  Object.assign(draft.currentValues._default, values);

  if (slug) {
    updateSlugs({ draft, slugs: { _: slug } });
  }

  await saveEntry({ draft });

  return new Map(
    commits.at(-1).map((/** @type {any} */ { path, data }) => [path, /** @type {string} */ (data)]),
  );
};

/**
 * Check the pull request as when it’s published.
 * @param {Record<string, string | null>} [overrides] Files on the branch to replace, or `null` to
 * take one out of the pull request.
 * @returns {Promise<string[]>} Unexpected changes.
 */
const check = async (overrides = {}) => {
  const entry = getUnpublished();
  const branchFiles = new Map(entry.workflow.pullRequest.files.map((f) => [f.path, f]));

  Object.entries(overrides).forEach(([path, text]) => {
    if (text === null) {
      branchFiles.delete(path);
    } else {
      branchFiles.set(path, { path, sha: '', size: text.length, text, deleted: false });
    }
  });

  // What the Git service lists: nothing for a file that’s the same as the published one
  const changed = [...branchFiles.values()].flatMap(({ path, deleted, text }) => {
    const published = cache.get(path)?.text;

    if (deleted) {
      return published === undefined ? [] : [{ path, status: 'removed' }];
    }

    if (published === text) {
      return [];
    }

    return [{ path, status: published === undefined ? 'added' : 'modified', mode: '100644' }];
  });

  return findUnexpectedChanges(
    {
      ...entry,
      workflow: {
        ...entry.workflow,
        pullRequest: { ...entry.workflow.pullRequest, files: [...branchFiles.values()] },
      },
    },
    /** @type {any} */ (changed),
  );
};

/**
 * Edit a file on the branch outside the save, as one would from a Relation field.
 * @param {string} path Path.
 * @param {string} text Text.
 */
const editOnBranch = (path, text) => {
  const { files } = getUnpublished().workflow.pullRequest;
  const index = files.findIndex((f) => f.path === path);

  files[index] = { ...files[index], text };
};

describe('updating links to a page whose URL changes in a pull request', () => {
  beforeEach(async () => {
    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
    user.account = /** @type {any} */ ({ login: 'a', name: 'A' });
    commits.length = 0;
    allUnpublishedEntries.current = [];
    await initTestConfig(/** @type {any} */ (CONFIG));
    expect(cmsConfigErrors.current).toEqual([]);
    await load(FILES);
  });

  test('writes the linking entries on the first rename', async () => {
    const written = await save({ slug: 'saw' });

    expect(written.get(LINKER)).toBe(file(['title: A'], `[Drill](${url('saw')})`));
    expect(written.get(REFERRER)).toBe(
      file(['title: B', 'related: saw'], `[Drill](${url('saw')})`),
    );
    expect(written.get(PAGE_LINKER)).toBe(file(['title: Other', DATE], `[Drill](${url('saw')})`));
    expect(written.get(PAGE_REFERRER)).toBe(
      file(['title: Ref', DATE, 'related: saw'], `[Drill](${url('saw')})`),
    );
    expect(await check()).toEqual([]);
  });

  test('rewrites them from the published version on a second rename', async () => {
    await save({ slug: 'saw' });

    const written = await save({ slug: 'hoe' });

    expect(written.get(LINKER)).toBe(file(['title: A'], `[Drill](${url('hoe')})`));
    expect(written.get(REFERRER)).toBe(
      file(['title: B', 'related: hoe'], `[Drill](${url('hoe')})`),
    );
    expect(written.get(PAGE_LINKER)).toBe(file(['title: Other', DATE], `[Drill](${url('hoe')})`));
    expect(written.get(PAGE_REFERRER)).toBe(
      file(['title: Ref', DATE, 'related: hoe'], `[Drill](${url('hoe')})`),
    );
    expect(await check()).toEqual([]);
  });

  test('puts them back when the original name is given back', async () => {
    await save({ slug: 'saw' });

    const written = await save({ slug: 'drill' });

    expect(written.get(LINKER)).toBe(FILES[LINKER]);
    expect(written.get(REFERRER)).toBe(FILES[REFERRER]);
    expect(written.get(PAGE_LINKER)).toBe(FILES[PAGE_LINKER]);
    expect(written.get(PAGE_REFERRER)).toBe(FILES[PAGE_REFERRER]);
    expect(getUnpublished().workflow.companions ?? []).toEqual([]);
    expect(await check()).toEqual([]);
  });

  test.each([
    { slug: 'hoe', expected: 'hoe' },
    { slug: 'drill', expected: 'drill' },
  ])('keeps the hand edits of a linking entry on a rename to $slug', async (args) => {
    const { slug, expected } = args;

    await save({ slug: 'saw' });
    editOnBranch(LINKER, file(['title: Edited'], `Hand [Drill](${url('saw')}) written`));

    const written = await save({ slug });

    expect(written.get(LINKER)).toBe(
      file(['title: Edited'], `Hand [Drill](${url(expected)}) written`),
    );
  });

  test('keeps the hand edits of a linking entry of the same collection', async () => {
    await save({ slug: 'saw' });
    editOnBranch(PAGE_LINKER, file(['title: Edited', DATE], `Hand [Drill](${url('saw')})`));

    const written = await save({ slug: 'hoe' });

    expect(written.get(PAGE_LINKER)).toBe(
      file(['title: Edited', DATE], `Hand [Drill](${url('hoe')})`),
    );
  });

  test('follows a URL changed by a date in an entry that has a pull request', async () => {
    const first = await save({ values: { title: 'Drill 2' } });

    expect(first.has(LINKER)).toBe(false);

    const written = await save({ values: { date: '2021-05-01' } });

    expect(written.get(LINKER)).toBe(file(['title: A'], `[Drill](${url('drill', 2021)})`));
    expect(written.get(REFERRER)).toBe(
      file(['title: B', 'related: drill'], `[Drill](${url('drill', 2021)})`),
    );
    expect(await check()).toEqual([]);

    // And back
    const back = await save({ values: { date: '2020-05-01' } });

    expect(back.get(LINKER)).toBe(FILES[LINKER]);
    expect(await check()).toEqual([]);
  });

  describe('publish check', () => {
    beforeEach(async () => {
      await save({ slug: 'saw' });
    });

    test.each([
      { kind: 'an added line', content: `[Drill](${url('saw')})\n\nMore` },
      { kind: 'another URL', content: '[Drill](https://example.com/)' },
      { kind: 'a URL the page never had', content: `[Drill](${url('hoe')})` },
    ])('refuses $kind in a linking entry', async ({ content }) => {
      const text = file(['title: Other', DATE], content);

      expect(await check({ [PAGE_LINKER]: text })).toEqual([PAGE_LINKER]);
    });

    test('refuses a changed title in an entry with a link and a reference', async () => {
      const text = file(['title: X', DATE, 'related: saw'], `[Drill](${url('saw')})`);

      expect(await check({ [PAGE_REFERRER]: text })).toEqual([PAGE_REFERRER]);
    });

    test('accepts a pull request from an older version without the linking files', async () => {
      expect(await check({ [PAGE_LINKER]: null, [LINKER]: null })).toEqual([]);
    });

    test('accepts a pull request from an older version with only the references', async () => {
      // The reference has been updated, but the link next to it hasn’t
      const older = file(['title: Ref', DATE, 'related: saw'], `[Drill](${url('drill')})`);

      expect(await check({ [PAGE_LINKER]: null, [LINKER]: null, [PAGE_REFERRER]: older })).toEqual(
        [],
      );
    });

    test('refuses an entry holding only the link but not the reference', async () => {
      const text = file(['title: Ref', DATE, 'related: drill'], `[Drill](${url('saw')})`);

      expect(await check({ [PAGE_REFERRER]: text })).toEqual([PAGE_REFERRER]);
    });
  });

  // Publishing works the update out again; see `outdated-rewrites.integration.test.js`
  test('has an outdated file once a linking entry is published with another change', async () => {
    await save({ slug: 'saw' });
    expect(await check()).toEqual([]);

    // Someone else publishes a change to the linking entry, which the branch doesn’t have
    await load({
      ...FILES,
      [PAGE_LINKER]: file(['title: Changed', DATE], `[Drill](${url('drill')})`),
    });

    expect(await check()).toEqual([PAGE_LINKER]);
  });

  test('changes no other entry for an entry never published', async () => {
    // A link already leading to where the new entry is going to be
    await load({ [LINKER]: file(['title: A'], `[Saw](${url('saw')})`) });

    const draft = open({ isNew: true });

    Object.assign(draft.currentValues._default, { title: 'Saw', date: '2020-05-01' });
    await saveEntry({ draft });
    expect(commits.at(-1).map((/** @type {any} */ { path }) => path)).toEqual(['pages/saw.md']);

    const written = await save({ slug: 'hoe', values: { date: '2021-05-01' } });

    expect([...written.keys()].filter((path) => path.startsWith('posts/'))).toEqual([]);
    expect(await check()).toEqual([]);
  });
});

describe('updating links when a parent page moves with those below it in a pull request', () => {
  const PARENT = 'docs/about/_index.md';
  const TEAM = 'docs/about/team/_index.md';
  const HISTORY = 'docs/about/history/_index.md';
  const OUTSIDE = 'docs/contact/_index.md';

  /**
   * Get the body of each page, with the parent folder under the given name.
   * @param {string} dir Name of the parent folder.
   * @returns {Record<string, string>} Bodies keyed by published path.
   */
  const getBodies = (dir) => ({
    [PARENT]: `[Team](/docs/${dir}/team)`,
    [TEAM]: `[Up](/docs/${dir}) [History](/docs/${dir}/history)`,
    [HISTORY]: `[Team](/docs/${dir}/team)`,
    [OUTSIDE]: `[Team](/docs/${dir}/team) [About](/docs/${dir})`,
  });

  const DOCS = Object.fromEntries(
    Object.entries(getBodies('about')).map(([path, content]) => [
      path,
      file([`title: ${path.split('/').at(-2)}`], content),
    ]),
  );

  /**
   * Move the parent page to another folder in the pull request.
   * @param {string} dir Folder name.
   * @returns {Promise<Map<string, string>>} Text of the files written by the commit.
   */
  const move = async (dir) => {
    const originalEntry =
      allUnpublishedEntries.current[0] ??
      allEntries.current.find(({ subPath }) => subPath === 'about/_index');

    const draft = /** @type {EntryDraft} */ (
      createDraft({
        entryDraft: new EntryDraftState(),
        collection: /** @type {any} */ (getCollection('docs')),
        originalEntry,
      })
    );

    draft.interacted = true;
    draft.currentPath = dir;
    await saveEntry({ draft });

    return new Map(
      commits
        .at(-1)
        .filter((/** @type {any} */ { action }) => action !== 'delete')
        .map((/** @type {any} */ { path, data }) => [path, /** @type {string} */ (data)]),
    );
  };

  /**
   * Check the links in every page after a move.
   * @param {Map<string, string>} written Files written by the commit.
   * @param {string} dir Name of the parent folder.
   */
  const expectLinks = (written, dir) => {
    Object.entries(getBodies(dir)).forEach(([path, content]) => {
      const newPath = path.replace('/about/', `/${dir}/`);

      expect(written.get(newPath), newPath).toContain(`\n${content}\n`);
    });
  };

  beforeEach(async () => {
    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
    user.account = /** @type {any} */ ({ login: 'a', name: 'A' });
    commits.length = 0;
    allUnpublishedEntries.current = [];
    await initTestConfig(/** @type {any} */ (CONFIG));
    expect(cmsConfigErrors.current).toEqual([]);
    await load(DOCS);
  });

  test('accepts exactly what the save wrote', async () => {
    const written = await move('company');

    expect([...written.keys()].sort()).toEqual(
      [
        'docs/company/_index.md',
        'docs/company/history/_index.md',
        'docs/company/team/_index.md',
        OUTSIDE,
      ].sort(),
    );
    expectLinks(written, 'company');
    expect(await check()).toEqual([]);
  });

  test.each(['docs/company/history/_index.md', OUTSIDE])(
    'refuses another change to %s',
    async (path) => {
      const written = await move('company');

      expect(await check({ [path]: `${written.get(path)}\nMore\n` })).toEqual([path]);
    },
  );

  test('rewrites the links on a second rename', async () => {
    await move('company');

    const written = await move('firm');

    expectLinks(written, 'firm');
    expect(await check()).toEqual([]);
  });

  test('puts the links back when the original name is given back', async () => {
    await move('company');

    const written = await move('about');

    Object.entries(DOCS).forEach(([path, text]) => {
      expect(written.get(path), path).toBe(text);
    });
    expect(await check()).toEqual([]);
  });
});
