// @vitest-environment happy-dom

import { describe, expect, test, vi } from 'vitest';

import { fillLibraryPrefix } from '$lib/services/assets/external/prefix';
import { isCmsFolderPath } from '$lib/services/assets/reserved';
import { getMediaLibraryOptions } from '$lib/services/integrations/media-libraries';
import { getStockAssetMediaLibraryOptions } from '$lib/services/integrations/media-libraries/stock';
import { getApiKey } from '$lib/services/user/api-keys';
import { createMockAssetFolder } from '$lib/test/factories';

import {
  createLocations,
  getDefaultLibraryFolderKey,
  getDefaultLibraryName,
  getFirstDefaultLibraryName,
  getImageCreationLocationName,
  getInitialLibraryName,
  getNewFileLocationName,
  getStockAssetProviderEntries,
  isFolderOffered,
  sortServicesByName,
} from './locations.svelte';

vi.mock('$lib/services/assets/external/prefix', () => ({
  fillLibraryPrefix: vi.fn(({ fieldConfig }) => ({ fieldConfig, unresolved: false })),
}));

vi.mock('$lib/services/integrations/media-libraries', () => ({
  getMediaLibraryOptions: vi.fn(() => ({})),
}));

vi.mock('$lib/services/user/api-keys', () => ({ getApiKey: vi.fn() }));

vi.mock('$lib/services/assets/reserved', () => ({
  isCmsFolderPath: vi.fn(() => false),
}));

vi.mock('$lib/services/integrations/media-libraries/stock', () => ({
  allStockAssetProviders: {
    pexels: { serviceLabel: 'Pexels', hotlinking: false, authType: 'api_key' },
    picsum: { serviceLabel: 'Lorem Picsum', hotlinking: true, authType: 'none' },
    pixabay: { serviceLabel: 'Pixabay', hotlinking: false },
    unsplash: { serviceLabel: 'Unsplash', hotlinking: true },
  },
  getStockAssetMediaLibraryOptions: vi.fn(() => ({ providers: [] })),
}));

/**
 * @import {
 * AssetFolderInfo,
 * AssetLibraryFolderMap,
 * MediaLibraryService,
 * } from '$lib/types/private';
 * @import { Locations, LocationsOptions } from './locations.svelte';
 */

/** @type {AssetFolderInfo} */
const browsableFolder = createMockAssetFolder({
  internalPath: 'static/images',
  publicPath: '/images',
});

/** @type {AssetFolderInfo} */
const entryRelativeFolder = { ...browsableFolder, collectionName: 'posts', entryRelative: true };

describe('sortServicesByName()', () => {
  test('sorts service entries by label, ignoring case', () => {
    const entries = /** @type {[string, { serviceLabel: string }][]} */ ([
      ['b', { serviceLabel: 'unsplash' }],
      ['a', { serviceLabel: 'Pexels' }],
      ['c', { serviceLabel: 'Cloudinary' }],
    ]);

    expect(entries.sort(sortServicesByName).map(([id]) => id)).toEqual(['c', 'a', 'b']);
  });
});

describe('getDefaultLibraryName()', () => {
  test('prefixes the folder key', () => {
    expect(getDefaultLibraryName('collection')).toBe('default-collection');
    expect(getDefaultLibraryName('assets:icons')).toBe('default-assets:icons');
  });
});

describe('getDefaultLibraryFolderKey()', () => {
  test('returns the folder key of a repository location', () => {
    expect(getDefaultLibraryFolderKey('default-collection')).toBe('collection');
    expect(getDefaultLibraryFolderKey('default-assets:icons')).toBe('assets:icons');
  });

  test('returns undefined for another location', () => {
    expect(getDefaultLibraryFolderKey('unsplash')).toBeUndefined();
    expect(getDefaultLibraryFolderKey('')).toBeUndefined();
  });
});

describe('isFolderOffered()', () => {
  test('offers an enabled folder', () => {
    expect(isFolderOffered({ folder: entryRelativeFolder, enabled: true }, false)).toBe(true);
    expect(isFolderOffered({ folder: entryRelativeFolder, enabled: false }, false)).toBe(false);
  });

  test('only offers a folder that can be browsed for folder selection', () => {
    expect(isFolderOffered({ folder: browsableFolder, enabled: true }, true)).toBe(true);
    expect(isFolderOffered({ folder: entryRelativeFolder, enabled: true }, true)).toBe(false);
    expect(isFolderOffered({ folder: undefined, enabled: true }, true)).toBe(false);
  });
});

describe('getFirstDefaultLibraryName()', () => {
  /** @type {AssetLibraryFolderMap} */
  const assetLibraryFolderMap = {
    field: { folder: undefined, enabled: false },
    entry: { folder: entryRelativeFolder, enabled: true },
    global: { folder: browsableFolder, enabled: true },
  };

  test('returns the first offered folder', () => {
    expect(
      getFirstDefaultLibraryName({
        assetLibraryFolderMap,
        isDefaultLibraryEnabled: true,
        selectFolder: false,
      }),
    ).toBe('default-entry');
    expect(
      getFirstDefaultLibraryName({
        assetLibraryFolderMap,
        isDefaultLibraryEnabled: true,
        selectFolder: true,
      }),
    ).toBe('default-global');
  });

  test('returns `undefined` without an offered folder', () => {
    expect(
      getFirstDefaultLibraryName({
        assetLibraryFolderMap,
        isDefaultLibraryEnabled: false,
        selectFolder: false,
      }),
    ).toBeUndefined();
    expect(
      getFirstDefaultLibraryName({
        assetLibraryFolderMap: { field: { folder: undefined, enabled: false } },
        isDefaultLibraryEnabled: true,
        selectFolder: false,
      }),
    ).toBeUndefined();
  });
});

describe('getInitialLibraryName()', () => {
  /** @type {AssetLibraryFolderMap} */
  const assetLibraryFolderMap = {
    field: { folder: undefined, enabled: false },
    entry: { folder: undefined, enabled: false },
    global: { folder: browsableFolder, enabled: true },
  };

  const cloud = /** @type {[string, MediaLibraryService]} */ (['cloudinary', {}]);
  const stock = /** @type {[string, MediaLibraryService]} */ (['pexels', {}]);

  const args = {
    assetLibraryFolderMap,
    isDefaultLibraryEnabled: true,
    selectFolder: false,
    hasPendingFiles: false,
    cloudServiceEntries: [cloud],
    externalServiceEntries: [cloud, stock].reverse(),
  };

  test('selects the first repository folder offered', () => {
    expect(getInitialLibraryName({ ...args, hasPendingFiles: true })).toBe('default-global');
  });

  test('selects the first cloud storage service for pending files', () => {
    expect(
      getInitialLibraryName({ ...args, isDefaultLibraryEnabled: false, hasPendingFiles: true }),
    ).toBe('cloudinary');
    // Without a cloud storage service, the first external service is selected
    expect(
      getInitialLibraryName({
        ...args,
        isDefaultLibraryEnabled: false,
        hasPendingFiles: true,
        cloudServiceEntries: [],
      }),
    ).toBe('pexels');
  });

  test('selects the first external service otherwise', () => {
    expect(getInitialLibraryName({ ...args, isDefaultLibraryEnabled: false })).toBe('pexels');
  });

  test('selects the first location marked as the default that’s offered', () => {
    expect(getInitialLibraryName({ ...args, preferredLibraryNames: ['cloudinary'] })).toBe(
      'cloudinary',
    );
    // The default library stands for the first repository folder
    expect(
      getInitialLibraryName({ ...args, preferredLibraryNames: ['default', 'cloudinary'] }),
    ).toBe('default-global');
    // A location that isn’t offered, e.g. when a folder is to be selected, is skipped
    expect(
      getInitialLibraryName({ ...args, preferredLibraryNames: ['aws_s3', 'cloudinary'] }),
    ).toBe('cloudinary');
    expect(
      getInitialLibraryName({
        ...args,
        isDefaultLibraryEnabled: false,
        preferredLibraryNames: ['default', 'cloudinary'],
      }),
    ).toBe('cloudinary');
    expect(
      getInitialLibraryName({
        ...args,
        cloudServiceEntries: [],
        preferredLibraryNames: ['cloudinary'],
      }),
    ).toBe('default-global');
  });

  test('skips a marked service that can’t take the pending files', () => {
    const uploader = /** @type {[string, MediaLibraryService]} */ (
      /** @type {unknown} */ (['aws_s3', { upload: vi.fn() }])
    );

    expect(
      getInitialLibraryName({
        ...args,
        isDefaultLibraryEnabled: false,
        hasPendingFiles: true,
        cloudServiceEntries: [uploader, cloud],
        preferredLibraryNames: ['cloudinary', 'aws_s3'],
      }),
    ).toBe('aws_s3');
  });

  test('selects nothing without any location', () => {
    expect(
      getInitialLibraryName({
        ...args,
        isDefaultLibraryEnabled: false,
        cloudServiceEntries: [],
        externalServiceEntries: [],
      }),
    ).toBe('');
  });
});

describe('getNewFileLocationName()', () => {
  const collectionFolder = createMockAssetFolder({
    collectionName: 'posts',
    internalPath: 'static/posts',
  });

  /** @type {AssetLibraryFolderMap} */
  const assetLibraryFolderMap = {
    field: { folder: undefined, enabled: false },
    entry: { folder: undefined, enabled: false },
    collection: { folder: collectionFolder, enabled: true },
    global: { folder: browsableFolder, enabled: true },
  };

  const cloudinary = /** @type {[string, MediaLibraryService]} */ (['cloudinary', {}]);
  const s3 = /** @type {[string, any]} */ (['aws-s3', { upload: vi.fn() }]);
  const r2 = /** @type {[string, any]} */ (['cloudflare-r2', { upload: vi.fn() }]);

  const args = {
    assetLibraryFolderMap,
    isDefaultLibraryEnabled: true,
    cloudServiceEntries: [cloudinary],
  };

  test('selects the field’s default repository folder', () => {
    expect(getNewFileLocationName(args)).toBe('default-collection');
  });

  test('selects the entry folder with template tags even if the field has none', () => {
    const entryFolder = createMockAssetFolder({
      internalPath: 'a/{{slug}}',
      hasTemplateTags: true,
    });

    expect(
      getNewFileLocationName({
        ...args,
        assetLibraryFolderMap: {
          ...assetLibraryFolderMap,
          entry: { folder: entryFolder, enabled: true },
        },
      }),
    ).toBe('default-entry');
    // Not offered in the dialog, as Global Assets lists its assets, where the file goes then
    expect(
      getNewFileLocationName({
        ...args,
        assetLibraryFolderMap: {
          ...assetLibraryFolderMap,
          entry: { folder: entryFolder, enabled: false },
        },
      }),
    ).toBe('default-global');
    // Nor Global Assets
    expect(
      getNewFileLocationName({
        ...args,
        assetLibraryFolderMap: {
          ...assetLibraryFolderMap,
          entry: { folder: entryFolder, enabled: false },
          global: { folder: browsableFolder, enabled: false },
        },
      }),
    ).toBeUndefined();
  });

  test('returns nothing if the repository folder can’t take the file', () => {
    expect(getNewFileLocationName({ ...args, isDefaultLibraryEnabled: false })).toBeUndefined();
    expect(
      getNewFileLocationName({
        ...args,
        assetLibraryFolderMap: {
          collection: { folder: { ...collectionFolder, readonly: true }, enabled: true },
        },
      }),
    ).toBeUndefined();
    expect(getNewFileLocationName({ ...args, assetLibraryFolderMap: {} })).toBeUndefined();

    // A folder the CMS itself is served from
    vi.mocked(isCmsFolderPath).mockReturnValueOnce(true);
    expect(getNewFileLocationName(args)).toBeUndefined();
    expect(isCmsFolderPath).toHaveBeenCalledWith('static/posts');
    // A folder without a fixed path
    expect(
      getNewFileLocationName({
        ...args,
        assetLibraryFolderMap: {
          collection: { folder: { ...collectionFolder, internalPath: undefined }, enabled: true },
        },
      }),
    ).toBe('default-collection');
  });

  test('returns nothing if the location is ambiguous', () => {
    expect(getNewFileLocationName({ ...args, cloudServiceEntries: [s3] })).toBeUndefined();
    expect(
      getNewFileLocationName({
        ...args,
        isDefaultLibraryEnabled: false,
        cloudServiceEntries: [s3, r2],
      }),
    ).toBeUndefined();
  });

  test('selects the location marked with the `default` option', () => {
    expect(
      getNewFileLocationName({
        ...args,
        cloudServiceEntries: [s3, r2],
        preferredLibraryNames: ['cloudflare-r2'],
      }),
    ).toBe('cloudflare-r2');
    expect(
      getNewFileLocationName({
        ...args,
        cloudServiceEntries: [s3, r2],
        preferredLibraryNames: ['default'],
      }),
    ).toBe('default-collection');
  });

  test('selects the only cloud storage service that can upload', () => {
    expect(
      getNewFileLocationName({
        ...args,
        isDefaultLibraryEnabled: false,
        cloudServiceEntries: [cloudinary, s3],
      }),
    ).toBe('aws-s3');
  });
});

describe('getStockAssetProviderEntries()', () => {
  test('leaves out a provider without the kind of files picked', async () => {
    const { allStockAssetProviders } =
      await import('$lib/services/integrations/media-libraries/stock');

    vi.mocked(getStockAssetMediaLibraryOptions).mockReturnValue({
      providers: ['pexels', 'picsum'],
    });

    /**
     * Get the IDs of the providers offered for a kind.
     * @param {'image' | 'video'} [kind] Kind.
     * @returns {string[]} IDs.
     */
    const getIds = (kind) =>
      getStockAssetProviderEntries({
        selectFolder: false,
        isDefaultLibraryEnabled: true,
        kind,
      }).map(([id]) => id);

    // A provider only has images unless it says otherwise
    expect(getIds('image')).toEqual(['picsum', 'pexels']);
    expect(getIds('video')).toEqual([]);

    const { pexels } = allStockAssetProviders;

    pexels.kinds = ['image', 'video'];

    expect(getIds('video')).toEqual(['pexels']);
    expect(getIds()).toEqual(['picsum', 'pexels']);

    delete pexels.kinds;
  });

  test('returns nothing for folder selection', () => {
    vi.mocked(getStockAssetMediaLibraryOptions).mockReturnValue({ providers: ['picsum'] });

    expect(
      getStockAssetProviderEntries({ selectFolder: true, isDefaultLibraryEnabled: true }),
    ).toEqual([]);
    expect(getStockAssetMediaLibraryOptions).not.toHaveBeenCalled();
  });

  test('returns the configured providers, sorted by name', () => {
    const fieldConfig = /** @type {any} */ ({ name: 'image', widget: 'image' });

    vi.mocked(getStockAssetMediaLibraryOptions).mockReturnValue({
      // Includes a retired provider, which the type no longer lists
      providers: /** @type {any} */ (['unsplash', 'pexels', 'picsum']),
    });

    expect(
      getStockAssetProviderEntries({
        fieldConfig,
        selectFolder: false,
        isDefaultLibraryEnabled: true,
      }).map(([id]) => id),
    ).toEqual(['picsum', 'pexels', 'unsplash']);
    expect(getStockAssetMediaLibraryOptions).toHaveBeenCalledWith({ fieldConfig });
  });

  test('requires the default library for a provider without hotlinking', () => {
    vi.mocked(getStockAssetMediaLibraryOptions).mockReturnValue({
      // Includes a retired provider, which the type no longer lists
      providers: /** @type {any} */ (['unsplash', 'pexels', 'picsum']),
    });

    expect(
      getStockAssetProviderEntries({ selectFolder: false, isDefaultLibraryEnabled: false }).map(
        ([id]) => id,
      ),
    ).toEqual(['picsum', 'unsplash']);
  });

  test('defaults to no providers', () => {
    vi.mocked(getStockAssetMediaLibraryOptions).mockReturnValue(/** @type {any} */ ({}));

    expect(
      getStockAssetProviderEntries({ selectFolder: false, isDefaultLibraryEnabled: true }),
    ).toEqual([]);
  });

  test('offers videos without the default library only when they’re linked', async () => {
    const { allStockAssetProviders } =
      await import('$lib/services/integrations/media-libraries/stock');

    const { pexels } = allStockAssetProviders;

    pexels.kinds = ['image', 'video'];

    /**
     * Get the entries with the default library disabled.
     * @param {'image' | 'video'} kind Kind.
     * @param {'file' | 'url'} videoOutput Output.
     * @returns {[string, any][]} Entries.
     */
    const getEntries = (kind, videoOutput) => {
      vi.mocked(getStockAssetMediaLibraryOptions).mockReturnValue({
        providers: ['pexels'],
        video_output: videoOutput,
      });

      return getStockAssetProviderEntries({
        selectFolder: false,
        isDefaultLibraryEnabled: false,
        kind,
      });
    };

    expect(getEntries('video', 'file')).toEqual([]);
    expect(getEntries('image', 'url')).toEqual([]);

    const [[id, service]] = getEntries('video', 'url');

    expect(id).toBe('pexels');
    expect(service.offeredKind).toBe('video');

    delete pexels.kinds;
  });
});

describe('createLocations()', () => {
  const s3 = /** @type {any} */ ({ serviceLabel: 'Amazon S3', authType: 'password', upload: true });
  const cloudinary = /** @type {any} */ ({ serviceLabel: 'Cloudinary', authType: 'widget' });
  /** @type {LocationsOptions} */
  let options;

  /**
   * Create the locations.
   * @param {Partial<LocationsOptions>} [overrides] Options.
   * @returns {Locations} Locations.
   */
  const create = (overrides = {}) => {
    const state = $state({
      assetLibraryFolderMap: { global: { folder: browsableFolder, enabled: true } },
      enabledCloudServiceEntries: [
        ['cloudinary', cloudinary],
        ['aws_s3', s3],
      ],
      fieldConfig: /** @type {any} */ ({ name: 'image', widget: 'image' }),
      draft: undefined,
      locale: undefined,
      selectFolder: false,
      hasPendingFiles: false,
      ...overrides,
    });

    options = /** @type {LocationsOptions} */ (state);

    return createLocations(() => options);
  };

  test('falls back to YouTube when nothing else is offered', () => {
    const locations = create({
      assetLibraryFolderMap: {},
      enabledCloudServiceEntries: [],
      youtube: true,
    });

    expect(locations.current).toBe('youtube');
  });

  test('offers the repository, the cloud services and the stock providers', () => {
    vi.mocked(getStockAssetMediaLibraryOptions).mockReturnValueOnce({ providers: ['picsum'] });

    const locations = create();

    expect(locations.repositoryEnabled).toBe(true);
    expect(locations.cloudServiceEntries.map(([id]) => id)).toEqual(['cloudinary', 'aws_s3']);
    expect(locations.stockProviderEntries.map(([id]) => id)).toEqual(['picsum']);
    expect(locations.externalServiceEntries.map(([id]) => id)).toEqual([
      'aws_s3',
      'cloudinary',
      'picsum',
    ]);
    expect(locations.preferredNames).toEqual([]);
    // Dropping a file on the field would be ambiguous
    expect(locations.newFileLocationName).toBeUndefined();
    expect(create({ enabledCloudServiceEntries: [] }).newFileLocationName).toBe('default-global');
  });

  test('offers the repository alone for a folder', () => {
    const locations = create({ selectFolder: true });

    expect(locations.externalServiceEntries).toEqual([]);
    expect(locations.current).toBe('default-global');
  });

  test('offers no repository folder if the media library is disabled', () => {
    vi.mocked(getMediaLibraryOptions).mockReturnValueOnce(false);

    const locations = create();

    expect(locations.repositoryEnabled).toBe(false);
    expect(locations.current).toBe('aws_s3');
  });

  test('offers to create an image for an image field, if it can be stored', () => {
    const base = {
      kind: /** @type {const} */ ('image'),
      enabledCloudServiceEntries:
        /** @type {LocationsOptions['enabledCloudServiceEntries']} */ ([]),
    };

    const locations = create(base);

    expect(locations.creationMethods.map(({ name }) => name)).toEqual(['ai', 'qr_code']);
    expect(locations.creationMethod).toBeUndefined();

    locations.current = getImageCreationLocationName('qr_code');
    expect(locations.creationMethod?.name).toBe('qr_code');
    expect(locations).toMatchObject({ folderKey: undefined, isCloud: false, isStock: false });

    locations.reset();
    expect(locations.current).toBe('default-global');

    expect(create({ ...base, kind: undefined }).creationMethods).toEqual([]);
    expect(create({ ...base, selectFolder: true }).creationMethods).toEqual([]);
    // It’s unclear where the image would go
    expect(create({ kind: 'image' }).creationMethods).toEqual([]);
  });

  test('tells what is selected', () => {
    vi.mocked(getStockAssetMediaLibraryOptions).mockReturnValueOnce({
      providers: ['picsum', 'pexels'],
    });

    const locations = create();

    expect(locations).toMatchObject({
      current: 'default-global',
      folderKey: 'global',
      isCloud: false,
      canBrowseCloud: false,
      isStock: false,
      isStockReady: false,
    });

    locations.current = 'aws_s3';
    expect(locations).toMatchObject({
      folderKey: undefined,
      isCloud: true,
      canBrowseCloud: true,
      isStock: false,
    });

    // Its own widget is used
    locations.current = 'cloudinary';
    expect(locations).toMatchObject({ isCloud: true, canBrowseCloud: false });

    locations.current = 'picsum';
    expect(locations).toMatchObject({ isCloud: false, isStock: true, isStockReady: true });

    // An API key is needed
    locations.current = 'pexels';
    expect(locations).toMatchObject({ isStock: true, isStockReady: false });
    vi.mocked(getApiKey).mockReturnValueOnce('key');
    expect(locations.isStockReady).toBe(true);
  });

  test('can’t browse a cloud service with an unresolved prefix', () => {
    vi.mocked(fillLibraryPrefix).mockReturnValueOnce({ fieldConfig: undefined, unresolved: true });

    const locations = create({
      assetLibraryFolderMap: {},
      enabledCloudServiceEntries: [['aws_s3', s3]],
    });

    expect(locations.current).toBe('aws_s3');
    expect(locations).toMatchObject({ isCloud: true, canBrowseCloud: false });
    expect(locations.filledPrefix.unresolved).toBe(true);
  });

  test('keeps the location once it has taken over the pending files', () => {
    const locations = create({
      assetLibraryFolderMap: {},
      enabledCloudServiceEntries: [
        ['uploadcare', { ...s3, serviceLabel: 'Uploadcare' }],
        ['aws_s3', s3],
      ],
      hasPendingFiles: true,
    });

    expect(locations.current).toBe('uploadcare');
    options.hasPendingFiles = false;
    expect(locations.current).toBe('uploadcare');

    // Selected again as the locations offered change
    options.enabledCloudServiceEntries = [['aws_s3', s3]];
    expect(locations.current).toBe('aws_s3');
  });
});

describe('getInitialLibraryName() with a fallback', () => {
  test('takes it only when nothing else is offered', () => {
    const args = {
      assetLibraryFolderMap: /** @type {any} */ ({}),
      isDefaultLibraryEnabled: false,
      selectFolder: false,
      hasPendingFiles: false,
      cloudServiceEntries: [],
      externalServiceEntries: [],
      fallbackLibraryName: 'youtube',
    };

    expect(getInitialLibraryName(args)).toBe('youtube');
    expect(
      getInitialLibraryName({
        ...args,
        externalServiceEntries: /** @type {any} */ ([['pexels', {}]]),
      }),
    ).toBe('pexels');
  });
});
