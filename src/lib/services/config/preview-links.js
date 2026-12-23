import { cmsConfig } from '$lib/services/config/state';

/**
 * @import { InternalCmsConfig } from '$lib/types/private';
 * @import { Collection, CollectionFile } from '$lib/types/public';
 */

/**
 * Check whether links to entries on the live site and deploy previews are shown for a collection or
 * a collection file. The `show_preview_links` option can be set globally, on a collection and on a
 * collection file, and the most specific one wins, so a collection can turn the links on while
 * they’re off globally, for example.
 * @param {object} [args] Arguments.
 * @param {InternalCmsConfig} [args.config] CMS configuration. Default: the current one.
 * @param {Collection} [args.collection] Entry or file collection.
 * @param {CollectionFile} [args.collectionFile] Collection file. File/singleton collection only.
 * @returns {boolean} Result.
 */
export const isShowingPreviewLinks = ({
  config = cmsConfig.current,
  collection,
  collectionFile,
} = {}) =>
  collectionFile?.show_preview_links ??
  collection?.show_preview_links ??
  config?.show_preview_links ??
  true;

/**
 * Check whether links to entries on the live site and deploy previews can be shown for anything at
 * all: unless they’re off globally, or when a collection, a collection file or a singleton turns
 * them on.
 * @param {object} [args] Arguments.
 * @param {InternalCmsConfig} [args.config] CMS configuration. Default: the current one.
 * @returns {boolean} Result.
 */
export const canShowPreviewLinks = ({ config = cmsConfig.current } = {}) => {
  if (config?.show_preview_links !== false) {
    return true;
  }

  const { collections = [], singletons = [] } = config;
  // Dividers in these lists have no such option, so they need no special handling
  const items = /** @type {any[]} */ ([...collections, ...singletons]);

  return items
    .flatMap((item) => [item, ...(item.files ?? [])])
    .some((item) => item.show_preview_links === true);
};
