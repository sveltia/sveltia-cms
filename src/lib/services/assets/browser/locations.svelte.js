import { untrack } from 'svelte';

import {
  findOfferedFolderKey,
  getRedirectedUploadFolder,
} from '$lib/services/assets/browser/folder-helpers';
import { fillLibraryPrefix } from '$lib/services/assets/external/prefix';
import { hasFixedPath } from '$lib/services/assets/fixed-path';
import { getImageCreationMethods } from '$lib/services/assets/image-creation/methods';
import { isCmsFolderPath } from '$lib/services/assets/reserved';
import { getDefaultAssetFolder } from '$lib/services/contents/fields/file/helpers';
import { getDroppedFileDestination } from '$lib/services/contents/fields/file/resources';
import { getMediaLibraryOptions } from '$lib/services/integrations/media-libraries';
import {
  findPreferredLibraryName,
  getPreferredLibraryNames,
  getUploadServiceId,
} from '$lib/services/integrations/media-libraries/options';
import {
  allStockAssetProviders,
  getStockAssetMediaLibraryOptions,
} from '$lib/services/integrations/media-libraries/stock';
import { getApiKey } from '$lib/services/user/api-keys';

/**
 * @import {
 * AssetFolderInfo,
 * AssetLibraryFolderMap,
 * EntryDraft,
 * InternalLocaleCode,
 * MediaLibraryAssetKind,
 * MediaLibraryService,
 * } from '$lib/types/private';
 * @import { MediaField, MediaLibraries, StockAssetProviderName } from '$lib/types/public';
 * @import { ImageCreationMethod } from '$lib/services/assets/image-creation/methods';
 */

/**
 * Sort services by their label in alphabetical order.
 * @param {[string, { serviceLabel: string }]} a First service entry.
 * @param {[string, { serviceLabel: string }]} b Second service entry.
 * @returns {number} Sorting order value.
 */
export const sortServicesByName = (a, b) => {
  const nameA = a[1].serviceLabel.toLowerCase();
  const nameB = b[1].serviceLabel.toLowerCase();

  return nameA.localeCompare(nameB);
};

/**
 * Prefix of the name of a default library (repository) folder in the Select Assets dialog, followed
 * by the folder’s key in the asset library folder map, e.g. `default-collection`.
 */
const DEFAULT_LIBRARY_NAME_PREFIX = 'default-';

/**
 * Get the name of a default library (repository) folder in the Select Assets dialog.
 * @param {string} key Key of the folder in the asset library folder map, e.g. `collection` or
 * `assets:icons`.
 * @returns {string} Library name, e.g. `default-collection`.
 */
export const getDefaultLibraryName = (key) => `${DEFAULT_LIBRARY_NAME_PREFIX}${key}`;

/**
 * Get the key of a default library (repository) folder in the asset library folder map from its
 * name in the Select Assets dialog.
 * @param {string} name Library name, e.g. `default-collection`.
 * @returns {string | undefined} Key, e.g. `collection`, or `undefined` if the library isn’t a
 * repository folder, but a cloud storage service or a stock photo provider.
 */
export const getDefaultLibraryFolderKey = (name) =>
  name.startsWith(DEFAULT_LIBRARY_NAME_PREFIX)
    ? name.slice(DEFAULT_LIBRARY_NAME_PREFIX.length)
    : undefined;

/**
 * Get the name of the location for creating an image in the Select Assets dialog.
 * @param {string} method Name of the creation method, e.g. `qr_code`.
 * @returns {string} Location name, e.g. `new-image-qr_code`.
 */
export const getImageCreationLocationName = (method) => `new-image-${method}`;

/**
 * Check if a repository folder is offered in the Select Assets dialog. Folder selection takes a
 * folder that can be browsed by subfolder.
 * @param {{ folder: AssetFolderInfo | undefined, enabled: boolean }} entry Folder map entry.
 * @param {boolean} selectFolder Whether a folder is to be selected instead of files.
 * @returns {boolean} Result.
 */
export const isFolderOffered = ({ folder, enabled }, selectFolder) =>
  enabled && (!selectFolder || hasFixedPath(folder));

/**
 * Get the name of the first repository folder offered in the dialog, which is selected when the
 * dialog opens.
 * @param {object} args Arguments.
 * @param {AssetLibraryFolderMap} args.assetLibraryFolderMap Asset library folder map.
 * @param {boolean} args.isDefaultLibraryEnabled Whether the default media library is enabled.
 * @param {boolean} args.selectFolder Whether a folder is to be selected instead of files.
 * @returns {string | undefined} Library name, e.g. `default-collection`, or `undefined` if no
 * folder is offered.
 */
export const getFirstDefaultLibraryName = ({
  assetLibraryFolderMap,
  isDefaultLibraryEnabled,
  selectFolder,
}) => {
  if (!isDefaultLibraryEnabled) {
    return undefined;
  }

  const id = Object.entries(assetLibraryFolderMap).find(([, entry]) =>
    isFolderOffered(entry, selectFolder),
  )?.[0];

  return id ? getDefaultLibraryName(id) : undefined;
};

/**
 * Get the name of the location selected when the dialog opens: the first location marked with the
 * `default` option that’s offered, or else the first repository folder offered, or else
 * the first cloud storage service if there are files to be uploaded to it, or else the first
 * external service.
 * @param {object} args Arguments.
 * @param {AssetLibraryFolderMap} args.assetLibraryFolderMap Asset library folder map.
 * @param {boolean} args.isDefaultLibraryEnabled Whether the default media library is enabled.
 * @param {boolean} args.selectFolder Whether a folder is to be selected instead of files.
 * @param {boolean} args.hasPendingFiles Whether files dropped on the field are waiting to be
 * uploaded to a cloud storage service.
 * @param {[string, MediaLibraryService][]} args.cloudServiceEntries Cloud storage services offered.
 * @param {[string, MediaLibraryService][]} args.externalServiceEntries Cloud storage services and
 * stock asset providers offered, sorted by name.
 * @param {string[]} [args.preferredLibraryNames] Names of the media libraries marked with the
 * `default` option, in order of precedence. The default library, `default`, stands for the first
 * repository folder offered.
 * @param {string} [args.fallbackLibraryName] Location selected if none of the above is offered,
 * e.g. `youtube`.
 * @returns {string} Library name. Empty if no location is offered, which is the case when a folder
 * is to be selected but the field has no folder that can be browsed.
 */
export const getInitialLibraryName = ({
  assetLibraryFolderMap,
  isDefaultLibraryEnabled,
  selectFolder,
  hasPendingFiles,
  cloudServiceEntries,
  externalServiceEntries,
  preferredLibraryNames = [],
  fallbackLibraryName = '',
}) => {
  const firstDefaultLibraryName = getFirstDefaultLibraryName({
    assetLibraryFolderMap,
    isDefaultLibraryEnabled,
    selectFolder,
  });

  // A cloud storage service isn’t offered when a folder is to be selected, or when it’s disabled
  // for the field. Files waiting to be uploaded need a service that can take them.
  const preferredName = findPreferredLibraryName({
    preferredLibraryNames,
    repositoryAvailable: !!firstDefaultLibraryName,
    cloudServiceEntries,
    uploadRequired: hasPendingFiles,
  });

  if (preferredName && preferredName !== 'default') {
    return preferredName;
  }

  if (firstDefaultLibraryName) {
    return firstDefaultLibraryName;
  }

  // A cloud storage service can take the files to be uploaded
  const [serviceId] = (hasPendingFiles ? cloudServiceEntries[0] : undefined) ??
    externalServiceEntries[0] ?? [fallbackLibraryName];

  return serviceId;
};

/**
 * Get the name of the location a new file goes to, retrieved from a URL or created in the dialog:
 * the one files dropped on the field go to, which is the field’s default repository folder or a
 * cloud storage service that can upload them. Like dropping, neither is offered if no location can
 * take the file, or if several can and none is marked with the `default` option, to avoid confusion
 * about where the file will be stored.
 * @param {object} args Arguments.
 * @param {AssetLibraryFolderMap} args.assetLibraryFolderMap Asset library folder map.
 * @param {boolean} args.isDefaultLibraryEnabled Whether the default media library is enabled.
 * @param {[string, MediaLibraryService][]} args.cloudServiceEntries Cloud storage services offered.
 * @param {string[]} [args.preferredLibraryNames] Names of the media libraries marked with the
 * `default` option, in order of precedence. `default` stands for the repository.
 * @returns {string | undefined} Library name, e.g. `default-collection` or `aws-s3`, or `undefined`
 * if the file can’t be stored.
 */
export const getNewFileLocationName = ({
  assetLibraryFolderMap,
  isDefaultLibraryEnabled,
  cloudServiceEntries,
  preferredLibraryNames = [],
}) => {
  const folder = isDefaultLibraryEnabled ? getDefaultAssetFolder(assetLibraryFolderMap) : undefined;

  // The folder has to be offered in the dialog, or be the one a file uploaded at the root of Global
  // Assets goes to, and writable: a folder the CMS itself is served from, such as `admin`, can’t be
  // changed either
  const folderKey =
    folder && !folder.readonly && !isCmsFolderPath(folder.internalPath ?? '')
      ? (findOfferedFolderKey(assetLibraryFolderMap, folder) ??
        (getRedirectedUploadFolder({ assetLibraryFolderMap, folderKey: 'global' })
          ? 'global'
          : undefined))
      : undefined;

  const { destination, ambiguous } = getDroppedFileDestination({
    repositoryAvailable: !!folderKey,
    cloudServiceEntries,
    preferredLibraryNames,
  });

  if (!destination || ambiguous) {
    return undefined;
  }

  if (destination === 'repository') {
    return getDefaultLibraryName(/** @type {string} */ (folderKey));
  }

  // A cloud destination means a service can upload the file
  return /** @type {string} */ (getUploadServiceId({ preferredLibraryNames, cloudServiceEntries }));
};

/**
 * Get the stock asset providers offered in the dialog, sorted by name.
 * @param {object} args Arguments.
 * @param {MediaField} [args.fieldConfig] Field configuration.
 * @param {boolean} args.selectFolder Whether a folder is to be selected instead of files. A folder
 * can only be picked from the repository, so no provider is offered then.
 * @param {boolean} args.isDefaultLibraryEnabled Whether the default media library is enabled.
 * @param {MediaLibraryAssetKind} [args.kind] Kind of files to be selected. A provider without that
 * kind of files isn’t offered. Any provider is offered for a File field, which takes any file.
 * @returns {[string, MediaLibraryService][]} Provider entries.
 */
export const getStockAssetProviderEntries = ({
  fieldConfig,
  selectFolder,
  isDefaultLibraryEnabled,
  kind,
}) => {
  if (selectFolder) {
    return [];
  }

  const { providers = [], video_output: videoOutput } = getStockAssetMediaLibraryOptions({
    fieldConfig,
  });

  // Whether the files are linked rather than downloaded into the repository
  const linked = kind === 'video' && videoOutput === 'url';

  return Object.entries(allStockAssetProviders)
    .filter(
      ([serviceId, { hotlinking, kinds = ['image'] }]) =>
        providers.includes(/** @type {StockAssetProviderName} */ (serviceId)) &&
        (!kind || kinds.includes(kind)) &&
        // When hotlinking is not required, files are downloaded and then uploaded to the
        // repository, so the default library has to be configured.
        (hotlinking || linked || isDefaultLibraryEnabled),
    )
    .map(
      /**
       * Note that only videos are offered by the provider, to label the group of locations.
       * @param {[string, MediaLibraryService]} entry Provider entry.
       * @returns {[string, MediaLibraryService]} Entry.
       */
      ([serviceId, service]) => [
        serviceId,
        kind === 'video' ? { ...service, offeredKind: 'video' } : service,
      ],
    )
    .sort(sortServicesByName);
};

/**
 * What {@link Locations} are made from.
 * @typedef {object} LocationsOptions
 * @property {AssetLibraryFolderMap} assetLibraryFolderMap Asset library folder map.
 * @property {[string, MediaLibraryService][]} enabledCloudServiceEntries Cloud storage services
 * enabled for the field.
 * @property {MediaField | undefined} fieldConfig Field configuration.
 * @property {EntryDraft | null | undefined} draft Associated entry draft.
 * @property {InternalLocaleCode | undefined} locale Locale the assets are selected for.
 * @property {MediaLibraryAssetKind | undefined} [kind] Kind of files to be selected.
 * @property {boolean} selectFolder Whether a folder is to be selected instead of files, which can
 * only be picked from the repository.
 * @property {boolean} hasPendingFiles Whether files dropped on the field are waiting to be
 * uploaded to a cloud storage service.
 * @property {boolean} [youtube] Whether YouTube is offered.
 */

/**
 * Locations offered in the Select Assets dialog, and the selected one, created with
 * {@link createLocations}.
 * @typedef {object} Locations
 * @property {string} current Name of the selected location: the first location marked with the
 * `default` option that’s offered, or else the first location offered, until the user picks
 * another, and again whenever the locations offered change.
 * @property {boolean} repositoryEnabled Whether any repository folder is offered.
 * @property {[string, MediaLibraryService][]} cloudServiceEntries Cloud storage services offered.
 * @property {[string, MediaLibraryService][]} stockProviderEntries Stock asset providers offered.
 * @property {[string, MediaLibraryService][]} externalServiceEntries Both of them, sorted by name.
 * @property {ImageCreationMethod[]} creationMethods Ways to create an image offered. They’re only
 * for an image field, and need a destination: see `newFileLocationName`.
 * @property {ImageCreationMethod | undefined} creationMethod Selected way to create an image, if
 * one is selected.
 * @property {string[]} preferredNames Names of the media libraries marked with the `default`
 * option, in order of precedence.
 * @property {string | undefined} newFileLocationName Location a file retrieved from a URL, or an
 * image created in the dialog, goes to, the same as a file dropped on the field. Neither is offered
 * without one.
 * @property {string | undefined} folderKey Key of the selected repository folder in the folder map,
 * if one is selected.
 * @property {boolean} isCloud Whether a cloud storage service is selected.
 * @property {boolean} canBrowseCloud Whether the files on the selected cloud storage service can be
 * browsed and uploaded in the dialog. Not if the service provides its own widget, like Cloudinary,
 * or its `prefix` option can’t be filled yet.
 * @property {boolean} isStock Whether a stock asset provider is selected.
 * @property {boolean} isStockReady Whether the selected stock asset provider can be used, as it
 * needs no API key or the user has given one.
 * @property {() => void} reset Go back to the location selected at first.
 * @property {ReturnType<typeof fillLibraryPrefix>} filledPrefix Field configuration for the
 * selected service, with its `prefix` option filled, if any.
 */

/**
 * Create the state of the locations offered in the Select Assets dialog.
 * @param {() => LocationsOptions} getOptions Function returning the options, so the state follows
 * their changes.
 * @returns {Locations} Locations.
 */
export const createLocations = (getOptions) => {
  // Each option is followed on its own, so a change of one only updates what depends on it
  const {
    assetLibraryFolderMap,
    enabledCloudServiceEntries,
    fieldConfig,
    draft,
    locale,
    kind,
    selectFolder,
    hasPendingFiles,
    youtube,
  } = $derived(getOptions());

  const repositoryEnabled = $derived(
    getMediaLibraryOptions({ fieldConfig }) !== false &&
      Object.values(assetLibraryFolderMap).some((entry) => isFolderOffered(entry, selectFolder)),
  );

  const cloudServiceEntries = $derived(selectFolder ? [] : enabledCloudServiceEntries);

  const stockProviderEntries = $derived(
    getStockAssetProviderEntries({
      fieldConfig,
      selectFolder,
      isDefaultLibraryEnabled: repositoryEnabled,
      kind,
    }),
  );

  const externalServiceEntries = $derived(
    [...cloudServiceEntries, ...stockProviderEntries].sort(sortServicesByName),
  );

  const preferredNames = $derived(getPreferredLibraryNames(fieldConfig));

  const initialName = $derived(
    getInitialLibraryName({
      assetLibraryFolderMap,
      isDefaultLibraryEnabled: repositoryEnabled,
      selectFolder,
      // The files are taken over by the location, so their removal doesn’t change it
      hasPendingFiles: untrack(() => hasPendingFiles),
      cloudServiceEntries,
      externalServiceEntries,
      preferredLibraryNames: preferredNames,
      fallbackLibraryName: youtube ? 'youtube' : '',
    }),
  );

  let current = $derived(initialName);

  const newFileLocationName = $derived(
    getNewFileLocationName({
      assetLibraryFolderMap,
      isDefaultLibraryEnabled: repositoryEnabled,
      cloudServiceEntries: enabledCloudServiceEntries,
      preferredLibraryNames: preferredNames,
    }),
  );

  const creationMethods = $derived(
    kind === 'image' && !selectFolder && newFileLocationName
      ? getImageCreationMethods({ fieldConfig })
      : [],
  );

  const cloudService = $derived(cloudServiceEntries.find(([id]) => id === current)?.[1]);
  const stockProvider = $derived(stockProviderEntries.find(([id]) => id === current)?.[1]);

  const filledPrefix = $derived(
    fillLibraryPrefix({
      serviceId: /** @type {keyof MediaLibraries} */ (current),
      fieldConfig,
      draft,
      locale,
    }),
  );

  return {
    /* eslint-disable jsdoc/require-jsdoc -- described in the type */
    get current() {
      return current;
    },
    set current(name) {
      current = name;
    },
    get repositoryEnabled() {
      return repositoryEnabled;
    },
    get cloudServiceEntries() {
      return cloudServiceEntries;
    },
    get stockProviderEntries() {
      return stockProviderEntries;
    },
    get externalServiceEntries() {
      return externalServiceEntries;
    },
    get creationMethods() {
      return creationMethods;
    },
    get creationMethod() {
      return creationMethods.find(({ name }) => getImageCreationLocationName(name) === current);
    },
    get preferredNames() {
      return preferredNames;
    },
    get newFileLocationName() {
      return newFileLocationName;
    },
    get folderKey() {
      return getDefaultLibraryFolderKey(current);
    },
    get isCloud() {
      return !!cloudService;
    },
    get canBrowseCloud() {
      return !!cloudService && cloudService.authType !== 'widget' && !filledPrefix.unresolved;
    },
    get isStock() {
      return !!stockProvider;
    },
    get isStockReady() {
      return !!stockProvider && (stockProvider.authType === 'none' || !!getApiKey(current));
    },
    get filledPrefix() {
      return filledPrefix;
    },
    reset: () => {
      current = initialName;
    },
    /* eslint-enable jsdoc/require-jsdoc */
  };
};
