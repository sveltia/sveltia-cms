import { beforeEach, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { env } from '$lib/services/user/env.svelte';
import {
  createMockAsset,
  createMockEntry,
  initTestConfig,
  setAssets,
  setEntries,
} from '$lib/test/config';

import AssetsPanel from './assets-panel.svelte';

const assets = [
  createMockAsset({ name: 'photo.png' }),
  createMockAsset({ name: 'logo.png', folderPath: 'static/uploads/brand' }),
  createMockAsset({
    name: 'new.png',
    asset: { unsaved: true, blobURL: 'blob:http://localhost/new' },
  }),
];

/**
 * Get the option holding the given asset.
 * @param {string} value Option value: the asset path or blob URL.
 * @returns {import('vitest/browser').Locator} Locator.
 */
const getOption = (value) =>
  page.elementLocator(
    /** @type {HTMLElement} */ (document.querySelector(`[role="option"][data-value="${value}"]`)),
  );

/**
 * Get the labels of the listed assets. The subfolders listed ahead of them are options in a list
 * box of their own, which is left out.
 * @param {HTMLElement} container Container.
 * @returns {(string | undefined)[]} Labels.
 */
const getLabels = (container) =>
  [...container.querySelectorAll('[role="listbox"]:not(.subfolders) [role="option"]')].map((el) =>
    el.querySelector('.name')?.textContent?.replace(/\s+/g, ' ').trim(),
  );

describe('AssetsPanel', () => {
  beforeEach(() => {
    env.isSmallScreen = false;
  });

  test('lists the assets with their paths relative to the base folder', async () => {
    const { container } = await render(AssetsPanel, {
      assets,
      basePath: 'static/uploads',
      gridId: 'grid',
    });

    await expect
      .poll(() => getLabels(container))
      .toEqual(['photo.png', 'brand/logo.png', 'new.png']);
    await expect.element(page.getByRole('listbox')).toHaveAttribute('id', 'grid');
    // An unsaved asset is identified by its blob URL, and marked as such
    expect(
      container.querySelector('[data-value="blob:http://localhost/new"] .unsaved'),
    ).toHaveTextContent('Unsaved');
  });

  test('names the list after the kind of assets being picked', async () => {
    const props = $state({ assets, kind: /** @type {'image' | undefined} */ ('image') });

    await render(AssetsPanel, props);
    await expect.element(page.getByRole('listbox', { name: 'Available Images' })).toBeVisible();

    props.kind = undefined;
    await expect.element(page.getByRole('listbox', { name: 'Available Files' })).toBeVisible();
  });

  test('lists the subfolders ahead of the assets, opening one on a click', async () => {
    const onOpenSubfolder = vi.fn();

    const subfolders = [
      { name: '2023', path: 'static/uploads/2023' },
      { name: 'brand', path: 'static/uploads/brand' },
    ];

    const { container } = await render(AssetsPanel, {
      assets,
      basePath: 'static/uploads',
      subfolders,
      onOpenSubfolder,
    });

    await expect.poll(() => getLabels(container)).toHaveLength(3);

    const folders = page.getByRole('listbox', { name: 'Folders' });

    expect(folders.getByRole('option').elements()).toHaveLength(2);
    await expect
      .element(folders.getByRole('option', { name: 'brand' }))
      .toHaveAccessibleDescription('Folder');

    await folders.getByRole('option', { name: 'brand' }).click();
    expect(onOpenSubfolder).toHaveBeenCalledWith(subfolders[1]);

    // Nothing to select in the folders, so the selection of assets is left alone
    expect(
      page
        .getByRole('listbox', { name: 'Available Files' })
        .getByRole('option', { selected: true })
        .elements(),
    ).toHaveLength(0);
  });

  test('lists the subfolders alone in a folder without an asset', async () => {
    await render(AssetsPanel, {
      assets: [],
      subfolders: [{ name: '2023', path: 'static/uploads/2023' }],
    });

    await expect
      .element(page.getByRole('listbox', { name: 'Folders' }).getByRole('option', { name: '2023' }))
      .toBeVisible();
    expect(page.getByText('No files found.').elements()).toHaveLength(0);

    // A click does nothing without a handler
    await page.getByRole('option', { name: '2023' }).click();
  });

  test('filters the assets by search terms', async () => {
    const props = $state({ assets, basePath: 'static/uploads', searchTerms: 'logo' });
    const { container } = await render(AssetsPanel, props);

    await expect.poll(() => getLabels(container)).toEqual(['brand/logo.png']);

    props.searchTerms = 'brand png';
    await expect.poll(() => getLabels(container)).toEqual(['brand/logo.png']);

    // The terms are normalized here as well as by the dialog
    props.searchTerms = ' PNG Logo ';
    await expect.poll(() => getLabels(container)).toEqual(['brand/logo.png']);

    props.searchTerms = 'missing';
    await expect.element(page.getByText('No files found.')).toBeInTheDocument();
  });

  test('finds an asset by the entry text next to it, and shows the text', async () => {
    await initTestConfig({
      media_folder: 'static/uploads',
      public_folder: '/uploads',
      collections: [
        {
          name: 'posts',
          folder: 'content/posts',
          fields: [{ name: 'title' }, { name: 'cover', widget: 'image' }],
        },
      ],
    });

    setAssets(assets);
    setEntries([
      createMockEntry({
        slug: 'barn',
        content: { _default: { title: 'The Old Barn', cover: '/uploads/photo.png' } },
      }),
    ]);

    const props = $state({ assets, basePath: 'static/uploads', searchTerms: 'barn' });
    const { container } = await render(AssetsPanel, props);

    await expect
      .poll(() => container.querySelector('.match')?.textContent?.trim())
      .toBe('The Old Barn');
    expect(getOption('static/uploads/photo.png').element()).toHaveAttribute(
      'aria-description',
      'The Old Barn',
    );

    // Nothing to explain when the name matches
    props.searchTerms = 'photo';
    await expect.poll(() => container.querySelector('.match')).toBeNull();

    setEntries([]);
    setAssets([]);
  });

  test('selects a single asset', async () => {
    const onSelect = vi.fn();
    const props = $state({ assets, selectedResources: /** @type {any[]} */ ([]), onSelect });

    await render(AssetsPanel, props);
    await expect.poll(() => page.getByRole('option').elements().length).toBe(3);

    // The original asset object is selected, not a copy
    await getOption(assets[1].path).click();
    await expect.poll(() => props.selectedResources).toHaveLength(1);
    expect(props.selectedResources[0].asset).toBe(props.assets[1]);
    expect(onSelect).toHaveBeenCalledOnce();
    expect(onSelect.mock.calls[0][0].asset).toBe(props.assets[1]);

    // Another selection replaces the previous one
    await getOption(assets[0].path).click();
    await expect.poll(() => props.selectedResources[0]?.asset).toBe(props.assets[0]);
    expect(props.selectedResources).toHaveLength(1);
  });

  test('replaces a single selection hidden by a search', async () => {
    const props = $state({
      assets,
      searchTerms: 'logo',
      selectedResources: /** @type {any[]} */ ([{ asset: assets[0] }]),
    });

    const { container } = await render(AssetsPanel, props);

    await expect.poll(() => getLabels(container)).toEqual(['logo.png']);
    await getOption(assets[1].path).click();
    await expect.poll(() => props.selectedResources[0]?.asset).toBe(props.assets[1]);
    expect(props.selectedResources).toHaveLength(1);
  });

  test('selects multiple assets, keeping the other resources', async () => {
    const props = $state({
      assets,
      multiple: true,
      selectedResources: [{ url: 'https://example.com/x.png' }],
    });

    await render(AssetsPanel, props);
    await expect.poll(() => page.getByRole('option').elements().length).toBe(3);

    /**
     * Get the URLs or paths of the selected resources.
     * @returns {string[]} URLs or paths.
     */
    const getSelection = () =>
      props.selectedResources.map((/** @type {any} */ r) => r.url ?? r.asset.path);

    await getOption(assets[1].path).click();
    await getOption(assets[0].path).click();
    await expect
      .poll(getSelection)
      .toEqual(['https://example.com/x.png', assets[1].path, assets[0].path]);

    await getOption(assets[1].path).click();
    await expect.poll(getSelection).toEqual(['https://example.com/x.png', assets[0].path]);
  });

  test('marks the preselected assets', async () => {
    const { container } = await render(AssetsPanel, {
      assets,
      selectedResources: [{ asset: assets[0] }],
    });

    await expect.poll(() => page.getByRole('option').elements().length).toBe(3);
    await expect.element(getOption(assets[0].path)).toHaveAttribute('aria-selected', 'true');
    expect(container.querySelectorAll('[aria-selected="true"]')).toHaveLength(1);
  });

  test('hides the paths on a small screen in the grid view', async () => {
    env.isSmallScreen = true;

    const { container } = await render(AssetsPanel, { assets: [assets[0]] });

    await expect.element(page.getByRole('option')).toBeInTheDocument();
    expect(container.querySelector('.name')).toBeNull();

    const listView = await render(AssetsPanel, { assets: [assets[0]], viewType: 'list' });

    await expect.poll(() => getLabels(listView.container)).toEqual(['photo.png']);
  });

  test('marks an unsaved asset next to its path in the list view', async () => {
    const { container } = await render(AssetsPanel, { assets, viewType: 'list' });

    await expect
      .poll(() =>
        container.querySelector('[data-value="blob:http://localhost/new"] .name .unsaved'),
      )
      .not.toBeNull();
  });

  test('lists nothing without assets', async () => {
    const { container } = await render(AssetsPanel, {});

    await new Promise((resolve) => {
      setTimeout(resolve, 50);
    });
    expect(container.querySelectorAll('[role="option"]')).toHaveLength(0);
  });

  test('offers to edit unsaved images only', async () => {
    const onEdit = vi.fn();
    const unsaved = { unsaved: true, folder: undefined };

    const unsavedImage = createMockAsset({
      name: 'new.png',
      asset: { ...unsaved, blobURL: 'blob:http://localhost/new-image' },
    });

    const unsavedIcon = createMockAsset({
      name: 'new.svg',
      asset: { ...unsaved, blobURL: 'blob:http://localhost/new-icon' },
    });

    await render(AssetsPanel, {
      assets: [unsavedImage, unsavedIcon, createMockAsset({ name: 'old.png' })],
      onEdit,
    });

    const buttons = page.getByRole('button', { name: /^Edit/ });

    await expect.poll(() => buttons.elements().length).toBe(1);
    await buttons.click();
    expect(onEdit).toHaveBeenCalledWith(unsavedImage);
  });
});
