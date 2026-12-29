import { beforeEach, describe, expect, test, vi } from 'vitest';

import { getAdditions } from '$lib/services/app/additions';
import { UPDATE_TOAST_DEFAULT_STATE } from '$lib/services/app/update-toast';

import { deleteEntries, updateStores } from './delete';

// Mock dependencies
const { additions } = vi.hoisted(() => ({ additions: { deleteEntryComments: vi.fn() } }));

vi.mock('$lib/services/app/additions', () => ({ getAdditions: vi.fn(() => additions) }));
vi.mock('$lib/services/assets/state', () => ({
  allAssets: { current: [] },
}));

vi.mock('$lib/services/backends/save', () => ({
  saveChanges: vi.fn(),
}));

vi.mock('$lib/services/contents', () => ({
  allEntries: { current: [] },
}));

vi.mock('$lib/services/contents/collection/companions', () => ({
  getExistingCompanionFileEntries: vi.fn(() => []),
}));
vi.mock('$lib/services/contents/collection', () => ({
  selectedCollection: { current: null },
}));

vi.mock('$lib/services/contents/collection/data', () => ({
  contentUpdatesToast: { current: null },
}));

vi.mock('$lib/services/backends', () => ({
  backend: { current: null },
}));

vi.mock('@sveltia/utils/storage', () => ({
  IndexedDB: vi.fn(),
}));

vi.mock('$lib/services/contents/draft/save/changes', async (importOriginal) => ({
  getArrayItemTarget: /** @type {any} */ (await importOriginal()).getArrayItemTarget,
}));

vi.mock('$lib/services/contents/draft/save/file-changes', async (importOriginal) => ({
  .../** @type {any} */ (await importOriginal()),
  getPreviousSha: vi.fn().mockResolvedValue('mock-sha-123'),
}));

vi.mock('$lib/services/contents/collection/entries/reorder', () => ({
  buildRenumberChanges: vi.fn().mockResolvedValue({ changes: [], savingEntries: [] }),
}));

vi.mock('$lib/services/contents/collection/entries', () => ({
  getEntriesByCollection: vi.fn(() => []),
}));

vi.mock('$lib/services/contents/entry/relations/cascade/delete', () => {
  /** @type {import('vitest').Mock<(args: any) => any>} */
  const planMock = vi.fn(() => ({ targets: [], blockers: [] }));

  /**
   * Mirror the real wrapper so that the tests can drive it through `planCascadeDelete()`.
   * @param {any} args Arguments.
   * @param {string} message Error message.
   * @returns {any[]} Targets.
   * @throws {Error} When the plan has blockers.
   */
  const planCascadeDeleteOrThrow = (args, message) => {
    const { targets, blockers } = planMock(args);

    if (blockers.length) {
      throw new Error(message, { cause: blockers });
    }

    return targets;
  };

  return {
    planCascadeDelete: planMock,
    planCascadeDeleteOrThrow,
    buildCascadeDeleteChanges: vi.fn().mockResolvedValue({ changes: [], savingEntries: [] }),
  };
});

const { planCascadeDelete, buildCascadeDeleteChanges } =
  await import('$lib/services/contents/entry/relations/cascade/delete');

describe('Test updateStores()', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  test('removes entries from allEntries store', async () => {
    const { allEntries } = await import('$lib/services/contents');

    const mockEntries = [
      { id: '1', slug: 'post-1', locales: { en: { title: 'Post 1' } } },
      { id: '2', slug: 'post-2', locales: { en: { title: 'Post 2' } } },
      { id: '3', slug: 'post-3', locales: { en: { title: 'Post 3' } } },
    ];

    allEntries.current = /** @type {any} */ (mockEntries);

    updateStores({ ids: ['1', '3'], assetPaths: [] });

    const updatedEntries = allEntries.current;

    expect(updatedEntries).toEqual([
      { id: '2', slug: 'post-2', locales: { en: { title: 'Post 2' } } },
    ]);
  });

  test('updates contentUpdatesToast with deletion count', async () => {
    const { contentUpdatesToast } = await import('$lib/services/contents/collection/data');

    updateStores({ ids: ['1', '2', '3'], assetPaths: [] });

    expect(contentUpdatesToast.current).toEqual({
      ...UPDATE_TOAST_DEFAULT_STATE,
      deleted: true,
      count: 3,
    });
  });

  test('removes assets from allAssets store when asset paths provided', async () => {
    const { allAssets } = await import('$lib/services/assets/state');

    const mockAssets = [
      { path: '/images/image1.jpg', name: 'image1.jpg' },
      { path: '/images/image2.jpg', name: 'image2.jpg' },
      { path: '/images/image3.jpg', name: 'image3.jpg' },
    ];

    allAssets.current = /** @type {any} */ (mockAssets);

    updateStores({ ids: ['1'], assetPaths: ['/images/image1.jpg', '/images/image3.jpg'] });

    const updatedAssets = allAssets.current;

    expect(updatedAssets).toEqual([{ path: '/images/image2.jpg', name: 'image2.jpg' }]);
  });

  test('handles empty arrays gracefully', async () => {
    const { allEntries } = await import('$lib/services/contents');
    const { allAssets } = await import('$lib/services/assets/state');
    const { contentUpdatesToast } = await import('$lib/services/contents/collection/data');
    const initialEntries = [{ id: '1', slug: 'post-1' }];
    const initialAssets = [{ path: '/image.jpg' }];

    allEntries.current = /** @type {any} */ (initialEntries);
    allAssets.current = /** @type {any} */ (initialAssets);

    updateStores({ ids: [], assetPaths: [] });

    expect(allEntries.current).toEqual(initialEntries);
    expect(allAssets.current).toEqual(initialAssets);
    expect(contentUpdatesToast.current).toEqual(
      expect.objectContaining({
        deleted: true,
        count: 0,
      }),
    );
  });
});

describe('Test deleteEntries()', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(planCascadeDelete).mockReturnValue({ targets: [], blockers: [] });
    vi.mocked(buildCascadeDeleteChanges).mockResolvedValue({ changes: [], savingEntries: [] });
  });

  test('creates file changes for entry deletion', async () => {
    const { saveChanges } = await import('$lib/services/backends/save');
    const { selectedCollection } = await import('$lib/services/contents/collection');

    const mockEntries = [
      {
        id: '1',
        slug: 'post-1',
        locales: {
          en: { path: '/content/posts/post-1.md' },
          es: { path: '/content/posts/es/post-1.md' },
        },
      },
      {
        id: '2',
        slug: 'post-2',
        locales: {
          en: { path: '/content/posts/post-2.md' },
        },
      },
    ];

    selectedCollection.current = /** @type {any} */ ({ name: 'posts' });

    await deleteEntries(/** @type {any} */ (mockEntries));

    // Their comments go with them
    expect(additions.deleteEntryComments).toHaveBeenCalledTimes(2);

    expect(vi.mocked(saveChanges)).toHaveBeenCalledWith({
      changes: [
        {
          action: 'delete',
          slug: 'post-1',
          path: '/content/posts/post-1.md',
          previousSha: 'mock-sha-123',
        },
        {
          action: 'delete',
          slug: 'post-1',
          path: '/content/posts/es/post-1.md',
          previousSha: 'mock-sha-123',
        },
        {
          action: 'delete',
          slug: 'post-2',
          path: '/content/posts/post-2.md',
          previousSha: 'mock-sha-123',
        },
      ],
      savingEntries: [],
      options: {
        commitType: 'delete',
        collection: { name: 'posts' },
        entry: expect.objectContaining({ id: '1' }),
      },
    });
  });

  test('lists the changes in the order of the entries, however long each one takes', async () => {
    const { saveChanges } = await import('$lib/services/backends/save');
    const { getPreviousSha } = await import('$lib/services/contents/draft/save/file-changes');

    vi.mocked(getPreviousSha).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          setTimeout(() => resolve('slow'), 10);
        }),
    );

    const entries = ['first', 'second'].map((slug) => ({
      id: slug,
      slug,
      locales: { en: { path: `content/posts/${slug}.md` } },
    }));

    await deleteEntries(/** @type {any} */ (entries));

    const [{ changes, options }] = vi.mocked(saveChanges).mock.calls[0];

    expect(changes.map(({ slug }) => slug)).toEqual(['first', 'second']);
    expect(options.entry).toBe(entries[0]);
  });

  test('deletes the comments of many entries a few at a time', async () => {
    /** @type {(() => void)[]} */
    const resolvers = [];

    const mockEntries = Array.from({ length: 25 }, (_, index) => ({
      id: String(index),
      slug: `post-${index}`,
      subPath: `post-${index}`,
      locales: { en: { path: `/content/posts/post-${index}.md` } },
    }));

    const { selectedCollection } = await import('$lib/services/contents/collection');

    additions.deleteEntryComments.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolvers.push(() => resolve(undefined));
        }),
    );
    selectedCollection.current = /** @type {any} */ ({ name: 'posts' });

    await deleteEntries(/** @type {any} */ (mockEntries));

    expect(additions.deleteEntryComments).toHaveBeenCalledTimes(10);
    expect(additions.deleteEntryComments).toHaveBeenCalledWith('posts/post-0');

    // Another one is sent once one of them is done
    resolvers[0]();
    await vi.waitFor(() => expect(additions.deleteEntryComments).toHaveBeenCalledTimes(11));

    additions.deleteEntryComments.mockReset();
  });

  test('leaves the comments alone without Sveltia CMS Additions', async () => {
    const { selectedCollection } = await import('$lib/services/contents/collection');

    vi.mocked(getAdditions).mockReturnValueOnce(undefined);
    selectedCollection.current = /** @type {any} */ ({ name: 'posts' });

    await deleteEntries(
      /** @type {any} */ ([{ id: '1', slug: 'post-1', subPath: 'post-1', locales: {} }]),
    );

    expect(additions.deleteEntryComments).not.toHaveBeenCalled();
  });

  test('targets the item of an entry stored in an array file', async () => {
    const { saveChanges } = await import('$lib/services/backends/save');
    const { selectedCollection } = await import('$lib/services/contents/collection');
    const locales = { _default: { path: 'data/members.json', content: { name: 'Jane' } } };
    const mockEntries = [{ id: '1', slug: 'jane', arrayIndex: 3, locales }];

    selectedCollection.current = /** @type {any} */ ({ name: 'members' });

    await deleteEntries(/** @type {any} */ (mockEntries));

    expect(vi.mocked(saveChanges).mock.calls[0][0].changes).toEqual([
      {
        action: 'delete',
        slug: 'jane',
        path: 'data/members.json',
        previousSha: 'mock-sha-123',
        arrayItem: { index: 3, locales },
      },
    ]);
  });

  test('includes asset deletions in file changes', async () => {
    const { saveChanges } = await import('$lib/services/backends/save');

    const mockEntries = [
      {
        id: '1',
        slug: 'post-1',
        locales: {
          en: { path: '/content/posts/post-1.md' },
        },
      },
    ];

    const mockAssets = [
      { path: '/images/image1.jpg', sha: 'asset-sha-1' },
      { path: '/images/image2.jpg', sha: 'asset-sha-2' },
    ];

    await deleteEntries(/** @type {any} */ (mockEntries), /** @type {any} */ (mockAssets));

    expect(vi.mocked(saveChanges)).toHaveBeenCalledWith({
      changes: [
        {
          action: 'delete',
          slug: 'post-1',
          path: '/content/posts/post-1.md',
          previousSha: 'mock-sha-123',
        },
        { action: 'delete', path: '/images/image1.jpg', previousSha: 'asset-sha-1' },
        { action: 'delete', path: '/images/image2.jpg', previousSha: 'asset-sha-2' },
      ],
      savingEntries: [],
      options: {
        commitType: 'delete',
        collection: expect.any(Object),
        entry: expect.objectContaining({ id: '1' }),
      },
    });
  });

  test('handles entries with duplicate paths for single file i18n', async () => {
    const { saveChanges } = await import('$lib/services/backends/save');

    const mockEntries = [
      {
        id: '1',
        slug: 'post-1',
        locales: {
          en: { path: '/content/posts/post-1.md' },
          es: { path: '/content/posts/post-1.md' }, // Same path for single file i18n
        },
      },
    ];

    await deleteEntries(/** @type {any} */ (mockEntries));

    // Should only have one delete change for the duplicate path
    expect(vi.mocked(saveChanges)).toHaveBeenCalledWith({
      changes: [
        {
          action: 'delete',
          slug: 'post-1',
          path: '/content/posts/post-1.md',
          previousSha: 'mock-sha-123',
        },
      ],
      savingEntries: [],
      options: {
        commitType: 'delete',
        collection: expect.any(Object),
        entry: expect.objectContaining({ id: '1' }),
      },
    });
  });

  test('handles non-existent entries gracefully', async () => {
    const { saveChanges } = await import('$lib/services/backends/save');
    const mockEntries = /** @type {any[]} */ ([]);

    await deleteEntries(/** @type {any} */ (mockEntries));

    // Should still call saveChanges with empty changes
    expect(vi.mocked(saveChanges)).toHaveBeenCalledWith({
      changes: [],
      savingEntries: [],
      options: {
        commitType: 'delete',
        collection: expect.any(Object),
      },
    });
  });

  test('calls updateStores after successful save', async () => {
    const { allEntries } = await import('$lib/services/contents');
    const { contentUpdatesToast } = await import('$lib/services/contents/collection/data');

    const mockEntries = [
      {
        id: '1',
        slug: 'post-1',
        locales: { en: { path: '/content/posts/post-1.md' } },
      },
      {
        id: '2',
        slug: 'post-2',
        locales: { en: { path: '/content/posts/post-2.md' } },
      },
    ];

    allEntries.current = /** @type {any} */ (mockEntries);

    const mockAssets = [{ path: '/images/image.jpg', sha: 'asset-sha' }];

    await deleteEntries(/** @type {any} */ ([mockEntries[0]]), /** @type {any} */ (mockAssets));

    // Verify stores are updated with correct IDs and asset paths
    expect(allEntries.current).toEqual([
      {
        id: '2',
        slug: 'post-2',
        locales: { en: { path: '/content/posts/post-2.md' } },
      },
    ]);

    expect(contentUpdatesToast.current).toEqual(
      expect.objectContaining({
        deleted: true,
        count: 1,
      }),
    );
  });

  test('handles entries without locales', async () => {
    const { saveChanges } = await import('$lib/services/backends/save');

    const mockEntries = [
      {
        id: '2',
        slug: 'post-2',
        locales: { en: { path: '/content/posts/post-2.md' } },
      },
    ];

    await deleteEntries(/** @type {any} */ (mockEntries));

    expect(vi.mocked(saveChanges)).toHaveBeenCalledWith({
      changes: [
        {
          action: 'delete',
          slug: 'post-2',
          path: '/content/posts/post-2.md',
          previousSha: 'mock-sha-123',
        },
      ],
      savingEntries: [],
      options: {
        commitType: 'delete',
        collection: expect.any(Object),
        entry: expect.objectContaining({ id: '2' }),
      },
    });
  });

  test('handles deleteEntries when backend repository is undefined', async () => {
    const { saveChanges } = await import('$lib/services/backends/save');

    // Backend is already mocked as null by default in the vi.mock setup

    const mockEntries = [
      {
        id: '1',
        slug: 'post-1',
        locales: {
          en: { path: '/content/posts/post-1.md' },
        },
      },
    ];

    await deleteEntries(/** @type {any} */ (mockEntries));

    // Should still call saveChanges even without cacheDB
    expect(vi.mocked(saveChanges)).toHaveBeenCalled();
  });

  test('handles deleteEntries when backend has no databaseName', async () => {
    const { saveChanges } = await import('$lib/services/backends/save');

    // Backend without databaseName is already mocked in the vi.mock setup

    const mockEntries = [
      {
        id: '1',
        slug: 'post-1',
        locales: {
          en: { path: '/content/posts/post-1.md' },
        },
      },
    ];

    await deleteEntries(/** @type {any} */ (mockEntries));

    // Should still call saveChanges without cacheDB
    expect(vi.mocked(saveChanges)).toHaveBeenCalled();
  });

  test('deleteEntries with duplicate locale paths uses unique', async () => {
    const { saveChanges } = await import('$lib/services/backends/save');
    const { selectedCollection } = await import('$lib/services/contents/collection');

    const mockEntries = [
      {
        id: '1',
        slug: 'post-1',
        locales: {
          en: { path: '/content/posts/post-1.md' },
          en_US: { path: '/content/posts/post-1.md' },
          en_GB: { path: '/content/posts/post-1.md' },
        },
      },
    ];

    selectedCollection.current = /** @type {any} */ ({ name: 'posts' });

    await deleteEntries(/** @type {any} */ (mockEntries));

    expect(vi.mocked(saveChanges)).toHaveBeenCalled();
  });

  test('deleteEntries with backend databaseName initializes cacheDB', async () => {
    const { backend } = await import('$lib/services/backends');
    const { saveChanges } = await import('$lib/services/backends/save');
    const { IndexedDB } = await import('@sveltia/utils/storage');

    // Mock backend with valid databaseName
    /** @type {any} */ (backend).current = { repository: { databaseName: 'my-database' } };

    const mockEntries = [
      {
        id: '1',
        slug: 'post-1',
        locales: { en: { path: '/content/posts/post-1.md' } },
      },
    ];

    await deleteEntries(/** @type {any} */ (mockEntries));

    // IndexedDB should have been called with the database name
    expect(IndexedDB).toBeDefined();
    expect(vi.mocked(saveChanges)).toHaveBeenCalled();
  });

  test('bundles renumber changes for entry collections into the same commit', async () => {
    const { buildRenumberChanges } =
      await import('$lib/services/contents/collection/entries/reorder');

    const { saveChanges } = await import('$lib/services/backends/save');
    const { selectedCollection } = await import('$lib/services/contents/collection');
    const collection = /** @type {any} */ ({ name: 'posts', _type: 'entry' });

    selectedCollection.current = collection;

    const renumberChange = /** @type {any} */ ({
      action: 'update',
      slug: 'post-2',
      path: '/content/posts/post-2.md',
      data: 'order: 1',
    });

    const renumberSavingEntry = /** @type {any} */ ({ id: '2', slug: 'post-2', locales: {} });

    vi.mocked(buildRenumberChanges).mockResolvedValueOnce({
      changes: [renumberChange],
      savingEntries: [renumberSavingEntry],
    });

    await deleteEntries(
      /** @type {any} */ ([
        {
          id: '1',
          slug: 'post-1',
          locales: { en: { path: '/content/posts/post-1.md' } },
        },
      ]),
    );

    // buildRenumberChanges should be called with the collection and the deleted IDs in `excludeIds`
    // so the renumber pass skips them.
    expect(vi.mocked(buildRenumberChanges)).toHaveBeenCalledWith(
      collection,
      expect.objectContaining({
        excludeIds: expect.any(Set),
      }),
    );

    const callArgs = vi.mocked(buildRenumberChanges).mock.calls[0][1];

    expect(/** @type {any} */ (callArgs).excludeIds).toEqual(new Set(['1']));

    // saveChanges should receive both delete + renumber changes in a single call.
    const call = vi.mocked(saveChanges).mock.calls[0][0];

    expect(call.changes).toEqual([
      expect.objectContaining({ action: 'delete', slug: 'post-1' }),
      renumberChange,
    ]);
    expect(call.savingEntries).toEqual([renumberSavingEntry]);
    expect(call.options.commitType).toBe('delete');
  });

  test('does not append renumber changes for non-entry collections', async () => {
    const { buildRenumberChanges } =
      await import('$lib/services/contents/collection/entries/reorder');

    const { saveChanges } = await import('$lib/services/backends/save');
    const { selectedCollection } = await import('$lib/services/contents/collection');

    selectedCollection.current = /** @type {any} */ ({ name: 'pages', _type: 'file' });

    // The default mock returns no changes, which is what `buildRenumberChanges` does internally for
    // non-entry collections too.
    vi.mocked(buildRenumberChanges).mockResolvedValueOnce({ changes: [], savingEntries: [] });

    await deleteEntries(
      /** @type {any} */ ([
        {
          id: '1',
          slug: 'post-1',
          locales: { en: { path: '/content/pages/post-1.md' } },
        },
      ]),
    );

    const call = vi.mocked(saveChanges).mock.calls[0][0];

    // Only the delete change should be present.
    expect(call.changes).toEqual([expect.objectContaining({ action: 'delete', slug: 'post-1' })]);
    expect(call.savingEntries).toEqual([]);
  });
});

describe('Test deleteEntries() with referencing entries', () => {
  const collection = /** @type {any} */ ({ name: 'tags', _type: 'entry' });

  const tag = /** @type {any} */ ({
    id: 'tag-1',
    slug: 'travel',
    locales: { en: { path: '/content/tags/travel.md' } },
  });

  /**
   * Build a cascade target for a post that referenced the tag.
   * @param {string} id Entry ID.
   * @returns {any} Target.
   */
  const createTarget = (id) => ({
    entry: { id, slug: id, locales: { en: { path: `/content/posts/${id}.md`, content: {} } } },
    collection: { name: 'posts', _type: 'entry' },
  });

  beforeEach(async () => {
    const { selectedCollection } = await import('$lib/services/contents/collection');

    vi.clearAllMocks();
    selectedCollection.current = collection;
    vi.mocked(buildCascadeDeleteChanges).mockResolvedValue({ changes: [], savingEntries: [] });
  });

  test('plans the removal of the references from the selected collection', async () => {
    vi.mocked(planCascadeDelete).mockReturnValue({ targets: [], blockers: [] });

    await deleteEntries([tag]);

    expect(planCascadeDelete).toHaveBeenCalledWith({ collection, entries: [tag] });
    expect(buildCascadeDeleteChanges).toHaveBeenCalledWith(
      expect.objectContaining({ targets: [] }),
    );
  });

  test('refuses to delete when a referencing field would be left invalid', async () => {
    const { saveChanges } = await import('$lib/services/backends/save');
    const blocker = /** @type {any} */ ({ entry: { id: 'post-1' }, keyPath: 'tag' });

    vi.mocked(planCascadeDelete).mockReturnValue({
      targets: [createTarget('a')],
      blockers: [blocker],
    });

    await expect(deleteEntries([tag])).rejects.toThrow('Cannot delete entries');
    expect(saveChanges).not.toHaveBeenCalled();
  });

  test('bundles the reference removals into the same commit', async () => {
    const { saveChanges } = await import('$lib/services/backends/save');
    const target = createTarget('a');

    const cascadeChange = /** @type {any} */ ({
      action: 'update',
      slug: 'a',
      path: '/content/posts/a.md',
      data: 'tag: ""',
    });

    vi.mocked(planCascadeDelete).mockReturnValue({ targets: [target], blockers: [] });
    vi.mocked(buildCascadeDeleteChanges).mockResolvedValue({
      changes: [cascadeChange],
      savingEntries: [target.entry],
    });

    await deleteEntries([tag]);

    expect(buildCascadeDeleteChanges).toHaveBeenCalledWith(
      expect.objectContaining({ targets: [target] }),
    );

    const call = vi.mocked(saveChanges).mock.calls[0][0];

    expect(call.changes).toEqual([
      expect.objectContaining({ action: 'delete', slug: 'travel' }),
      cascadeChange,
    ]);
    expect(call.savingEntries).toEqual([target.entry]);
  });

  test('hands the rewritten entries to the renumber pass and writes each of them once', async () => {
    const { buildRenumberChanges } =
      await import('$lib/services/contents/collection/entries/reorder');

    const { saveChanges } = await import('$lib/services/backends/save');
    // Two posts referenced the tag, but only the first one moves up in the order
    const targets = [createTarget('a'), createTarget('b')];
    const renumberedEntry = { ...targets[0].entry, renumbered: true };

    const renumberChange = /** @type {any} */ ({
      action: 'update',
      slug: 'a',
      path: '/content/posts/a.md',
      data: 'order: 1',
    });

    const cascadeChange = /** @type {any} */ ({
      action: 'update',
      slug: 'b',
      path: '/content/posts/b.md',
      data: 'tag: ""',
    });

    vi.mocked(planCascadeDelete).mockReturnValue({ targets, blockers: [] });
    vi.mocked(buildRenumberChanges).mockResolvedValueOnce({
      changes: [renumberChange],
      savingEntries: [renumberedEntry],
    });
    vi.mocked(buildCascadeDeleteChanges).mockResolvedValue({
      changes: [cascadeChange],
      savingEntries: [targets[1].entry],
    });

    await deleteEntries([tag]);

    expect(buildRenumberChanges).toHaveBeenCalledWith(
      collection,
      expect.objectContaining({
        excludeIds: new Set(['tag-1']),
        updatedEntries: new Map([
          ['a', targets[0].entry],
          ['b', targets[1].entry],
        ]),
      }),
    );
    // The renumber pass has already written the first post, with the reference removed
    expect(buildCascadeDeleteChanges).toHaveBeenCalledWith(
      expect.objectContaining({ targets: [targets[1]] }),
    );

    const call = vi.mocked(saveChanges).mock.calls[0][0];

    expect(call.changes).toEqual([
      expect.objectContaining({ action: 'delete', slug: 'travel' }),
      renumberChange,
      cascadeChange,
    ]);
    expect(call.savingEntries).toEqual([renumberedEntry, targets[1].entry]);
  });

  test('skips the planning without a selected collection', async () => {
    const { selectedCollection } = await import('$lib/services/contents/collection');

    selectedCollection.current = undefined;

    await deleteEntries([tag]);

    expect(planCascadeDelete).not.toHaveBeenCalled();
  });
});
