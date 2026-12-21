import { getAssetReferenceTarget } from '$lib/services/assets/reference-target';
import { findAssetReferenceFields } from '$lib/services/assets/references';
import { publishedAssets } from '$lib/services/assets/state';
import { cmsConfig } from '$lib/services/config';
import { allEntries } from '$lib/services/contents';
import { getIdentifierFieldName } from '$lib/services/contents/collection/identifier';
import { getField } from '$lib/services/contents/entry/fields';
import { RICH_TEXT_FIELD_TYPES } from '$lib/services/contents/fields';
import { getImageProperty } from '$lib/services/contents/fields/image/properties';
import { holdsPlainText } from '$lib/services/contents/fields/string/plain-text';
import { getOrCreate, memoizeOnSources } from '$lib/services/utils/cache';
import { stripMarkdown } from '$lib/services/utils/markdown';
import { getPlainText } from '$lib/services/utils/string';

/**
 * @import {
 * Asset,
 * AssetReference,
 * Entry,
 * FlattenedEntryContent,
 * } from '$lib/types/private';
 * @import { Field, FieldKeyPath } from '$lib/types/public';
 */

/**
 * Text written in the entries next to an asset.
 * @typedef {object} AssetReferenceText
 * @property {string[]} fragments Value of each field, in plain text.
 * @property {string} text All the fragments in one string.
 */

/**
 * Keys of a content, grouped by the key path of the object or list item holding them.
 * @typedef {Map<string, FieldKeyPath[]>} KeyGroups
 */

/**
 * Get the key paths of the objects and list items whose text describes the file in a field: the one
 * holding the field, and also the one holding an Image field with the `fields` option, whose value
 * is an object of its own. An empty string stands for the top level of an entry.
 * @param {FieldKeyPath} keyPath Key path of the value holding the file.
 * @param {Field} fieldConfig Field configuration.
 * @returns {string[]} Key paths.
 */
export const getContainerKeyPaths = (keyPath, fieldConfig) => {
  /**
   * Get the key path of the object holding a field. The index of a multi-value field’s item isn’t
   * a field, so it’s dropped first.
   * @param {string[]} segments Key path segments of the field.
   * @returns {string[]} Segments of the object.
   */
  const getParent = (segments) => {
    let { length } = segments;

    while (length && /^\d+$/.test(segments[length - 1])) {
      length -= 1;
    }

    return segments.slice(0, Math.max(length - 1, 0));
  };

  const parent = getParent(keyPath.split('.'));

  if (getImageProperty(fieldConfig) !== 'src') {
    return [parent.join('.')];
  }

  // The image object can itself be an item of a multi-value field, like `gallery.0`
  return [parent.join('.'), getParent(parent).join('.')];
};

/**
 * Group the keys of a content by the object or list item holding them.
 * @param {FlattenedEntryContent} content Content.
 * @returns {KeyGroups} Groups.
 */
const groupKeys = (content) => {
  /** @type {KeyGroups} */
  const groups = new Map();

  Object.keys(content).forEach((key) => {
    getOrCreate(groups, key.slice(0, Math.max(key.lastIndexOf('.'), 0)), () => []).push(key);
  });

  return groups;
};

/**
 * Get the plain text of a field, if the field takes text a user writes.
 * @param {Field | undefined} fieldConfig Field configuration.
 * @param {any} value Field value.
 * @returns {string} Text, or an empty string.
 */
const getFieldText = (fieldConfig, value) => {
  if (!fieldConfig) {
    return '';
  }

  const { widget = 'string' } = fieldConfig;

  if (RICH_TEXT_FIELD_TYPES.includes(widget)) {
    return typeof value === 'string' && value ? stripMarkdown(value) : '';
  }

  return holdsPlainText(fieldConfig) ? getPlainText(value) : '';
};

/**
 * Get the text describing the file in a field, in every locale of the entry. A locale holding
 * another file in the field is left out, while one without a value, as the field isn’t translated,
 * can still have a caption of its own. A field at the top level of an entry has no object around
 * it, so only the entry’s title describes its file, rather than every summary or body.
 * @param {AssetReference} reference Field holding the file.
 * @param {(content: FlattenedEntryContent) => KeyGroups} getGroups Function to group the keys of a
 * content.
 * @returns {string[]} Text of each field.
 */
const getReferenceFragments = (reference, getGroups) => {
  const { entry, collection, collectionFile, isIndexFile, locale, keyPath, fieldConfig } =
    reference;

  const containers = getContainerKeyPaths(keyPath, fieldConfig);
  const titleKeyPath = getIdentifierFieldName(collection);

  return Object.entries(entry.locales).flatMap(([_locale, { content }]) => {
    if (_locale !== locale && content[keyPath]) {
      return [];
    }

    return containers.flatMap((container) => {
      if (!container) {
        return [getPlainText(content[titleKeyPath])];
      }

      return (getGroups(content).get(container) ?? [])
        .filter((key) => key !== keyPath)
        .map((key) =>
          getFieldText(
            getField({
              collectionName: collection.name,
              fileName: collectionFile?.name,
              valueMap: content,
              keyPath: key,
              isIndexFile,
            }),
            content[key],
          ),
        );
    });
  });
};

/**
 * Collect the text written next to each of the given assets in the entries.
 * @param {Entry[]} entries Entries.
 * @param {Asset[]} assets Assets.
 * @returns {Map<string, AssetReferenceText>} Text keyed by asset path, for assets that have any.
 */
const collectReferenceTexts = (entries, assets) => {
  if (!entries.length || !assets.length) {
    return new Map();
  }

  /** @type {Map<string, Set<string>>} */
  const fragmentSets = new Map();
  /** @type {WeakMap<FlattenedEntryContent, KeyGroups>} */
  const groupCache = new WeakMap();
  /**
   * Group the keys of a content once.
   * @param {FlattenedEntryContent} content Content.
   * @returns {KeyGroups} Groups.
   */
  const getGroups = (content) => getOrCreate(groupCache, content, () => groupKeys(content));

  findAssetReferenceFields(
    assets.map((asset) => getAssetReferenceTarget(asset)),
    { entries },
  ).forEach((reference) => {
    const fragments = getReferenceFragments(reference, getGroups).filter(Boolean);

    reference.targetIndexes.forEach((index) => {
      const set = getOrCreate(fragmentSets, assets[index].path, () => new Set());

      fragments.forEach((fragment) => set.add(fragment));
    });
  });

  return new Map(
    [...fragmentSets].flatMap(([path, set]) =>
      set.size ? [[path, { fragments: [...set], text: [...set].join(' ') }]] : [],
    ),
  );
};

/**
 * Get the text written next to each asset in the entries, keyed by asset path, so a search can find
 * a file by its caption. It’s collected on the first search, and again only once the entries or the
 * assets have changed. A search still works without it if the entries can’t be read.
 * @type {() => Map<string, AssetReferenceText>}
 */
export const getAssetReferenceTexts = memoizeOnSources(
  () => [allEntries.current, publishedAssets.current, cmsConfig.current],
  (entries, assets) => {
    try {
      return collectReferenceTexts(entries, assets);
    } catch (/** @type {any} */ ex) {
      // eslint-disable-next-line no-console
      console.error(ex);

      return new Map();
    }
  },
);
