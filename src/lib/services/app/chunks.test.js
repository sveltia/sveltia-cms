import { beforeEach, describe, expect, test, vi } from 'vitest';

import { createChunkModule, loadChunkWithin } from '$lib/services/app/chunks';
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

describe('loadChunkWithin()', () => {
  const options = { timeout: 1000, timeoutMessage: 'Too slow.' };

  test('returns the chunk', async () => {
    vi.mocked(loadChunk).mockResolvedValue('chunk');

    await expect(loadChunkWithin(createChunkModule('map'), options)).resolves.toBe('chunk');
  });

  test('gives up after the time', async () => {
    vi.useFakeTimers();
    vi.mocked(loadChunk).mockReturnValue(new Promise(() => {}));

    const result = expect(loadChunkWithin(createChunkModule('map'), options)).rejects.toThrow(
      'Too slow.',
    );

    await vi.advanceTimersByTimeAsync(1000);
    await result;
    vi.useRealTimers();
  });

  test('gives up after 5 seconds by default', async () => {
    vi.useFakeTimers();
    vi.mocked(loadChunk).mockReturnValue(new Promise(() => {}));

    const reject = vi.fn();

    loadChunkWithin(createChunkModule('map'), { timeoutMessage: 'Too slow.' }).catch(reject);
    await vi.advanceTimersByTimeAsync(4999);
    expect(reject).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(reject).toHaveBeenCalledExactlyOnceWith(new Error('Too slow.'));
    vi.useRealTimers();
  });
});
