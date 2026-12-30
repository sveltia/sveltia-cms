import { describe, expect, test, vi } from 'vitest';

import { getCollectionFile } from '$lib/services/contents/collection/files';
import { user } from '$lib/services/user/account.svelte';
import { getBoardEntries } from '$lib/services/workflow/board-entries';

vi.mock('$lib/services/contents/collection/files', () => ({ getCollectionFile: vi.fn() }));

describe('getBoardEntries()', () => {
  test('leaves out the singletons with the `admin` option the user can’t see', () => {
    const entries = /** @type {any[]} */ ([
      { id: 'site', workflow: { collectionName: '_singletons', fileName: 'site' } },
      { id: 'about', workflow: { collectionName: '_singletons', fileName: 'about' } },
      { id: 'post', workflow: { collectionName: 'posts' } },
    ]);

    vi.mocked(getCollectionFile).mockImplementation(
      (_collection, name) => /** @type {any} */ ({ name, admin: name === 'site' }),
    );
    expect(getBoardEntries(entries)).toEqual(entries);

    user.account = /** @type {any} */ ({ role: 'editor' });
    expect(getBoardEntries(entries).map(({ id }) => id)).toEqual(['about', 'post']);
    user.account = undefined;
  });
});
