import { getAssetReferenceTarget } from '$lib/services/assets/reference-target';
import { findEntriesByAssets } from '$lib/services/assets/references';
import { cmsConfig } from '$lib/services/config';
import { getCollection } from '$lib/services/contents/collection';
import { entryTemplateFiles, getAllEntryTemplates } from '$lib/services/contents/templates';
import { readTemplateValues } from '$lib/services/contents/templates/values';
import { memoizeOnSources } from '$lib/services/utils/cache';

/**
 * @import { Asset, Entry, EntryTemplate, InternalEntryCollection } from '$lib/types/private';
 */

/**
 * An entry template that uses an asset.
 * @typedef {object} TemplateUsage
 * @property {EntryTemplate} template Template.
 * @property {InternalEntryCollection} collection Collection of the template.
 */

/**
 * Turn each template into an object shaped like an entry, so the values can be searched for asset
 * references the same way. These are only for searching: they have no file, and must never be
 * listed, saved or rewritten. A template of a collection that doesn’t exist is left out. It’s built
 * again once the templates or the config are replaced.
 * @type {() => Map<Entry, TemplateUsage>}
 */
const getTemplateEntries = memoizeOnSources(
  () => [entryTemplateFiles.current, cmsConfig.current],
  () =>
    new Map(
      getAllEntryTemplates().flatMap((template) => {
        const collection = getCollection(template.collectionName);

        if (collection?._type !== 'entry') {
          return [];
        }

        const locales = Object.fromEntries(
          Object.entries(template.content).map(([locale, rawContent]) => [
            locale,
            { content: readTemplateValues(rawContent, collection.fields).values },
          ]),
        );

        return [
          [
            /** @type {Entry} */ (/** @type {unknown} */ ({ slug: '', locales })),
            { template, collection },
          ],
        ];
      }),
    ),
);

/**
 * Get the object that changes whenever the result of {@link findTemplatesByAssets} can, to be used
 * as a cache source.
 * @returns {object} Object.
 */
export const getTemplateUsageSource = () => getTemplateEntries();

/**
 * Find the entry templates using each of the given assets, in one pass over the templates.
 * @param {Asset[]} assets Assets.
 * @returns {TemplateUsage[][]} Templates using each asset, in the order of the assets.
 */
export const findTemplatesByAssets = (assets) => {
  const templateEntries = getTemplateEntries();

  if (!assets.length || !templateEntries.size) {
    return assets.map(() => []);
  }

  /**
   * Get the template behind an object being searched.
   * @param {Entry} entry Object.
   * @returns {TemplateUsage} Template and its collection.
   */
  const getUsage = (entry) => /** @type {TemplateUsage} */ (templateEntries.get(entry));

  return findEntriesByAssets(
    assets.map((asset) => getAssetReferenceTarget(asset)),
    {
      entries: [...templateEntries.keys()],
      /**
       * Get the collection, which there is no file path to tell it from.
       * @param {Entry} entry Object.
       * @returns {TemplateUsage['collection']} Collection.
       */
      getDetachedCollection: (entry) => getUsage(entry).collection,
    },
  ).map((entries) => entries.map(getUsage));
};
