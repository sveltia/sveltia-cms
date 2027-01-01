// @vitest-environment happy-dom
/**
 * Reading the files of a pull request leaves what a save to the configured branch starts from as it
 * is, while a save to the pull request’s branch is still made from what’s read there.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { createFileList } from '$lib/services/backends/process';
import { cmsConfigErrors, cmsConfigVersion } from '$lib/services/config';
import { allEntries } from '$lib/services/contents';
import { getCollection } from '$lib/services/contents/collection';
import { _resetEntriesByCollectionCache } from '$lib/services/contents/collection/entries';
import { createDraft } from '$lib/services/contents/draft/create';
import { createSavingEntryData } from '$lib/services/contents/draft/save/changes';
import { EntryDraftState } from '$lib/services/contents/draft/state.svelte';
import {
  buildEntryUpdateChanges,
  createSyntheticDraft,
} from '$lib/services/contents/entry/changes';
import { combineArrayFileChanges } from '$lib/services/contents/file/array';
import { _resetUnsafeIntegerSources } from '$lib/services/contents/file/integers';
import { arrayFileItems, prepareEntries } from '$lib/services/contents/file/process';
import { fileStates } from '$lib/services/contents/file/state';
import { user } from '$lib/services/user/account.svelte';
import { allUnpublishedEntries } from '$lib/services/workflow';
import { convertPullRequest } from '$lib/services/workflow/entries';
import { saveWorkflowChanges } from '$lib/services/workflow/save';
import { settlePublishedEntry } from '$lib/services/workflow/unpublished-store';
import { initTestConfig, setEntries } from '$lib/test/config';

vi.mock('$lib/services/api/immutable', () => import('$lib/test/immutable'));
vi.mock('$lib/services/workflow/service', () => {
  /**
   * Take a commit to a pull request.
   * @param {{ pullRequest: any }} args Arguments.
   * @returns {Promise<any>} Commit and pull request.
   */
  const savePullRequest = async ({ pullRequest }) => ({
    commit: { sha: 'saved', date: new Date(), files: {} },
    pullRequest,
  });

  /**
   * Get the workflow service.
   * @returns {any} Service.
   */
  const getWorkflowService = () => ({ savePullRequest });

  return { getWorkflowService };
});

const fields = [
  { name: 'title', widget: 'string' },
  { name: 'body', widget: 'markdown' },
  { name: 'id', widget: 'number', required: false },
];

const CONFIG = {
  publish_mode: /** @type {const} */ ('editorial_workflow'),
  collections: [
    { name: 'posts', folder: 'content/posts', create: true, fields },
    { name: 'pages', folder: 'content/pages', create: true, fields },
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
  ],
};

/**
 * Get the text of a Markdown file.
 * @param {string} title Title.
 * @param {string} [comment] Comment at the top of the front matter.
 * @returns {string} Text.
 */
const md = (title, comment) =>
  `---\n${comment ? `# ${comment}\n\n` : ''}title: ${title}\n---\nBody\n`;

// Integers a `number` can’t represent exactly, which are read as the same one
const ID = '12345678901234567890';
const BRANCH_ID = '12345678901234567891';
/**
 * Get the text of a Markdown file holding a large integer.
 * @param {string} title Title.
 * @param {string} id Integer.
 * @returns {string} Text.
 */
const mdWithId = (title, id) => `---\ntitle: ${title}\nid: ${id}\n---\nBody\n`;

/** @type {Record<string, string>} */
const PUBLISHED = {
  'content/posts/big.md': mdWithId('Big', ID),
  'content/posts/hello.md': md('Hello'),
  'content/pages/about.md': md('About', 'Published note'),
  'data/links.json': '[{"title": "Published"}]',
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
  text,
});

/**
 * Load a pull request for the post, changing the given files.
 * @param {Record<string, string>} files Text of each file.
 * @returns {Promise<any>} Unpublished entry of the post.
 */
const load = async (files) => {
  const { entries } = await convertPullRequest(
    /** @type {any} */ ({
      number: 1,
      branch: 'cms/posts/hello',
      headSHA: 'head',
      status: 'draft',
      files: Object.entries(files).map(([path, text]) => toItem(path, text)),
    }),
  );

  allUnpublishedEntries.current = entries;

  return entries[0];
};

/**
 * Add an item to an array file, as a save to the configured branch does.
 * @param {string} path File path.
 * @returns {Promise<any>} Change to the file.
 */
const addItem = async (path) => {
  const { changes } = await combineArrayFileChanges([
    { action: 'create', path, slug: '0', data: '{"title": "Added"}' },
  ]);

  return changes[0];
};

/**
 * Get the titles of the items the given change writes.
 * @param {any} change Change.
 * @returns {string[]} Titles.
 */
const getTitles = (change) => JSON.parse(change.data).map((/** @type {any} */ { title }) => title);

/**
 * Rewrite a published entry, as a save to the configured branch does.
 * @param {string} collectionName Collection name.
 * @param {any} entry Entry.
 * @returns {Promise<string>} File content.
 */
const rewrite = async (collectionName, entry) => {
  const collection = /** @type {any} */ (getCollection(collectionName));

  const [{ data }] = await buildEntryUpdateChanges({
    collection,
    entry,
    draft: createSyntheticDraft({ collection }),
    cacheDB: undefined,
  });

  return /** @type {string} */ (data);
};

/**
 * Save the entry in the editor.
 * @param {any} entry Entry to edit.
 * @returns {Promise<string>} File content.
 */
const saveDraft = async (entry) => {
  const entryDraft = new EntryDraftState();

  createDraft({
    entryDraft,
    collection: /** @type {any} */ (getCollection('posts')),
    originalEntry: entry,
  });

  const draft = /** @type {any} */ (entryDraft.current);

  const { changes } = await createSavingEntryData({
    draft,
    slugs: { defaultLocaleSlug: 'hello', localizedSlugs: undefined, canonicalSlug: undefined },
  });

  return /** @type {string} */ (changes[0].data);
};

/**
 * Save an entry to its pull request, as the editor does.
 * @param {any} entry Entry the editor was opened with.
 * @param {string} [slug] New slug.
 * @returns {Promise<{ saved: any, data: string }>} Entry as stored, and what was written.
 */
const saveToBranch = async (entry, slug = 'hello') => {
  const collection = /** @type {any} */ (getCollection('posts'));
  const entryDraft = new EntryDraftState();

  createDraft({ entryDraft, collection, originalEntry: entry });

  const draft = /** @type {any} */ (entryDraft.current);

  const { savingEntry, changes } = await createSavingEntryData({
    draft,
    slugs: { defaultLocaleSlug: slug, localizedSlugs: undefined, canonicalSlug: undefined },
  });

  const { savedEntries } = await saveWorkflowChanges({
    changes,
    savingEntry,
    originalEntry: entry,
    options: { commitType: 'update', collection },
    collectionName: 'posts',
    slug,
  });

  return { saved: savedEntries[0], data: /** @type {string} */ (changes.at(-1)?.data) };
};

/**
 * Find a published entry by its file.
 * @param {string} path File path.
 * @returns {any} Entry.
 */
const findPublished = (path) =>
  allEntries.current.find((e) => Object.values(e.locales).some((l) => l.path === path));

describe('files read from a pull request', () => {
  beforeEach(async () => {
    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
    await initTestConfig(/** @type {any} */ (CONFIG));
    expect(cmsConfigErrors.current).toEqual([]);
    cmsConfigVersion.current = 'x';
    user.account = /** @type {any} */ ({});
    allUnpublishedEntries.current = [];
    arrayFileItems.clear();
    fileStates.clear();
    _resetUnsafeIntegerSources();

    const { entryFiles } = createFileList(
      Object.entries(PUBLISHED).map(([path, text]) => toItem(path, text)),
    );

    const { entries } = await prepareEntries(
      entryFiles.map((file) => ({ ...file, text: PUBLISHED[file.path] })),
    );

    setEntries(entries);
    _resetEntriesByCollectionCache();
  });

  test('don’t add items to a save of a data file', async () => {
    await load({
      'content/posts/hello.md': md('Hello 2'),
      'data/links.json': '[{"title": "Published"}, {"title": "UNREVIEWED"}]',
    });

    expect(getTitles(await addItem('data/links.json'))).toEqual(['Published', 'Added']);
  });

  test.each(['{"title": "Not a list"}', '[{"title": '])(
    'don’t block a save of a data file, malformed on the branch as %s',
    async (text) => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      await load({ 'content/posts/hello.md': md('Hello 2'), 'data/links.json': text });

      expect(getTitles(await addItem('data/links.json'))).toEqual(['Published', 'Added']);
    },
  );

  test('don’t add items to a data file only on the branch', async () => {
    await load({
      'content/posts/hello.md': md('Hello 2'),
      'data/extra.json': '[{"title": "UNREVIEWED"}]',
    });

    const change = await addItem('data/extra.json');

    expect(change.action).toBe('create');
    expect(getTitles(change)).toEqual(['Added']);
  });

  test('don’t add comments to a save of a published file', async () => {
    await load({
      'content/posts/hello.md': md('Hello 2'),
      'content/pages/about.md': md('About 2', 'UNREVIEWED'),
    });

    const text = await rewrite('pages', findPublished('content/pages/about.md'));

    expect(text).toContain('# Published note');
    expect(text).not.toContain('UNREVIEWED');
  });

  test('don’t drop the comments of a published file', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await load({
      'content/posts/hello.md': md('Hello 2'),
      'content/pages/about.md': '---\ntitle: [\n---\n',
    });

    expect(await rewrite('pages', findPublished('content/pages/about.md'))).toContain(
      '# Published note',
    );
  });

  test('are saved to their branch the way they’re written there', async () => {
    const entry = await load({ 'content/posts/hello.md': md('Hello 2', 'Branch note') });

    expect(await saveDraft(entry)).toContain('# Branch note');
    // Saved again, as the draft the editor opens next is
    expect(await saveDraft(entry)).toContain('# Branch note');
    expect(await rewrite('posts', findPublished('content/posts/hello.md'))).not.toContain('note');
  });

  test('are saved to their branch without a comment removed there', async () => {
    const entry = await load({ 'content/posts/hello.md': md('Hello 2') });

    fileStates.set('content/posts/hello.md', { leadingComment: '# Published' });

    expect(await saveDraft(entry)).not.toContain('# Published');
  });

  test('are what saves start from once the pull request is published', async () => {
    const entry = await load({
      'content/posts/hello.md': md('Hello 2', 'Branch note'),
      'content/pages/new.md': md('New', 'New note'),
      'data/extra.json': '[{"title": "Reviewed"}]',
    });

    settlePublishedEntry(entry);

    expect(getTitles(await addItem('data/extra.json'))).toEqual(['Reviewed', 'Added']);
    expect(await rewrite('posts', findPublished('content/posts/hello.md'))).toContain(
      '# Branch note',
    );
    expect(await rewrite('pages', findPublished('content/pages/new.md'))).toContain('# New note');
    expect(findPublished('content/pages/new.md')).not.toHaveProperty('branchFileRecord');
  });

  test('don’t change the large integers of a published file', async () => {
    await load({
      'content/posts/hello.md': md('Hello 2'),
      'content/pages/other.md': mdWithId('Other', BRANCH_ID),
    });

    expect(await rewrite('posts', findPublished('content/posts/big.md'))).toContain(`id: ${ID}`);
  });

  test('don’t change a large integer copied to another file', async () => {
    await load({ 'content/posts/hello.md': mdWithId('Hello 2', BRANCH_ID) });

    const entry = structuredClone(findPublished('content/posts/big.md'));

    // A new file, which nothing is remembered about
    entry.locales._default.path = 'content/posts/copy.md';

    expect(await rewrite('posts', entry)).toContain(`id: ${ID}`);
  });

  test('keep their own large integers when saved to their branch', async () => {
    const entry = await load({ 'content/posts/hello.md': mdWithId('Hello 2', BRANCH_ID) });

    expect(await saveDraft(entry)).toContain(`id: ${BRANCH_ID}`);
  });

  test('keep their large integers once the pull request is published', async () => {
    const entry = await load({ 'content/posts/hello.md': mdWithId('Hello 2', BRANCH_ID) });

    settlePublishedEntry(entry);

    expect(await rewrite('posts', findPublished('content/posts/hello.md'))).toContain(
      `id: ${BRANCH_ID}`,
    );
    expect(await rewrite('posts', findPublished('content/posts/big.md'))).toContain(`id: ${ID}`);
  });

  describe('saved with a draft opened before the pull request was read again', () => {
    test('keeps what it knows about a renamed file', async () => {
      const opened = await load({ 'content/posts/hello.md': md('Hello 2', 'Branch note') });

      await load({ 'content/posts/hello.md': md('Hello 2', 'Branch note') });

      const { saved } = await saveToBranch(opened, 'renamed');

      expect((await saveToBranch(saved, 'renamed')).data).toContain('# Branch note');
    });

    test('doesn’t bring back a comment from what it has overwritten', async () => {
      const opened = await load({ 'content/posts/hello.md': md('Hello 2') });

      await load({ 'content/posts/hello.md': md('Hello 3', 'Pushed note') });

      const { saved } = await saveToBranch(opened);

      expect((await saveToBranch(saved)).data).not.toContain('Pushed note');
    });
  });
});
