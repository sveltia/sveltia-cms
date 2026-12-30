import { beforeEach, describe, expect, test, vi } from 'vitest';

import { buildNestedMoveChanges } from '$lib/services/contents/collection/nested/move';
import { buildReferenceChanges } from '$lib/services/contents/draft/save/reference-changes';
import { buildTargetChanges } from '$lib/services/contents/entry/cascade';
import { getRelocations } from '$lib/services/contents/entry/links/relocations';
import { collectLinkTargets, createLinkUpdater } from '$lib/services/contents/entry/links/update';
import { buildCascadeChanges } from '$lib/services/contents/entry/relations/cascade/update';

vi.mock('$lib/services/contents/entry/cascade', () => ({ buildTargetChanges: vi.fn() }));
vi.mock('$lib/services/contents/entry/links/relocations', () => ({
  getRelocations: vi.fn(() => ['relocation']),
}));
vi.mock('$lib/services/contents/entry/links/update', () => ({
  createLinkUpdater: vi.fn(() => ({
    /**
     * Mark an entry as having its links updated.
     * @param {any} entry Entry.
     * @returns {any} Entry.
     */
    update: (entry) => ({ ...entry, linked: true }),
  })),
  collectLinkTargets: vi.fn(() => []),
}));
vi.mock('$lib/services/contents/collection/nested/move', () => ({
  buildNestedMoveChanges: vi.fn(),
}));
vi.mock('$lib/services/contents/entry/relations/cascade/update', () => ({
  buildCascadeChanges: vi.fn(),
}));

/**
 * Create an entry with a single file.
 * @param {string} id Entry ID, also used for the file path.
 * @returns {any} Entry.
 */
const createEntry = (id) => ({ id, locales: { _default: { path: `${id}.md` } } });

describe('buildReferenceChanges()', () => {
  const referrer = createEntry('referrer');
  const both = createEntry('both');
  const moved = createEntry('moved-both');

  beforeEach(() => {
    vi.mocked(buildCascadeChanges).mockResolvedValue({
      changes: /** @type {any} */ ([{ path: 'referrer.md' }, { path: 'both.md' }]),
      savingEntries: [referrer, both],
    });
    vi.mocked(buildNestedMoveChanges).mockResolvedValue({
      changes: /** @type {any} */ ([{ path: 'moved-both.md' }]),
      savingEntries: [{ ...moved, id: 'both' }],
    });
    vi.mocked(buildTargetChanges).mockResolvedValue({ changes: [], savingEntries: [] });
  });

  test('writes an entry both moved and referring to the renamed one with the move alone', async () => {
    const args = /** @type {any} */ ({ collection: {}, excludeIds: new Set() });
    const result = await buildReferenceChanges(args);

    expect(buildCascadeChanges).toHaveBeenCalledWith({
      ...args,
      updateEntry: expect.any(Function),
    });
    expect(buildNestedMoveChanges).toHaveBeenCalledWith({
      ...args,
      updateEntry: expect.any(Function),
      updatedEntries: [referrer, both],
    });
    expect(result.changes).toEqual([{ path: 'referrer.md' }, { path: 'moved-both.md' }]);
    expect(result.cascadeEntries).toEqual([referrer]);
    expect(result.movedEntries).toEqual([{ ...moved, id: 'both' }]);
  });

  test('updates the links in the entries written for another reason too', async () => {
    const updateEntry = vi.fn(async (/** @type {any} */ entry) => ({ ...entry, other: true }));

    await buildReferenceChanges(/** @type {any} */ ({ collection: {}, updateEntry }));

    const [[{ updateEntry: updateBoth }]] = vi.mocked(buildCascadeChanges).mock.calls;
    const updated = await /** @type {any} */ (updateBoth)(referrer, 'posts');

    expect(updateEntry).toHaveBeenCalledWith(referrer, 'posts');
    expect(updated).toEqual({ ...referrer, other: true, linked: true });
  });

  test('writes the entries with their links updated, leaving out those written already', async () => {
    const linking = createEntry('linking');
    const collection = { name: 'posts' };
    const originalEntry = createEntry('original');
    const collectionFile = { name: 'file' };
    const cacheDB = {};
    const updateEntry = vi.fn(async (/** @type {any} */ entry) => ({ ...entry, other: true }));

    const args = /** @type {any} */ ({
      collection,
      originalEntry,
      excludeIds: new Set(['edited']),
      updateEntry,
      cacheDB,
    });

    vi.mocked(collectLinkTargets).mockReturnValueOnce(
      /** @type {any} */ ([{ entry: linking, collection, collectionFile }]),
    );
    vi.mocked(buildTargetChanges).mockResolvedValue({
      changes: /** @type {any} */ ([{ path: 'linking.md' }]),
      savingEntries: [linking],
    });

    const result = await buildReferenceChanges({ ...args, excludeLinkIds: ['pending'] });

    expect(getRelocations).toHaveBeenCalledWith(args);
    expect(createLinkUpdater).toHaveBeenCalledWith(['relocation']);
    expect(collectLinkTargets).toHaveBeenCalledWith({
      links: expect.anything(),
      collection,
      originalEntry,
      excludeIds: ['referrer', 'both', 'both', 'edited', 'pending'],
    });
    expect(updateEntry).toHaveBeenCalledWith(linking, collection, collectionFile);
    expect(buildTargetChanges).toHaveBeenCalledWith({
      targets: [{ entry: { ...linking, other: true }, collection, collectionFile }],
      cacheDB,
    });
    expect(result.changes).toEqual([
      { path: 'referrer.md' },
      { path: 'moved-both.md' },
      { path: 'linking.md' },
    ]);
    expect(result.cascadeEntries).toEqual([referrer, linking]);
  });

  test('looks for no URL change when told not to update the links', async () => {
    await buildReferenceChanges(/** @type {any} */ ({ collection: {}, updateLinks: false }));

    expect(getRelocations).not.toHaveBeenCalled();
    expect(createLinkUpdater).toHaveBeenCalledWith([]);
    // A new entry has no page a link could lead to
    expect(collectLinkTargets).not.toHaveBeenCalled();
  });
});
