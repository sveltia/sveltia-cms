import { describe, expect, test, vi } from 'vitest';

import { loadChunk } from '$lib/services/app/dependencies';

import { assetsChunk } from './assets-loader';

vi.mock('$lib/services/app/dependencies', () => ({ loadChunk: vi.fn() }));

describe('assetsChunk', () => {
  test('loads the `assets` chunk', async () => {
    vi.mocked(loadChunk).mockResolvedValue({});

    expect(await assetsChunk.load()).toEqual({});
    expect(loadChunk).toHaveBeenCalledExactlyOnceWith('assets');
  });
});
