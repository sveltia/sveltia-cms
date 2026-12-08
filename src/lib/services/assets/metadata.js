import { isObject } from '@sveltia/utils/object';
import { sanitize } from 'isomorphic-dompurify';

import { parseFocalPoint } from '$lib/services/assets/focal-point';
import { memoizeOnSource } from '$lib/services/utils/cache';
import { createRawState } from '$lib/services/utils/state.svelte';
import { isHttpURL, isNonEmptyString, LINK_SANITIZE_OPTIONS } from '$lib/services/utils/string';

/**
 * @import {
 * Asset,
 * AssetMetadata,
 * AssetMetadataLicense,
 * AssetMetadataSource,
 * BaseAssetMetadataListItem,
 * WorkflowFile,
 * } from '$lib/types/private';
 */

/**
 * Folder holding the metadata of the assets, relative to the root directory. It mirrors the
 * repository: the metadata of `static/images/photo.jpg` is stored in
 * `.sveltia/media/static/images/photo.jpg.json`. It’s kept out of the media folders, so the
 * metadata isn’t published along with the site, nor taken for an entry or an asset.
 */
export const ASSET_METADATA_DIR = '.sveltia/media';

/**
 * Extension of an asset metadata file, appended to the asset’s file name.
 */
const ASSET_METADATA_EXTENSION = '.json';

/**
 * Asset metadata files in the repository, with their text.
 * @type {{ current: BaseAssetMetadataListItem[] }}
 */
export const assetMetadataFiles = createRawState([]);

/**
 * Check whether the given path is in the {@link ASSET_METADATA_DIR asset metadata folder}. Nothing
 * there is an entry or an asset, whether or not it’s a metadata file.
 * @param {string} path File path, relative to the root directory.
 * @returns {boolean} Result.
 */
export const isInAssetMetadataDir = (path) => path.startsWith(`${ASSET_METADATA_DIR}/`);

/**
 * Check whether the given path is that of an asset metadata file.
 * @param {string} path File path, relative to the root directory.
 * @returns {boolean} Result.
 */
export const isAssetMetadataPath = (path) =>
  isInAssetMetadataDir(path) &&
  path.endsWith(ASSET_METADATA_EXTENSION) &&
  // An asset name comes before the extension
  !path.slice(0, -ASSET_METADATA_EXTENSION.length).endsWith('/');

/**
 * Get the path of the metadata file of the asset at the given path.
 * @param {string} assetPath Asset path, relative to the root directory, e.g.
 * `static/images/photo.jpg`.
 * @returns {string} Metadata file path, e.g. `.sveltia/media/static/images/photo.jpg.json`.
 */
export const getAssetMetadataPath = (assetPath) =>
  `${ASSET_METADATA_DIR}/${assetPath}${ASSET_METADATA_EXTENSION}`;

/**
 * Get the path of the asset the metadata file at the given path describes.
 * @param {string} path Metadata file path, found with {@link isAssetMetadataPath}.
 * @returns {string} Asset path.
 */
export const getAssetPathFromMetadataPath = (path) =>
  path.slice(ASSET_METADATA_DIR.length + 1, -ASSET_METADATA_EXTENSION.length);

/**
 * Get the given value if it’s a non-empty string.
 * @param {unknown} value Value.
 * @returns {string | undefined} String.
 */
const getString = (value) => (isNonEmptyString(value) ? value : undefined);
/**
 * Get the given value if it’s an HTTP or HTTPS URL, which a link to a stock photo page or a license
 * is. Any other link is left out of the metadata.
 * @param {unknown} value Value.
 * @returns {string | undefined} URL, without surrounding whitespace.
 */
const getWebURL = (value) => (isHttpURL(value) ? /** @type {string} */ (value).trim() : undefined);

/**
 * Get the given value if it’s an object of non-empty strings keyed by locale, such as the
 * alternative text of an asset, leaving out the other values.
 * @param {unknown} value Value.
 * @returns {Record<string, string> | undefined} Text keyed by locale, or `undefined` if there’s
 * none.
 */
const getLocalizedText = (value) => {
  const entries = isObject(value)
    ? Object.entries(/** @type {Record<string, unknown>} */ (value)).filter(
        ([, text]) => !!getString(text),
      )
    : [];

  return entries.length
    ? /** @type {Record<string, string>} */ (Object.fromEntries(entries))
    : undefined;
};

/**
 * Get the given value if it’s an object holding the values of custom properties, leaving out the
 * values of an unexpected type: a property can hold a string, a number or a boolean, or strings
 * keyed by locale.
 * @param {unknown} value Value.
 * @returns {Record<string, any> | undefined} Values keyed by property name, or `undefined` if
 * there’s none.
 */
const getCustomFieldValues = (value) => {
  const entries = isObject(value)
    ? Object.entries(/** @type {Record<string, unknown>} */ (value)).flatMap(
        /**
         * Get the entry of a valid value.
         * @param {[string, unknown]} entry Entry.
         * @returns {[string, any][]} The entry, or nothing.
         */
        ([name, item]) => {
          if (typeof item === 'number' || typeof item === 'boolean') {
            return [[name, item]];
          }

          const text = typeof item === 'string' ? getString(item) : getLocalizedText(item);

          return text === undefined ? [] : [[name, text]];
        },
      )
    : [];

  return entries.length ? Object.fromEntries(entries) : undefined;
};

/**
 * Remove the properties whose value is `undefined` from the given object.
 * @template {Record<string, any>} T
 * @param {T} obj Object.
 * @returns {T} New object.
 */
const compact = (obj) =>
  /** @type {T} */ (
    Object.fromEntries(Object.entries(obj).filter(([, value]) => value !== undefined))
  );

/**
 * Parse the text of an asset metadata file. A file that isn’t a JSON object is ignored, and so is
 * any property of an unexpected type, as the file can be edited outside the CMS. The credit is
 * sanitized to contain only text and links, as it’s inserted into entries as HTML.
 * @param {string | undefined} text File text.
 * @returns {AssetMetadata | undefined} Metadata, or `undefined` if the file can’t be read or has
 * nothing to use.
 */
export const parseAssetMetadata = (text) => {
  if (!text) {
    return undefined;
  }

  /** @type {unknown} */
  let data;

  try {
    data = JSON.parse(text);
  } catch {
    return undefined;
  }

  if (!isObject(data)) {
    return undefined;
  }

  const { credit, source, alt, description, license, fields, tags, focus } =
    /** @type {Record<string, unknown>} */ (data);

  const creditHTML = getString(credit);
  const sanitizedCredit = creditHTML ? sanitize(creditHTML, LINK_SANITIZE_OPTIONS) : undefined;
  const sourceProps = isObject(source) ? /** @type {Record<string, unknown>} */ (source) : {};
  const service = getString(sourceProps.service);
  const licenseProps = isObject(license) ? /** @type {Record<string, unknown>} */ (license) : {};
  const licenseName = getString(licenseProps.name)?.trim();

  const tagList = Array.isArray(tags)
    ? [...new Set(tags.flatMap((tag) => getString(tag)?.trim() ?? []))]
    : [];

  const metadata = compact({
    credit: getString(sanitizedCredit),
    source: service
      ? compact({ service, id: getString(sourceProps.id), url: getWebURL(sourceProps.url) })
      : undefined,
    alt: getLocalizedText(alt),
    description: getLocalizedText(description),
    license: licenseName
      ? compact({ name: licenseName, url: getWebURL(licenseProps.url) })
      : undefined,
    fields: getCustomFieldValues(fields),
    tags: tagList.length ? tagList : undefined,
    focus: parseFocalPoint(focus),
  });

  return Object.keys(metadata).length ? metadata : undefined;
};

/**
 * Create the metadata of an imported file, such as a stock photo. The credit is sanitized like a
 * credit read from a metadata file.
 * @param {object} args Arguments.
 * @param {string} [args.credit] Attribution HTML.
 * @param {AssetMetadataSource} [args.source] Service the file comes from.
 * @param {AssetMetadataLicense} [args.license] License of the file.
 * @returns {AssetMetadata | undefined} Metadata, or `undefined` if there’s nothing to keep.
 */
export const createAssetMetadata = ({ credit, source, license }) =>
  parseAssetMetadata(JSON.stringify({ credit, source, license }));

/**
 * Serialize the given metadata as the text of a metadata file.
 * @param {AssetMetadata} metadata Metadata.
 * @returns {string} JSON text, indented and ending with a newline, like a file edited by hand.
 */
export const serializeAssetMetadata = (metadata) => `${JSON.stringify(metadata, null, 2)}\n`;

/**
 * Metadata parsed from each metadata file, keyed by file path, along with the text it was parsed
 * from. A file whose text hasn’t changed when the files are replaced keeps its metadata object, so
 * the files aren’t all parsed again, and the caches keyed by the object, like the searchable text,
 * stay valid. The text is compared rather than the Git object ID, which is unknown for a file just
 * saved. Replaced along with the index, so a removed file isn’t kept.
 * @type {Map<string, { text: string | undefined, metadata: AssetMetadata | undefined }>}
 */
let parsedMetadataCache = new Map();

/**
 * Index of the metadata of the assets, keyed by asset path, rebuilt when the metadata files are
 * replaced. A file that can’t be read is left out.
 * @type {() => Map<string, AssetMetadata>}
 */
const getAssetMetadataMap = memoizeOnSource(
  () => assetMetadataFiles.current,
  (files) => {
    const previousCache = parsedMetadataCache;

    parsedMetadataCache = new Map(
      files.map(({ path, text }) => {
        const cached = previousCache.get(path);

        return [
          path,
          cached && cached.text === text ? cached : { text, metadata: parseAssetMetadata(text) },
        ];
      }),
    );

    return new Map(
      [...parsedMetadataCache].flatMap(([path, { metadata }]) =>
        metadata ? [[getAssetPathFromMetadataPath(path), metadata]] : [],
      ),
    );
  },
);

/**
 * Get the metadata of the given asset, such as the credit of a stock photo.
 * @param {Pick<Asset, 'path'>} asset Asset.
 * @returns {AssetMetadata | undefined} Metadata, or `undefined` if the asset has none.
 */
export const getAssetMetadata = ({ path }) => getAssetMetadataMap().get(path);

/**
 * Index of the asset metadata files, keyed by path, rebuilt when the files are replaced.
 * @type {() => Map<string, BaseAssetMetadataListItem>}
 */
export const getAssetMetadataFileMap = memoizeOnSource(
  () => assetMetadataFiles.current,
  (files) => new Map(files.map((file) => [file.path, file])),
);

/**
 * Get the metadata file of the asset at the given path.
 * @param {string} assetPath Asset path.
 * @returns {BaseAssetMetadataListItem | undefined} File, or `undefined` if the asset has none.
 */
export const getAssetMetadataFile = (assetPath) =>
  getAssetMetadataFileMap().get(getAssetMetadataPath(assetPath));

/**
 * Text of the asset metadata files, keyed by Git object ID, rebuilt when the files are replaced.
 * @type {() => Map<string, string | undefined>}
 */
const getAssetMetadataTextMap = memoizeOnSource(
  () => assetMetadataFiles.current,
  (files) => new Map(files.map(({ sha, text }) => [sha, text])),
);

/**
 * Get the metadata file of the asset at the given path as it is on a pull request branch: the file
 * the pull request has added or changed, nothing if it has deleted or renamed the file, or the file
 * on the configured branch if it hasn’t changed it. A branch file whose text isn’t known, e.g.
 * because a backend left it out, gets the text of the file with the same Git object ID on the
 * configured branch, if any, such as the file it was moved from.
 * @param {string} assetPath Asset path.
 * @param {WorkflowFile[] | Map<string, WorkflowFile>} [branchFiles] Files of the pull request, or
 * those keyed by path. Without them, the file on the configured branch is given.
 * @returns {{ path: string, sha: string, text?: string } | undefined} File, or `undefined` if the
 * asset has none.
 */
export const getBranchAssetMetadataFile = (assetPath, branchFiles) => {
  const path = getAssetMetadataPath(assetPath);

  const branchFile =
    branchFiles instanceof Map
      ? branchFiles.get(path)
      : branchFiles?.find((file) => file.path === path);

  if (!branchFile) {
    // A file the pull request has renamed is listed at its new path only, with no deletion of the
    // old one, so it’s no longer at the old path on the branch
    const files = branchFiles instanceof Map ? [...branchFiles.values()] : (branchFiles ?? []);

    if (files.some((file) => file.previousPath === path)) {
      return undefined;
    }

    return getAssetMetadataFileMap().get(path);
  }

  if (branchFile.deleted) {
    return undefined;
  }

  return branchFile.text === undefined
    ? { ...branchFile, text: getAssetMetadataTextMap().get(branchFile.sha) }
    : branchFile;
};

/**
 * Get a copy of the metadata of the given asset that can be changed without changing the cached
 * metadata, e.g. for a copy of the asset.
 * @param {Pick<Asset, 'path'>} asset Asset.
 * @returns {AssetMetadata | undefined} Metadata, or `undefined` if the asset has none.
 */
export const getAssetMetadataCopy = (asset) => {
  const metadata = getAssetMetadata(asset);

  return metadata ? structuredClone(metadata) : undefined;
};

/**
 * Get the HTML of the given credit to show in the CMS, where its links open in a new tab rather
 * than leaving the CMS. The credit is sanitized again, in case it doesn’t come from a metadata
 * file.
 * @param {string} credit Credit HTML.
 * @returns {string} HTML.
 */
export const getCreditDisplayHTML = (credit) => {
  const { body } = new DOMParser().parseFromString(
    sanitize(credit, LINK_SANITIZE_OPTIONS),
    'text/html',
  );

  body.querySelectorAll('a').forEach((link) => {
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
  });

  return body.innerHTML;
};

/**
 * Get the tags given to any asset in its metadata, sorted, to be suggested for the other assets.
 * Rebuilt when the metadata files are replaced.
 * @type {() => string[]}
 */
export const getUsedAssetTags = memoizeOnSource(
  () => assetMetadataFiles.current,
  () =>
    [...new Set([...getAssetMetadataMap().values()].flatMap(({ tags = [] }) => tags))].sort(
      (a, b) => a.localeCompare(b),
    ),
);
