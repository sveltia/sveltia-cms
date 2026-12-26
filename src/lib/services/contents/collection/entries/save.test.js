import { beforeEach, describe, expect, test, vi } from 'vitest';

import { createUpdateToast } from '$lib/services/app/update-toast';
import { isPublishingCommit } from '$lib/services/backends/git/shared/integration';
import { saveChanges } from '$lib/services/backends/save';
import { contentUpdatesToast } from '$lib/services/contents/collection/data';
import { saveEntryUpdates } from '$lib/services/contents/collection/entries/save';

vi.mock('$lib/services/backends/git/shared/integration', () => ({
  isPublishingCommit: vi.fn(() => false),
}));

vi.mock('$lib/services/backends/save', () => ({
  saveChanges: vi.fn().mockResolvedValue({}),
}));

vi.mock('$lib/services/contents/collection/data', () => ({
  contentUpdatesToast: { current: undefined },
}));

describe('saveEntryUpdates()', () => {
  const collection = /** @type {any} */ ({ name: 'posts' });

  beforeEach(() => {
    contentUpdatesToast.current = /** @type {any} */ (undefined);
  });

  test('commits the changes and reports the number of entries saved', async () => {
    const changes = /** @type {any[]} */ ([{ action: 'update', path: 'a.md' }]);
    const savingEntries = /** @type {any[]} */ ([{ id: 'a' }, { id: 'b' }]);

    expect(await saveEntryUpdates({ collection, changes, savingEntries })).toBe(2);
    expect(saveChanges).toHaveBeenCalledWith({
      changes,
      savingEntries,
      options: { commitType: 'update', collection, entry: savingEntries[0] },
    });
    expect(contentUpdatesToast.current).toEqual(
      createUpdateToast({
        count: 2,
        saved: true,
        deleted: false,
        published: false,
      }),
    );
  });

  test('reports the entries as published when the commit is', async () => {
    vi.mocked(isPublishingCommit).mockReturnValueOnce(true);

    const changes = /** @type {any[]} */ ([{ action: 'update', path: 'a.md' }]);

    await saveEntryUpdates({ collection, changes, savingEntries: /** @type {any[]} */ ([{}]) });

    expect(isPublishingCommit).toHaveBeenCalledWith({
      commitType: 'update',
      collection,
      entry: {},
    });
    expect(contentUpdatesToast.current).toMatchObject({ saved: true, published: true });
  });

  test('commits with the given options', async () => {
    const changes = /** @type {any[]} */ ([{ action: 'update', path: 'a.md' }]);
    const savingEntries = /** @type {any[]} */ ([{ id: 'a' }]);
    const options = /** @type {const} */ ({ commitType: 'resave' });

    await saveEntryUpdates({ changes, savingEntries, options });

    expect(saveChanges).toHaveBeenCalledWith({ changes, savingEntries, options });
    expect(isPublishingCommit).toHaveBeenCalledWith(options);
  });

  test('does nothing without changes', async () => {
    expect(await saveEntryUpdates({ collection, changes: [], savingEntries: [] })).toBe(0);
    expect(saveChanges).not.toHaveBeenCalled();
    expect(contentUpdatesToast.current).toBeUndefined();
  });
});
