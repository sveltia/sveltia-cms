import { toPlainContent } from '$lib/services/api/plain-content';
import { isCollectionIndexFile } from '$lib/services/contents/collection/entries/index-file';
import { createReplaceContext, getEntrySummary } from '$lib/services/contents/entry/summary';
import { getPublicLocale } from '$lib/services/contents/i18n/public-locale';

/**
 * @import { Entry, InternalEntryCollection, InternalLocaleCode } from '$lib/types/private';
 * @import { CustomEntrySummaryProps } from '$lib/types/public';
 */

/**
 * Get the props of a summary component registered with `CMS.registerEntrySummary()`, apart from
 * `viewType` and `getAsset`.
 * @param {object} args Arguments.
 * @param {InternalEntryCollection} args.collection Entry’s collection.
 * @param {Entry} args.entry Entry.
 * @returns {{
 * props: Omit<CustomEntrySummaryProps, 'viewType' | 'getAsset'>,
 * contentLocale: InternalLocaleCode,
 * }} Props, and the locale of the content they are made of.
 */
export const buildSummaryProps = ({ collection, entry }) => {
  const { content, locale } = createReplaceContext({
    collection,
    isIndexFile: isCollectionIndexFile(collection, entry),
    entry,
  });

  return {
    contentLocale: /** @type {InternalLocaleCode} */ (locale),
    props: {
      data: toPlainContent(content),
      summary: getEntrySummary(collection, entry, { useTemplate: true }),
      collection: collection.name,
      slug: entry.slug,
      locale: getPublicLocale(/** @type {InternalLocaleCode} */ (locale)),
    },
  };
};
