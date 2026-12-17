// @vitest-environment happy-dom

import { beforeEach, describe, expect, test, vi } from 'vitest';

import { createNewFileStore } from './new-file-store.svelte';

/**
 * @import { Mock } from 'vitest';
 * @import { NewFileStore } from './new-file-store.svelte';
 */

const FOLDER = 'default-global';
const CAMERA = { name: 'camera', icon: 'photo_camera' };
const file = new File(['image'], 'photo.jpg');

describe('createNewFileStore()', () => {
  /** @type {any} */
  let locations;
  /** @type {Record<'onLeave' | 'addFile' | 'queueFile' | 'onReturn' | 'onSettle', Mock>} */
  let handlers;
  /** @type {NewFileStore} */
  let store;

  beforeEach(() => {
    locations = {
      current: 'new-image-camera',
      newFileLocationName: FOLDER,
      /**
       * Get the selected way to create an image.
       * @returns {object | undefined} Method.
       */
      get creationMethod() {
        return this.current === 'new-image-camera' ? CAMERA : undefined;
      },
      /**
       * Get the key of the selected repository folder.
       * @returns {string | undefined} Key.
       */
      get folderKey() {
        return this.current === FOLDER ? 'global' : undefined;
      },
    };
    handlers = {
      onLeave: vi.fn(),
      addFile: vi.fn().mockResolvedValue(true),
      queueFile: vi.fn(),
      onReturn: vi.fn(),
      onSettle: vi.fn(),
    };
    store = createNewFileStore({ locations, ...handlers });
  });

  test('adds an image to the repository folder, keeping its panel in the meantime', async () => {
    expect(store.panelMethod).toBe(CAMERA);

    const storing = store.store(file);

    expect(locations.current).toBe(FOLDER);
    expect(store.panelMethod).toBe(CAMERA);
    expect(handlers.onLeave).toHaveBeenCalledOnce();
    expect(handlers.onSettle).not.toHaveBeenCalled();
    await storing;
    expect(handlers.addFile).toHaveBeenCalledWith(file);
    expect(store.panelMethod).toBeUndefined();
    expect(handlers.onReturn).not.toHaveBeenCalled();
    expect(handlers.onSettle).toHaveBeenCalledOnce();
  });

  test('goes back if the file isn’t added', async () => {
    handlers.addFile.mockResolvedValueOnce(false);
    await store.store(file);
    expect(locations.current).toBe('new-image-camera');
    expect(handlers.onReturn).toHaveBeenCalledOnce();

    handlers.addFile.mockRejectedValueOnce(new Error('unreadable'));
    await expect(store.store(file)).rejects.toThrow('unreadable');
    expect(locations.current).toBe('new-image-camera');
    expect(handlers.onReturn).toHaveBeenCalledTimes(2);

    // A file retrieved from a URL
    locations.current = 'enter-url';
    handlers.addFile.mockResolvedValueOnce(false);
    await store.store(file);
    expect(locations.current).toBe('enter-url');
    expect(store.panelMethod).toBeUndefined();
  });

  test('stays where the user has moved to while the file is added', async () => {
    /**
     * Close the dialog, or select another location, before the file is added.
     * @returns {Promise<boolean>} Always `false`.
     */
    const leave = async () => {
      locations.current = 'default-entry';
      store.release();

      return false;
    };

    handlers.addFile.mockImplementationOnce(leave);
    await store.store(file);
    expect(locations.current).toBe('default-entry');

    // A file retrieved from a URL
    locations.current = 'enter-url';
    handlers.addFile.mockImplementationOnce(leave);
    await store.store(file);
    expect(locations.current).toBe('default-entry');
    expect(handlers.onReturn).not.toHaveBeenCalled();
    expect(handlers.onSettle).not.toHaveBeenCalled();
  });

  describe('with a cloud storage service', () => {
    beforeEach(() => {
      locations.newFileLocationName = 'aws_s3';
    });

    test('keeps the panel until the image is uploaded', async () => {
      await store.store(file);
      expect(locations.current).toBe('aws_s3');
      expect(handlers.queueFile).toHaveBeenCalledWith(file);
      expect(handlers.addFile).not.toHaveBeenCalled();
      expect(store.panelMethod).toBe(CAMERA);

      await store.upload(async () => true);
      expect(locations.current).toBe('aws_s3');
      expect(store.panelMethod).toBeUndefined();
    });

    test('goes back to the image if the upload fails', async () => {
      await store.store(file);
      await store.upload(async () => false);
      expect(locations.current).toBe('new-image-camera');
      expect(handlers.onSettle).toHaveBeenCalledTimes(2);
    });

    test('stays where the user has moved to in the meantime', async () => {
      await store.store(file);
      await store.upload(async () => {
        locations.current = 'enter-url';
        store.release();

        return false;
      });
      expect(locations.current).toBe('enter-url');
    });

    test('leaves other files alone', async () => {
      locations.current = 'aws_s3';
      await store.upload(async () => false);
      expect(locations.current).toBe('aws_s3');
      expect(handlers.onSettle).not.toHaveBeenCalled();
    });
  });
});
