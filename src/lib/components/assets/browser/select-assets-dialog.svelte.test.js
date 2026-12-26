import { sleep } from '@sveltia/utils/misc';
import { flushSync } from 'svelte';
import { beforeAll, beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { retrieveFileFromURL } from '$lib/services/assets/browser/url-retrieval';
import { createSubfolder } from '$lib/services/assets/data/subfolder';
import { globalAssetFolder } from '$lib/services/assets/folders';
import { imageToolsChunk } from '$lib/services/assets/image-tools-loader';
import { selectAssetsView, showContentOverlay } from '$lib/services/contents/editor';
import { duplicatesRequest } from '$lib/services/contents/fields/file/duplicates.svelte';
import {
  getResolvedFolderPublicPath,
  listAssets,
} from '$lib/services/contents/fields/file/helpers';
import {
  convertFileItemToAsset,
  getUnsavedAssets,
} from '$lib/services/contents/fields/file/process';
import {
  FRAME_ORIGIN as CLOUDINARY_ORIGIN,
  activated as cloudinaryActivated,
  dialogOpen as cloudinaryDialogOpen,
} from '$lib/services/integrations/media-libraries/cloud/cloudinary';
import { widgetRequest as imagekitWidgetRequest } from '$lib/services/integrations/media-libraries/cloud/imagekit';
import { allStockAssetProviders } from '$lib/services/integrations/media-libraries/stock';
import { fetchYouTubeVideoInfo } from '$lib/services/integrations/media-libraries/youtube';
import { env } from '$lib/services/user/env.svelte';
import { prefs } from '$lib/services/user/prefs.svelte';
import { getTimestampFileName } from '$lib/services/utils/file';
import {
  createMockAsset,
  createMockCloudService,
  createMockExternalAsset,
  createMockImageFile,
  initTestConfig,
  serveMediaFolderAtSiteRoot,
  setAssets,
} from '$lib/test/config';
import { createFileDropEvent } from '$lib/test/drop';
import { getShownToastText, waitForToastsToHide } from '$lib/test/toast';

import SelectAssetsDialog from './select-assets-dialog.svelte';

vi.mock('$lib/services/contents/fields/file/helpers', { spy: true });
vi.mock('$lib/services/contents/fields/file/process', { spy: true });
vi.mock('$lib/services/assets/browser/url-retrieval', { spy: true });
vi.mock('$lib/services/utils/file', { spy: true });
vi.mock('$lib/services/integrations/media-libraries/youtube', { spy: true });

vi.mock('$lib/services/assets/data/subfolder', async (importOriginal) => ({
  .../** @type {object} */ (await importOriginal()),
  createSubfolder: vi.fn(),
}));

/**
 * @import { MediaLibraryService } from '$lib/types/private';
 */

/** @type {any[]} */
let assets = [];

/**
 * Get the option holding the given asset.
 * @param {string} value Option value.
 * @returns {import('vitest/browser').Locator} Locator.
 */
const getOption = (value) =>
  page.elementLocator(
    /** @type {HTMLElement} */ (document.querySelector(`[role="option"][data-value="${value}"]`)),
  );

/**
 * Render the dialog.
 * @param {Record<string, any>} [props] Props to override.
 * @param {Partial<MediaLibraryService>} [service] Cloud service properties.
 * @returns {Promise<{ props: any, onSelect: any, onClose: any }>} Props and handlers.
 */
const renderDialog = async (props = {}, service = {}) => {
  const onSelect = vi.fn();
  const onClose = vi.fn();

  const _props = $state({
    open: true,
    kind: /** @type {any} */ ('image'),
    fieldConfig: { name: 'image', widget: 'image' },
    assetLibraryFolderMap: { global: { folder: globalAssetFolder.current, enabled: true } },
    enabledCloudServiceEntries: [
      ['test_cloud', createMockCloudService({ list: vi.fn().mockResolvedValue([]), ...service })],
    ],
    onSelect,
    onClose,
    ...props,
  });

  await render(SelectAssetsDialog, /** @type {any} */ (_props));

  return { props: _props, onSelect, onClose };
};

/**
 * Drop the given files onto the drop target.
 * @param {File[]} files Files.
 */
const dropFiles = (files) => {
  /** @type {HTMLElement} */ (document.querySelector('.drop-target')).dispatchEvent(
    createFileDropEvent(files),
  );
};

/**
 * Drag files over the dialog, and tell whether the drop indicator then appears.
 * @returns {Promise<boolean>} Whether the indicator is shown.
 */
const isDropIndicatorShownOnDragOver = async () => {
  /** @type {HTMLElement} */ (document.querySelector('.drop-target')).dispatchEvent(
    new DragEvent('dragover', {
      bubbles: true,
      cancelable: true,
      dataTransfer: new DataTransfer(),
    }),
  );
  await sleep(100);

  return !!document.querySelector('.drop-indicator');
};

/**
 * Wait for the grid to be listed and activated.
 * @param {number} count Expected number of items.
 * @returns {Promise<void>}
 */
const waitForGrid = async (count) => {
  await expect
    .poll(() => document.querySelectorAll('#select-assets-grid [role="option"]').length)
    .toBe(count);
};

describe('SelectAssetsDialog', () => {
  // Load the chunk up front, so the parts in it are there as soon as they’re needed
  beforeAll(async () => {
    await imageToolsChunk.load();
  }, 30000);

  beforeEach(async () => {
    await initTestConfig({ media_libraries: { stock_assets: { providers: ['picsum'] } } });

    assets = [
      createMockAsset({
        name: 'a.png',
        file: await createMockImageFile({ name: 'a.png' }),
        asset: { folder: globalAssetFolder.current },
      }),
      createMockAsset({
        name: 'b.png',
        file: await createMockImageFile({ name: 'b.png' }),
        asset: { folder: globalAssetFolder.current },
      }),
      createMockAsset({
        name: 'c.txt',
        file: new File(['x'], 'c.txt', { type: 'text/plain' }),
        asset: { folder: globalAssetFolder.current },
      }),
    ];
    setAssets(assets);

    env.isSmallScreen = false;
    prefs.apiKeys = {};
    prefs.logins = {};
    selectAssetsView.current = { type: 'grid' };
    showContentOverlay.current = true;
  });

  test('lists the locations and the images in the global folder', async () => {
    const { onSelect } = await renderDialog();
    const dialog = page.getByRole('dialog', { name: 'Select Image' });

    await expect.element(dialog).toBeInTheDocument();

    const locations = dialog.getByRole('listbox', { name: 'Locations' });

    expect(
      locations
        .getByRole('option')
        .elements()
        // Each option has a start icon, and the selected option also has a check icon
        .map((el) => el.querySelector('.label')?.textContent?.trim()),
    ).toEqual([
      'Global Assets',
      'Test Cloud',
      'Enter URL',
      'Lorem Picsum',
      'AI',
      'Camera',
      'Screenshot',
      'QR Code',
    ]);
    await expect
      .element(locations.getByRole('option', { name: 'Global Assets' }))
      .toHaveAttribute('aria-selected', 'true');
    await expect.element(dialog.getByRole('button', { name: 'Insert' })).toBeDisabled();

    // Only images are listed
    await waitForGrid(2);

    await getOption(assets[1].path).click();
    await expect.element(dialog.getByRole('button', { name: 'Insert' })).toBeEnabled();
    await dialog.getByRole('button', { name: 'Insert' }).click();

    await vi.waitFor(() =>
      expect(onSelect).toHaveBeenCalledWith([
        { asset: expect.objectContaining({ path: assets[1].path }) },
      ]),
    );
  });

  describe('with subfolders', () => {
    /**
     * Create a folder with template tags below the global folder, like that of a collection with
     * the `{{media_folder}}/{{year}}/{{month}}` media folder.
     * @returns {any} Folder.
     */
    const createDatedFolder = () => ({
      ...globalAssetFolder.current,
      collectionName: 'posts',
      internalPath: 'static/uploads/{{year}}/{{month}}',
      publicPath: '/uploads/{{year}}/{{month}}',
      hasTemplateTags: true,
    });

    /**
     * Create the folder map of a field storing its files in the given dated folder, which isn’t
     * offered on its own, as Global Assets lists its assets.
     * @param {any} datedFolder Dated folder.
     * @returns {any} Folder map.
     */
    const createDatedFolderMap = (datedFolder) => ({
      entry: { folder: datedFolder, enabled: false },
      global: { folder: globalAssetFolder.current, enabled: true },
    });

    beforeEach(async () => {
      const folder = globalAssetFolder.current;

      assets.push(
        createMockAsset({
          name: 'd.png',
          folderPath: 'static/uploads/2024',
          file: await createMockImageFile({ name: 'd.png' }),
          asset: { folder },
        }),
        createMockAsset({
          name: 'e.png',
          folderPath: 'static/uploads/2024/summer',
          file: await createMockImageFile({ name: 'e.png' }),
          asset: { folder },
        }),
      );
      setAssets(assets);
    });

    test('browses the folder by subfolder, with a breadcrumb leading back', async () => {
      const { onSelect } = await renderDialog();
      const dialog = page.getByRole('dialog', { name: 'Select Image' });
      const folders = dialog.getByRole('listbox', { name: 'Folders' });

      // The folder root: the assets right in it, and its subfolders
      await waitForGrid(2);
      await expect.element(folders.getByRole('option', { name: '2024' })).toBeVisible();
      expect(folders.getByRole('option').elements()).toHaveLength(1);
      expect(dialog.getByRole('navigation').elements()).toHaveLength(0);

      await folders.getByRole('option', { name: '2024' }).click();
      await waitForGrid(1);
      expect(document.querySelector('#select-assets-grid [role="option"]')).toHaveAttribute(
        'data-value',
        'static/uploads/2024/d.png',
      );
      await expect.element(folders.getByRole('option', { name: 'summer' })).toBeVisible();

      const breadcrumb = dialog.getByRole('navigation', { name: 'Folder' });

      await expect.element(breadcrumb).toMatchTextContent('Global Assets chevron_right 2024');

      await folders.getByRole('option', { name: 'summer' }).click();
      await waitForGrid(1);
      await expect
        .element(breadcrumb)
        .toMatchTextContent('Global Assets chevron_right 2024 chevron_right summer');
      expect(dialog.getByRole('listbox', { name: 'Folders' }).elements()).toHaveLength(0);

      // An asset in a subfolder is picked like any other
      await getOption('static/uploads/2024/summer/e.png').click();
      await dialog.getByRole('button', { name: 'Insert' }).click();
      await vi.waitFor(() =>
        expect(onSelect).toHaveBeenCalledWith([
          { asset: expect.objectContaining({ path: 'static/uploads/2024/summer/e.png' }) },
        ]),
      );
    });

    test('goes back through the breadcrumb, and searches the whole folder', async () => {
      await renderDialog();

      const dialog = page.getByRole('dialog', { name: 'Select Image' });
      const folders = dialog.getByRole('listbox', { name: 'Folders' });

      await waitForGrid(2);
      await folders.getByRole('option', { name: '2024' }).click();
      await waitForGrid(1);
      await folders.getByRole('option', { name: 'summer' }).click();
      await waitForGrid(1);

      await dialog.getByRole('navigation').getByRole('button', { name: '2024' }).click();
      await waitForGrid(1);
      await expect.element(folders.getByRole('option', { name: 'summer' })).toBeVisible();

      await dialog.getByRole('navigation').getByRole('button', { name: 'Global Assets' }).click();
      await waitForGrid(2);
      expect(dialog.getByRole('navigation').elements()).toHaveLength(0);

      // A search looks through every subfolder, listing the matches with their paths
      await page.getByRole('searchbox', { name: 'Search for Images' }).fill('e');
      await waitForGrid(1);
      expect(document.querySelector('#select-assets-grid .name')).toHaveTextContent(
        '2024/summer/e.png',
      );
      expect(dialog.getByRole('listbox', { name: 'Folders' }).elements()).toHaveLength(0);
    });

    test('neither creates nor uploads anything within a read-only folder', async () => {
      // A read-only asset collection is offered to every field, which can still pick from it
      const { onSelect } = await renderDialog({
        assetLibraryFolderMap: {
          global: { folder: { ...globalAssetFolder.current, readonly: true }, enabled: true },
        },
      });

      const dialog = page.getByRole('dialog', { name: 'Select Image' });

      await waitForGrid(2);
      await expect.element(dialog.getByRole('button', { name: 'Upload' })).toBeDisabled();
      await dialog
        .getByRole('listbox', { name: 'Folders' })
        .getByRole('option', { name: '2024' })
        .click();
      await waitForGrid(1);

      await expect.element(dialog.getByRole('button', { name: 'New Folder' })).toBeDisabled();
      await expect.element(dialog.getByRole('button', { name: 'Upload' })).toBeDisabled();

      // The drop zone is disabled, so dragging files over it doesn’t invite a drop, and a dropped
      // file is ignored rather than headed for the folder
      expect(await isDropIndicatorShownOnDragOver()).toBe(false);
      dropFiles([await createMockImageFile({ name: 'index.png' })]);
      await waitForGrid(1);
      await expect.element(dialog.getByRole('button', { name: 'Insert' })).toBeDisabled();
      expect(onSelect).not.toHaveBeenCalled();
    });

    test('neither creates nor uploads anything in a folder the CMS is served from', async () => {
      serveMediaFolderAtSiteRoot();

      assets.push(
        createMockAsset({
          name: 'logo.png',
          folderPath: 'static/uploads/admin',
          file: await createMockImageFile({ name: 'logo.png' }),
          asset: { folder: globalAssetFolder.current },
        }),
      );
      setAssets(assets);

      const { onSelect } = await renderDialog();
      const dialog = page.getByRole('dialog', { name: 'Select Image' });

      await waitForGrid(2);
      await dialog
        .getByRole('listbox', { name: 'Folders' })
        .getByRole('option', { name: 'admin' })
        .click();
      await waitForGrid(1);

      await expect.element(dialog.getByRole('button', { name: 'New Folder' })).toBeDisabled();
      await expect.element(dialog.getByRole('button', { name: 'Upload' })).toBeDisabled();

      // The drop zone is disabled, so dragging files over it doesn’t invite a drop, and a dropped
      // file is ignored rather than headed for the folder
      expect(await isDropIndicatorShownOnDragOver()).toBe(false);
      dropFiles([await createMockImageFile({ name: 'index.png' })]);
      await waitForGrid(1);
      await expect.element(dialog.getByRole('button', { name: 'Insert' })).toBeDisabled();
      expect(onSelect).not.toHaveBeenCalled();
    });

    test('creates a folder where the user is, and uploads there', async () => {
      vi.mocked(createSubfolder).mockResolvedValue(undefined);

      const { onSelect } = await renderDialog();
      const dialog = page.getByRole('dialog', { name: 'Select Image' });

      await waitForGrid(2);
      await dialog
        .getByRole('listbox', { name: 'Folders' })
        .getByRole('option', { name: '2024' })
        .click();
      await waitForGrid(1);

      await dialog.getByRole('button', { name: 'New Folder' }).click();

      const newFolder = page.getByRole('dialog', { name: 'New Folder' });

      await expect
        .element(
          newFolder.getByText(
            'The new folder will be created in “\u2068/static/uploads/2024\u2069”.',
          ),
        )
        .toBeVisible();
      // The names in the browsed directory are taken
      await newFolder.getByRole('textbox', { name: 'Folder Name' }).fill('summer');
      await expect.element(newFolder.getByRole('button', { name: 'Create' })).toBeDisabled();
      await newFolder.getByRole('textbox', { name: 'Folder Name' }).fill('autumn');
      await newFolder.getByRole('button', { name: 'Create' }).click();
      await vi.waitFor(() =>
        expect(createSubfolder).toHaveBeenCalledWith('static/uploads/2024/autumn'),
      );

      // A dropped file goes to the subfolder being browsed
      const file = await createMockImageFile({ name: 'new.png' });

      expect(await isDropIndicatorShownOnDragOver()).toBe(true);
      dropFiles([file]);
      await waitForGrid(2);
      await dialog.getByRole('button', { name: 'Insert' }).click();

      await vi.waitFor(() =>
        expect(onSelect).toHaveBeenCalledWith([
          { file, folder: globalAssetFolder.current, subfolderPath: '2024', replace: false },
        ]),
      );
    });

    test('saves a file uploaded at the root of Global Assets to the field’s dated folder', async () => {
      // A collection `media_folder` like `{{media_folder}}/{{year}}/{{month}}` isn’t offered on its
      // own, as Global Assets lists its assets, but it’s still where new files go (#1219)
      const datedFolder = createDatedFolder();

      vi.mocked(getResolvedFolderPublicPath).mockReturnValue('/uploads/2026/12');
      onTestFinished(() => {
        vi.mocked(getResolvedFolderPublicPath).mockReset();
      });

      const { props, onSelect } = await renderDialog({
        draft: { originalEntry: undefined, files: {} },
        assetLibraryFolderMap: createDatedFolderMap(datedFolder),
      });

      const dialog = page.getByRole('dialog', { name: 'Select Image' });
      const folders = dialog.getByRole('listbox', { name: 'Folders' });
      const destination = dialog.getByText(/^Files uploaded here are saved to .+\.$/);

      await waitForGrid(2);
      await expect.element(destination).toMatchTextContent(/\/uploads\/2026\/12/);

      // The file doesn’t replace an asset of the same name at the root, as it’s not saved there
      const atRoot = await createMockImageFile({ name: 'a.png', width: 5 });

      dropFiles([atRoot]);
      await waitForGrid(3);
      expect(duplicatesRequest.current).toBeUndefined();
      await dialog.getByRole('button', { name: 'Insert' }).click();

      await vi.waitFor(() =>
        expect(onSelect).toHaveBeenLastCalledWith([
          { file: atRoot, folder: datedFolder, subfolderPath: '', replace: false },
        ]),
      );

      // A file uploaded in a subfolder the user has opened goes there
      props.open = true;
      await folders.getByRole('option', { name: '2024' }).click();
      await waitForGrid(1);
      await expect.element(destination).not.toBeInTheDocument();

      const inSubfolder = await createMockImageFile({ name: 'new.png' });

      dropFiles([inSubfolder]);
      await waitForGrid(2);
      await dialog.getByRole('button', { name: 'Insert' }).click();

      await vi.waitFor(() =>
        expect(onSelect).toHaveBeenLastCalledWith([
          {
            file: inSubfolder,
            folder: globalAssetFolder.current,
            subfolderPath: '2024',
            replace: false,
          },
        ]),
      );
    });

    test('saves a file to the dated folder without telling where if there is no draft', async () => {
      const datedFolder = createDatedFolder();

      const { onSelect } = await renderDialog({
        assetLibraryFolderMap: createDatedFolderMap(datedFolder),
      });

      const dialog = page.getByRole('dialog', { name: 'Select Image' });

      await waitForGrid(2);

      const file = await createMockImageFile({ name: 'new.png' });

      dropFiles([file]);
      await waitForGrid(3);
      expect(dialog.getByText(/^Files uploaded here are saved to/).elements()).toHaveLength(0);
      await dialog.getByRole('button', { name: 'Insert' }).click();

      await vi.waitFor(() =>
        expect(onSelect).toHaveBeenCalledWith([
          { file, folder: datedFolder, subfolderPath: '', replace: false },
        ]),
      );
    });

    test('doesn’t take a file pending for a dated folder as a clash at the root', async () => {
      // A file another field put in a folder with template tags is listed at the root of Global
      // Assets, but it isn’t saved there, so a dropped file of the same name doesn’t replace it
      const datedFolder = createDatedFolder();
      const pending = await createMockImageFile({ name: 'z.png' });
      const draftURL = URL.createObjectURL(pending);

      onTestFinished(() => URL.revokeObjectURL(draftURL));

      const { onSelect } = await renderDialog({
        draft: {
          originalEntry: undefined,
          files: { [draftURL]: { file: pending, folder: datedFolder } },
        },
      });

      const dialog = page.getByRole('dialog', { name: 'Select Image' });

      await waitForGrid(3);

      const file = await createMockImageFile({ name: 'z.png', width: 5 });

      dropFiles([file]);
      await waitForGrid(4);
      expect(duplicatesRequest.current).toBeUndefined();
      await dialog.getByRole('button', { name: 'Insert' }).click();

      await vi.waitFor(() =>
        expect(onSelect).toHaveBeenCalledWith([
          { file, folder: globalAssetFolder.current, subfolderPath: '', replace: false },
        ]),
      );
    });

    test('refuses the name of a folder leading to another asset folder', async () => {
      await initTestConfig({
        media_libraries: { stock_assets: { providers: ['picsum'] } },
        collections: [
          {
            name: 'projects',
            folder: 'content/projects',
            media_folder: '/static/uploads/projects',
            fields: [{ name: 'title', widget: 'string' }],
          },
        ],
      });

      await renderDialog();

      const dialog = page.getByRole('dialog', { name: 'Select Image' });

      await waitForGrid(2);
      await dialog.getByRole('button', { name: 'New Folder' }).click();

      const newFolder = page.getByRole('dialog', { name: 'New Folder' });

      // The collection’s own folder isn’t listed, but a new folder can’t take its name
      await newFolder.getByRole('textbox', { name: 'Folder Name' }).fill('projects');
      await expect.element(newFolder.getByRole('button', { name: 'Create' })).toBeDisabled();
      await newFolder.getByRole('textbox', { name: 'Folder Name' }).fill('portfolio');
      await expect.element(newFolder.getByRole('button', { name: 'Create' })).toBeEnabled();
    });

    test('only asks to replace a file in the directory the dropped file goes to', async () => {
      const { onSelect } = await renderDialog();
      const dialog = page.getByRole('dialog', { name: 'Select Image' });

      await waitForGrid(2);

      // `d.png` is in a subfolder, not in the folder root the file goes to
      const file = await createMockImageFile({ name: 'd.png', width: 5 });

      dropFiles([file]);
      await waitForGrid(3);
      expect(duplicatesRequest.current).toBeUndefined();
      await dialog.getByRole('button', { name: 'Insert' }).click();

      await vi.waitFor(() =>
        expect(onSelect).toHaveBeenCalledWith([
          { file, folder: globalAssetFolder.current, subfolderPath: '', replace: false },
        ]),
      );
    });

    test('selects a folder instead of files', async () => {
      const { onSelect } = await renderDialog({
        kind: undefined,
        selectFolder: true,
        fieldConfig: { name: 'folder', widget: 'file', select_folder: true },
        assetLibraryFolderMap: {
          global: { folder: globalAssetFolder.current, enabled: true },
          entry: {
            folder: { ...globalAssetFolder.current, collectionName: 'posts', entryRelative: true },
            enabled: true,
          },
        },
      });

      const dialog = page.getByRole('dialog', { name: 'Select Folder' });
      const locations = dialog.getByRole('listbox', { name: 'Locations' });
      const folders = dialog.getByRole('listbox', { name: 'Folders' });
      const status = dialog.getByRole('status');

      await expect.element(dialog).toBeInTheDocument();
      // Only the folders that can be browsed are offered: no entry-relative folder, no cloud
      // storage, no URL input and no stock photos
      expect(
        locations
          .getByRole('option')
          .elements()
          .map((el) => el.querySelector('.label')?.textContent?.trim()),
      ).toEqual(['Global Assets']);
      // Nothing to search or upload, and no files are listed
      expect(dialog.getByRole('searchbox').elements()).toHaveLength(0);
      expect(dialog.getByRole('button', { name: 'Upload' }).elements()).toHaveLength(0);
      await expect.element(folders.getByRole('option', { name: '2024' })).toBeVisible();
      expect(document.querySelectorAll('#select-assets-grid [role="option"]')).toHaveLength(0);

      // The folder being browsed is the one to be selected, unless a subfolder is
      await expect
        .element(status)
        .toHaveTextContent('Selected folder: \u2068/static/uploads\u2069');
      await expect.element(dialog.getByRole('button', { name: 'Select' })).toBeEnabled();

      const folder2024 = folders.getByRole('option', { name: '2024' });

      // A click selects a subfolder, and another click clears the selection
      await folder2024.click();
      await expect.element(folder2024).toHaveAttribute('aria-selected', 'true');
      await expect
        .element(status)
        .toHaveTextContent('Selected folder: \u2068/static/uploads/2024\u2069');
      await folder2024.click();
      await expect.element(folder2024).toHaveAttribute('aria-selected', 'false');
      await expect
        .element(status)
        .toHaveTextContent('Selected folder: \u2068/static/uploads\u2069');

      // A double click opens it
      await folder2024.dblClick();
      await expect
        .element(dialog.getByRole('navigation', { name: 'Folder' }))
        .toMatchTextContent('Global Assets chevron_right 2024');
      await expect
        .element(status)
        .toHaveTextContent('Selected folder: \u2068/static/uploads/2024\u2069');

      // The arrow keys move the selection through the subfolders, and the Enter key opens one
      const summer = folders.getByRole('option', { name: 'summer' });

      await expect.element(summer).toBeVisible();
      /** @type {HTMLElement} */ (folders.element()).focus();
      await userEvent.keyboard('{ArrowDown}');
      await expect.element(summer).toHaveAttribute('aria-selected', 'true');
      await expect
        .element(status)
        .toHaveTextContent('Selected folder: \u2068/static/uploads/2024/summer\u2069');
      await userEvent.keyboard('{Enter}');
      await expect.element(dialog.getByText('This folder has no subfolders.')).toBeVisible();
      // The folders are gone along with the focus, which is kept within the pane
      await expect.poll(() => document.activeElement?.hasAttribute('data-focus-scope')).toBe(true);
      await expect
        .element(status)
        .toHaveTextContent('Selected folder: \u2068/static/uploads/2024/summer\u2069');

      // Going back clears the selection
      await dialog.getByRole('navigation').getByRole('button', { name: '2024' }).click();
      await expect.element(summer).toHaveAttribute('aria-selected', 'false');
      await expect
        .element(status)
        .toHaveTextContent('Selected folder: \u2068/static/uploads/2024\u2069');
      await summer.dblClick();
      await expect.element(dialog.getByText('This folder has no subfolders.')).toBeVisible();

      await dialog.getByRole('button', { name: 'Select' }).click();
      await vi.waitFor(() =>
        expect(onSelect).toHaveBeenCalledWith([{ folderPath: '/static/uploads/2024/summer' }]),
      );
    });

    test('selects multiple folders, from anywhere in the folder', async () => {
      const folder = globalAssetFolder.current;

      assets.push(
        createMockAsset({
          name: 'f.png',
          folderPath: 'static/uploads/2025',
          file: await createMockImageFile({ name: 'f.png' }),
          asset: { folder },
        }),
      );
      setAssets(assets);

      const { onSelect } = await renderDialog({
        kind: undefined,
        multiple: true,
        selectFolder: true,
        fieldConfig: { name: 'folders', widget: 'file', select_folder: true, multiple: true },
      });

      const dialog = page.getByRole('dialog', { name: 'Select Folder' });
      const folders = dialog.getByRole('listbox', { name: 'Folders' });
      const status = dialog.getByRole('status');
      const folder2024 = folders.getByRole('option', { name: '2024' });
      const folder2025 = folders.getByRole('option', { name: '2025' });

      await expect.element(folder2024).toBeVisible();

      // Without a selection, the folder being browsed is picked
      await expect
        .element(status)
        .toHaveTextContent('Selected folder: \u2068/static/uploads\u2069');

      // Clicks add folders to the selection, and remove them from it
      await folder2024.click();
      await folder2025.click();
      await expect.element(folder2024).toHaveAttribute('aria-selected', 'true');
      await expect.element(folder2025).toHaveAttribute('aria-selected', 'true');
      await expect.element(status).toHaveTextContent('2 folders selected');
      await folder2025.click();
      await expect.element(folder2025).toHaveAttribute('aria-selected', 'false');
      await expect
        .element(status)
        .toHaveTextContent('Selected folder: \u2068/static/uploads/2024\u2069');

      // The selection is kept while another folder is browsed
      await folder2024.dblClick();
      await folders.getByRole('option', { name: 'summer' }).click();
      await expect.element(status).toHaveTextContent('2 folders selected');
      await dialog.getByRole('navigation').getByRole('button', { name: 'Global Assets' }).click();
      await expect.element(folder2024).toHaveAttribute('aria-selected', 'true');

      await dialog.getByRole('button', { name: 'Select' }).click();
      await vi.waitFor(() =>
        expect(onSelect).toHaveBeenCalledWith([
          { folderPath: '/static/uploads/2024' },
          { folderPath: '/static/uploads/2024/summer' },
        ]),
      );
    });

    test('offers nothing to select without a folder that can be browsed', async () => {
      await renderDialog({
        kind: undefined,
        selectFolder: true,
        fieldConfig: { name: 'folder', widget: 'file', select_folder: true },
        assetLibraryFolderMap: {
          entry: {
            folder: { ...globalAssetFolder.current, collectionName: 'posts', entryRelative: true },
            enabled: true,
          },
        },
      });

      const dialog = page.getByRole('dialog', { name: 'Select Folder' });

      await expect.element(dialog).toBeInTheDocument();
      expect(dialog.getByRole('option').elements()).toHaveLength(0);
      expect(dialog.getByRole('status').elements()).toHaveLength(0);
      await expect.element(dialog.getByRole('button', { name: 'Select' })).toBeDisabled();
    });

    test('keeps the focus in the pane when a folder is opened with the keyboard', async () => {
      await renderDialog();

      const dialog = page.getByRole('dialog', { name: 'Select Image' });
      const folders = dialog.getByRole('listbox', { name: 'Folders' });

      await waitForGrid(2);
      /** @type {HTMLElement} */ (folders.element()).focus();
      await userEvent.keyboard('{ArrowRight}');
      await userEvent.keyboard('{Enter}');
      await waitForGrid(1);

      // The folders of the opened folder take the place of the others, keeping the focus
      await expect.element(folders.getByRole('option', { name: 'summer' })).toBeVisible();
      expect(document.activeElement).toBe(folders.element());

      // A folder without subfolders has its files take the focus
      await userEvent.keyboard('{ArrowRight}');
      await userEvent.keyboard('{Enter}');
      await expect
        .element(dialog.getByRole('navigation'))
        .toMatchTextContent('Global Assets chevron_right 2024 chevron_right summer');
      await expect.poll(() => document.activeElement?.id).toBe('select-assets-grid');
    });

    test('lists the folder root again once another location has been picked', async () => {
      await renderDialog();

      const dialog = page.getByRole('dialog', { name: 'Select Image' });
      const locations = dialog.getByRole('listbox', { name: 'Locations' });

      await waitForGrid(2);
      await dialog
        .getByRole('listbox', { name: 'Folders' })
        .getByRole('option', { name: '2024' })
        .click();
      await waitForGrid(1);

      await locations.getByRole('option', { name: 'Enter URL' }).click();
      await locations.getByRole('option', { name: 'Global Assets' }).click();
      await waitForGrid(2);
      expect(dialog.getByRole('navigation').elements()).toHaveLength(0);
    });
  });

  describe('with an unsaved image', () => {
    const editDialog = page.getByRole('dialog', { name: 'Edit \u2068photo.png\u2069' });

    /**
     * Edit the unsaved image: open the dialog, change the width and save it.
     */
    const editImage = async () => {
      await page.getByRole('button', { name: 'Edit \u2068photo.png\u2069' }).first().click();
      await editDialog.getByRole('textbox', { name: 'Width' }).fill('50');
      await userEvent.tab();
      await editDialog.getByRole('button', { name: 'Save' }).click();
      await expect.poll(() => editDialog.elements().length).toBe(0);
    };

    test('replaces a dropped image with the edited one', async () => {
      const { onSelect } = await renderDialog();

      await waitForGrid(2);
      dropFiles([await createMockImageFile({ width: 200, height: 100 })]);
      await waitForGrid(3);
      await editImage();
      await waitForGrid(3);
      await expect
        .element(page.getByRole('option', { name: 'photo.png' }))
        .toHaveAttribute('aria-selected', 'true');

      await page.getByRole('button', { name: 'Insert' }).click();
      await vi.waitFor(() => expect(onSelect).toHaveBeenCalledOnce());

      const [[{ file, replace }]] = onSelect.mock.calls[0];

      expect(file.name).toBe('photo.png');
      expect(replace).toBe(false);
      expect((await createImageBitmap(file)).width).toBe(50);
    });

    test('drops the edited image if the dialog is closed right away', async () => {
      const { props } = await renderDialog();

      await waitForGrid(2);
      dropFiles([await createMockImageFile({ width: 200, height: 100 })]);
      await waitForGrid(3);
      await page.getByRole('button', { name: 'Edit \u2068photo.png\u2069' }).click();
      await editDialog.getByRole('textbox', { name: 'Width' }).fill('50');
      await userEvent.tab();
      await editDialog.getByRole('button', { name: 'Save' }).click();
      // Once the Edit Image dialog starts closing
      await expect.poll(() => document.querySelectorAll('dialog[open]').length).toBe(1);
      // The original can’t be inserted in the meantime
      await expect.element(page.getByRole('button', { name: 'Insert' })).toBeDisabled();
      props.open = false;
      await expect.poll(() => page.getByRole('dialog').elements().length).toBe(0);
      props.open = true;
      await waitForGrid(2);
    });

    test('ignores the Edit button while the last edited image is being taken over', async () => {
      await renderDialog({ multiple: true });
      await waitForGrid(2);
      dropFiles([
        await createMockImageFile({ width: 200, height: 100 }),
        await createMockImageFile({ name: 'z.png', width: 90, height: 80 }),
      ]);
      await waitForGrid(4);
      await page.getByRole('button', { name: 'Edit \u2068photo.png\u2069' }).click();
      await editDialog.getByRole('textbox', { name: 'Width' }).fill('50');
      await userEvent.tab();

      const otherButton = /** @type {HTMLElement} */ (
        document.querySelector('[aria-label="Edit \u2068z.png\u2069"]')
      );

      await editDialog.getByRole('button', { name: 'Save' }).click();
      await expect.poll(() => document.querySelectorAll('dialog[open]').length).toBe(1);
      otherButton.click();
      await expect.poll(() => page.getByRole('dialog').elements().length).toBe(1);
      await expect.element(page.getByRole('button', { name: 'Insert' })).toBeEnabled();
      // The focus stays in the pane
      await expect.poll(() => !!document.activeElement?.closest('.content-pane')).toBe(true);
    });

    test('closes the Edit Image dialog along with the entry editor', async () => {
      await renderDialog();
      await waitForGrid(2);
      dropFiles([await createMockImageFile({ width: 200, height: 100 })]);
      await waitForGrid(3);
      await page.getByRole('button', { name: 'Edit \u2068photo.png\u2069' }).click();
      await expect.element(editDialog).toBeInTheDocument();
      showContentOverlay.current = false;
      await expect.poll(() => page.getByRole('dialog').elements().length).toBe(0);
    });

    test('adds the edited copy of an image in the entry draft', async () => {
      const file = await createMockImageFile({ width: 200, height: 100 });

      vi.mocked(getUnsavedAssets).mockResolvedValue([
        await convertFileItemToAsset({
          file,
          folder: globalAssetFolder.current,
          targetFolderPath: globalAssetFolder.current?.internalPath,
        }),
      ]);
      onTestFinished(() => {
        vi.mocked(getUnsavedAssets).mockReset();
      });

      await renderDialog({ draft: /** @type {any} */ ({ files: {} }) });
      await waitForGrid(3);
      await editImage();
      // The original may be used by another field
      await waitForGrid(4);
      await expect.element(page.getByRole('button', { name: 'Insert' })).toBeEnabled();
    });
  });

  test('filters the listed assets', async () => {
    await renderDialog();
    await waitForGrid(2);

    await page.getByRole('searchbox', { name: 'Search for Images' }).fill('B');
    await waitForGrid(1);
    expect(document.querySelector('#select-assets-grid [role="option"]')).toHaveAttribute(
      'data-value',
      assets[1].path,
    );
  });

  test('searches an external service only once the user has stopped typing', async () => {
    const search = vi.fn().mockResolvedValue([]);

    await renderDialog({}, { search });
    await page.getByRole('option', { name: 'Test Cloud' }).click();

    const searchBar = page.getByRole('searchbox', { name: 'Search for Images' });

    await expect.element(searchBar).toBeVisible();

    const input = /** @type {HTMLInputElement} */ (searchBar.element());

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });

    try {
      // A slow typist
      ['c', 'ca', 'cat'].forEach((value) => {
        input.value = value;
        input.dispatchEvent(new InputEvent('input', { bubbles: true }));
        vi.advanceTimersByTime(500);
        flushSync();
        expect(search).not.toHaveBeenCalled();
      });

      vi.advanceTimersByTime(100);
      flushSync();
    } finally {
      vi.useRealTimers();
    }

    await expect.poll(() => search.mock.calls.map(([query]) => query)).toEqual(['cat']);
  });

  test('can search an external service again once a file has been downloaded', async () => {
    // Served from memory, so the files can be downloaded
    const [a, b] = ['a.png', 'b.png'].map((fileName) => {
      const url = URL.createObjectURL(new File([fileName], fileName, { type: 'image/png' }));

      onTestFinished(() => URL.revokeObjectURL(url));

      return createMockExternalAsset({ fileName, asset: { previewURL: url, downloadURL: url } });
    });

    const { onSelect } = await renderDialog(
      {},
      {
        hotlinking: false,
        list: vi.fn().mockResolvedValue([a]),
        search: vi.fn().mockResolvedValue([b]),
      },
    );

    const dialog = page.getByRole('dialog');
    /**
     * Get the option holding the given file, which may not be listed yet.
     * @param {string} name File name.
     * @returns {import('vitest/browser').Locator} Locator.
     */
    const getExternalOption = (name) => dialog.getByRole('option', { name: `images/${name}` });
    const insert = dialog.getByRole('button', { name: 'Insert' });

    await dialog.getByRole('option', { name: 'Test Cloud' }).click();
    await getExternalOption('a.png').click();
    await expect.element(insert).toBeEnabled();

    const searchBar = page.getByRole('searchbox', { name: 'Search for Images' });

    await expect.element(searchBar).toBeEnabled();
    await searchBar.fill('b');

    // The new pick replaces the one hidden by the search
    await getExternalOption('b.png').click();
    await insert.click();
    await vi.waitFor(() => expect(onSelect).toHaveBeenCalledTimes(1));
    expect(onSelect.mock.calls[0][0].map((/** @type {{ url: string }} */ { url }) => url)).toEqual([
      b.downloadURL,
    ]);
  });

  test('has the view switcher control an element that exists even without an asset list', async () => {
    // The radio group is only rendered on a large screen
    env.isLargeScreen = true;
    onTestFinished(() => {
      env.isLargeScreen = false;
    });

    await renderDialog();
    await waitForGrid(2);

    const viewSwitcher = page.getByRole('radiogroup', { name: 'Switch View' });

    /**
     * Get the element the view switcher controls.
     * @returns {HTMLElement | null} Element.
     */
    const getControlled = () =>
      document.getElementById(viewSwitcher.element().getAttribute('aria-controls') ?? '');

    expect(getControlled()).toContainElement(document.querySelector('#select-assets-grid'));

    // No matching files
    await page.getByRole('searchbox', { name: 'Search for Images' }).fill('nothing');
    await expect.element(page.getByText('No files found.')).toBeVisible();
    expect(document.querySelector('#select-assets-grid')).toBeNull();
    expect(getControlled()).toContainElement(page.getByText('No files found.').element());

    // No files on the cloud storage service
    await page.getByRole('option', { name: 'Test Cloud' }).click();
    await expect.element(page.getByRole('alert')).toHaveTextContent('No files found.');
    expect(document.querySelector('#select-assets-grid')).toBeNull();
    expect(getControlled()).toContainElement(page.getByRole('alert').element());
  });

  test('accepts a URL', async () => {
    const { onSelect } = await renderDialog({ kind: undefined });
    const dialog = page.getByRole('dialog', { name: 'Select File' });

    // Files of any kind are listed
    await expect.element(dialog.getByRole('listbox', { name: 'Available Files' })).toBeVisible();
    await dialog.getByRole('option', { name: 'Enter URL' }).click();
    await expect.element(dialog.getByText('Enter URL of the file:')).toBeInTheDocument();

    // The prompt names the input
    await dialog
      .getByRole('textbox', { name: 'Enter URL of the file:' })
      .fill(' https://example.com/x.pdf ');
    await dialog.getByRole('button', { name: 'Insert' }).click();

    await vi.waitFor(() =>
      expect(onSelect).toHaveBeenCalledWith([{ url: 'https://example.com/x.pdf' }]),
    );
  });

  test('asks for the URL of an image, and needs one to insert', async () => {
    const { props } = await renderDialog({ canEnterURL: false });
    const dialog = page.getByRole('dialog', { name: 'Select Image' });

    // The URL entry can be turned off
    expect(dialog.getByRole('option', { name: 'Enter URL' }).elements()).toHaveLength(0);

    props.canEnterURL = true;
    await dialog.getByRole('option', { name: 'Enter URL' }).click();
    await expect.element(dialog.getByText('Enter URL of the image:')).toBeInTheDocument();

    const insert = dialog.getByRole('button', { name: 'Insert' });

    await dialog
      .getByRole('textbox', { name: 'Enter URL of the image:' })
      .fill('https://example.com/x.png');
    await expect.element(insert).toBeEnabled();
    await dialog.getByRole('textbox').fill(' ');
    await expect.element(insert).toBeDisabled();
  });

  test('selects the entered URL again on coming back from another location', async () => {
    const { onSelect } = await renderDialog();
    const dialog = page.getByRole('dialog', { name: 'Select Image' });
    const insert = dialog.getByRole('button', { name: 'Insert' });

    await dialog.getByRole('option', { name: 'Enter URL' }).click();
    await dialog
      .getByRole('textbox', { name: 'Enter URL of the image:' })
      .fill('https://example.com/x.png');
    await expect.element(insert).toBeEnabled();

    // Nothing is selected in the repository folder
    await dialog.getByRole('option', { name: 'Global Assets' }).click();
    await expect.element(insert).toBeDisabled();

    // The URL is still in the text box, and selected again
    await dialog.getByRole('option', { name: 'Enter URL' }).click();
    await expect.element(dialog.getByRole('textbox')).toHaveValue('https://example.com/x.png');
    await expect.element(insert).toBeEnabled();
    await insert.click();

    await vi.waitFor(() =>
      expect(onSelect).toHaveBeenCalledWith([{ url: 'https://example.com/x.png' }]),
    );
  });

  describe('retrieving the file at the URL', () => {
    const url = 'https://example.com/photos/cat.png';

    /**
     * Open the Enter URL location and enter the URL.
     * @param {string} [value] URL to enter.
     * @returns {Promise<import('vitest/browser').Locator>} Dialog.
     */
    const enterURL = async (value = url) => {
      const dialog = page.getByRole('dialog', { name: 'Select Image' });

      await dialog.getByRole('option', { name: 'Enter URL' }).click();
      await dialog.getByRole('textbox', { name: 'Enter URL of the image:' }).fill(value);

      return dialog;
    };

    test('adds the file to the default folder and selects it', async () => {
      const file = await createMockImageFile({ name: 'cat.png' });
      /**
       * Resolve the pending retrieval.
       * @type {(value: any) => void}
       */
      let resolve = () => {};

      vi.mocked(retrieveFileFromURL).mockImplementation(
        () =>
          new Promise((r) => {
            resolve = r;
          }),
      );

      const { onSelect } = await renderDialog({ draft: { originalEntry: undefined, files: {} } });

      await waitForGrid(2);

      const dialog = await enterURL('example.com/cat.png');
      const button = dialog.getByRole('button', { name: 'Retrieve if Possible' });

      // Only an absolute HTTP(S) URL can be retrieved, while any URL can be inserted as is
      await expect.element(button).toBeDisabled();
      await expect.element(dialog.getByRole('button', { name: 'Insert' })).toBeEnabled();

      await dialog.getByRole('textbox', { name: 'Enter URL of the image:' }).fill(url);
      await button.click();
      await expect.element(dialog.getByRole('status')).toHaveTextContent('Retrieving…');
      await expect.element(button).toBeDisabled();
      expect(retrieveFileFromURL).toHaveBeenCalledWith({
        url,
        kind: 'image',
        maxSize: expect.any(Number),
        signal: expect.any(AbortSignal),
      });

      resolve({ file });

      // The default folder is shown, with the new file listed first and selected
      await expect
        .element(dialog.getByRole('option', { name: 'Global Assets' }))
        .toHaveAttribute('aria-selected', 'true');
      await waitForGrid(3);
      await expect
        .element(
          page.elementLocator(
            /** @type {HTMLElement} */ (
              document.querySelector('#select-assets-grid [role="option"]')
            ),
          ),
        )
        .toHaveAttribute('aria-selected', 'true');

      await dialog.getByRole('button', { name: 'Insert' }).click();
      await vi.waitFor(() =>
        expect(onSelect).toHaveBeenCalledWith([
          { file, folder: globalAssetFolder.current, subfolderPath: '', replace: false },
        ]),
      );
    });

    test('selects the URL again if the user declines to replace a file', async () => {
      vi.mocked(retrieveFileFromURL).mockResolvedValue({
        file: await createMockImageFile({ name: 'a.png' }),
      });

      const { onSelect } = await renderDialog({ draft: { originalEntry: undefined, files: {} } });

      await waitForGrid(2);

      const dialog = await enterURL();

      await dialog.getByRole('button', { name: 'Retrieve if Possible' }).click();
      await expect.poll(() => !!duplicatesRequest.current).toBe(true);
      duplicatesRequest.current?.respond(undefined);
      await expect.poll(() => !!duplicatesRequest.current).toBe(false);

      await expect
        .element(dialog.getByRole('option', { name: 'Enter URL' }))
        .toHaveAttribute('aria-selected', 'true');
      await dialog.getByRole('button', { name: 'Insert' }).click();
      await vi.waitFor(() => expect(onSelect).toHaveBeenCalledWith([{ url }]));
    });

    test('tells why the file couldn’t be retrieved, and still takes the URL', async () => {
      vi.mocked(retrieveFileFromURL).mockResolvedValue({ error: 'network' });

      const { onSelect } = await renderDialog();
      const dialog = await enterURL();

      await dialog.getByRole('button', { name: 'Retrieve if Possible' }).click();
      await expect
        .element(dialog.getByRole('alert'))
        .toMatchTextContent(/probably because its server doesn’t allow it/);
      await expect.element(dialog.getByRole('status')).toHaveTextContent('');
      await expect
        .element(dialog.getByRole('option', { name: 'Enter URL' }))
        .toHaveAttribute('aria-selected', 'true');

      // A file of another kind gets a message of its own
      vi.mocked(retrieveFileFromURL).mockResolvedValue({ error: 'type' });
      await dialog.getByRole('button', { name: 'Retrieve if Possible' }).click();
      await expect
        .element(dialog.getByRole('alert'))
        .toMatchTextContent('The URL doesn’t point to an image.');

      // Editing the URL clears the message
      await dialog.getByRole('textbox', { name: 'Enter URL of the image:' }).fill(`${url}?v=2`);
      expect(dialog.getByRole('alert').elements()).toHaveLength(0);

      await dialog.getByRole('button', { name: 'Insert' }).click();
      await vi.waitFor(() => expect(onSelect).toHaveBeenCalledWith([{ url: `${url}?v=2` }]));
    });

    test('cancels the retrieval once the URL is changed', async () => {
      /** @type {AbortSignal | undefined} */
      let signal;
      /**
       * Resolve the pending retrieval.
       * @type {(value: any) => void}
       */
      let resolve = () => {};

      vi.mocked(retrieveFileFromURL).mockImplementation(
        (args) =>
          new Promise((r) => {
            signal = args.signal;
            resolve = r;
          }),
      );

      await renderDialog();

      const dialog = await enterURL();

      await dialog.getByRole('button', { name: 'Retrieve if Possible' }).click();
      await expect.element(dialog.getByRole('status')).toHaveTextContent('Retrieving…');

      await dialog.getByRole('textbox', { name: 'Enter URL of the image:' }).fill(`${url}?v=2`);
      expect(signal?.aborted).toBe(true);
      await expect.element(dialog.getByRole('status')).toHaveTextContent('');

      // The late result is ignored
      resolve({ error: 'aborted' });
      await sleep(100);
      expect(dialog.getByRole('alert').elements()).toHaveLength(0);
      await expect
        .element(dialog.getByRole('button', { name: 'Retrieve if Possible' }))
        .toBeEnabled();
    });

    test('uploads the file to the cloud storage service files are dropped to', async () => {
      const file = await createMockImageFile({ name: 'cat.png' });

      const upload = vi.fn(async (/** @type {File[]} */ files) =>
        files.map((f) => createMockExternalAsset({ fileName: f.name })),
      );

      vi.mocked(retrieveFileFromURL).mockResolvedValue({ file });

      await renderDialog(
        {
          assetLibraryFolderMap: { global: { folder: globalAssetFolder.current, enabled: false } },
          draft: { originalEntry: undefined, files: {} },
        },
        { list: vi.fn().mockResolvedValue([]), upload },
      );

      const dialog = await enterURL();

      await dialog.getByRole('button', { name: 'Retrieve if Possible' }).click();
      await expect
        .element(dialog.getByRole('option', { name: 'Test Cloud' }))
        .toHaveAttribute('aria-selected', 'true');
      await vi.waitFor(() => expect(upload).toHaveBeenCalledWith([file], expect.anything()));
    });

    test('isn’t offered when it’s unclear where the file would go', async () => {
      await renderDialog({}, { upload: vi.fn() });

      const dialog = await enterURL();

      expect(dialog.getByRole('button', { name: 'Retrieve if Possible' }).elements()).toHaveLength(
        0,
      );
    });
  });

  describe('creating an image', () => {
    /**
     * Generate a QR code in the QR Code panel, and proceed.
     * @returns {Promise<import('vitest/browser').Locator>} Dialog.
     */
    const createQRCode = async () => {
      const dialog = page.getByRole('dialog', { name: 'Select Image' });

      await dialog.getByRole('option', { name: 'QR Code' }).click();
      await expect.element(dialog.getByRole('button', { name: 'Insert' })).toBeDisabled();
      await dialog.getByRole('textbox', { name: /QR code/ }).fill('https://example.com');
      await dialog.getByRole('button', { name: 'Generate' }).click();
      await dialog.getByRole('button', { name: 'Done' }).click();

      return dialog;
    };

    test('adds the image to the default folder and selects it', async () => {
      const { onSelect } = await renderDialog({ draft: { originalEntry: undefined, files: {} } });

      await waitForGrid(2);

      const dialog = await createQRCode();

      await expect
        .element(dialog.getByRole('option', { name: 'Global Assets' }))
        .toHaveAttribute('aria-selected', 'true');
      await waitForGrid(3);
      // The focus moves on to the file list
      await expect.poll(() => document.activeElement?.closest('#select-assets-grid')).toBeTruthy();
      await dialog.getByRole('button', { name: 'Insert' }).click();
      await vi.waitFor(() =>
        expect(onSelect).toHaveBeenCalledWith([
          {
            file: expect.objectContaining({ type: 'image/svg+xml' }),
            folder: globalAssetFolder.current,
            subfolderPath: '',
            replace: false,
          },
        ]),
      );
    });

    test('shows where the image has gone in the drop-down list on a small screen', async () => {
      env.isSmallScreen = true;
      await renderDialog({
        draft: { originalEntry: undefined, files: {} },
        enabledCloudServiceEntries: [],
      });

      const dialog = page.getByRole('dialog', { name: 'Select Image' });
      const locations = dialog.getByRole('combobox', { name: 'Locations' });

      await locations.click();
      await page.getByRole('option', { name: 'QR Code' }).click();
      await expect.element(locations).toMatchTextContent('QR Code');
      await dialog.getByRole('textbox', { name: /QR code/ }).fill('https://example.com');
      await dialog.getByRole('button', { name: 'Generate' }).click();
      await dialog.getByRole('button', { name: 'Done' }).click();
      await expect.element(locations).toMatchTextContent('Global Assets');
    });

    test('converts a generated image to a format the field accepts', async () => {
      const canvas = new OffscreenCanvas(10, 10);

      canvas.getContext('2d')?.fillRect(0, 0, 10, 10);

      const blob = await canvas.convertToBlob({ type: 'image/webp' });

      vi.spyOn(window, 'fetch').mockResolvedValueOnce(
        Response.json({ data: [{ b64_json: (await blob.bytes()).toBase64() }] }),
      );
      prefs.apiKeys = { openai: `sk-${'a'.repeat(48)}` };

      const { onSelect } = await renderDialog({
        draft: { originalEntry: undefined, files: {} },
        accept: 'image/png',
      });

      const dialog = page.getByRole('dialog', { name: 'Select Image' });

      await dialog.getByRole('option', { name: 'AI', exact: true }).click();
      await dialog.getByRole('textbox', { name: 'Describe the image you want' }).fill('A cat');
      await dialog.getByRole('button', { name: 'Generate' }).click();
      await dialog.getByRole('button', { name: 'Done' }).click();
      await dialog.getByRole('button', { name: 'Insert' }).click();
      await vi.waitFor(() =>
        expect(onSelect).toHaveBeenCalledWith([
          expect.objectContaining({ file: expect.objectContaining({ type: 'image/png' }) }),
        ]),
      );
    });

    test('shows the image even if a search has been made', async () => {
      await renderDialog({ draft: { originalEntry: undefined, files: {} } });
      await waitForGrid(2);
      await page.getByRole('searchbox', { name: 'Search for Images' }).fill('b.png');
      await waitForGrid(1);
      await createQRCode();
      await waitForGrid(3);
    });

    describe('with a file with the same name', () => {
      beforeEach(() => {
        const name = 'qr-code-20261216-120000.svg';

        vi.mocked(getTimestampFileName).mockReturnValue(name.replace('qr-code-', ''));
        setAssets([
          createMockAsset({
            name,
            file: new File(['<svg/>'], name, { type: 'image/svg+xml' }),
            asset: { kind: 'image', folder: globalAssetFolder.current },
          }),
        ]);
      });

      test('keeps the image if the user declines to replace the file', async () => {
        await renderDialog({ draft: { originalEntry: undefined, files: {} } });
        await waitForGrid(1);

        const dialog = await createQRCode();

        await expect.poll(() => !!duplicatesRequest.current).toBe(true);
        duplicatesRequest.current?.respond(undefined);

        await expect
          .element(dialog.getByRole('option', { name: 'QR Code' }))
          .toHaveAttribute('aria-selected', 'true');
        await expect.element(dialog.getByRole('img', { name: 'QR Code Preview' })).toBeVisible();
        await expect.element(dialog.getByRole('button', { name: 'Done' })).toBeEnabled();
      });

      test('does nothing if the dialog is closed before the user answers', async () => {
        const { props } = await renderDialog({ draft: { originalEntry: undefined, files: {} } });

        await waitForGrid(1);

        const dialog = await createQRCode();

        await expect.poll(() => !!duplicatesRequest.current).toBe(true);
        props.open = false;
        await expect.element(dialog).not.toBeInTheDocument();
        duplicatesRequest.current?.respond(true);
        await expect.poll(() => !!duplicatesRequest.current).toBe(false);
        await sleep(100);

        // The image is gone
        props.open = true;
        await dialog.getByRole('option', { name: 'Global Assets' }).click();
        await waitForGrid(1);
        await expect.element(dialog.getByRole('button', { name: 'Insert' })).toBeDisabled();
        await dialog.getByRole('option', { name: 'QR Code' }).click();
        await expect.element(dialog.getByRole('textbox', { name: /QR code/ })).toHaveValue('');
      });
    });

    describe('with a cloud storage service only', () => {
      const props = {
        assetLibraryFolderMap: { global: { folder: undefined, enabled: false } },
        draft: { originalEntry: undefined, files: {} },
      };

      test('goes back to the image if the upload fails', async () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => {});

        const upload = vi
          .fn(async (/** @type {File[]} */ files) =>
            files.map((f) => createMockExternalAsset({ fileName: f.name })),
          )
          .mockRejectedValueOnce(new Error('offline'));

        await renderDialog(props, { upload });

        const dialog = await createQRCode();

        await expect
          .element(dialog.getByRole('option', { name: 'QR Code' }))
          .toHaveAttribute('aria-selected', 'true');
        await expect.element(dialog.getByRole('img', { name: 'QR Code Preview' })).toBeVisible();
        expect(upload).toHaveBeenCalledOnce();
        expect(error).toHaveBeenCalled();

        // Try again
        await dialog.getByRole('button', { name: 'Done' }).click();
        await expect.element(dialog.getByRole('button', { name: 'Insert' })).toBeEnabled();
        await expect
          .element(dialog.getByRole('option', { name: 'Test Cloud' }))
          .toHaveAttribute('aria-selected', 'true');
        expect(upload).toHaveBeenCalledTimes(2);
        await dialog.getByRole('option', { name: 'QR Code' }).click();
        await expect.element(dialog.getByRole('textbox', { name: /QR code/ })).toHaveValue('');
      });

      test('stays on the location the user has moved to in the meantime', async () => {
        const { promise, reject } = /** @type {PromiseWithResolvers<any>} */ (
          Promise.withResolvers()
        );

        vi.spyOn(console, 'error').mockImplementation(() => {});

        const upload = vi.fn(() => promise);

        await renderDialog(props, { upload });

        const dialog = await createQRCode();

        await vi.waitFor(() => expect(upload).toHaveBeenCalled());
        await dialog.getByRole('option', { name: 'Enter URL' }).click();
        reject(new Error('offline'));
        await sleep(100);
        await expect
          .element(dialog.getByRole('option', { name: 'Enter URL' }))
          .toHaveAttribute('aria-selected', 'true');
      });
    });

    test('keeps the URL entered while the image is being uploaded', async () => {
      const url = 'https://example.com/photos/cat.png';

      const { promise, resolve } = /** @type {PromiseWithResolvers<any>} */ (
        Promise.withResolvers()
      );

      const upload = vi.fn(() => promise);

      const { onSelect } = await renderDialog(
        {
          assetLibraryFolderMap: { global: { folder: undefined, enabled: false } },
          draft: { originalEntry: undefined, files: {} },
        },
        { upload },
      );

      const dialog = await createQRCode();

      await vi.waitFor(() => expect(upload).toHaveBeenCalled());
      await dialog.getByRole('option', { name: 'Enter URL' }).click();
      await dialog.getByRole('textbox', { name: 'Enter URL of the image:' }).fill(url);
      resolve([createMockExternalAsset({ fileName: 'qr-code.svg' })]);
      await sleep(100);
      await dialog.getByRole('button', { name: 'Insert' }).click();
      await vi.waitFor(() => expect(onSelect).toHaveBeenCalledWith([{ url }]));
    });

    test('doesn’t turn the camera on again once the dialog is opened again', async () => {
      const getUserMedia = vi
        .spyOn(navigator.mediaDevices, 'getUserMedia')
        .mockRejectedValue(new DOMException('', 'NotAllowedError'));

      const { props } = await renderDialog();
      const dialog = page.getByRole('dialog', { name: 'Select Image' });

      await dialog.getByRole('option', { name: 'Camera' }).click();
      await expect.element(dialog.getByRole('button', { name: 'Try Again' })).toBeVisible();
      await dialog.getByRole('button', { name: 'Cancel' }).click();
      await expect.element(dialog).not.toBeInTheDocument();

      props.open = true;
      await expect
        .element(dialog.getByRole('option', { name: 'Global Assets' }))
        .toHaveAttribute('aria-selected', 'true');
      expect(getUserMedia).toHaveBeenCalledOnce();
    });

    test('isn’t offered if the field turns it off', async () => {
      await renderDialog({
        fieldConfig: {
          name: 'image',
          widget: 'image',
          media_libraries: { image_creation: false },
        },
      });
      await waitForGrid(2);
      expect(page.getByRole('option', { name: 'QR Code' }).elements()).toHaveLength(0);
    });
  });

  test('lists the assets on a cloud storage service', async () => {
    const list = vi.fn().mockResolvedValue([createMockExternalAsset({ fileName: 'cloud.png' })]);
    const { onSelect } = await renderDialog({}, { list });
    const dialog = page.getByRole('dialog');

    await dialog.getByRole('option', { name: 'Test Cloud' }).click();
    await waitForGrid(1);
    expect(list).toHaveBeenCalledWith(expect.objectContaining({ kind: 'image' }));

    await getOption('images/cloud.png').click();
    await dialog.getByRole('button', { name: 'Insert' }).click();

    await vi.waitFor(() =>
      expect(onSelect).toHaveBeenCalledWith([
        { url: 'https://cdn.example.com/images/cloud.png', credit: undefined },
      ]),
    );
  });

  describe('with a cloud storage prefix made of an entry field', () => {
    const fieldConfig = {
      name: 'image',
      widget: 'image',
      media_libraries: { test_cloud: { prefix: '{{fields.release}}/' } },
    };

    test('lists the folder of the entry', async () => {
      const list = vi.fn().mockResolvedValue([]);

      await renderDialog(
        {
          fieldConfig,
          draft: {
            collection: { _type: 'entry', name: 'posts', _i18n: { defaultLocale: 'en-US' } },
            currentValues: { 'en-US': { release: 12 } },
            files: {},
          },
          locale: 'en-US',
        },
        { list },
      );

      await page.getByRole('dialog').getByRole('option', { name: 'Test Cloud' }).click();

      await vi.waitFor(() =>
        expect(list).toHaveBeenCalledWith(
          expect.objectContaining({
            fieldConfig: expect.objectContaining({
              media_libraries: { test_cloud: { prefix: '12/' } },
            }),
          }),
        ),
      );
    });

    test('asks for the value first, without touching the service', async () => {
      const list = vi.fn().mockResolvedValue([]);

      await renderDialog({ fieldConfig }, { list, upload: vi.fn() });

      const dialog = page.getByRole('dialog');

      await dialog.getByRole('option', { name: 'Test Cloud' }).click();

      await expect
        .element(dialog.getByRole('alert'))
        .toMatchTextContent('Fill in the fields this location depends on');
      await expect.element(dialog.getByRole('button', { name: 'Upload' })).not.toBeInTheDocument();
      expect(list).not.toHaveBeenCalled();
    });

    test('leaves pending files out once closed, so they don’t go up later', async () => {
      const upload = vi.fn();
      const pendingFiles = [await createMockImageFile({ name: 'pending.png' })];

      const { props, onClose } = await renderDialog(
        {
          fieldConfig,
          pendingFiles,
          assetLibraryFolderMap: { global: { folder: globalAssetFolder.current, enabled: false } },
        },
        { upload },
      );

      await expect.element(page.getByRole('dialog').getByRole('alert')).toBeInTheDocument();
      expect(props.pendingFiles).toHaveLength(1);

      await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
      await vi.waitFor(() => expect(onClose).toHaveBeenCalledOnce());
      expect(props.pendingFiles).toEqual([]);
      expect(upload).not.toHaveBeenCalled();
    });
  });

  test('creates a folder on a cloud storage service that has folders', async () => {
    const createFolder = vi.fn().mockResolvedValue(undefined);

    const browse = vi.fn().mockResolvedValue({
      assets: [createMockExternalAsset({ fileName: 'cloud.png' })],
      folders: [],
    });

    await renderDialog({}, { list: vi.fn(), browse, createFolder });

    const dialog = page.getByRole('dialog');

    // The button is for the repository folder until a cloud service is picked
    await expect.element(dialog.getByRole('button', { name: 'New Folder' })).toBeInTheDocument();
    await dialog.getByRole('option', { name: 'Test Cloud' }).click();
    await expect
      .element(page.getByRole('listbox', { name: 'Folders' }))
      .toMatchTextContent('images');
    await dialog.getByRole('button', { name: 'New Folder' }).click();

    const nameDialog = page.getByRole('dialog', { name: 'New Folder' });

    await expect.element(nameDialog).toMatchTextContent('created in “\u2068Test Cloud\u2069”');
    await nameDialog.getByRole('textbox').fill('docs');
    await nameDialog.getByRole('button', { name: 'Create' }).click();

    await vi.waitFor(() => expect(createFolder).toHaveBeenCalledWith('docs', expect.anything()));
    await expect
      .element(page.getByRole('listbox', { name: 'Folders' }))
      .toMatchTextContent(/docs.*images/);
  });

  test('uploads pending files to a cloud storage service on a small screen', async () => {
    const upload = vi.fn(async (/** @type {File[]} */ files) =>
      files.map((f) => createMockExternalAsset({ fileName: f.name })),
    );

    env.isSmallScreen = true;
    await renderDialog(
      {
        assetLibraryFolderMap: { global: { folder: undefined, enabled: false } },
        pendingFiles: [await createMockImageFile({ name: 'pending.png' })],
      },
      { upload },
    );
    await expect.poll(() => upload.mock.calls.length).toBe(1);
  });

  test('shows the credit for a stock photo service', async () => {
    await renderDialog();

    await page.getByRole('option', { name: 'Lorem Picsum' }).click();

    await expect
      .element(page.getByRole('link', { name: 'Photos provided by \u2068Lorem Picsum\u2069' }))
      .toHaveAttribute('href', 'https://picsum.photos/');
    // Picsum supports no search
    expect(page.getByRole('searchbox').elements()).toHaveLength(0);
  });

  test('shows the credit for a stock photo service once its API key is set', async () => {
    await initTestConfig({ media_libraries: { stock_assets: { providers: ['pexels'] } } });
    await renderDialog();

    await page.getByRole('option', { name: 'Pexels' }).click();
    await expect.element(page.getByRole('textbox', { name: /API Key/ })).toBeVisible();
    expect(page.getByRole('link', { name: /Photos provided by/ }).elements()).toHaveLength(0);

    prefs.apiKeys = { pexels: 'key' };
    await expect
      .element(page.getByRole('link', { name: 'Photos provided by \u2068Pexels\u2069' }))
      .toBeVisible();
  });

  test('shows no credit for a stock photo service that doesn’t ask for one', async () => {
    const { picsum } = allStockAssetProviders;

    allStockAssetProviders.picsum = { ...picsum, showServiceLink: false };

    try {
      await renderDialog();

      await page.getByRole('option', { name: 'Lorem Picsum' }).click();
      await expect
        .element(page.getByRole('option', { name: 'Lorem Picsum' }))
        .toHaveAttribute('aria-selected', 'true');
      expect(page.getByRole('link', { name: /Photos provided by/ }).elements()).toHaveLength(0);
    } finally {
      allStockAssetProviders.picsum = picsum;
    }
  });

  test('leaves out the disabled folders, the stock photos and the view switcher', async () => {
    await initTestConfig({ media_libraries: { stock_assets: { providers: [] } } });
    selectAssetsView.current = undefined;

    await renderDialog({
      assetLibraryFolderMap: {
        global: { folder: globalAssetFolder.current, enabled: true },
        entry: { folder: undefined, enabled: false },
      },
    });

    const dialog = page.getByRole('dialog');

    await expect.element(dialog.getByRole('option', { name: 'Global Assets' })).toBeVisible();
    expect(dialog.getByRole('option', { name: 'Entry Assets' }).elements()).toHaveLength(0);
    expect(dialog.getByRole('group', { name: 'Stock Photos' }).elements()).toHaveLength(0);
    expect(dialog.getByRole('button', { name: /View/ }).elements()).toHaveLength(0);
  });

  test('adds dropped files as unsaved assets', async () => {
    const { onSelect } = await renderDialog();
    const dialog = page.getByRole('dialog');

    await waitForGrid(2);

    const file = await createMockImageFile({ name: 'new.png' });

    dropFiles([file]);

    // The new asset is listed first and selected
    await waitForGrid(3);
    await expect
      .element(
        page.elementLocator(
          /** @type {HTMLElement} */ (
            document.querySelector('#select-assets-grid [role="option"]')
          ),
        ),
      )
      .toHaveAttribute('aria-selected', 'true');
    await expect.element(page.getByText('Unsaved')).toBeInTheDocument();

    await dialog.getByRole('button', { name: 'Insert' }).click();

    await vi.waitFor(() =>
      expect(onSelect).toHaveBeenCalledWith([
        { file, folder: globalAssetFolder.current, subfolderPath: '', replace: false },
      ]),
    );
    // The very same `File` object is passed on, not a clone that would have to be read again
    expect(onSelect.mock.calls[0][0][0].file).toBe(file);
  });

  test('lists only the existing files of the accepted types, but any dropped file', async () => {
    const { onSelect } = await renderDialog({
      kind: undefined,
      accept: '.txt',
      fieldConfig: { name: 'file', widget: 'file', accept: '.txt' },
    });

    const dialog = page.getByRole('dialog', { name: 'Select File' });

    // An existing file is never transformed, so one of another type can’t be used
    await waitForGrid(1);
    await expect.element(getOption(assets[2].path)).toBeInTheDocument();

    // A dropped file is only checked once inserted and processed, as a transformation can change
    // its format, so it’s listed and selected anyway
    const file = await createMockImageFile({ name: 'kite.png' });

    dropFiles([file]);
    await waitForGrid(2);
    await dialog.getByRole('button', { name: 'Insert' }).click();
    await vi.waitFor(() =>
      expect(onSelect).toHaveBeenCalledWith([
        { file, folder: globalAssetFolder.current, subfolderPath: '', replace: false },
      ]),
    );
  });

  test('lists a dropped file of another kind in the Select Image dialog', async () => {
    await renderDialog({ accept: 'image/png' });
    await waitForGrid(2);
    dropFiles([new File(['x'], 'notes.txt', { type: 'text/plain' })]);
    await waitForGrid(3);
  });

  test('ignores the unsaved assets of an earlier draft state that are read late', async () => {
    const draft = $state({ originalEntry: undefined, files: /** @type {any} */ ({}) });
    /** @type {((assets: any[]) => void)[]} */
    const resolvers = [];

    onTestFinished(() => {
      vi.mocked(getUnsavedAssets).mockReset();
    });
    // Read the draft’s files synchronously like the real function, so their changes are tracked
    vi.mocked(getUnsavedAssets).mockImplementation(({ draft: _draft }) => {
      void Object.keys(_draft.files);

      return new Promise((resolve) => {
        resolvers.push(resolve);
      });
    });

    await renderDialog({ draft });
    await vi.waitFor(() => expect(resolvers).toHaveLength(1));
    // The draft’s files change, and the reads are answered in reverse order
    draft.files['blob:a'] = { file: new File(['a'], 'a.png'), folder: globalAssetFolder.current };
    await vi.waitFor(() => expect(resolvers).toHaveLength(2));
    resolvers[1]([{ name: 'latest.png' }]);
    await vi.waitFor(() =>
      expect(vi.mocked(listAssets).mock.lastCall?.[0].unsavedAssets).toEqual([
        { name: 'latest.png' },
      ]),
    );
    resolvers[0]([{ name: 'stale.png' }]);
    await sleep(50);

    expect(vi.mocked(listAssets).mock.lastCall?.[0].unsavedAssets).toEqual([
      { name: 'latest.png' },
    ]);
  });

  test('releases the URLs of dropped files when closed, but not the draft’s', async () => {
    const createObjectURL = vi.spyOn(URL, 'createObjectURL');
    const revokeObjectURL = vi.spyOn(URL, 'revokeObjectURL');

    try {
      // An unsaved file already picked for the entry, whose blob URL is the field value
      const pending = await createMockImageFile({ name: 'pending.png' });
      const draftURL = URL.createObjectURL(pending);

      const { onClose } = await renderDialog({
        draft: {
          originalEntry: undefined,
          files: { [draftURL]: { file: pending, folder: globalAssetFolder.current } },
        },
      });

      const dialog = page.getByRole('dialog');

      await waitForGrid(3);

      const file = await createMockImageFile({ name: 'new.png', width: 5 });

      dropFiles([file]);
      await waitForGrid(4);

      const droppedURL =
        createObjectURL.mock.results[
          createObjectURL.mock.calls.findIndex(([blob]) => blob === file)
        ]?.value;

      expect(droppedURL).toMatch(/^blob:/);

      // The tiles are removed along with the dialog, and the draft’s URL has to survive that
      // @see https://github.com/sveltia/sveltia-cms/issues/1030
      await dialog.getByRole('button', { name: 'Cancel' }).click();
      await vi.waitFor(() => expect(onClose).toHaveBeenCalledOnce());
      await expect.poll(() => revokeObjectURL.mock.calls.flat()).toContain(droppedURL);
      await sleep(100);
      expect(revokeObjectURL.mock.calls.flat()).not.toContain(draftURL);
    } finally {
      createObjectURL.mockRestore();
      revokeObjectURL.mockRestore();
    }
  });

  test('asks whether to replace a dropped file that already exists', async () => {
    const { onSelect } = await renderDialog();
    const dialog = page.getByRole('dialog');

    await waitForGrid(2);

    // A file with the same content as one already dropped is ignored
    const [image, copy] = await Promise.all([
      createMockImageFile({ name: 'new.png' }),
      createMockImageFile({ name: 'copy.png' }),
    ]);

    dropFiles([image, copy]);
    await waitForGrid(3);
    dropFiles([image]);
    await sleep(100);
    expect(document.querySelectorAll('#select-assets-grid [role="option"]')).toHaveLength(3);

    // A file with the same name as a listed asset needs confirmation, which can be declined
    const duplicate = await createMockImageFile({ name: 'a.png', width: 5 });

    dropFiles([duplicate]);
    await expect.poll(() => !!duplicatesRequest.current).toBe(true);
    duplicatesRequest.current?.respond(undefined);
    await expect.poll(() => !!duplicatesRequest.current).toBe(false);
    await sleep(100);
    expect(document.querySelectorAll('#select-assets-grid [role="option"]')).toHaveLength(3);

    dropFiles([duplicate]);
    await expect.poll(() => !!duplicatesRequest.current).toBe(true);
    duplicatesRequest.current?.respond(true);
    // The new file takes the place of the existing asset in the list
    await expect.poll(() => document.querySelectorAll('.unsaved').length).toBe(1);
    await waitForGrid(3);

    await dialog.getByRole('button', { name: 'Insert' }).click();
    await vi.waitFor(() =>
      expect(onSelect).toHaveBeenCalledWith([
        { file: duplicate, folder: globalAssetFolder.current, subfolderPath: '', replace: true },
      ]),
    );
  });

  test('selects the pending file when the same file is dropped', async () => {
    // A file already picked for another field whose folder has the same path
    const pending = await createMockImageFile({ name: 'pending.png' });
    const pendingFolder = { ...globalAssetFolder.current, collectionName: 'posts' };
    const draftURL = URL.createObjectURL(pending);

    const { onSelect } = await renderDialog({
      draft: {
        originalEntry: undefined,
        files: { [draftURL]: { file: pending, folder: pendingFolder } },
      },
    });

    const dialog = page.getByRole('dialog');

    await waitForGrid(3);

    // The file isn’t listed twice, and the pending one is selected
    dropFiles([pending, pending]);
    await expect.element(dialog.getByRole('button', { name: 'Insert' })).toBeEnabled();
    expect(document.querySelectorAll('#select-assets-grid [role="option"]')).toHaveLength(3);
    expect(
      document.querySelectorAll('#select-assets-grid [role="option"][aria-selected="true"]'),
    ).toHaveLength(1);

    await dialog.getByRole('button', { name: 'Insert' }).click();
    await vi.waitFor(() =>
      expect(onSelect).toHaveBeenCalledWith([
        { file: pending, folder: pendingFolder, subfolderPath: '', replace: false },
      ]),
    );
  });

  test('adds identical files dropped together once', async () => {
    const { onSelect } = await renderDialog({ multiple: true });
    const dialog = page.getByRole('dialog');

    await waitForGrid(2);

    const image = await createMockImageFile({ name: 'new.png' });
    const copy = new File([await image.arrayBuffer()], 'copy.png', { type: image.type });
    /** @type {typeof import('$lib/services/contents/fields/file/process')} */
    const actual = await vi.importActual('$lib/services/contents/fields/file/process');

    // The first file is still being added when the copy is checked
    vi.mocked(convertFileItemToAsset).mockImplementationOnce(async (args) => {
      await sleep(300);

      return actual.convertFileItemToAsset(args);
    });

    dropFiles([image, copy]);
    await waitForGrid(3);
    await expect.element(dialog.getByRole('button', { name: 'Insert' })).toBeEnabled();
    await sleep(400);
    expect(document.querySelectorAll('#select-assets-grid [role="option"]')).toHaveLength(3);

    await dialog.getByRole('button', { name: 'Insert' }).click();
    await vi.waitFor(() =>
      expect(onSelect).toHaveBeenCalledWith([
        { file: image, folder: globalAssetFolder.current, subfolderPath: '', replace: false },
      ]),
    );
  });

  test('uploads the chosen or pending files to the cloud service', async () => {
    const click = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {});

    const upload = vi.fn(async (/** @type {File[]} */ files) =>
      files.map((file) => createMockExternalAsset({ fileName: file.name })),
    );

    try {
      const pending = await createMockImageFile({ name: 'pending.png' });

      // With no folder to choose from, the service that can take the files is selected right away
      const { props } = await renderDialog(
        {
          pendingFiles: [pending],
          assetLibraryFolderMap: { global: { folder: globalAssetFolder.current, enabled: false } },
          draft: { originalEntry: undefined, files: {} },
        },
        { list: vi.fn().mockResolvedValue([]), upload },
      );

      const dialog = page.getByRole('dialog');

      await expect
        .element(dialog.getByRole('option', { name: 'Test Cloud' }))
        .toHaveAttribute('aria-selected', 'true');
      // The pending files are uploaded once the panel is shown
      await vi.waitFor(() => expect(upload).toHaveBeenCalledWith([pending], expect.anything()));
      expect(props.pendingFiles).toEqual([]);

      // The file picker uploads to the service too
      await dialog.getByRole('button', { name: 'Upload' }).click();
      expect(click).toHaveBeenCalledOnce();

      const input = /** @type {HTMLInputElement} */ (click.mock.instances[0]);
      const chosen = await createMockImageFile({ name: 'chosen.png' });
      const dataTransfer = new DataTransfer();

      dataTransfer.items.add(chosen);
      input.files = dataTransfer.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      await vi.waitFor(() => expect(upload).toHaveBeenCalledWith([chosen], expect.anything()));
    } finally {
      click.mockRestore();
    }
  });

  test('opens on the cloud storage service marked as the default', async () => {
    const list = vi.fn().mockResolvedValue([createMockExternalAsset({ fileName: 'cloud.png' })]);

    await renderDialog(
      {
        fieldConfig: {
          name: 'image',
          widget: 'image',
          media_libraries: { test_cloud: { default: true } },
        },
      },
      { list },
    );

    const dialog = page.getByRole('dialog');

    await expect
      .element(dialog.getByRole('option', { name: 'Test Cloud' }))
      .toHaveAttribute('aria-selected', 'true');
    await waitForGrid(1);
    expect(list).toHaveBeenCalled();
  });

  test('selects the first external service when no folder is available', async () => {
    await renderDialog({
      assetLibraryFolderMap: { global: { folder: globalAssetFolder.current, enabled: false } },
    });

    await expect
      .element(page.getByRole('dialog').getByRole('option', { name: 'Lorem Picsum' }))
      .toHaveAttribute('aria-selected', 'true');
  });

  test('reports pending files that no location can take, falling back to a stock photo service', async () => {
    const { props } = await renderDialog({
      assetLibraryFolderMap: { global: { folder: globalAssetFolder.current, enabled: false } },
      enabledCloudServiceEntries: [],
      pendingFiles: [await createMockImageFile({ name: 'pending.png' })],
    });

    await expect
      .element(page.getByRole('dialog').getByRole('option', { name: 'Lorem Picsum' }))
      .toHaveAttribute('aria-selected', 'true');
    await expect.poll(() => getShownToastText('error')).toBe('error Error Upload failed.');
    expect(props.pendingFiles).toEqual([]);
    await waitForToastsToHide();
  });

  test('takes the files dropped on the field to the cloud service once signed in', async () => {
    const upload = vi.fn(async (/** @type {File[]} */ files) =>
      files.map((file) => createMockExternalAsset({ fileName: file.name })),
    );

    // The field renders the dialog closed, and opens it once files are dropped on the field, so
    // the location offered first, Lorem Picsum, was picked before there were files to upload
    const { props } = await renderDialog(
      {
        open: false,
        pendingFiles: [],
        assetLibraryFolderMap: { global: { folder: globalAssetFolder.current, enabled: false } },
        draft: { originalEntry: undefined, files: {} },
      },
      { authType: 'api_key', apiKeyPattern: /^[a-z]+$/, upload },
    );

    const pending = await createMockImageFile({ name: 'pending.png' });

    props.pendingFiles = [pending];
    props.open = true;

    const dialog = page.getByRole('dialog');

    await expect
      .element(dialog.getByRole('option', { name: 'Test Cloud' }))
      .toHaveAttribute('aria-selected', 'true');

    // Nothing is uploaded without the credentials, which the service asks for first
    const input = dialog.getByRole('textbox', { name: /Test Cloud/ });

    await expect.element(input).toBeInTheDocument();
    await expect.element(dialog.getByRole('button', { name: 'Upload' })).toBeDisabled();
    await sleep(100);
    expect(upload).not.toHaveBeenCalled();
    expect(props.pendingFiles).toEqual([pending]);

    await input.fill('secret');
    await vi.waitFor(() =>
      expect(upload).toHaveBeenCalledWith([pending], expect.objectContaining({ apiKey: 'secret' })),
    );
    expect(props.pendingFiles).toEqual([]);
    await expect.element(dialog.getByRole('button', { name: 'Upload' })).toBeEnabled();
  });

  test('leaves the pending files out once another location is picked', async () => {
    const pending = await createMockImageFile({ name: 'pending.png' });

    const { props } = await renderDialog(
      {
        pendingFiles: [pending],
        assetLibraryFolderMap: { global: { folder: globalAssetFolder.current, enabled: false } },
      },
      { authType: 'api_key', apiKeyPattern: /^[a-z]+$/, upload: vi.fn() },
    );

    const dialog = page.getByRole('dialog');

    await expect.element(dialog.getByRole('textbox', { name: /Test Cloud/ })).toBeInTheDocument();
    expect(props.pendingFiles).toEqual([pending]);

    await dialog.getByRole('option', { name: 'Lorem Picsum' }).click();
    expect(props.pendingFiles).toEqual([]);
    // They were meant for the cloud service, so no failure is reported
    expect(getShownToastText('error')).toBeUndefined();
  });

  test('opens the Cloudinary library, and closes once assets are picked', async () => {
    await initTestConfig({
      media_libraries: {
        cloudinary: { config: { cloud_name: 'demo', api_key: '123' } },
      },
    });
    cloudinaryActivated.current = true;
    cloudinaryDialogOpen.current = false;
    vi.spyOn(console, 'debug').mockImplementation(() => {});

    try {
      const { props, onSelect } = await renderDialog({
        enabledCloudServiceEntries: [
          [
            'cloudinary',
            createMockCloudService({
              serviceId: 'cloudinary',
              serviceLabel: 'Cloudinary',
              authType: 'widget',
            }),
          ],
        ],
      });

      const dialog = page.getByRole('dialog');

      await dialog.getByRole('option', { name: 'Cloudinary' }).click();
      expect(cloudinaryDialogOpen.current).toBe(true);

      // Only the widget’s own iframe is listened to, which another component renders
      const widgetFrame = document.createElement('iframe');

      widgetFrame.id = 'cloudinary-iframe';
      document.body.append(widgetFrame);
      onTestFinished(() => widgetFrame.remove());

      window.dispatchEvent(
        new MessageEvent('message', {
          origin: CLOUDINARY_ORIGIN,
          source: widgetFrame.contentWindow,
          data: {
            type: 'ML_WIDGET_INSERT_DATA',
            data: { assets: [{ secure_url: 'https://res.cloudinary.com/demo/a.png' }] },
          },
        }),
      );

      await vi.waitFor(() =>
        expect(onSelect).toHaveBeenCalledWith([{ url: 'https://res.cloudinary.com/demo/a.png' }]),
      );
      expect(props.open).toBe(false);
    } finally {
      cloudinaryActivated.current = false;
    }
  });

  test('opens the ImageKit widget, and closes once assets are picked', async () => {
    await initTestConfig({
      media_libraries: { imagekit: { url_endpoint: 'https://ik.imagekit.io/demo' } },
    });
    // Keep TypeScript from narrowing the value to `undefined`
    imagekitWidgetRequest.current = /** @type {any} */ (undefined);

    const { props, onSelect } = await renderDialog({
      enabledCloudServiceEntries: [
        [
          'imagekit',
          createMockCloudService({
            serviceId: 'imagekit',
            serviceLabel: 'ImageKit',
            authType: 'widget',
          }),
        ],
      ],
    });

    const dialog = page.getByRole('dialog');

    await dialog.getByRole('option', { name: 'ImageKit' }).click();
    // The widget lists the files, so there is nothing to search, view or upload in the dialog
    expect(dialog.getByRole('searchbox').elements()).toHaveLength(0);
    await dialog.getByRole('button', { name: 'Open ImageKit' }).click();
    expect(imagekitWidgetRequest.current?.settings).toEqual({ multiple: false });

    imagekitWidgetRequest.current?.onSelect([{ url: 'https://ik.imagekit.io/demo/a.jpg' }]);
    await vi.waitFor(() =>
      expect(onSelect).toHaveBeenCalledWith([{ url: 'https://ik.imagekit.io/demo/a.jpg' }]),
    );
    expect(props.open).toBe(false);
    imagekitWidgetRequest.current = undefined;
  });

  test('opens the file picker to upload', async () => {
    const click = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {});

    try {
      await renderDialog();
      await waitForGrid(2);
      await page.getByRole('dialog').getByRole('button', { name: 'Upload' }).click();

      expect(click).toHaveBeenCalledOnce();

      const input = /** @type {HTMLInputElement} */ (click.mock.instances[0]);

      expect(input.accept).toContain('image/png');

      // The chosen files are added just like dropped ones
      const dataTransfer = new DataTransfer();

      dataTransfer.items.add(await createMockImageFile({ name: 'chosen.png' }));
      input.files = dataTransfer.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      await waitForGrid(3);
    } finally {
      click.mockRestore();
    }
  });

  test('resets the state when closed, and closes with the editor', async () => {
    const { props, onClose } = await renderDialog();
    const dialog = page.getByRole('dialog');

    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await vi.waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(props.open).toBe(false);

    props.open = true;
    await expect.element(page.getByRole('dialog')).toBeInTheDocument();

    showContentOverlay.current = false;
    await expect.poll(() => props.open).toBe(false);
  });

  test('uses a select on a small screen', async () => {
    env.isSmallScreen = true;

    await renderDialog();

    const dialog = page.getByRole('dialog');

    await expect.element(dialog.getByRole('combobox', { name: 'Locations' })).toBeInTheDocument();
    expect(dialog.getByRole('listbox', { name: 'Locations' }).elements()).toHaveLength(0);
  });
});

describe('SelectAssetsDialog for a Video field', () => {
  const videoProps = {
    kind: /** @type {any} */ ('video'),
    fieldConfig: { name: 'video', widget: 'video' },
    enabledCloudServiceEntries: [],
  };

  const link = 'https://youtu.be/dQw4w9WgXcQ';

  beforeEach(async () => {
    await initTestConfig({ media_libraries: { stock_assets: { providers: [] } } });
    setAssets([]);
    env.isSmallScreen = false;
    showContentOverlay.current = true;
  });

  test('opens on YouTube when nothing else is offered', async () => {
    await renderDialog({ ...videoProps, assetLibraryFolderMap: {} });

    const dialog = page.getByRole('dialog', { name: 'Select Video' });

    await expect
      .element(dialog.getByRole('option', { name: 'YouTube' }))
      .toHaveAttribute('aria-selected', 'true');
    await expect
      .element(dialog.getByRole('textbox', { name: 'Paste a YouTube link or video ID:' }))
      .toBeInTheDocument();
  });

  test('doesn’t offer YouTube when it’s disabled, or a URL can’t be entered', async () => {
    const { props } = await renderDialog({ ...videoProps, canEnterURL: false });
    const dialog = page.getByRole('dialog', { name: 'Select Video' });

    await expect.element(dialog.getByRole('listbox', { name: 'Locations' })).toBeVisible();
    expect(dialog.getByRole('option', { name: 'YouTube' }).elements()).toHaveLength(0);

    props.fieldConfig = { name: 'video', widget: 'video', media_libraries: { youtube: false } };
    props.canEnterURL = true;
    await expect.element(dialog.getByRole('option', { name: 'Enter URL' })).toBeInTheDocument();
    expect(dialog.getByRole('option', { name: 'YouTube' }).elements()).toHaveLength(0);
  });

  test('shows where stock videos come from', async () => {
    vi.spyOn(allStockAssetProviders.wikimedia_commons, 'list').mockResolvedValue([]);
    await initTestConfig({
      media_libraries: { stock_assets: { providers: ['wikimedia_commons'] } },
    });
    await renderDialog(videoProps);

    await page.getByRole('option', { name: 'Wikimedia Commons' }).click();
    await expect
      .element(page.getByRole('link', { name: 'Videos provided by \u2068Wikimedia Commons\u2069' }))
      .toBeVisible();
  });

  test('selects the video looked up in the YouTube location', async () => {
    vi.mocked(fetchYouTubeVideoInfo).mockResolvedValueOnce({
      title: 'A title',
      authorName: 'A channel',
      thumbnailURL: '',
    });

    const { onSelect } = await renderDialog(videoProps);
    const dialog = page.getByRole('dialog', { name: 'Select Video' });

    await dialog.getByRole('option', { name: 'YouTube' }).click();
    await dialog.getByRole('textbox', { name: 'Paste a YouTube link or video ID:' }).fill(link);
    await expect.element(dialog.getByRole('group', { name: 'A title' })).toBeVisible();
    await dialog.getByRole('button', { name: 'Insert' }).click();

    await vi.waitFor(() =>
      expect(onSelect).toHaveBeenCalledWith([
        { url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' },
      ]),
    );
  });

  test('converts an entered YouTube link, which can’t be retrieved', async () => {
    const { onSelect } = await renderDialog({
      ...videoProps,
      fieldConfig: {
        name: 'video',
        widget: 'video',
        media_libraries: { youtube: { format: 'id' } },
      },
    });

    const dialog = page.getByRole('dialog', { name: 'Select Video' });

    await dialog.getByRole('option', { name: 'Enter URL' }).click();

    const input = dialog.getByRole('textbox', { name: 'Enter URL of the video:' });
    const retrieve = dialog.getByRole('button', { name: 'Retrieve if Possible' });

    await input.fill('https://example.com/a.mp4');
    await expect.element(retrieve).toBeInTheDocument();
    await input.fill(link);
    await expect.poll(() => retrieve.elements()).toHaveLength(0);
    await dialog.getByRole('button', { name: 'Insert' }).click();

    await vi.waitFor(() => expect(onSelect).toHaveBeenCalledWith([{ url: 'dQw4w9WgXcQ' }]));
  });
});
