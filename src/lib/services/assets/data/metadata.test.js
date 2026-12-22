// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { assetUpdatesToast } from '$lib/services/assets/data';
import {
  canEditAssetMetadata,
  getAssetMetadataDefaultLocale,
  getAssetMetadataLocales,
  getAssetMetadataUpdates,
  saveAssetMetadata,
} from '$lib/services/assets/data/metadata';
import { assetMetadataFiles } from '$lib/services/assets/metadata';
import { lockedBranch } from '$lib/services/backends/branch-access';
import { saveChanges } from '$lib/services/backends/save';
import { cmsConfig } from '$lib/services/config';
import { getAssetMetadataOptions } from '$lib/services/integrations/media-libraries/default';
import { assetRequests } from '$lib/services/workflow/asset-branch';
import { isAssetReviewRequired } from '$lib/services/workflow/asset-review';
import { saveAssetRequest } from '$lib/services/workflow/operations';

vi.mock('$lib/services/workflow/asset-review', () => ({
  isAssetReviewRequired: vi.fn(() => false),
}));
vi.mock('$lib/services/workflow/operations', () => ({ saveAssetRequest: vi.fn() }));
vi.mock('$lib/services/backends/save', () => ({ saveChanges: vi.fn() }));
vi.mock('$lib/services/integrations/media-libraries/default', () => ({
  getAssetMetadataOptions: vi.fn(() => ({ enabled: false })),
}));

/**
 * Set the metadata file of `static/a.jpg`.
 * @param {string} text File text.
 */
const setFile = (text) => {
  assetMetadataFiles.current = [
    {
      path: '.sveltia/media/static/a.jpg.json',
      name: 'a.jpg.json',
      sha: 'old',
      size: 0,
      text,
      type: 'assetMetadata',
    },
  ];
};

describe('canEditAssetMetadata()', () => {
  afterEach(() => {
    lockedBranch.current = undefined;
  });

  test('follows the metadata option, and whether the asset can be changed', () => {
    const asset = /** @type {any} */ ({ path: 'static/a.jpg', folder: {} });

    expect(canEditAssetMetadata(asset)).toBe(false);
    vi.mocked(getAssetMetadataOptions).mockReturnValue(/** @type {any} */ ({ enabled: true }));
    expect(canEditAssetMetadata(asset)).toBe(true);
    // A read-only folder
    expect(canEditAssetMetadata({ ...asset, folder: { readonly: true } })).toBe(false);
    // A user who can’t push to the branch, or an Open Authoring contributor
    lockedBranch.current = /** @type {any} */ ({ name: 'main' });
    expect(canEditAssetMetadata(asset)).toBe(false);
    vi.mocked(getAssetMetadataOptions).mockReturnValue(/** @type {any} */ ({ enabled: false }));
  });
});

describe('getAssetMetadataLocales()', () => {
  afterEach(() => {
    cmsConfig.current = undefined;
  });

  test('gets the site’s locales, or the default locale key', () => {
    expect(getAssetMetadataLocales()).toEqual(['_default']);
    cmsConfig.current = /** @type {any} */ ({ i18n: { locales: [] } });
    expect(getAssetMetadataLocales()).toEqual(['_default']);
    cmsConfig.current = /** @type {any} */ ({ i18n: { locales: ['en', 'ja'] } });
    expect(getAssetMetadataLocales()).toEqual(['en', 'ja']);
  });
});

describe('getAssetMetadataDefaultLocale()', () => {
  afterEach(() => {
    cmsConfig.current = undefined;
  });

  test('gets the site’s default locale, or the default locale key', () => {
    expect(getAssetMetadataDefaultLocale()).toBe('_default');
    cmsConfig.current = /** @type {any} */ ({ i18n: { locales: ['en', 'ja'] } });
    expect(getAssetMetadataDefaultLocale()).toBe('en');
    cmsConfig.current = /** @type {any} */ ({
      i18n: { locales: ['en', 'ja'], default_locale: 'ja' },
    });
    expect(getAssetMetadataDefaultLocale()).toBe('ja');
    // Not one of the site’s locales
    cmsConfig.current = /** @type {any} */ ({
      i18n: { locales: ['en', 'ja'], default_locale: 'fr' },
    });
    expect(getAssetMetadataDefaultLocale()).toBe('en');
  });
});

describe('getAssetMetadataUpdates()', () => {
  afterEach(() => {
    assetMetadataFiles.current = [];
  });

  const asset = { path: 'static/a.jpg' };

  test('creates, updates or deletes the metadata file', () => {
    expect(getAssetMetadataUpdates(asset, { credit: 'A', alt: {} })).toEqual([
      {
        action: 'create',
        path: '.sveltia/media/static/a.jpg.json',
        data: '{\n  "credit": "A"\n}\n',
      },
    ]);
    // Nothing to write
    expect(getAssetMetadataUpdates(asset, { credit: '', alt: {} })).toEqual([]);

    setFile('{\n  "credit": "A"\n}\n');

    expect(getAssetMetadataUpdates(asset, { credit: 'B', alt: {} })).toEqual([
      {
        action: 'update',
        path: '.sveltia/media/static/a.jpg.json',
        previousSha: 'old',
        data: '{\n  "credit": "B"\n}\n',
      },
    ]);
    // Unchanged
    expect(getAssetMetadataUpdates(asset, { credit: 'A', alt: {} })).toEqual([]);
    expect(getAssetMetadataUpdates(asset, { credit: '', alt: {} })).toEqual([
      {
        action: 'delete',
        path: '.sveltia/media/static/a.jpg.json',
        previousSha: 'old',
      },
    ]);
  });
});

describe('saveAssetMetadata()', () => {
  beforeEach(() => {
    assetUpdatesToast.current.saved = false;
  });

  afterEach(() => {
    assetMetadataFiles.current = [];
  });

  const asset = /** @type {any} */ ({ path: 'static/a.jpg' });

  test('commits the change and reports it', async () => {
    await saveAssetMetadata(asset, { credit: 'A', alt: {} });

    expect(saveChanges).toHaveBeenCalledExactlyOnceWith({
      changes: [
        {
          action: 'create',
          path: '.sveltia/media/static/a.jpg.json',
          data: '{\n  "credit": "A"\n}\n',
        },
      ],
      options: { commitType: 'updateMedia' },
    });
    expect(assetUpdatesToast.current).toEqual(expect.objectContaining({ saved: true, count: 1 }));
  });

  test('commits nothing when nothing has changed', async () => {
    await saveAssetMetadata(asset, { credit: '', alt: {} });

    expect(saveChanges).not.toHaveBeenCalled();
    expect(assetUpdatesToast.current.saved).toBe(false);
  });
});

describe('saveAssetMetadata() under review', () => {
  afterEach(() => {
    vi.mocked(isAssetReviewRequired).mockReturnValue(false);
  });

  test('saves the metadata to a pull request instead of committing it', async () => {
    vi.mocked(isAssetReviewRequired).mockReturnValue(true);
    setFile('');

    await saveAssetMetadata(/** @type {any} */ ({ path: 'static/a.jpg' }), {
      credit: 'A',
      alt: {},
    });

    expect(saveAssetRequest).toHaveBeenCalledWith(
      expect.objectContaining({ savingAssets: [], options: { commitType: 'updateMedia' } }),
    );
    expect(saveChanges).not.toHaveBeenCalled();
    expect(assetUpdatesToast.current).toMatchObject({ submitted: true, count: 1 });
  });

  test('refuses to edit the metadata of a file that is waiting to be deleted', async () => {
    vi.mocked(isAssetReviewRequired).mockReturnValue(true);
    setFile('');
    assetRequests.current = /** @type {any[]} */ ([
      { branch: 'cms/=assets/aaaa1111', files: [{ path: 'static/a.jpg', deleted: true }] },
    ]);

    await expect(
      saveAssetMetadata(/** @type {any} */ ({ path: 'static/a.jpg' }), { credit: 'A', alt: {} }),
    ).rejects.toThrow('waiting for review');

    assetRequests.current = [];

    expect(saveAssetRequest).not.toHaveBeenCalled();
  });
});
