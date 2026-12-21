// @vitest-environment happy-dom

import { beforeEach, describe, expect, test, vi } from 'vitest';

import { revokeBlobURLIfNeeded } from '$lib/services/assets/info';
import { isCmsFolderPath } from '$lib/services/assets/reserved';
import { createFolderAssetListing } from '$lib/services/contents/fields/file/listing.svelte';
import { createMockAssetFolder } from '$lib/test/factories';

import { createFolderBrowser } from './folder-browser.svelte';

/**
 * @import { Asset } from '$lib/types/private';
 * @import { FolderBrowser, FolderBrowserOptions } from './folder-browser.svelte';
 */

vi.mock('$lib/services/assets/info', () => ({
  createDisplayBlobURL: vi.fn(async (/** @type {File} */ file) => `blob:${file.name}-${file.size}`),
  getFolderPublicPath: vi.fn(
    ({ folder, subfolderPath }) =>
      `${folder.publicPath}${subfolderPath ? `/${subfolderPath}` : ''}`,
  ),
  revokeBlobURLIfNeeded: vi.fn(),
}));

vi.mock('$lib/services/assets/reserved', () => ({ isCmsFolderPath: vi.fn(() => false) }));
vi.mock('$lib/services/assets/subfolders', { spy: true });

vi.mock('$lib/services/contents/fields/file/helpers', async (importOriginal) => ({
  .../** @type {object} */ (await importOriginal()),
  getResolvedFolderPublicPath: vi.fn(() => '/images/2026/12'),
}));

vi.mock('$lib/services/contents/fields/file/listing.svelte', () => ({
  createFolderAssetListing: vi.fn(),
}));

const globalFolder = createMockAssetFolder({
  internalPath: 'static/images',
  publicPath: '/images',
});

const datedFolder = createMockAssetFolder({
  internalPath: 'static/images/{{year}}',
  publicPath: '/images/{{year}}',
  hasTemplateTags: true,
});

const photo = /** @type {Asset} */ ({ path: 'static/images/photo.png', name: 'photo.png' });
const summer = /** @type {Asset} */ ({ path: 'static/images/summer/a.png', name: 'a.png' });
const file = new File(['new'], 'new.png', { type: 'image/png' });

const edit = {
  size: { width: 2, height: 1 },
  region: { x: 0, y: 0, width: 1, height: 1, angle: 0 },
};

/** @type {FolderBrowserOptions} */
let options;
/** @type {{ options: any, reset: any }[]} */
let listings;

/**
 * Create a folder browser.
 * @param {Partial<FolderBrowserOptions>} [overrides] Options.
 * @returns {FolderBrowser} Folder browser.
 */
const create = (overrides = {}) => {
  const state = $state({
    open: true,
    assetLibraryFolderMap: { global: { folder: globalFolder, enabled: true } },
    folderKey: 'global',
    draft: /** @type {any} */ ({ files: {} }),
    locale: undefined,
    kind: undefined,
    accept: undefined,
    slugificationEnabled: false,
    searchTerms: '',
    multiple: false,
    selectFolder: false,
    ...overrides,
  });

  options = /** @type {FolderBrowserOptions} */ (state);

  return createFolderBrowser(() => options);
};

beforeEach(() => {
  listings = [];

  // The listing of the files in the folder, with the dropped ones, read right away
  vi.mocked(createFolderAssetListing).mockImplementation((getOptions) => {
    const reset = vi.fn();
    const listingOptions = $derived(getOptions());

    listings.push({
      /**
       * Get the options of the listing, which are the same object until one of them changes.
       * @returns {any} Options.
       */
      get options() {
        return listingOptions;
      },
      reset,
    });

    return {
      /* eslint-disable jsdoc/require-jsdoc -- as in the actual listing */
      get targetFolderPath() {
        return getOptions().folder?.internalPath;
      },
      get listedAssets() {
        return getOptions().folder ? [photo, summer, ...(getOptions().droppedAssets ?? [])] : [];
      },
      get unsavedAssets() {
        return getOptions().droppedAssets ?? [];
      },
      reset,
      /* eslint-enable jsdoc/require-jsdoc */
    };
  });
});

describe('createFolderBrowser()', () => {
  test('browses the folder by subfolder', () => {
    const browser = create();

    expect(browser.folder).toEqual(globalFolder);
    expect(browser.folderPath).toBe('static/images');
    expect(browser.browsingSubfolders).toBe(true);
    expect(browser.browsedPath).toBe('static/images');
    expect(browser.assets).toEqual([photo]);
    expect(browser.subfolders.map(({ name }) => name)).toEqual(['summer']);
    expect(browser.takenNames).toEqual(expect.arrayContaining(['summer', 'photo.png']));
    expect(browser.clashCandidates).toEqual([photo]);

    browser.navigate('summer');
    expect(browser.subfolderPath).toBe('summer');
    expect(browser.assets).toEqual([summer]);

    browser.goToRoot();
    expect(browser.subfolderPath).toBe('');
  });

  test('lists every match during a search', () => {
    const browser = create({ searchTerms: 'png' });

    expect(browser.browsingSubfolders).toBe(false);
    expect(browser.assets).toEqual([photo, summer]);
    expect(browser.subfolders).toEqual([]);
    // A dropped file still goes to the directory browsed before
    expect(browser.clashCandidates).toEqual([photo]);
  });

  test('doesn’t list the assets again for each search term', () => {
    const browser = create();

    expect(browser.assets).toEqual([photo]);

    const before = listings.map((listing) => listing.options);

    options.searchTerms = 'png';
    expect(browser.assets).toEqual([photo, summer]);
    listings.forEach((listing, index) => {
      expect(listing.options).toBe(before[index]);
    });
  });

  test('has nothing to browse while another location is selected', () => {
    const browser = create({ folderKey: undefined });

    expect(browser.folder).toBeUndefined();
    expect(browser.assets).toEqual([]);
    expect(browser.uploadDisabled).toBe(false);
    expect(isCmsFolderPath).not.toHaveBeenCalled();
  });

  test('takes no files in a read-only folder or one the CMS is served from', () => {
    expect(create().uploadDisabled).toBe(false);

    expect(
      create({
        assetLibraryFolderMap: {
          global: { folder: { ...globalFolder, readonly: true }, enabled: true },
        },
      }).uploadDisabled,
    ).toBe(true);

    vi.mocked(isCmsFolderPath).mockReturnValueOnce(true);
    expect(create().uploadDisabled).toBe(true);
  });

  test('redirects uploads to the folder of the field with template tags', () => {
    const assetLibraryFolderMap = {
      entry: { folder: datedFolder, enabled: false },
      global: { folder: globalFolder, enabled: true },
    };

    const browser = create({ assetLibraryFolderMap });

    expect(browser.redirectedUploadPath).toBe('/images/2026/12');
    // The draft’s files are only read while the dialog is open
    expect(listings[1].options.draft).toBeDefined();
    options.open = false;
    expect(listings[1].options.draft).toBeUndefined();

    browser.navigate('summer');
    expect(browser.redirectedUploadPath).toBe('');
    expect(create({ assetLibraryFolderMap, draft: undefined }).redirectedUploadPath).toBe('');
    expect(create({ assetLibraryFolderMap, selectFolder: true }).redirectedUploadPath).toBe('');
  });

  test('picks a single folder', () => {
    const browser = create({ selectFolder: true });

    expect(browser.pickedPublicPaths).toEqual(['/images']);
    browser.selectSubfolder({ name: 'a', path: 'static/images/a' }, true);
    browser.selectSubfolder({ name: 'b', path: 'static/images/b' }, true);
    // Reported after the other one
    browser.selectSubfolder({ name: 'a', path: 'static/images/a' }, false);
    expect(browser.selectedSubfolderPaths).toEqual(['static/images/b']);
    expect(browser.pickedPublicPaths).toEqual(['/images/b']);

    browser.navigate('b');
    expect(browser.selectedSubfolderPaths).toEqual([]);
    expect(browser.pickedPublicPaths).toEqual(['/images/b']);
  });

  test('picks multiple folders from anywhere', () => {
    const browser = create({ selectFolder: true, multiple: true });

    browser.selectSubfolder({ name: 'a', path: 'static/images/a' }, true);
    browser.navigate('b');
    browser.selectSubfolder({ name: 'c', path: 'static/images/b/c' }, true);
    expect(browser.pickedPublicPaths).toEqual(['/images/a', '/images/b/c']);
  });

  test('adds dropped files to the browsed directory, once', async () => {
    const browser = create();

    browser.navigate('summer');

    const [resource] = await browser.addFiles([file], true);

    expect(resource).toMatchObject({
      asset: { unsaved: true, path: 'static/images/summer/new.png', file },
      replace: true,
    });
    expect(browser.assets).toEqual([summer, resource.asset]);

    // The same file again
    expect(
      await browser.addFiles([new File(['new'], 'copy.png', { type: 'image/png' })], false),
    ).toEqual([resource]);
    expect(browser.assets).toHaveLength(2);
  });

  test('puts an edited image in place of the dropped one', async () => {
    const browser = create();
    const [{ asset }] = await browser.addFiles([file], false);

    const edited = await browser.addEditedImage(
      /** @type {Asset} */ (asset),
      new File(['edited'], 'new.png', { type: 'image/png' }),
      edit,
    );

    expect(browser.assets).toEqual([photo, edited]);
    expect(revokeBlobURLIfNeeded).toHaveBeenCalledExactlyOnceWith(asset?.blobURL);
  });

  test('adds the edited copy of an image in the entry draft', async () => {
    const browser = create();

    const asset = /** @type {Asset} */ ({
      ...photo,
      unsaved: true,
      blobURL: 'blob:draft',
      file,
    });

    const edited = await browser.addEditedImage(asset, new File(['edited'], 'new.png'), edit);

    expect(browser.assets).toEqual([photo, edited]);
    expect(revokeBlobURLIfNeeded).not.toHaveBeenCalled();
  });

  test('drops an edited image once the dialog is closed', async () => {
    const browser = create();
    const [{ asset }] = await browser.addFiles([file], false);

    options.open = false;
    expect(
      await browser.addEditedImage(
        /** @type {Asset} */ (asset),
        new File(['edited'], 'new.png'),
        edit,
      ),
    ).toBeUndefined();
    expect(revokeBlobURLIfNeeded).toHaveBeenCalledExactlyOnceWith('blob:new.png-6');
  });

  test('forgets everything on reset', async () => {
    const browser = create();

    browser.navigate('summer');

    const [{ asset }] = await browser.addFiles([file], false);

    browser.reset();
    expect(browser.subfolderPath).toBe('');
    expect(browser.assets).toEqual([photo]);
    expect(revokeBlobURLIfNeeded).toHaveBeenCalledExactlyOnceWith(asset?.blobURL);
    expect(listings.every(({ reset }) => reset.mock.calls.length === 1)).toBe(true);
  });
});
