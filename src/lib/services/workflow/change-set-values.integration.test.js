// @vitest-environment happy-dom
/**
 * The review page of a change set links its entries to the editor, so the changes of the values the
 * editor doesn’t show are worked out to be listed before the set is approved or published.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { createFileList } from '$lib/services/backends/process';
import { cmsConfigErrors } from '$lib/services/config';
import { allEntries } from '$lib/services/contents';
import { _resetEntriesByCollectionCache } from '$lib/services/contents/collection/entries';
import { prepareEntries } from '$lib/services/contents/file/process';
import { getChangeSetValues } from '$lib/services/workflow/change-set-values';
import { initTestConfig } from '$lib/test/config';

const { backend, workflow } = vi.hoisted(() => ({
  backend: { current: /** @type {any} */ (undefined) },
  workflow: { fetchMergeState: vi.fn(), fetchBranchHead: vi.fn() },
}));

vi.mock('$lib/services/backends', async (importOriginal) => ({
  .../** @type {object} */ (await importOriginal()),
  backend,
}));
vi.mock('@sveltia/i18n', async (importOriginal) => {
  const actual = /** @type {any} */ (await importOriginal());

  return {
    ...actual,
    /**
     * Get a string, as they aren’t loaded here.
     * @param {string} key Message key.
     * @param {any} options Options.
     * @returns {string} String.
     */
    _: (key, options) =>
      key === 'workflow.companion_entry'
        ? `\u2068${options.values.collection}\u2069: \u2068${options.values.title}\u2069`
        : actual._(key, options),
  };
});
vi.mock('$lib/services/workflow/service', () => ({
  /**
   * Get the mocked service.
   * @returns {object} Service.
   */
  getWorkflowService: () => workflow,
}));

const title = { name: 'title', widget: 'string', i18n: true };

const CONFIG = {
  publish_mode: { type: /** @type {const} */ ('editorial_workflow'), change_sets: true },
  i18n: { structure: /** @type {const} */ ('multiple_files'), locales: ['en', 'fr'] },
  collections: [
    {
      name: 'posts',
      label_singular: 'Post',
      folder: 'content/posts',
      i18n: true,
      fields: [title, { name: 'type', widget: 'hidden', default: 'post' }],
      companion_files: [
        {
          name: 'meta',
          label: 'Metadata',
          path: '{{slug}}.meta',
          extension: 'yaml',
          format: 'yaml',
          fields: [{ name: 'note', widget: 'string' }],
        },
      ],
    },
    {
      name: 'news',
      label_singular: 'News',
      folder: 'content/news',
      filter: { field: 'kind', value: 'news' },
      fields: [title, { name: 'kind', widget: 'string' }, { name: 'role', widget: 'string' }],
    },
    {
      name: 'staff',
      label_singular: 'Staff',
      folder: 'content/news',
      filter: { field: 'kind', value: 'staff' },
      fields: [title, { name: 'kind', widget: 'string' }, { name: 'role', widget: 'hidden' }],
    },
    {
      name: 'links',
      label_singular: 'Link',
      file: 'data/links.json',
      publish_mode: /** @type {const} */ ('simple'),
      fields: [title],
    },
    {
      name: 'settings',
      label: 'Settings',
      files: [{ name: 'site', label: 'Site', file: 'data/site.yml', fields: [title] }],
    },
  ],
};

const fetchFilesAtCommit = vi.fn();
/** Number of the set, which has a head of its own so its files are read again. */
let setCount = 0;
/**
 * Get the text of a post.
 * @param {string} properties YAML properties.
 * @returns {string} Text.
 */
const md = (properties) => `---\n${properties}\n---\n`;

/**
 * Get the values listed for a change set.
 * @param {Record<string, string | null>} files Text of each file changed, or `null` for one
 * removed.
 * @param {Record<string, string>} [base] Text of the files where the set branched off.
 * @param {object} [options] Options.
 * @param {Record<string, string>} [options.renamed] Path each renamed file had.
 * @param {object} [options.state] Properties of the pull request state.
 * @param {number} [options.head] Number to check an earlier set again with.
 * @returns {Promise<string[]>} Values, or `failed`.
 */
const getValues = async (files, base = {}, { renamed = {}, state = {}, head } = {}) => {
  setCount += 1;

  const headSHA = `head${head ?? setCount}`;
  const gone = [...Object.values(renamed), ...Object.keys(files).filter((p) => files[p] === null)];
  const tree = Object.entries({ ...base, ...files }).filter(([path]) => !gone.includes(path));

  const { entryFiles } = createFileList(
    tree.map(([path, text]) => ({
      path,
      name: /** @type {string} */ (path.split('/').pop()),
      sha: `${path}:${text}`,
      size: 1,
      text: /** @type {string} */ (text),
    })),
  );

  allEntries.current = (await prepareEntries(entryFiles)).entries;
  _resetEntriesByCollectionCache();
  fetchFilesAtCommit.mockImplementation(async (_sha, paths) =>
    paths.map((/** @type {string} */ path) => base[path]),
  );
  workflow.fetchMergeState.mockResolvedValue({
    headSHA,
    complete: true,
    mergeBaseSHA: `base${setCount}`,
    files: Object.entries(files).map(([path, text]) => ({
      path,
      status: text === null ? 'removed' : renamed[path] ? 'renamed' : 'modified',
      previousPath: renamed[path],
    })),
    ...state,
  });

  const { changes, failed } = await getChangeSetValues(
    /** @type {any} */ ({ branch: 'cms/=changes/a', headSHA, files: [] }),
  );

  return failed
    ? ['failed']
    : changes.map(
        ({ source, locale, key, value }) =>
          `${source}${locale && ` (${locale})`} | ${key}: ${value}`,
      );
};

describe('Values of a change set the editor doesn’t show', () => {
  beforeEach(async () => {
    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
    await initTestConfig(/** @type {any} */ (CONFIG));
    expect(cmsConfigErrors.current).toEqual([]);
    backend.current = {
      isGit: true,
      repository: { branch: 'cms/=changes/a', baseBranch: 'main' },
      fetchFilesAtCommit,
    };
  });

  const EN = 'content/posts/hello.en.md';
  const FR = 'content/posts/hello.fr.md';

  test('lists those of a new entry, but not what the editor shows', async () => {
    expect(
      await getValues({ [EN]: md('title: Hello\ntype: evil\nlayout: evil'), 'static/a.png': '' }),
    ).toEqual(['Post: Hello | type: "evil"', 'Post: Hello | layout: "evil"']);
    // What the CMS writes to the Hidden field
    expect(await getValues({ [EN]: md('title: Hello\ntype: post') })).toEqual([]);
  });

  test('lists only what the set changes', async () => {
    const base = {
      [EN]: md('title: Hello\ntype: post\nlayout: old\nkept: 1'),
      [FR]: md('title: Bonjour\nkept: 1'),
    };

    expect(
      await getValues({ [EN]: md('title: New\ntype: evil\nlayout: evil\nkept: 1') }, base),
    ).toEqual(['Post: New (English) | type: "evil"', 'Post: New (English) | layout: "evil"']);
    // The version is the one the set is based on
    expect(fetchFilesAtCommit).toHaveBeenCalledExactlyOnceWith(`base${setCount}`, [EN]);

    expect(await getValues({ [EN]: md('title: Hello\ntype: post\nkept: 1') }, base)).toEqual([
      'Post: Hello (English) | layout: undefined',
    ]);
  });

  test('compares a renamed file with the one it was', async () => {
    const path = 'content/posts/bye.en.md';

    expect(
      await getValues(
        { [path]: md('title: Hello\nlayout: old\nmore: 1') },
        { [EN]: md('title: Hello\nlayout: old') },
        { renamed: { [path]: EN } },
      ),
    ).toEqual(['Post: Hello | more: 1']);
  });

  test('lists those of an added translation', async () => {
    expect(
      await getValues(
        { [FR]: md('title: Bonjour\nlayout: evil') },
        { [EN]: md('title: Hello\nlayout: old') },
      ),
    ).toEqual(['Post: Hello (French) | layout: "evil"']);
  });

  test('takes everything as added to a file that couldn’t be parsed before', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});

    expect(
      await getValues({ [EN]: md('title: Hello\nlayout: old') }, { [EN]: md('title: [') }),
    ).toEqual(['Post: Hello | layout: "old"']);
  });

  test('lists those of a companion file under its entry', async () => {
    const path = 'content/posts/hello.meta.yaml';
    const text = 'note: A\nevil: 1\n';

    expect(await getValues({ [path]: text }, { [EN]: md('title: Hello') })).toEqual([
      'Post: Hello › Metadata | evil: 1',
    ]);
    // Without the entry, it’s only known by its path
    // and can’t be opened, so none of it is shown
    expect(await getValues({ [path]: text })).toEqual([`${path} | note: "A"`, `${path} | evil: 1`]);
  });

  test('lists those of a collection file under its configured name', async () => {
    // Not by its title, with which it could pass for an entry
    expect(await getValues({ 'data/site.yml': 'title: "Post: A"\nevil: 1\n' })).toEqual([
      'Settings › Site | evil: 1',
    ]);
  });

  test('lists all of an entry its collection’s filter leaves out', async () => {
    const path = 'content/news/a.md';

    expect(await getValues({ [path]: md('title: A\nkind: news') })).toEqual([]);
    expect(await getValues({ [path]: md('title: A\nkind: other') })).toEqual([
      'News: A | title: "A"',
      'News: A | kind: "other"',
    ]);
  });

  test('lists those the collection an entry has been moved to doesn’t show', async () => {
    const path = 'content/news/a.md';

    expect(
      await getValues(
        { [path]: md('title: A\nkind: staff\nrole: admin') },
        { [path]: md('title: A\nkind: news\nrole: admin') },
      ),
    ).toEqual(['Staff: A | role: "admin"']);
  });

  test('takes a copied file as a new one', async () => {
    const path = 'content/posts/copy.en.md';
    const text = md('title: Hello\ntype: evil');

    expect(
      await getValues(
        { [path]: text },
        { [EN]: text },
        { state: { files: [{ path, previousPath: EN, status: 'added' }] } },
      ),
    ).toEqual(['Post: Hello | type: "evil"']);
  });

  test('shortens a long title', async () => {
    const [value] = await getValues({ [EN]: md(`title: ${'A'.repeat(3000)}\nlayout: evil`) });

    expect(value).toMatch(/^Post: A+… \| layout: "evil"$/);
    expect(value.length).toBeLessThan(110);
  });

  test('tells the entries changed in a file holding them all', async () => {
    const path = 'data/links.json';
    const base = [{ title: 'A', old: 1 }, { title: 'B', old: 1 }, { title: 'C' }];

    expect(
      await getValues(
        {
          [path]: JSON.stringify([
            { title: 'A', old: 1 },
            { title: 'New', old: 1, evil: 1 },
            { title: 'D', evil: 2 },
            { title: 'B2', old: 1 },
          ]),
        },
        { [path]: JSON.stringify(base) },
      ),
    ).toEqual(['Link: New | evil: 1', 'Link: D | evil: 2', 'Link: B2 | old: 1']);
  });

  test('lists an entry removed from a file holding them all', async () => {
    const path = 'data/links.json';
    const base = { [path]: JSON.stringify([{ title: 'A' }, { title: 'B' }]) };

    expect(await getValues({ [path]: JSON.stringify([{ title: 'B' }]) }, base)).toEqual([
      'Link: A | title: undefined',
    ]);
    // Even if none is left
    expect(await getValues({ [path]: '[]' }, base)).toEqual([
      'Link: A | title: undefined',
      'Link: B | title: undefined',
    ]);
  });

  test('reads nothing without a change to an entry', async () => {
    expect(await getValues({ 'static/a.png': '', [EN]: null })).toEqual([]);
    expect(fetchFilesAtCommit).not.toHaveBeenCalled();
  });

  test('reads the earlier files once for each commit', async () => {
    const files = { [EN]: md('title: Hello') };
    const state = { mergeBaseSHA: 'base-once' };

    await getValues(files, {}, { state });
    await getValues(files, {}, { state });
    expect(fetchFilesAtCommit).toHaveBeenCalledOnce();
  });

  test('falls back to the head of the base branch', async () => {
    const files = { [EN]: md('title: Hello') };
    const options = { state: { mergeBaseSHA: undefined } };

    workflow.fetchBranchHead.mockResolvedValue('main-head');
    await getValues(files, {}, options);
    expect(workflow.fetchBranchHead).toHaveBeenCalledWith('main');
    expect(fetchFilesAtCommit).toHaveBeenCalledWith('main-head', [EN]);

    vi.spyOn(console, 'error').mockImplementation(() => {});
    workflow.fetchBranchHead.mockResolvedValue(undefined);
    expect(await getValues(files, {}, options)).toEqual(['failed']);
  });

  test('says so if the values can’t be checked', async () => {
    const files = { [EN]: md('title: Hello') };

    vi.spyOn(console, 'error').mockImplementation(() => {});
    // Committed to since
    expect(await getValues(files, {}, { state: { headSHA: 'other' } })).toEqual(['failed']);
    expect(await getValues(files, {}, { state: { complete: false } })).toEqual(['failed']);
    // And tries again
    expect(await getValues(files, {}, { head: setCount })).toEqual([]);

    backend.current = undefined;
    expect(await getValues(files)).toEqual(['failed']);
  });
});
