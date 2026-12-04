import { beforeEach, describe, expect, test, vi } from 'vitest';

import { createChunkModule } from '$lib/services/app/chunks';
import { loadChunk } from '$lib/services/app/dependencies';

vi.mock('$lib/services/app/dependencies', () => ({
  loadChunk: vi.fn(),
}));

describe('createChunkModule()', () => {
  const chunk = { run: vi.fn() };

  beforeEach(() => {
    vi.mocked(loadChunk).mockResolvedValue(chunk);
  });

  test('loads the named chunk once', async () => {
    const chunkModule = createChunkModule('map');

    expect(() => chunkModule.get()).toThrow('The map chunk is not loaded yet.');
    await expect(chunkModule.load()).resolves.toBe(chunk);
    await expect(chunkModule.load()).resolves.toBe(chunk);
    expect(chunkModule.get()).toBe(chunk);
    expect(loadChunk).toHaveBeenCalledExactlyOnceWith('map');
  });

  test('takes a message of its own for a chunk that isn’t loaded yet', () => {
    const chunkModule = createChunkModule('react-dom', {
      notLoadedMessage: 'Call `load()` first.',
    });

    expect(() => chunkModule.get()).toThrow('Call `load()` first.');
  });
});
