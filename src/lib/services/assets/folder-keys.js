/**
 * @import { DefaultMediaLibraryFolder } from '$lib/types/public';
 */

/**
 * Keys of the standard repository folders a File/Image field can offer, besides `assets:` followed
 * by the name of an asset collection. They’re the names accepted by the `folders` option of the
 * default media library. The module has no imports, so the build script generating the
 * configuration schema can use it as well.
 * @type {DefaultMediaLibraryFolder[]}
 */
export const STANDARD_FOLDER_KEYS = ['field', 'entry', 'file', 'collection', 'global'];

/**
 * Prefix of the key of an asset collection folder, followed by the asset collection name, e.g.
 * `assets:icons`. The key is the folder’s `collectionName`.
 */
export const ASSET_COLLECTION_FOLDER_KEY_PREFIX = 'assets:';
