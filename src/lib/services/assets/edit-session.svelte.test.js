// @vitest-environment happy-dom

import { flushSync } from 'svelte';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { runAssetCommit } from '$lib/services/assets/data/commit';
import { saveAssets } from '$lib/services/assets/data/create';
import { getAssetMetadataUpdates } from '$lib/services/assets/data/metadata';
import { getAssetBlob } from '$lib/services/assets/info';
import { editingAsset } from '$lib/services/assets/state';
import { showAssetOverlay } from '$lib/services/assets/view';

import { createAssetEditSession } from './edit-session.svelte';

/**
 * @import { Asset } from '$lib/types/private';
 * @import { AssetEditSession } from './edit-session.svelte';
 */

vi.mock('$lib/services/assets/data/commit', () => ({ runAssetCommit: vi.fn() }));
vi.mock('$lib/services/assets/data/create', () => ({ saveAssets: vi.fn() }));
vi.mock('$lib/services/assets/data/metadata', () => ({
  getAssetMetadataUpdates: vi.fn(() => [{ action: 'update', path: 'a.json' }]),
}));

vi.mock('$lib/services/assets/info', () => ({ getAssetBlob: vi.fn() }));

vi.mock('$lib/services/assets/state', async () => {
  const { createRawState } = await import('$lib/services/utils/state.svelte');

  return { editingAsset: createRawState() };
});

vi.mock('$lib/services/assets/view', async () => {
  const { createRawState } = await import('$lib/services/utils/state.svelte');

  return { showAssetOverlay: createRawState(false) };
});

/**
 * Create an asset.
 * @param {string} name File name.
 * @returns {Asset} Asset.
 */
const createAsset = (name) => /** @type {any} */ ({ name, folder: { internalPath: 'images' } });
const a = createAsset('a.txt');
const b = createAsset('b.txt');
const image = createAsset('c.png');
const file = new File(['new'], 'a.txt');
/** @type {AssetEditSession<{ text: string }>} */
let session;
/** @type {() => void} */
let cleanup;

/**
 * Wait for the promises and effects under way.
 */
const settle = async () => {
  flushSync();
  await new Promise((resolve) => {
    setTimeout(resolve);
  });
  flushSync();
};

/**
 * Pick a file to edit.
 * @param {Asset} asset Asset.
 */
const pick = async (asset) => {
  editingAsset.current = asset;
  await settle();
};

/**
 * Close the dialog, as its button does.
 */
const close = () => {
  session.open = false;
  session.onClose();
};

/**
 * Hold the commit until it’s settled.
 * @returns {(ok: boolean) => Promise<void>} Function to settle it.
 */
const holdSave = () => {
  const { promise, resolve } = /** @type {PromiseWithResolvers<void>} */ (Promise.withResolvers());
  let failed = false;

  vi.mocked(saveAssets).mockImplementationOnce(async () => {
    await promise;

    if (failed) {
      throw new Error('failed');
    }
  });

  return async (ok) => {
    failed = !ok;
    resolve();
    await settle();
  };
};

beforeEach(() => {
  editingAsset.current = undefined;
  showAssetOverlay.current = false;
  vi.mocked(saveAssets).mockResolvedValue(undefined);
  vi.mocked(getAssetBlob).mockImplementation(async ({ name }) => new Blob([name]));
  vi.mocked(runAssetCommit).mockImplementation(async (action) => {
    try {
      return { ok: true, cancelled: false, result: await action(), error: undefined };
    } catch (error) {
      return { ok: false, cancelled: false, result: undefined, error };
    }
  });

  cleanup = $effect.root(() => {
    session = createAssetEditSession({
      /**
       * Check if the asset is a text file.
       * @param {Asset} asset Asset.
       * @returns {boolean} Result.
       */
      canEdit: ({ name }) => name.endsWith('.txt'),
      /**
       * Read the text.
       * @param {Blob} blob File.
       * @returns {Promise<{ text: string }>} Text.
       */
      read: async (blob) => ({ text: await blob.text() }),
    });
  });
  flushSync();
});

afterEach(() => {
  cleanup();
});

describe('createAssetEditSession()', () => {
  test('opens a file it can edit', async () => {
    await pick(image);
    expect(session.asset).toBeUndefined();
    expect(session.open).toBe(false);
    expect(getAssetBlob).not.toHaveBeenCalled();

    await pick(a);
    expect(session.asset).toBe(a);
    expect(session.open).toBe(true);
    expect(session.content).toEqual({ text: 'a.txt' });

    close();
    expect(editingAsset.current).toBeUndefined();
    expect(session.content).toBeUndefined();
  });

  test('saves the file in place of the original', async () => {
    await pick(a);

    const getEdit = vi.fn(async () => ({ file }));
    const saving = session.save(getEdit);

    close();
    // Kept for a retry
    expect(session.content).toBeDefined();
    await saving;

    expect(getEdit).toHaveBeenCalledWith(a);
    expect(saveAssets).toHaveBeenCalledWith(
      { folder: a.folder, files: [file], originalAssets: [a] },
      { commitType: 'uploadMedia' },
    );
    expect(editingAsset.current).toBeUndefined();
    expect(session.content).toBeUndefined();
    expect(session.open).toBe(false);
  });

  test('saves the metadata along with the file', async () => {
    const metadata = { focus: { x: 10, y: 20 } };

    await pick(a);
    await session.save(async () => ({ file, metadata }));
    expect(getAssetMetadataUpdates).toHaveBeenCalledWith(a, metadata);
    expect(vi.mocked(saveAssets).mock.calls[0][0].metadataChanges).toEqual([
      { action: 'update', path: 'a.json' },
    ]);
  });

  test('passes on what has been done to the image', async () => {
    const imageEdit = /** @type {any} */ ({ size: {}, region: {} });

    await pick(a);
    await session.save(async () => ({ file, imageEdit }));
    expect(vi.mocked(saveAssets).mock.calls[0][0].imageEdit).toBe(imageEdit);
  });

  test('saves nothing without a change', async () => {
    await pick(a);
    session.save(async () => undefined);
    close();
    await settle();
    expect(saveAssets).not.toHaveBeenCalled();
    expect(editingAsset.current).toBeUndefined();
  });

  test('reopens with the same content when saving fails', async () => {
    await pick(a);

    const { content } = session;
    const settleSave = holdSave();

    session.save(async () => ({ file }));
    close();
    await settleSave(false);
    expect(session.open).toBe(true);
    expect(session.content).toBe(content);

    // The user gives up
    close();
    expect(editingAsset.current).toBeUndefined();
  });

  test('closes along with the asset details overlay', async () => {
    showAssetOverlay.current = true;
    await pick(a);

    const settleSave = holdSave();

    session.save(async () => ({ file }));
    showAssetOverlay.current = false;
    flushSync();
    expect(session.open).toBe(false);
    session.onClose();

    // There is nowhere to reopen the dialog
    await settleSave(false);
    expect(session.open).toBe(false);
    expect(editingAsset.current).toBeUndefined();
  });

  test('reopens over the asset details overlay when saving fails', async () => {
    showAssetOverlay.current = true;
    await pick(a);

    const settleSave = holdSave();

    session.save(async () => ({ file }));
    close();
    await settleSave(false);
    expect(session.open).toBe(true);
  });

  test('lets go of a file that can’t be downloaded', async () => {
    vi.mocked(getAssetBlob).mockRejectedValueOnce(new Error('offline'));
    await pick(a);
    expect(vi.mocked(runAssetCommit).mock.calls[0][1]).toEqual({
      failure: 'downloading_asset_failed',
    });
    expect(session.open).toBe(false);
    expect(editingAsset.current).toBeUndefined();
  });

  test('ignores a file downloaded after another one has been picked', async () => {
    const { promise, resolve } = /** @type {PromiseWithResolvers<Blob>} */ (
      Promise.withResolvers()
    );

    vi.mocked(getAssetBlob).mockReturnValueOnce(promise);
    await pick(a);
    await pick(b);
    expect(session.content).toEqual({ text: 'b.txt' });
    resolve(new Blob(['late']));
    await settle();
    expect(session.content).toEqual({ text: 'b.txt' });
  });

  test.each([true, false])(
    'leaves another file opened while the first one is being saved alone (saved: %s)',
    async (ok) => {
      await pick(a);

      const settleSave = holdSave();

      session.save(async () => ({ file }));
      close();
      await pick(b);
      expect(session.open).toBe(true);
      await settleSave(ok);
      expect(session.asset).toBe(b);
      expect(session.content).toEqual({ text: 'b.txt' });
      expect(session.open).toBe(true);
    },
  );

  test('can close another file while the first one is being saved', async () => {
    await pick(a);

    const settleSave = holdSave();

    session.save(async () => ({ file }));
    close();
    await pick(b);
    close();
    expect(editingAsset.current).toBeUndefined();
    await settleSave(true);
    expect(session.open).toBe(false);
  });

  test('saves the file in its own place when another one is picked as the dialog closes', async () => {
    await pick(a);
    session.open = false;
    await pick(image);
    session.save(async () => ({ file }));
    session.onClose();
    // Still needed to make the file
    expect(session.content).toEqual({ text: 'a.txt' });
    await settle();
    expect(vi.mocked(saveAssets).mock.calls[0][0].originalAssets).toEqual([a]);
    expect(editingAsset.current).toBe(image);
    expect(session.content).toBeUndefined();
  });

  test('leaves another file picked as the dialog is cancelled alone', async () => {
    await pick(a);
    session.open = false;
    await pick(image);
    session.onClose();
    expect(editingAsset.current).toBe(image);
    expect(session.content).toBeUndefined();
  });
});
