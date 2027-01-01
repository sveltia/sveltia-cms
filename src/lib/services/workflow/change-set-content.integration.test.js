// @vitest-environment happy-dom
/**
 * The review page of a change set lists entries by title and opens them in the editor, so a set
 * holding content the CMS doesn’t read isn’t approved or published, while what a save of the CMS
 * writes still is.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { customFileFormatRegistry } from '$lib/services/api/registries';
import { backend } from '$lib/services/backends';
import { PUBLISH_REFUSED } from '$lib/services/backends/git/shared/publish-refusal';
import { createFileList } from '$lib/services/backends/process';
import { cmsConfigErrors } from '$lib/services/config';
import { allEntries } from '$lib/services/contents';
import { prepareEntries } from '$lib/services/contents/file/process';
import { verifyChangeSet } from '$lib/services/workflow/change-sets';
import { initTestConfig } from '$lib/test/config';

const BRANCH = 'cms/=changes/spring-3f2a9c';

const fields = [
  { name: 'title', widget: 'string', i18n: true },
  { name: 'body', widget: 'markdown', i18n: true },
];

const CONFIG = {
  publish_mode: { type: /** @type {const} */ ('editorial_workflow'), change_sets: true },
  media_folder: 'static/images',
  i18n: { structure: /** @type {const} */ ('multiple_files'), locales: ['en', 'fr'] },
  collections: [
    { name: 'posts', folder: 'content/posts', create: true, i18n: true, fields },
    {
      name: 'pages',
      folder: 'content/pages',
      create: true,
      i18n: { structure: /** @type {const} */ ('single_file') },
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
      name: 'custom',
      folder: 'content/custom',
      format: 'custom',
      extension: 'txt',
      fields: [{ name: 'title', widget: 'string' }],
    },
  ],
};

/** Head of the set, a new one for each so the files are read again. */
let headSHA = '';
let headCount = 0;
const fetchFilesAtCommit = vi.fn();
const fetchFileText = vi.fn();

vi.mock('$lib/services/backends', async (importOriginal) => ({
  .../** @type {object} */ (await importOriginal()),
  backend: { current: undefined },
}));

/**
 * Open a change set changing the given files, loading the entries from its branch as the CMS does,
 * then check whether it can be published.
 * @param {Record<string, string | undefined>} files Text of each file, or `undefined` for a file
 * that isn’t text.
 * @param {object} [options] Options.
 * @param {Record<string, string>} [options.base] Text of the files on the base branch.
 * @param {Record<string, object>} [options.states] Properties of the changed files, by path.
 * @param {boolean} [options.sameHead] Whether the set is checked again at the same commit.
 * @returns {Promise<void>} Rejected if the set is refused.
 */
const verify = async (files, { base = {}, states = {}, sameHead = false } = {}) => {
  if (!sameHead) {
    headCount += 1;
    headSHA = `head${headCount}`;
  }

  const paths = Object.keys(files);

  const { entryFiles } = createFileList(
    Object.entries({ ...base, ...files }).map(([path, text]) => ({
      path,
      name: /** @type {string} */ (path.split('/').pop()),
      sha: `${path}:${text}`,
      size: 1,
      text,
    })),
  );

  allEntries.current = (await prepareEntries(entryFiles)).entries;
  fetchFilesAtCommit.mockImplementation(async (sha, requested) =>
    requested.map((/** @type {string} */ path) => files[path]),
  );
  fetchFileText.mockImplementation(async (path) => base[path]);

  await verifyChangeSet(
    /** @type {any} */ ({
      branch: BRANCH,
      headSHA,
      // The contents aren’t read while a set is open
      files: paths.map((path) => ({ path, sha: '', size: 0, deleted: false })),
    }),
    {
      headSHA,
      onConfiguredBranches: true,
      complete: true,
      files: paths.map((path) => ({
        path,
        status: 'modified',
        mode: '100644',
        ...states[path],
      })),
    },
  );
};

const POST = '---\ntitle: Hello\n---\nHi\n';
const LINKS = [{ title: 'A' }, { title: 'B' }];
/**
 * Get the text of a file holding all the entries of a collection.
 * @param {...any} items Items.
 * @returns {string} Text.
 */
const toJSON = (...items) => JSON.stringify(items);

describe('Content of a change set', () => {
  beforeEach(async () => {
    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    customFileFormatRegistry.set('custom', {
      extension: 'txt',
      /**
       * Parse a file, adding something that can’t be told from what’s in it.
       * @param {string} text File content.
       * @returns {object} Parsed content.
       */
      parser: (text) => ({ title: text, extra: new Set(['a']) }),
      /**
       * Format nothing, as no file is saved.
       * @returns {string} Empty text.
       */
      formatter: () => '',
    });
    await initTestConfig(/** @type {any} */ (CONFIG));
    expect(cmsConfigErrors.current).toEqual([]);
    /** @type {any} */ (backend).current = {
      isGit: true,
      repository: { branch: BRANCH, baseBranch: 'main' },
      fetchFilesAtCommit,
      fetchFileText,
    };
  });

  test('is accepted when the CMS shows all of it', async () => {
    await expect(
      verify({
        'content/posts/hello.en.md': POST,
        'content/posts/hello.fr.md': POST,
        'content/pages/about.md': '---\nen:\n  title: About\nfr:\n  title: À propos\n---\n',
        'data/links.json': toJSON(...LINKS),
        // Listed by name
        'static/images/photo.png': undefined,
      }),
    ).resolves.toBeUndefined();

    // Only the entry files are read, at the commit that is merged
    expect(fetchFilesAtCommit).toHaveBeenCalledExactlyOnceWith(
      headSHA,
      [
        'content/posts/hello.en.md',
        'content/posts/hello.fr.md',
        'content/pages/about.md',
        'data/links.json',
      ],
      { branch: BRANCH },
    );
  });

  test.each([
    ['text below front matter with a body', '---\ntitle: Hello\nbody: Hi\n---\nHidden\n'],
    ['front matter some parsers end earlier', '---\ntitle: Hello\n# a\u0085b: 1\n---\nHi\n'],
    ['a translation that can’t be parsed', '---\ntitle: [\n---\nHidden\n'],
    ['a duplicate key', '---\ntitle: Salut\ntitle: Hidden\n---\n'],
    ['a translation that isn’t text', undefined],
  ])('is refused with %s', async (_label, text) => {
    await expect(
      verify({ 'content/posts/hello.en.md': POST, 'content/posts/hello.fr.md': text }),
    ).rejects.toThrow(
      expect.objectContaining({
        message: PUBLISH_REFUSED,
        cause: { reason: 'other_changes', paths: ['content/posts/hello.fr.md'] },
      }),
    );
  });

  test('is refused with content outside the locales', async () => {
    await expect(
      verify({ 'content/pages/about.md': '---\nen:\n  title: About\nevil: 1\n---\nHidden\n' }),
    ).rejects.toThrow(PUBLISH_REFUSED);
  });

  test('is refused with a file of a collection that makes no entry', async () => {
    await expect(verify({ 'content/posts/_index.en.md': POST })).rejects.toThrow(PUBLISH_REFUSED);
  });

  test('is refused with an item added to a file holding all entries that isn’t shown', async () => {
    const path = 'data/links.json';
    const base = { [path]: toJSON(...LINKS, 'Kept') };

    await expect(verify({ [path]: toJSON(...LINKS, 'Hidden') })).rejects.toThrow(PUBLISH_REFUSED);
    await expect(verify({ [path]: toJSON(...LINKS, 'Hidden') }, { base })).rejects.toThrow(
      PUBLISH_REFUSED,
    );
    // Another copy of one on the base branch is an addition
    await expect(verify({ [path]: toJSON(...LINKS, 'Kept', 'Kept') }, { base })).rejects.toThrow(
      PUBLISH_REFUSED,
    );
    // Nor is a property no key path leads to
    await expect(
      verify({ [path]: '[{ "title": "A", "__proto__": { "evil": 1 } }]' }, { base }),
    ).rejects.toThrow(PUBLISH_REFUSED);
    // Nor is anything that isn’t a list of entries, or isn’t JSON
    await expect(verify({ [path]: '{ "title": "A" }' }, { base })).rejects.toThrow(PUBLISH_REFUSED);
    await expect(verify({ [path]: '[' }, { base })).rejects.toThrow(PUBLISH_REFUSED);
  });

  test('is accepted with such an item the base branch has already, which a save keeps', async () => {
    const path = 'data/links.json';
    const text = toJSON({ title: 'New' }, 'Kept', ...LINKS);

    await expect(
      verify({ [path]: text }, { base: { [path]: toJSON(...LINKS, 'Kept') } }),
    ).resolves.toBeUndefined();

    // A base version that can’t be parsed accounts for nothing
    await expect(verify({ [path]: text }, { base: { [path]: '[' } })).rejects.toThrow(
      PUBLISH_REFUSED,
    );
  });

  test('is accepted with a file holding all entries that has none left', async () => {
    await expect(verify({ 'data/links.json': '[]' })).resolves.toBeUndefined();
  });

  test('is accepted with an empty file, which has nothing to show', async () => {
    await expect(verify({ 'content/pages/about.md': '\n' })).resolves.toBeUndefined();
  });

  test('is accepted in a custom format, whose parser decides what’s read', async () => {
    await expect(verify({ 'content/custom/a.txt': 'A' })).resolves.toBeUndefined();
  });

  test('isn’t read when a file is removed', async () => {
    await verify(
      { 'content/posts/hello.fr.md': undefined },
      { states: { 'content/posts/hello.fr.md': { status: 'removed' } } },
    );
    expect(fetchFilesAtCommit).not.toHaveBeenCalled();
  });

  test('is read once for each commit, unless that fails', async () => {
    const files = { 'content/posts/hello.en.md': POST };

    await verify(files);
    await verify(files, { sameHead: true });
    expect(fetchFilesAtCommit).toHaveBeenCalledOnce();

    await verify(files);
    expect(fetchFilesAtCommit).toHaveBeenCalledTimes(2);

    const failing = { ...files, 'content/posts/other.en.md': POST };

    fetchFilesAtCommit.mockRejectedValueOnce(new Error('offline'));
    await expect(verify(failing)).rejects.toThrow('offline');
    await verify(failing, { sameHead: true });
    expect(fetchFilesAtCommit).toHaveBeenCalledTimes(4);
  });

  test('isn’t taken as shown when it can’t be read', async () => {
    fetchFilesAtCommit.mockReset();
    /** @type {any} */ (backend).current = { isGit: true, repository: { branch: BRANCH } };

    await expect(verify({ 'content/posts/hello.en.md': POST })).rejects.toThrow(
      'The backend can’t read files at a commit.',
    );
  });
});
