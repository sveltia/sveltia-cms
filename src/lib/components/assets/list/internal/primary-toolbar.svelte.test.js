import { tick } from 'svelte';
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import AssetUpdatesToast from '$lib/components/assets/shared/asset-updates-toast.svelte';
import { deleteAssets } from '$lib/services/assets/data/delete';
import { globalAssetFolder, selectedAssetFolder } from '$lib/services/assets/folders';
import { focusedAsset, selectedAssets } from '$lib/services/assets/state';
import { selectedSubfolderPath } from '$lib/services/assets/subfolders';
import { lockedBranch } from '$lib/services/backends/branch-access';
import { cmsConfig } from '$lib/services/config/state';
import { env } from '$lib/services/user/env.svelte';
import { forkedRepository } from '$lib/services/workflow/open-authoring';
import { createMockAsset, createMockImageFile, initTestConfig, setAssets } from '$lib/test/config';
import { createMockAssetFolder } from '$lib/test/factories';
import { getShownToastAlert, getShownToastText, waitForToastsToHide } from '$lib/test/toast';

import PrimaryToolbar from './primary-toolbar.svelte';

vi.mock('$lib/services/assets/data/delete', () => ({
  updateStores: vi.fn(),
  deleteAssets: vi.fn(),
}));

const assets = [createMockAsset({ name: 'a.png' }), createMockAsset({ name: 'b.png' })];
const [firstAsset, secondAsset] = assets;

describe('PrimaryToolbar', () => {
  beforeAll(async () => {
    await initTestConfig({ site_url: 'https://example.com' });
    firstAsset.file = await createMockImageFile({ name: 'a.png' });
    secondAsset.file = await createMockImageFile({ name: 'b.png' });
    setAssets(assets);
  });

  beforeEach(() => {
    env.isSmallScreen = false;
    selectedAssetFolder.current = undefined;
    selectedSubfolderPath.current = '';
    forkedRepository.current = undefined;
    lockedBranch.current = undefined;
    focusedAsset.current = undefined;
    selectedAssets.current = [];
  });

  test('opens the focused asset’s details within the selected folder, e.g. All Assets', async () => {
    window.location.hash = '#/assets/-/all';

    const allAssetsFolder = { internalPath: undefined, publicPath: undefined };

    selectedAssetFolder.current = /** @type {any} */ (allAssetsFolder);

    await render(PrimaryToolbar);
    focusedAsset.current = firstAsset;
    await page.getByRole('button', { name: 'Show Preview' }).click();
    await expect.poll(() => window.location.hash).toBe('#/assets/static/uploads/a.png');
    expect(window.history.state.folder).toEqual(allAssetsFolder);
  });

  test('disables the asset actions until an asset is focused', async () => {
    await render(PrimaryToolbar);

    const toolbar = page.getByRole('toolbar', { name: 'Folder' });

    await expect.element(toolbar.getByRole('button', { name: 'Show Preview' })).toBeDisabled();
    await expect.element(toolbar.getByRole('button', { name: 'Copy' })).toBeDisabled();
    await expect.element(toolbar.getByRole('button', { name: 'Download' })).toBeDisabled();
    await expect.element(toolbar.getByRole('button', { name: /^Delete/ })).toBeDisabled();
    await expect.element(toolbar.getByRole('button', { name: 'Upload New Assets' })).toBeEnabled();

    focusedAsset.current = firstAsset;

    await expect.element(toolbar.getByRole('button', { name: 'Show Preview' })).toBeEnabled();
    await expect.element(toolbar.getByRole('button', { name: 'Copy' })).toBeEnabled();
    await expect.element(toolbar.getByRole('button', { name: 'Download' })).toBeEnabled();
    await expect
      .element(toolbar.getByRole('button', { name: 'Delete Selected Asset' }))
      .toBeEnabled();

    // A download is a click on a temporary link, which can’t be observed, so watch the link
    const clicks = /** @type {string[]} */ ([]);

    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(
      /**
       * Record the download.
       * @this {HTMLAnchorElement}
       */
      function mockClick() {
        clicks.push(this.download);
      },
    );

    try {
      await toolbar.getByRole('button', { name: 'Download' }).click();
      await expect.poll(() => clicks).toEqual([firstAsset.name]);
    } finally {
      click.mockRestore();
    }
  });

  test('acts on the selected assets rather than the focused one', async () => {
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();

    window.location.hash = '#/assets/static/uploads';
    await render(PrimaryToolbar);

    const toolbar = page.getByRole('toolbar', { name: 'Folder' });
    const previewButton = toolbar.getByRole('button', { name: 'Show Preview' });

    // The selection is reset whenever the listed assets change, so select the assets afterwards
    await tick();
    focusedAsset.current = createMockAsset({ name: 'c.png' });
    selectedAssets.current = [firstAsset];
    await previewButton.click();
    await expect.poll(() => window.location.hash).toBe('#/assets/static/uploads/a.png');

    selectedAssets.current = [...assets];
    await expect.element(previewButton).toBeDisabled();

    await toolbar.getByRole('button', { name: 'Copy' }).click();
    await page.getByRole('menuitem', { name: 'File Paths' }).click();
    expect(writeText).toHaveBeenLastCalledWith('/static/uploads/a.png\n/static/uploads/b.png');
    await expect.poll(() => document.querySelector('dialog.popup')).toBeNull();

    await toolbar.getByRole('button', { name: 'Show Edit Options' }).click();
    await expect.element(page.getByRole('menuitem', { name: 'Edit Asset' })).toBeDisabled();
    await expect.element(page.getByRole('menuitem', { name: 'Rename Asset' })).toBeDisabled();
    await expect.element(page.getByRole('menuitem', { name: 'Replace Asset' })).toBeDisabled();
    await expect.element(page.getByRole('menuitem', { name: 'Move Asset' })).toBeEnabled();
    await expect.element(page.getByRole('menuitem', { name: 'View on Live Site' })).toBeDisabled();
    await waitForToastsToHide();
  }, 15000);

  test('offers to create an image in an empty folder on a small screen', async () => {
    env.isSmallScreen = true;
    selectedAssetFolder.current = globalAssetFolder.current;
    selectedSubfolderPath.current = 'empty';

    await render(PrimaryToolbar);
    await expect.element(page.getByRole('button', { name: 'New Image' })).toBeEnabled();
    // The empty list has an Upload button of its own
    expect(page.getByRole('button', { name: 'Upload New Assets' }).elements()).toHaveLength(0);
  });

  test('shows the folder name and deletes the selected assets', async () => {
    selectedAssetFolder.current = /** @type {any} */ (createMockAssetFolder());

    const { container } = await render(PrimaryToolbar);

    expect(container.querySelector('h2')).toHaveTextContent('Global Assets');

    // The selection is reset whenever the listed assets change, so select the assets afterwards
    await tick();
    selectedAssets.current = [...assets];

    await page.getByRole('button', { name: 'Delete Selected Assets' }).click();

    const dialog = page.getByRole('alertdialog');

    await expect
      .element(dialog)
      .toMatchTextContent('Are you sure you want to delete all the assets?');
    expect(
      dialog
        .getByRole('listitem')
        .elements()
        .map((element) => element.textContent),
    ).toEqual(['static/uploads/a.png', 'static/uploads/b.png']);
    await dialog.getByRole('button', { name: 'Delete' }).click();

    await vi.waitFor(() => expect(deleteAssets).toHaveBeenCalledWith(assets));
  });

  test('reports a failure to delete the selected assets', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});

    vi.mocked(deleteAssets).mockRejectedValueOnce(new Error('offline'));

    try {
      // The failure is reported by the asset updates toast, which the app renders once
      await render(AssetUpdatesToast, {});
      await render(PrimaryToolbar);

      // The selection is reset whenever the listed assets change, so select the assets afterwards
      await tick();
      selectedAssets.current = [...assets];

      await page.getByRole('button', { name: 'Delete Selected Assets' }).click();
      await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
      await vi.waitFor(() => expect(deleteAssets).toHaveBeenCalledWith(assets));
      await expect.poll(() => getShownToastText('error')).toBe('error Error Delete failed.');
      expect(error).toHaveBeenCalledWith(new Error('offline'));
      await waitForToastsToHide();
    } finally {
      error.mockRestore();
    }
  }, 15000);

  test('says nothing when the commit is cancelled', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});

    vi.mocked(deleteAssets).mockRejectedValueOnce(new Error('commit_cancelled'));

    try {
      await render(PrimaryToolbar);

      // The selection is reset whenever the listed assets change, so select the assets afterwards
      await tick();
      selectedAssets.current = [...assets];

      await page.getByRole('button', { name: 'Delete Selected Assets' }).click();
      await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
      await vi.waitFor(() => expect(deleteAssets).toHaveBeenCalledWith(assets));
      await expect.element(page.getByRole('alertdialog')).not.toBeInTheDocument();
      expect(getShownToastAlert('error')).toBeNull();
      expect(error).not.toHaveBeenCalled();
    } finally {
      error.mockRestore();
    }
  }, 15000);

  test('disables uploading and deleting while contributing via a fork', async () => {
    forkedRepository.current = /** @type {any} */ ({ owner: 'me', repo: 'site' });
    focusedAsset.current = firstAsset;

    await render(PrimaryToolbar);

    await expect.element(page.getByRole('button', { name: 'Upload New Assets' })).toBeDisabled();
    await expect
      .element(page.getByRole('button', { name: 'Delete Selected Asset' }))
      .toBeDisabled();
    await expect.element(page.getByRole('button', { name: 'Copy' })).toBeEnabled();
  });

  test('explains a read-only folder, and disables uploading and deleting', async () => {
    selectedAssetFolder.current = /** @type {any} */ ({
      collectionName: undefined,
      internalPath: 'static/uploads',
      publicPath: '/uploads',
      entryRelative: false,
      hasTemplateTags: false,
      readonly: true,
    });
    // The asset is in the folder it was listed with
    firstAsset.folder.readonly = true;

    try {
      await render(PrimaryToolbar);
      focusedAsset.current = firstAsset;

      await expect
        .element(page.getByRole('status'))
        .toHaveTextContent(
          'info Information This folder is read-only. You can view its assets but cannot make ' +
            'any changes.',
        );
      await expect.element(page.getByRole('button', { name: 'Upload New Assets' })).toBeDisabled();
      await expect.element(page.getByRole('button', { name: 'Copy' })).toBeEnabled();
      await expect
        .element(page.getByRole('button', { name: 'Delete Selected Asset' }))
        .toBeDisabled();
    } finally {
      delete firstAsset.folder.readonly;
    }
  });

  test('explains a read-only Asset Library, and disables uploading and deleting', async () => {
    const { current: config } = cmsConfig;

    selectedAssetFolder.current = globalAssetFolder.current;
    cmsConfig.current = /** @type {any} */ ({ ...config, asset_library: { readonly: true } });

    try {
      await render(PrimaryToolbar);
      focusedAsset.current = firstAsset;

      await expect
        .element(page.getByRole('status'))
        .toHaveTextContent(
          'info Information The Asset Library is read-only. You can view assets but cannot make ' +
            'any changes. You can still upload files when editing an entry.',
        );
      await expect.element(page.getByRole('button', { name: 'Upload New Assets' })).toBeDisabled();
      await expect.element(page.getByRole('button', { name: 'Copy' })).toBeEnabled();
      await expect
        .element(page.getByRole('button', { name: 'Delete Selected Asset' }))
        .toBeDisabled();
    } finally {
      cmsConfig.current = config;
    }
  });

  test('explains a branch the user can’t push to, and disables uploading and deleting', async () => {
    selectedAssetFolder.current = globalAssetFolder.current;
    lockedBranch.current = 'main';

    await render(PrimaryToolbar);
    focusedAsset.current = firstAsset;

    await expect
      .element(page.getByRole('status'))
      .toHaveTextContent(
        'info Information You don’t have permission to push to the “\u2068main\u2069” branch. ' +
          'You can view this content but cannot make any changes.',
      );
    await expect.element(page.getByRole('button', { name: 'Upload New Assets' })).toBeDisabled();
    await expect.element(page.getByRole('button', { name: 'Copy' })).toBeEnabled();
    await expect
      .element(page.getByRole('button', { name: 'Delete Selected Asset' }))
      .toBeDisabled();
  });

  test('hides the New and Upload buttons on a small screen while contributing via a fork', async () => {
    env.isSmallScreen = true;
    forkedRepository.current = /** @type {any} */ ({ owner: 'me', repo: 'site' });

    await render(PrimaryToolbar);

    expect(page.getByRole('button', { name: 'Upload New Assets' }).elements()).toHaveLength(0);
    expect(page.getByRole('button', { name: 'New Image' }).elements()).toHaveLength(0);
  });

  describe('in a subfolder', () => {
    // Give the breadcrumb room, or it folds its middle into a menu
    beforeAll(async () => {
      await page.viewport(1024, 768);
    });

    afterAll(async () => {
      await page.viewport(414, 896);
    });

    beforeEach(() => {
      selectedAssetFolder.current = globalAssetFolder.current;
      selectedSubfolderPath.current = '2024/summer';
      window.location.hash = '#/assets/static/uploads/2024/summer';
    });

    test('shows the subfolder in a breadcrumb, which leads back to an ancestor', async () => {
      const { container } = await render(PrimaryToolbar);

      expect(
        /** @type {HTMLElement} */ (container.querySelector('h2')).innerText
          .replace(/\s+/g, ' ')
          .trim(),
      ).toBe('Global Assets chevron_right 2024 chevron_right summer');
      await expect.element(page.getByRole('button', { name: 'New Folder' })).toBeEnabled();

      await page.getByRole('button', { name: '2024' }).click();
      await expect.poll(() => window.location.hash).toBe('#/assets/static/uploads/2024');
      expect(window.history.state.folder).toEqual(globalAssetFolder.current);

      await page.getByRole('button', { name: 'Global Assets' }).click();
      await expect.poll(() => window.location.hash).toBe('#/assets/static/uploads');
    });

    test('shows the folder alone at its root', async () => {
      selectedSubfolderPath.current = '';

      const { container } = await render(PrimaryToolbar);

      expect(container.querySelector('h2')).toHaveTextContent('Global Assets');
      expect(container.querySelectorAll('h2 button')).toHaveLength(0);
    });

    test('leads back to the parent folder on a small screen', async () => {
      env.isSmallScreen = true;

      const { container } = await render(PrimaryToolbar);

      expect(container.querySelector('h2')).toHaveTextContent('summer');

      await page.getByRole('button', { name: 'Back to Parent Folder' }).click();
      await expect.poll(() => window.location.hash).toBe('#/assets/static/uploads/2024');
    });
  });
});
