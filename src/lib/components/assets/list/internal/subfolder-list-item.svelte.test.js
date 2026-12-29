import { beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { ASSET_DRAG_TYPE } from '$lib/services/assets/drag';
import { globalAssetFolder, selectedAssetFolder } from '$lib/services/assets/folders';
import { assetMoveRequest, draggedFiles, focusedAsset } from '$lib/services/assets/state';
import {
  deletingSubfolder,
  focusedSubfolder,
  renamingSubfolder,
} from '$lib/services/assets/subfolders';
import { cmsConfig } from '$lib/services/config/state';
import { env } from '$lib/services/user/env.svelte';
import { forkedRepository } from '$lib/services/workflow/open-authoring';
import { createMockAsset, initTestConfig, serveMediaFolderAtSiteRoot } from '$lib/test/config';

import SubfolderListItem from './subfolder-list-item.svelte';

const subfolder = { name: '2024', path: 'static/uploads/2024' };

/**
 * Fire a drag event carrying assets dragged from the list on the given element. The data transfer
 * is a stand-in, as Chrome ignores a drop effect set on a real one outside a real drag.
 * @param {Element} element Element.
 * @param {string} type Event type.
 * @returns {{ event: Event, dataTransfer: { types: string[], dropEffect: string } }} Event and
 * its data transfer, holding the resulting drop effect.
 */
const dragAssets = (element, type) => {
  const dataTransfer = { types: [ASSET_DRAG_TYPE], dropEffect: '' };
  const event = new Event(type, { bubbles: true, cancelable: true });

  Object.defineProperty(event, 'dataTransfer', { value: dataTransfer });
  element.dispatchEvent(event);

  return { event, dataTransfer };
};

describe('SubfolderListItem', () => {
  beforeAll(async () => {
    await initTestConfig();
  });

  beforeEach(() => {
    env.isSmallScreen = false;
    env.isMediumScreen = false;
    env.hasMouse = true;
    selectedAssetFolder.current = globalAssetFolder.current;
    renamingSubfolder.current = undefined;
    deletingSubfolder.current = undefined;
    focusedSubfolder.current = undefined;
    focusedAsset.current = undefined;
    forkedRepository.current = undefined;
    assetMoveRequest.current = undefined;
    draggedFiles.current = undefined;
    window.location.hash = '#/assets/static/uploads';
  });

  test('shows the folder as a compact tile with its name, position and menu', async () => {
    const { container } = await render(SubfolderListItem, {
      subfolder,
      rowIndex: 3,
      viewType: 'grid',
    });

    const row = page.getByRole('row', { name: '2024' });

    await expect.element(row).toHaveAttribute('aria-rowindex', '4');
    await expect.element(row).toHaveAccessibleDescription('Folder');
    await expect.element(row).toMatchTextContent('folder 2024');
    await expect.element(row.getByRole('button', { name: 'Show Folder Options' })).toBeVisible();
    // No checkbox placeholder in the grid view, where the tile is a row of its own
    expect(container.querySelectorAll('[role="gridcell"]')).toHaveLength(2);
    expect(container.querySelector('[role="row"]')).toHaveClass('subfolder');
  });

  test('shows the folder as a row aligned with the asset rows in the list view', async () => {
    const { container } = await render(SubfolderListItem, {
      subfolder,
      rowIndex: 0,
      viewType: 'list',
    });

    await expect.element(page.getByRole('row', { name: '2024' })).toMatchTextContent('folder 2024');
    // A placeholder keeps the columns aligned with the asset rows, which have a checkbox
    expect(container.querySelectorAll('[role="gridcell"]')).toHaveLength(3);
  });

  test('offers to rename or delete the folder from its menu, without opening it', async () => {
    // A click on the row opens the folder on a small screen, but not a click on its menu
    env.isSmallScreen = true;

    await render(SubfolderListItem, { subfolder, rowIndex: 0, viewType: 'grid' });

    const row = page.getByRole('row', { name: '2024' });

    /**
     * Open the folder menu.
     */
    const openMenu = async () => {
      // Wait for the previous popup to be unmounted
      await expect.poll(() => document.querySelector('dialog.popup')).toBeNull();
      await row.getByRole('button', { name: 'Show Folder Options' }).click();
    };

    await openMenu();
    await page.getByRole('menuitem', { name: 'Rename Folder' }).click();
    expect(renamingSubfolder.current).toEqual(subfolder);
    expect(window.location.hash).toBe('#/assets/static/uploads');

    await openMenu();
    await page.getByRole('menuitem', { name: 'Delete Folder' }).click();
    expect(deletingSubfolder.current).toEqual(subfolder);
    expect(window.location.hash).toBe('#/assets/static/uploads');
  });

  test('withholds renaming and deleting while contributing via a fork', async () => {
    forkedRepository.current = /** @type {any} */ ({ owner: 'me', repo: 'site' });

    await render(SubfolderListItem, { subfolder, rowIndex: 0, viewType: 'grid' });

    await page.getByRole('button', { name: 'Show Folder Options' }).click();
    await expect.element(page.getByRole('menuitem', { name: 'Rename Folder' })).toBeDisabled();
    await expect.element(page.getByRole('menuitem', { name: 'Delete Folder' })).toBeDisabled();
  });

  test('withholds renaming and deleting within a read-only folder', async () => {
    selectedAssetFolder.current = /** @type {any} */ ({
      ...globalAssetFolder.current,
      readonly: true,
    });

    await render(SubfolderListItem, { subfolder, rowIndex: 0, viewType: 'grid' });

    await page.getByRole('button', { name: 'Show Folder Options' }).click();
    await expect.element(page.getByRole('menuitem', { name: 'Rename Folder' })).toBeDisabled();
    await expect.element(page.getByRole('menuitem', { name: 'Delete Folder' })).toBeDisabled();
  });

  test('opens the folder on double click, carrying the asset folder as history state', async () => {
    focusedAsset.current = /** @type {any} */ ({ path: 'static/uploads/a.png' });

    await render(SubfolderListItem, { subfolder, rowIndex: 0, viewType: 'grid' });

    const row = page.getByRole('row', { name: '2024' });

    // A single click only focuses the row on a large screen, which shows the folder’s info in
    // place of an asset’s
    await row.click();
    expect(window.location.hash).toBe('#/assets/static/uploads');
    expect(focusedSubfolder.current).toEqual(subfolder);
    expect(focusedAsset.current).toBeUndefined();

    await row.dblClick();
    await expect.poll(() => window.location.hash).toBe('#/assets/static/uploads/2024');
    expect(window.history.state.folder).toEqual(globalAssetFolder.current);
  });

  test('opens the folder on a single click on a small screen, without the checkbox placeholder', async () => {
    env.isSmallScreen = true;

    const { container } = await render(SubfolderListItem, {
      subfolder,
      rowIndex: 0,
      viewType: 'grid',
    });

    expect(container.querySelectorAll('[role="gridcell"]')).toHaveLength(2);

    await page.getByRole('row', { name: '2024' }).click();
    await expect.poll(() => window.location.hash).toBe('#/assets/static/uploads/2024');
  });

  test('opens the folder on a click synthesized for the Enter key', async () => {
    await render(SubfolderListItem, { subfolder, rowIndex: 0, viewType: 'grid' });

    const row = page.getByRole('row', { name: '2024' });

    // The grid turns Enter on a focused row into a `click()` call, which has no pointer, and a
    // click without a pointer opens the item right away
    /** @type {HTMLElement} */ (row.element()).click();
    await expect.poll(() => window.location.hash).toBe('#/assets/static/uploads/2024');
  });

  test('withholds renaming and deleting a folder the CMS is served from', async () => {
    serveMediaFolderAtSiteRoot();

    await render(SubfolderListItem, {
      subfolder: { name: 'admin', path: 'static/uploads/admin' },
      rowIndex: 0,
      viewType: 'grid',
    });

    await page.getByRole('button', { name: 'Show Folder Options' }).click();
    await expect.element(page.getByRole('menuitem', { name: 'Rename Folder' })).toBeDisabled();
    await expect.element(page.getByRole('menuitem', { name: 'Delete Folder' })).toBeDisabled();
  });

  test('takes the assets dropped on it, to be moved there', async () => {
    const asset = createMockAsset({ name: 'a.png' });

    draggedFiles.current = { assets: [asset] };

    await render(SubfolderListItem, { subfolder, rowIndex: 0, viewType: 'list' });

    const row = page.getByRole('row', { name: '2024' });

    expect(dragAssets(row.element(), 'dragover').dataTransfer.dropEffect).toBe('move');
    await expect.element(row).toHaveClass('dragover');

    dragAssets(row.element(), 'drop');
    await expect.element(row).not.toHaveClass('dragover');
    expect(assetMoveRequest.current).toEqual({ assets: [asset], dirPath: 'static/uploads/2024' });
    expect(draggedFiles.current).toBeUndefined();
  });

  test('takes no assets without a selected asset folder', async () => {
    selectedAssetFolder.current = undefined;
    draggedFiles.current = { assets: [createMockAsset({ name: 'a.png' })] };

    await render(SubfolderListItem, { subfolder, rowIndex: 0, viewType: 'list' });

    const row = page.getByRole('row', { name: '2024' });

    expect(dragAssets(row.element(), 'dragover').event.defaultPrevented).toBe(false);
    dragAssets(row.element(), 'drop');
    expect(row.element()).not.toHaveClass('dragover');
    expect(assetMoveRequest.current).toBeUndefined();
  });

  test.each([{ rename: false }, { move: false }])(
    'omits renaming but not deleting with %o',
    async (assetLibrary) => {
      const config = /** @type {any} */ (cmsConfig.current);

      cmsConfig.current = { ...config, asset_library: assetLibrary };

      try {
        await render(SubfolderListItem, { subfolder, rowIndex: 0, viewType: 'grid' });
        await page.getByRole('button', { name: 'Show Folder Options' }).click();

        await expect.element(page.getByRole('menuitem', { name: 'Delete Folder' })).toBeEnabled();
        expect(page.getByRole('menuitem', { name: 'Rename Folder' }).elements()).toHaveLength(0);
      } finally {
        cmsConfig.current = config;
      }
    },
  );
});
