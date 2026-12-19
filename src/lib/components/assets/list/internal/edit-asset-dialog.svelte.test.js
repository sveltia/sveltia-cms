import { beforeEach, describe, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import AssetUpdatesToast from '$lib/components/assets/shared/asset-updates-toast.svelte';
import { saveAssets } from '$lib/services/assets/data/create';
import { editingAsset } from '$lib/services/assets/state';
import { showAssetOverlay } from '$lib/services/assets/view';
import { createMockAsset } from '$lib/test/config';
import { getShownToastAlert, getShownToastText, waitForToastsToHide } from '$lib/test/toast';

import EditAssetDialog from './edit-asset-dialog.svelte';

vi.mock('$lib/services/assets/data/create', () => ({
  createFileList: vi.fn(),
  updateStores: vi.fn(),
  saveAssets: vi.fn(),
}));

/**
 * Press the shortcut that saves the edited text, Command+S on macOS and Ctrl+S elsewhere.
 */
const pressSaveShortcut = async () => {
  const key = navigator.platform.startsWith('Mac') ? 'Meta' : 'Control';

  await userEvent.keyboard(`{${key}>}s{/${key}}`);
};

/**
 * Wait for the dialog to finish opening, as it only takes pointer events, and therefore keyboard
 * shortcuts for its buttons, from then on.
 */
const waitForDialogToOpen = async () => {
  await expect
    .poll(() => document.querySelector('dialog')?.classList.contains('active'))
    .toBe(true);
};

const asset = createMockAsset({
  name: 'notes.txt',
  file: new File(['Hello'], 'notes.txt', { type: 'text/plain' }),
});

describe('EditAssetDialog', () => {
  beforeEach(() => {
    showAssetOverlay.current = true;
    editingAsset.current = undefined;
    vi.mocked(saveAssets).mockResolvedValue(undefined);
  });

  test('edits the text of the asset being edited and saves it', async () => {
    await render(EditAssetDialog);

    expect(page.getByRole('dialog').elements()).toHaveLength(0);

    editingAsset.current = asset;

    const dialog = page.getByRole('dialog', { name: 'Edit \u2068notes.txt\u2069' });
    // The code editor is named after the dialog
    const editor = dialog.getByRole('textbox', { name: 'Edit \u2068notes.txt\u2069' });

    await expect.element(editor).toHaveTextContent('Hello');
    await expect.element(dialog.getByRole('button', { name: 'Save' })).toBeDisabled();

    await editor.fill('Hello, world!');
    await expect.element(dialog.getByRole('button', { name: 'Save' })).toBeEnabled();

    // Long lines can be wrapped
    const wrapSwitch = dialog.getByRole('switch', { name: 'Wrap Long Lines' });

    await expect.element(wrapSwitch).not.toBeChecked();
    await wrapSwitch.click();
    await expect.element(wrapSwitch).toBeChecked();
    // A text file has no language to highlight
    expect(dialog.element().querySelector('code')?.dataset.language).toBe('plain');

    // The editor takes up a good part of the viewport even with little text
    const codeBlock = /** @type {HTMLElement} */ (dialog.element().querySelector('code'));

    expect(Math.round(Number.parseFloat(getComputedStyle(codeBlock).minHeight))).toBe(
      Math.round(window.innerHeight * 0.4),
    );

    await dialog.getByRole('button', { name: 'Save' }).click();

    await vi.waitFor(() => expect(saveAssets).toHaveBeenCalledOnce());

    const [{ folder, files, originalAssets }, options] = vi.mocked(saveAssets).mock.calls[0];

    expect(folder).toBe(asset.folder);
    expect(originalAssets).toEqual([asset]);
    expect(files[0].name).toBe('notes.txt');
    expect(files[0].type).toBe('text/plain');
    expect(await files[0].text()).toBe('Hello, world!');
    expect(options).toEqual({ commitType: 'uploadMedia' });
    await expect.poll(() => editingAsset.current).toBeUndefined();
  });

  test('leaves an image to the Edit Image dialog', async () => {
    await render(EditAssetDialog);

    editingAsset.current = createMockAsset({ name: 'photo.png', file: new File([], 'photo.png') });
    await new Promise((resolve) => {
      setTimeout(resolve, 100);
    });
    expect(page.getByRole('dialog').elements()).toHaveLength(0);
  });

  test('highlights the code in the language of the file', async () => {
    await render(EditAssetDialog);

    editingAsset.current = createMockAsset({
      name: 'icon.svg',
      file: new File(['<svg></svg>'], 'icon.svg', { type: 'image/svg+xml' }),
    });

    const dialog = page.getByRole('dialog', { name: 'Edit \u2068icon.svg\u2069' });

    await expect.element(dialog.getByRole('textbox')).toHaveTextContent('<svg></svg>');
    expect(dialog.element().querySelector('code')?.dataset.language).toBe('xml');
  });

  test('saves a change made right before saving', async () => {
    await render(EditAssetDialog);

    editingAsset.current = asset;

    const dialog = page.getByRole('dialog');
    const editor = dialog.getByRole('textbox');

    await expect.element(editor).toHaveTextContent('Hello');
    await waitForDialogToOpen();
    // Save before the editor has passed the change on
    await editor.fill('Hello, world!');
    await pressSaveShortcut();
    await vi.waitFor(() => expect(saveAssets).toHaveBeenCalledOnce());
    expect(await vi.mocked(saveAssets).mock.calls[0][0].files[0].text()).toBe('Hello, world!');
    await expect.poll(() => editingAsset.current).toBeUndefined();
  });

  test('saves nothing when a change is undone right before saving', async () => {
    await render(EditAssetDialog);

    editingAsset.current = asset;

    const dialog = page.getByRole('dialog');
    const editor = dialog.getByRole('textbox');

    await expect.element(editor).toHaveTextContent('Hello');
    await waitForDialogToOpen();
    await editor.fill('Hello, world!');

    const saveButton = dialog.getByRole('button', { name: 'Save' });

    await expect.element(saveButton).toBeEnabled();

    // Save before the editor has passed the change on, which disables the button. This is done from
    // within the page: a key press sent after `fill()` may come too late on a slow machine
    const observer = new MutationObserver(() => {
      if (editor.element().textContent === 'Hello') {
        observer.disconnect();
        setTimeout(() => {
          /** @type {HTMLElement} */ (saveButton.element()).click();
        });
      }
    });

    observer.observe(editor.element(), { childList: true, characterData: true, subtree: true });
    await editor.fill('Hello');
    await expect.poll(() => editingAsset.current).toBeUndefined();
    expect(saveAssets).not.toHaveBeenCalled();
  });

  test('keeps the wrap choice for the next file', async () => {
    await render(EditAssetDialog);

    editingAsset.current = asset;

    const dialog = page.getByRole('dialog');
    const wrapSwitch = dialog.getByRole('switch', { name: 'Wrap Long Lines' });

    await expect.element(wrapSwitch).not.toBeChecked();
    await wrapSwitch.click();
    await expect.element(wrapSwitch).toBeChecked();
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect.poll(() => editingAsset.current).toBeUndefined();
    await expect.poll(() => page.getByRole('dialog').elements().length).toBe(0);

    editingAsset.current = createMockAsset({
      name: 'other.txt',
      file: new File(['Other'], 'other.txt', { type: 'text/plain' }),
    });

    await expect.element(dialog.getByRole('textbox')).toHaveTextContent('Other');
    await expect.element(wrapSwitch).toBeChecked();
  });

  test('closes along with the asset details overlay', async () => {
    await render(EditAssetDialog);

    editingAsset.current = asset;
    await expect.element(page.getByRole('dialog')).toBeInTheDocument();

    showAssetOverlay.current = false;
    await expect.poll(() => page.getByRole('dialog').elements().length).toBe(0);
    await expect.poll(() => editingAsset.current).toBeUndefined();
  });

  test('reports a failure to save, and reopens with the edited text', async () => {
    // The toasts reporting the commit are rendered by the shared component
    await render(AssetUpdatesToast, {});

    const error = vi.spyOn(console, 'error').mockImplementation(() => {});

    vi.mocked(saveAssets).mockRejectedValueOnce(new Error('offline'));

    try {
      await render(EditAssetDialog);

      editingAsset.current = asset;

      const dialog = page.getByRole('dialog', { name: 'Edit \u2068notes.txt\u2069' });
      const editor = dialog.getByRole('textbox');

      await expect.element(editor).toHaveTextContent('Hello');
      await editor.fill('Hello, world!');
      await dialog.getByRole('button', { name: 'Save' }).click();

      await vi.waitFor(() => expect(saveAssets).toHaveBeenCalledOnce());
      await expect.poll(() => getShownToastText('error')).toBe('error Error Save failed.');
      expect(error).toHaveBeenCalledWith(new Error('offline'));

      // The dialog is back with the edited text, so saving can be retried
      await expect.element(editor).toHaveTextContent('Hello, world!');
      expect(editingAsset.current).toBe(asset);
      await dialog.getByRole('button', { name: 'Save' }).click();
      await vi.waitFor(() => expect(saveAssets).toHaveBeenCalledTimes(2));
      expect(await vi.mocked(saveAssets).mock.calls[1][0].files[0].text()).toBe('Hello, world!');
      await expect.poll(() => editingAsset.current).toBeUndefined();
      await waitForToastsToHide();
    } finally {
      error.mockRestore();
    }
  }, 15000);

  test('reopens with the edited text when the commit is cancelled, without reporting a failure', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});

    vi.mocked(saveAssets).mockRejectedValueOnce(new Error('commit_cancelled'));

    try {
      await render(EditAssetDialog);

      editingAsset.current = asset;

      const dialog = page.getByRole('dialog');
      const editor = dialog.getByRole('textbox');

      await expect.element(editor).toHaveTextContent('Hello');
      await editor.fill('Hello, world!');
      await dialog.getByRole('button', { name: 'Save' }).click();

      await vi.waitFor(() => expect(saveAssets).toHaveBeenCalledOnce());
      // The dialog is back with the edited text, so saving can be retried
      await expect.element(editor).toHaveTextContent('Hello, world!');
      expect(editingAsset.current).toBe(asset);
      expect(getShownToastAlert('error')).toBeNull();
      expect(error).not.toHaveBeenCalled();
    } finally {
      error.mockRestore();
    }
  }, 15000);

  test('lets go of the asset when saving fails after the asset details overlay has closed', async () => {
    // The toasts reporting the commit are rendered by the shared component
    await render(AssetUpdatesToast, {});

    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    /**
     * Fail the pending save.
     * @type {(reason: Error) => void}
     */
    let reject = () => {};

    vi.mocked(saveAssets).mockImplementationOnce(
      () =>
        new Promise((_resolve, _reject) => {
          reject = _reject;
        }),
    );

    try {
      await render(EditAssetDialog);

      editingAsset.current = asset;

      const dialog = page.getByRole('dialog');
      const editor = dialog.getByRole('textbox');

      await expect.element(editor).toHaveTextContent('Hello');
      await editor.fill('Hello, world!');
      await dialog.getByRole('button', { name: 'Save' }).click();
      await vi.waitFor(() => expect(saveAssets).toHaveBeenCalledOnce());

      showAssetOverlay.current = false;
      reject(new Error('offline'));

      await expect.poll(() => getShownToastText('error')).toBe('error Error Save failed.');
      await expect.poll(() => editingAsset.current).toBeUndefined();
      expect(page.getByRole('dialog').elements()).toHaveLength(0);
      await waitForToastsToHide();
    } finally {
      error.mockRestore();
    }
  }, 15000);

  test('opens another file picked while the first one is being saved', async () => {
    const { promise, resolve } = /** @type {PromiseWithResolvers<void>} */ (
      Promise.withResolvers()
    );

    const dialog = page.getByRole('dialog');

    await render(EditAssetDialog);
    vi.mocked(saveAssets).mockReturnValueOnce(promise);
    editingAsset.current = asset;
    await expect.element(dialog.getByRole('textbox')).toHaveTextContent('Hello');
    await dialog.getByRole('textbox').fill('Hello, world!');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await vi.waitFor(() => expect(saveAssets).toHaveBeenCalledOnce());
    await expect.poll(() => dialog.elements().length).toBe(0);

    editingAsset.current = createMockAsset({
      name: 'other.txt',
      file: new File(['Other'], 'other.txt', { type: 'text/plain' }),
    });
    resolve();
    await expect.element(dialog.getByRole('textbox')).toHaveTextContent('Other');
  });

  test('leaves an image picked while the text is being saved alone', async () => {
    const { promise, reject } = /** @type {PromiseWithResolvers<void>} */ (Promise.withResolvers());
    const image = createMockAsset({ name: 'photo.png', file: new File([], 'photo.png') });

    await render(EditAssetDialog);
    vi.mocked(saveAssets).mockReturnValueOnce(promise);
    editingAsset.current = asset;

    const dialog = page.getByRole('dialog');

    await expect.element(dialog.getByRole('textbox')).toHaveTextContent('Hello');
    await dialog.getByRole('textbox').fill('Hello, world!');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await vi.waitFor(() => expect(saveAssets).toHaveBeenCalledOnce());
    await expect.poll(() => dialog.elements().length).toBe(0);

    editingAsset.current = image;
    reject(new Error('commit_cancelled'));
    await new Promise((resolve) => {
      setTimeout(resolve, 100);
    });
    expect(dialog.elements()).toHaveLength(0);
    expect(editingAsset.current).toBe(image);
  });

  test('reopens with the edited text when saving fails in the dialog opened from the list', async () => {
    // The toasts reporting the commit are rendered by the shared component
    await render(AssetUpdatesToast, {});

    const error = vi.spyOn(console, 'error').mockImplementation(() => {});

    // The edit options menu on the asset list toolbar, without the asset details overlay
    showAssetOverlay.current = false;
    vi.mocked(saveAssets).mockRejectedValueOnce(new Error('offline'));

    try {
      await render(EditAssetDialog);

      editingAsset.current = asset;

      const dialog = page.getByRole('dialog');
      const editor = dialog.getByRole('textbox');

      await expect.element(editor).toHaveTextContent('Hello');
      await editor.fill('Hello, world!');
      await dialog.getByRole('button', { name: 'Save' }).click();
      await vi.waitFor(() => expect(saveAssets).toHaveBeenCalledOnce());
      await expect.poll(() => getShownToastAlert('error')).not.toBeNull();

      // The dialog is back with the edited text, so saving can be retried
      await expect.element(editor).toHaveTextContent('Hello, world!');
      expect(editingAsset.current).toBe(asset);
      await waitForToastsToHide();
    } finally {
      error.mockRestore();
    }
  }, 15000);
});
