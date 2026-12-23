import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { loadChunk } from '$lib/services/app/dependencies';
import { imageToolsChunk } from '$lib/services/assets/image-tools-loader';
import { createMockImageFile } from '$lib/test/config';
import { getShownToastText, waitForToastsToHide } from '$lib/test/toast';

import EditImageDialogLoader from './edit-image-dialog-loader.svelte';

vi.mock('$lib/services/app/dependencies', { spy: true });

const dialog = page.getByRole('dialog', { name: 'Edit \u2068photo.png\u2069' });
/** @type {any} */
let chunk;

/**
 * Hold the chunk back.
 * @returns {PromiseWithResolvers<any>} Promise of the chunk, with its resolvers.
 */
const holdChunk = () => {
  const deferred = /** @type {PromiseWithResolvers<any>} */ (Promise.withResolvers());

  vi.mocked(loadChunk).mockReturnValueOnce(deferred.promise);

  return deferred;
};

/**
 * Render the loader.
 * @param {boolean} [open] Whether to open the dialog.
 * @returns {Promise<any>} Props.
 */
const renderLoader = async (open = true) => {
  const props = $state({
    open,
    blob: await createMockImageFile({ width: 200, height: 100 }),
    name: 'photo.png',
    onSave: vi.fn(),
    onClose: vi.fn(),
  });

  await render(EditImageDialogLoader, props);

  return props;
};

/**
 * Give the component time to react.
 * @returns {Promise<void>} Promise resolved a moment later.
 */
const settle = () =>
  new Promise((done) => {
    setTimeout(done, 100);
  });

describe('EditImageDialogLoader', () => {
  beforeEach(async () => {
    chunk = await import('$lib/chunks/image-tools');
    imageToolsChunk.reset();
  }, 30000);

  afterEach(() => {
    vi.restoreAllMocks();
  });

  test('loads the dialog when first opened, and keeps it', async () => {
    const deferred = holdChunk();
    const props = await renderLoader(false);

    expect(loadChunk).not.toHaveBeenCalled();
    props.open = true;
    await vi.waitFor(() => expect(loadChunk).toHaveBeenCalledExactlyOnceWith('image-tools'));
    expect(page.getByRole('dialog').elements()).toHaveLength(0);

    deferred.resolve(chunk);
    await expect.element(dialog).toBeVisible();

    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect.element(dialog).not.toBeInTheDocument();
    await vi.waitFor(() => expect(props.onClose).toHaveBeenCalledOnce());

    props.open = true;
    await expect.element(dialog).toBeVisible();
    expect(loadChunk).toHaveBeenCalledOnce();
  });

  test('doesn’t open a dialog closed while loading', async () => {
    const deferred = holdChunk();
    const props = await renderLoader();

    await vi.waitFor(() => expect(loadChunk).toHaveBeenCalled());
    props.open = false;
    await vi.waitFor(() => expect(props.onClose).toHaveBeenCalledOnce());

    deferred.resolve(chunk);
    await vi.waitFor(() => expect(imageToolsChunk.loaded.current).toBe(true));
    await settle();
    expect(page.getByRole('dialog').elements()).toHaveLength(0);
    expect(props.onClose).toHaveBeenCalledOnce();
  });

  test('opens a dialog closed and opened again while loading', async () => {
    const deferred = holdChunk();
    const props = await renderLoader();

    await vi.waitFor(() => expect(loadChunk).toHaveBeenCalled());
    props.open = false;
    await vi.waitFor(() => expect(props.onClose).toHaveBeenCalledOnce());
    props.open = true;
    deferred.resolve(chunk);
    await expect.element(dialog).toBeVisible();
    expect(loadChunk).toHaveBeenCalledOnce();
  });

  test('closes the dialog and says so if it can’t be loaded, then tries again', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const error = new Error('Failed to load the image-tools chunk.');
    const deferred = holdChunk();
    const props = await renderLoader();

    await vi.waitFor(() => expect(loadChunk).toHaveBeenCalled());
    deferred.reject(error);
    await expect
      .poll(() => getShownToastText('error'))
      .toBe('error Error Couldn’t load the image tools. Please try again.');
    expect(props.open).toBe(false);
    expect(props.onClose).toHaveBeenCalledOnce();
    expect(consoleError).toHaveBeenCalledWith(error);
    await waitForToastsToHide();

    vi.mocked(loadChunk).mockResolvedValueOnce(chunk);
    props.open = true;
    await expect.element(dialog).toBeVisible();
  }, 15000);

  test('says nothing if loading fails after the dialog has been closed', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const deferred = holdChunk();
    const props = await renderLoader();

    await vi.waitFor(() => expect(loadChunk).toHaveBeenCalled());
    props.open = false;
    await vi.waitFor(() => expect(props.onClose).toHaveBeenCalledOnce());
    deferred.reject(new Error('Failed to fetch'));
    await settle();
    expect(consoleError).not.toHaveBeenCalled();
    expect(props.onClose).toHaveBeenCalledOnce();
  });
});
