import { beforeEach, describe, expect, test, vi } from 'vitest';

import { buildNestedMoveChanges } from '$lib/services/contents/collection/nested/move';
import { buildReferenceChanges } from '$lib/services/contents/draft/save/reference-changes';
import { buildCascadeChanges } from '$lib/services/contents/entry/relations/cascade/update';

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
  });

  test('writes an entry both moved and referring to the renamed one with the move alone', async () => {
    const args = /** @type {any} */ ({ collection: {}, excludeIds: new Set() });
    const result = await buildReferenceChanges(args);

    expect(buildCascadeChanges).toHaveBeenCalledWith(args);
    expect(buildNestedMoveChanges).toHaveBeenCalledWith({
      ...args,
      updatedEntries: [referrer, both],
    });
    expect(result.changes).toEqual([{ path: 'referrer.md' }, { path: 'moved-both.md' }]);
    expect(result.cascadeEntries).toEqual([referrer]);
    expect(result.movedEntries).toEqual([{ ...moved, id: 'both' }]);
  });
});
