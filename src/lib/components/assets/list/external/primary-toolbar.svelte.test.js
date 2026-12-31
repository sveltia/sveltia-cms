import { beforeEach, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import {
  externalAssets,
  externalAssetSearchTerms,
  focusedExternalAsset,
  selectedCloudService,
  selectedExternalAssets,
  selectedExternalDirPath,
} from '$lib/services/assets/external';
import { assetMoveRequest } from '$lib/services/assets/state';
import { cmsConfig } from '$lib/services/config/state';
import { user } from '$lib/services/user/account.svelte';
import { env } from '$lib/services/user/env.svelte';
import { createMockCloudService, createMockExternalAsset } from '$lib/test/config';
import { waitForToastsToHide } from '$lib/test/toast';

import PrimaryToolbar from './primary-toolbar.svelte';

const assets = [
  createMockExternalAsset({ fileName: 'a.png' }),
  createMockExternalAsset({ fileName: 'b.png' }),
];

const [firstAsset] = assets;

describe('PrimaryToolbar', () => {
  beforeEach(() => {
    cmsConfig.current = undefined;
    env.isSmallScreen = false;
    externalAssets.current = [...assets];
    externalAssetSearchTerms.current = '';
    selectedExternalDirPath.current = '';
    focusedExternalAsset.current = undefined;
    selectedExternalAssets.current = [];
  });

  test('shows a breadcrumb leading back from the folder being browsed', async () => {
    // Give the breadcrumb room, or it folds its middle into a menu
    await page.viewport(1024, 768);

    selectedCloudService.current = createMockCloudService({
      browse: vi.fn(),
      upload: vi.fn(),
      createFolder: vi.fn(),
    });
    selectedExternalDirPath.current = '2024/summer';

    const { container } = await render(PrimaryToolbar);
    const toolbar = page.getByRole('toolbar', { name: 'Folder' });
    const breadcrumb = toolbar.getByRole('navigation', { name: 'Folder' });

    expect(container.querySelector('h2')).toMatchTextContent(/Test Cloud.*2024.*summer/);
    await expect.element(toolbar.getByRole('button', { name: 'New Folder' })).toBeEnabled();

    await breadcrumb.getByRole('button', { name: '2024' }).click();
    expect(selectedExternalDirPath.current).toBe('2024');
    expect(container.querySelector('h2')).toMatchTextContent(/Test Cloud.*2024/);

    await breadcrumb.getByRole('button', { name: 'Test Cloud' }).click();
    expect(selectedExternalDirPath.current).toBe('');
    expect(container.querySelector('h2')).toHaveTextContent('Test Cloud');
    expect(toolbar.getByRole('navigation').elements()).toHaveLength(0);

    // A search looks through the whole service, so the trail is left out meanwhile
    selectedExternalDirPath.current = '2024';
    await expect.element(toolbar.getByRole('navigation')).toBeInTheDocument();
    externalAssetSearchTerms.current = 'photo';
    await expect.poll(() => toolbar.getByRole('navigation').elements()).toEqual([]);
    expect(container.querySelector('h2')).toHaveTextContent('Test Cloud');
    expect(toolbar.getByRole('button', { name: 'New Folder' }).elements()).toHaveLength(0);

    await page.viewport(414, 896);
  });

  test('goes back to the parent folder with the back button on a small screen', async () => {
    env.isSmallScreen = true;
    selectedCloudService.current = createMockCloudService({ browse: vi.fn() });
    selectedExternalDirPath.current = '2024/summer';

    const { container } = await render(PrimaryToolbar);

    expect(container.querySelector('h2')).toHaveTextContent('summer');

    await page.getByRole('button', { name: 'Back to Parent Folder' }).click();
    expect(selectedExternalDirPath.current).toBe('2024');

    await page.getByRole('button', { name: 'Back to Parent Folder' }).click();
    expect(selectedExternalDirPath.current).toBe('');
    await expect
      .element(page.getByRole('button', { name: 'Back to Asset Folder List' }))
      .toBeInTheDocument();
  });

  test('shows the service name and all the actions it supports', async () => {
    const deleteAssets = vi.fn().mockResolvedValue(undefined);

    selectedCloudService.current = createMockCloudService({
      upload: vi.fn(),
      delete: deleteAssets,
      rename: vi.fn(),
    });

    const { container } = await render(PrimaryToolbar);
    const toolbar = page.getByRole('toolbar', { name: 'Folder' });

    expect(container.querySelector('h2')).toHaveTextContent('Test Cloud');
    await expect.element(toolbar.getByRole('button', { name: 'Show Preview' })).toBeDisabled();
    await expect.element(toolbar.getByRole('button', { name: 'Copy' })).toBeDisabled();
    await expect.element(toolbar.getByRole('button', { name: 'Download' })).toBeDisabled();
    await expect.element(toolbar.getByRole('button', { name: /^Delete/ })).toBeDisabled();
    await expect.element(toolbar.getByRole('button', { name: 'Show Edit Options' })).toBeEnabled();
    await expect.element(toolbar.getByRole('button', { name: 'Upload New Assets' })).toBeEnabled();

    // The focused asset alone is acted on until some are selected
    focusedExternalAsset.current = firstAsset;
    await expect
      .element(toolbar.getByRole('button', { name: 'Delete Selected Asset' }))
      .toBeEnabled();
    selectedExternalAssets.current = [...assets];

    await expect.element(toolbar.getByRole('button', { name: 'Show Preview' })).toBeDisabled();
    await expect.element(toolbar.getByRole('button', { name: 'Copy' })).toBeEnabled();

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

    const textURL = URL.createObjectURL(new Blob(['x'], { type: 'text/plain' }));

    assets.forEach((asset) => {
      asset.downloadURL = textURL;
    });

    try {
      await toolbar.getByRole('button', { name: 'Download' }).click();
      await expect.poll(() => clicks).toEqual(assets.map(({ fileName }) => fileName));
    } finally {
      click.mockRestore();
    }

    await toolbar.getByRole('button', { name: 'Delete Selected Assets' }).click();

    const dialog = page.getByRole('alertdialog');

    await expect
      .element(dialog)
      .toMatchTextContent('Are you sure you want to delete all the assets?');
    await dialog.getByRole('button', { name: 'Delete' }).click();

    await vi.waitFor(() => expect(deleteAssets).toHaveBeenCalledWith(assets, expect.anything()));
    // The list is updated without reloading
    await expect.poll(() => externalAssets.current).toEqual([]);
  });

  test('acts on the selected files rather than the focused one', async () => {
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();

    window.location.hash = '#/assets/-/test_cloud';
    selectedCloudService.current = createMockCloudService({
      delete: vi.fn(),
      rename: vi.fn(),
      replace: vi.fn(),
    });
    focusedExternalAsset.current = createMockExternalAsset({ fileName: 'c.png' });

    await render(PrimaryToolbar);

    const toolbar = page.getByRole('toolbar', { name: 'Folder' });
    const previewButton = toolbar.getByRole('button', { name: 'Show Preview' });

    selectedExternalAssets.current = [firstAsset];
    await previewButton.click();
    await expect.poll(() => window.location.hash).toBe('#/assets/-/test_cloud/images/a.png');

    selectedExternalAssets.current = [...assets];
    await expect.element(previewButton).toBeDisabled();

    await toolbar.getByRole('button', { name: 'Copy' }).click();
    await page.getByRole('menuitem', { name: 'File Paths' }).click();
    expect(writeText).toHaveBeenLastCalledWith('images/a.png\nimages/b.png');
    await expect.poll(() => document.querySelector('dialog.popup')).toBeNull();

    await toolbar.getByRole('button', { name: 'Show Edit Options' }).click();
    await expect.element(page.getByRole('menuitem', { name: 'Rename Asset' })).toBeDisabled();
    await expect.element(page.getByRole('menuitem', { name: 'Replace Asset' })).toBeDisabled();
    await waitForToastsToHide();
  }, 15000);

  test('asks to delete all the assets once every asset in the folder is selected', async () => {
    const folderAssets = [
      createMockExternalAsset({ fileName: 'a.png', folder: '2024' }),
      createMockExternalAsset({ fileName: 'b.png', folder: '2024' }),
    ];

    selectedCloudService.current = createMockCloudService({ browse: vi.fn(), delete: vi.fn() });
    // Another asset is stored outside the folder being browsed
    externalAssets.current = [...folderAssets, createMockExternalAsset({ fileName: 'c.png' })];
    selectedExternalDirPath.current = '2024';
    selectedExternalAssets.current = [...folderAssets];

    await render(PrimaryToolbar);
    await page
      .getByRole('toolbar', { name: 'Folder' })
      .getByRole('button', { name: 'Delete Selected Assets' })
      .click();

    await expect
      .element(page.getByRole('alertdialog'))
      .toMatchTextContent('Are you sure you want to delete all the assets?');
    await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel' }).click();
  });

  test('offers to move the selected assets on a service that can only delete them', async () => {
    const service = createMockCloudService({ upload: vi.fn(), delete: vi.fn() });

    selectedCloudService.current = service;
    focusedExternalAsset.current = firstAsset;
    selectedExternalAssets.current = [...assets];
    assetMoveRequest.current = undefined;

    await render(PrimaryToolbar);
    await page
      .getByRole('toolbar', { name: 'Folder' })
      .getByRole('button', { name: 'Show Edit Options' })
      .click();

    expect(
      page
        .getByRole('menuitem')
        .elements()
        .map((el) => el.textContent?.trim()),
    ).toEqual(['Move']);
    await page.getByRole('menuitem', { name: 'Move Asset' }).click();
    expect(assetMoveRequest.current).toEqual({ externalAssets: assets, service });
    assetMoveRequest.current = undefined;
  });

  test.each([
    [{ delete: vi.fn() }, { move: false }, 0],
    [{ rename: vi.fn() }, { rename: false }, 0],
    [{ rename: vi.fn(), delete: vi.fn() }, { move: false }, 1],
    [{ replace: vi.fn() }, { rename: false, move: false }, 1],
  ])(
    'shows the edit options only when there are any: %o with %o',
    async (operations, option, count) => {
      cmsConfig.current = /** @type {any} */ ({ asset_library: option });
      selectedCloudService.current = createMockCloudService(operations);

      await render(PrimaryToolbar);

      await expect.element(page.getByRole('button', { name: 'Copy' })).toBeInTheDocument();
      expect(page.getByRole('button', { name: 'Show Edit Options' }).elements()).toHaveLength(
        count,
      );
    },
  );

  test('hides the controls for operations the service doesn’t support', async () => {
    selectedCloudService.current = createMockCloudService();

    await render(PrimaryToolbar);

    await expect.element(page.getByRole('button', { name: 'Copy' })).toBeInTheDocument();
    expect(page.getByRole('button', { name: /^Delete/ }).elements()).toHaveLength(0);
    expect(page.getByRole('button', { name: 'Show Edit Options' }).elements()).toHaveLength(0);
    expect(page.getByRole('button', { name: 'Upload New Assets' }).elements()).toHaveLength(0);
  });

  test('shows no actions for a service with its own widget', async () => {
    selectedCloudService.current = createMockCloudService({
      serviceId: 'imagekit',
      serviceLabel: 'ImageKit',
      authType: 'widget',
    });

    await render(PrimaryToolbar);

    const toolbar = page.getByRole('toolbar', { name: 'Folder' });

    await expect.element(toolbar).toHaveTextContent('ImageKit');
    expect(toolbar.getByRole('button').elements()).toHaveLength(0);
  });

  test('hides the upload button on a small screen until the list is loaded', async () => {
    env.isSmallScreen = true;
    externalAssets.current = undefined;
    selectedCloudService.current = createMockCloudService({ upload: vi.fn() });

    await render(PrimaryToolbar);

    expect(page.getByRole('button', { name: 'Upload New Assets' }).elements()).toHaveLength(0);

    externalAssets.current = [...assets];
    await expect
      .element(page.getByRole('button', { name: 'Upload New Assets' }))
      .toBeInTheDocument();
  });

  test('offers to create an image on an empty service on a small screen', async () => {
    env.isSmallScreen = true;
    externalAssets.current = undefined;
    selectedCloudService.current = createMockCloudService({ upload: vi.fn() });

    await render(PrimaryToolbar);
    expect(page.getByRole('button', { name: 'New Image' }).elements()).toHaveLength(0);

    // Once the list is loaded
    externalAssets.current = [];
    await expect.element(page.getByRole('button', { name: 'New Image' })).toBeEnabled();
    // The empty list has an Upload button of its own
    expect(page.getByRole('button', { name: 'Upload New Assets' }).elements()).toHaveLength(0);
  });

  test('explains a read-only Asset Library, and disables the changes', async () => {
    cmsConfig.current = /** @type {any} */ ({ asset_library: { readonly: true } });
    selectedCloudService.current = createMockCloudService({ upload: vi.fn(), delete: vi.fn() });
    focusedExternalAsset.current = firstAsset;

    await render(PrimaryToolbar);

    await expect
      .element(page.getByRole('status'))
      .toMatchTextContent(/The Asset Library is read-only\./);
    await expect.element(page.getByRole('button', { name: 'Upload New Assets' })).toBeDisabled();
    await expect
      .element(page.getByRole('button', { name: 'Delete Selected Asset' }))
      .toBeDisabled();
    await expect.element(page.getByRole('button', { name: 'Download' })).toBeEnabled();
  });

  test('gives the reason when the whole CMS is read-only, or the user is a viewer', async () => {
    cmsConfig.current = /** @type {any} */ ({ readonly: true });
    selectedCloudService.current = createMockCloudService({ upload: vi.fn() });

    await render(PrimaryToolbar);

    const status = page.getByRole('status');
    const uploadButton = page.getByRole('button', { name: 'Upload New Assets' });

    await expect.element(status).toMatchTextContent(/The CMS is in read-only mode\./);
    await expect.element(uploadButton).toBeDisabled();

    cmsConfig.current = undefined;
    await expect.element(uploadButton).toBeEnabled();
    expect(status.elements()).toHaveLength(0);

    user.account = { backendName: 'github', role: 'viewer' };

    try {
      await expect.element(status).toMatchTextContent(/You have view-only access\./);
      await expect.element(uploadButton).toBeDisabled();
    } finally {
      user.account = undefined;
    }
  });

  test('leaves out the floating Upload button when the Asset Library is read-only', async () => {
    env.isSmallScreen = true;
    cmsConfig.current = /** @type {any} */ ({ asset_library: { readonly: true } });
    selectedCloudService.current = createMockCloudService({ upload: vi.fn() });

    await render(PrimaryToolbar);

    await expect.element(page.getByRole('status')).toBeInTheDocument();
    expect(page.getByRole('button', { name: 'Upload New Assets' }).elements()).toHaveLength(0);
  });

  test('doesn’t call a service with its own widget read-only', async () => {
    cmsConfig.current = /** @type {any} */ ({ asset_library: { readonly: true } });
    selectedCloudService.current = createMockCloudService({ authType: 'widget' });

    const { container } = await render(PrimaryToolbar);

    expect(container.querySelector('h2')).toHaveTextContent('Test Cloud');
    expect(page.getByRole('status').elements()).toHaveLength(0);
  });
});
