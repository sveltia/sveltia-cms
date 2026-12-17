import { cmsConfig } from '$lib/services/config';
import { createEntryPath } from '$lib/services/contents/draft/save/entry-path';
import { getSlugs } from '$lib/services/contents/draft/slugs';
import {
  getFieldValueMapSnapshot,
  getValueMapSnapshot,
} from '$lib/services/contents/draft/value-map.svelte';
import { getPreviewPath } from '$lib/services/contents/entry';
import { getPlainText, getSeoFallback } from '$lib/services/contents/fields/seo/fallback';
import { findSeoPropertyField } from '$lib/services/contents/fields/seo/properties';
import { isFieldI18nDisabled } from '$lib/services/contents/i18n/fields';

/**
 * @import {
 * EntryDraft,
 * ExpandedSeoField,
 * InternalEntryCollection,
 * InternalLocaleCode,
 * } from '$lib/types/private';
 * @import { FieldKeyPath } from '$lib/types/public';
 */

/**
 * What a search result for an entry would show.
 * @typedef {object} SearchResult
 * @property {string} siteName Name of the site, or its host name. Empty if neither is known.
 * @property {string[]} breadcrumbs Origin of the site followed by the segments of the page’s path.
 * @property {string} title Title. Empty if the entry has none.
 * @property {string} description Description. Empty if the entry has none.
 * @property {boolean} noindex Whether the page is hidden from search engines.
 */

/**
 * Get the path the entry being edited will have on the site, based on the `preview_path` option.
 * The slug and the file path are the ones the entry would be saved with now, so the path follows an
 * edited slug.
 * @param {EntryDraft} draft Entry draft.
 * @param {InternalLocaleCode} locale Locale.
 * @returns {string} Path, or an empty string if it can’t be determined.
 */
export const getDraftSitePath = (draft, locale) => {
  const { collection, collectionFile, defaultLocale, isIndexFile } = draft;

  const { preview_path: pathTemplate } =
    collectionFile ?? /** @type {InternalEntryCollection} */ (collection);

  // Don’t work out the slug, or depend on every field in the entry, for nothing
  if (!pathTemplate) {
    return '';
  }

  const { defaultLocaleSlug, localizedSlugs } = getSlugs({ draft });
  const slug = localizedSlugs?.[locale] ?? defaultLocaleSlug;

  return (
    getPreviewPath({
      collection,
      collectionFile,
      locale,
      slug,
      path: createEntryPath({ draft, locale, slug }),
      content: getValueMapSnapshot(draft, locale),
      defaultContent: getValueMapSnapshot(draft, defaultLocale),
      isIndexFile,
    }) ?? ''
  );
};

/**
 * Decode a segment of a path, so a name in another script can be read.
 * @param {string} segment Segment.
 * @returns {string} Decoded segment, or the segment as is if it’s malformed.
 */
const decodeSegment = (segment) => {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
};

/**
 * Get what a search result for the entry being edited would show, going by its SEO field.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {InternalLocaleCode} args.locale Locale.
 * @param {FieldKeyPath} args.keyPath Key path of the SEO field.
 * @param {ExpandedSeoField} args.fieldConfig SEO field.
 * @returns {SearchResult} Search result.
 */
export const getSearchResult = ({ draft, locale, keyPath, fieldConfig }) => {
  const baseURL = cmsConfig.current?._baseURL ?? '';
  const path = getDraftSitePath(draft, locale).replace(/[?#].*$/, '');

  /**
   * Get the value of a property. One that isn’t translated is the same in every locale, but only
   * stored in the default locale.
   * @param {'title' | 'description' | 'noindex'} property Property name.
   * @returns {any} Value, or `undefined` if the property isn’t listed or has no value.
   */
  const getValue = (property) => {
    const field = findSeoPropertyField(fieldConfig, property);

    if (!field) {
      return undefined;
    }

    const valueLocale = isFieldI18nDisabled(field.i18n) ? draft.defaultLocale : locale;

    return getFieldValueMapSnapshot(draft, valueLocale, keyPath)[`${keyPath}.${field.name}`];
  };

  /**
   * Get the text of a property, or what the site falls back to. It uses the entry’s own field for
   * a property that isn’t listed.
   * @param {'title' | 'description'} property Property name.
   * @returns {string} Text.
   */
  const getText = (property) => {
    const field = findSeoPropertyField(fieldConfig, property) ?? { _seoProperty: property };

    return (
      getPlainText(getValue(property)) ||
      (getSeoFallback({ draft, fieldConfig: field, locale }) ?? '')
    );
  };

  return {
    siteName: fieldConfig.site_name || (baseURL && new URL(baseURL).hostname),
    breadcrumbs: [baseURL, ...path.split('/').map(decodeSegment)].filter(Boolean),
    title: getText('title'),
    description: getText('description'),
    noindex: getValue('noindex') === true,
  };
};
