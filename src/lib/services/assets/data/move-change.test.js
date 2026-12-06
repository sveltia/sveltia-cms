import { beforeEach, describe, expect, test, vi } from 'vitest';

import {
  createAssetMoveChange,
  createAssetMoveChanges,
} from '$lib/services/assets/data/move-change';
import { getAssetBlob } from '$lib/services/assets/info';
import { backend } from '$lib/services/backends';
import { FILE_READ_CONCURRENCY } from '$lib/services/utils/scheduling';

vi.mock('$lib/services/assets/info', () => ({ getAssetBlob: vi.fn() }));
vi.mock('$lib/services/backends', () => ({ backend: { current: undefined } }));

/**
 * Create an asset.
 * @param {Record<string, any>} [props] Extra properties.
 * @returns {any} Asset.
 */
const createAsset = (props = {}) => ({
  name: 'photo.jpg',
  path: 'images/photo.jpg',
  sha: 'abc',
  ...props,
});

describe('createAssetMoveChange()', () => {
  beforeEach(() => {
    vi.mocked(getAssetBlob).mockResolvedValue(new Blob(['remote'], { type: 'image/jpeg' }));
    /** @type {any} */ (backend).current = { name: 'github' };
  });

  test('reads the blob of a saved asset and keeps its name by default', async () => {
    const change = await createAssetMoveChange(createAsset(), 'media/photo.jpg');

    expect(change).toMatchObject({
      action: 'move',
      path: 'media/photo.jpg',
      previousPath: 'images/photo.jpg',
      previousSha: 'abc',
    });
    expect(change.data).toBeInstanceOf(File);
    expect(/** @type {File} */ (change.data).name).toBe('photo.jpg');
    expect(/** @type {File} */ (change.data).type).toBe('image/jpeg');
    expect(await /** @type {File} */ (change.data).text()).toBe('remote');
  });

  test('copies the file of an unsaved asset under the given name', async () => {
    const file = new File(['local'], 'photo.jpg', { type: 'image/png' });
    const change = await createAssetMoveChange(createAsset({ file }), 'media/new.png', 'new.png');

    expect(getAssetBlob).not.toHaveBeenCalled();
    expect(change.data).not.toBe(file);
    expect(/** @type {File} */ (change.data).name).toBe('new.png');
    expect(await /** @type {File} */ (change.data).text()).toBe('local');
  });

  test('moves an asset without its data on GitLab, which takes the existing blob', async () => {
    /** @type {any} */ (backend).current = { name: 'gitlab', movesFilesWithoutData: true };

    const change = await createAssetMoveChange(createAsset(), 'media/photo.jpg');

    expect(change).toEqual({
      action: 'move',
      path: 'media/photo.jpg',
      previousPath: 'images/photo.jpg',
      previousSha: 'abc',
    });
    expect(getAssetBlob).not.toHaveBeenCalled();
  });
});

describe('createAssetMoveChanges()', () => {
  beforeEach(() => {
    /** @type {any} */ (backend).current = { name: 'github' };
  });

  test('reads a few assets at a time, keeping the order', async () => {
    let reading = 0;
    let maxReading = 0;

    vi.mocked(getAssetBlob).mockImplementation(async (asset) => {
      reading += 1;
      maxReading = Math.max(maxReading, reading);
      await new Promise((resolve) => {
        setTimeout(resolve, 0);
      });
      reading -= 1;

      return new Blob([asset.path]);
    });

    const moves = Array.from({ length: FILE_READ_CONCURRENCY * 3 }, (_, index) => ({
      asset: createAsset({ path: `images/${index}.jpg` }),
      path: `media/${index}.jpg`,
    }));

    const changes = await createAssetMoveChanges(moves);

    expect(maxReading).toBe(FILE_READ_CONCURRENCY);
    expect(changes.map(({ path }) => path)).toEqual(moves.map(({ path }) => path));
    expect(await /** @type {File} */ (changes[1].data).text()).toBe('images/1.jpg');
    expect(/** @type {File} */ (changes[1].data).name).toBe('photo.jpg');
  });

  test('takes the given file name', async () => {
    /** @type {any} */ (backend).current = { name: 'gitlab', movesFilesWithoutData: true };

    const [change] = await createAssetMoveChanges([
      { asset: createAsset(), path: 'media/new.jpg', name: 'new.jpg' },
    ]);

    expect(change).toMatchObject({ action: 'move', path: 'media/new.jpg' });
  });
});
