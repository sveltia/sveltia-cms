/* eslint-disable no-continue */
/* eslint-disable no-restricted-syntax */

import {
  createMatcher,
  getMatchingTargets,
  getNewURL,
  mayReferToTargets,
} from '$lib/services/assets/reference-matcher';
import { createMediaSourceResolver } from '$lib/services/assets/reference-source';
import { getComparableAssetURL } from '$lib/services/assets/reference-url';
import { isRelativePath } from '$lib/services/assets/relative-path';
import { allEntries } from '$lib/services/contents';
import { isCollectionIndexFile } from '$lib/services/contents/collection/entries/index-file';
import { getCollectionFilesByEntry } from '$lib/services/contents/collection/files';
import { getAssociatedCollections } from '$lib/services/contents/entry/collections';
import { getField } from '$lib/services/contents/entry/fields';
import { MEDIA_FIELD_TYPES, RICH_TEXT_FIELD_TYPES } from '$lib/services/contents/fields';
import { getValueFormat } from '$lib/services/contents/fields/rich-text';
import { getDisplayedMediaURLs } from '$lib/services/contents/fields/rich-text/previews/displayed-media';
import {
  parseMediaSource,
  updateRichTextMediaURLs,
} from '$lib/services/contents/fields/rich-text/previews/media-sources';

/**
 * @import {
 * AssetReference,
 * Entry,
 * FlattenedEntryContent,
 * InternalCollection,
 * InternalCollectionFile,
 * InternalLocaleCode,
 * MediaFieldSource,
 * } from '$lib/types/private';
 * @import { Field, FieldKeyPath, MarkdownField, RichTextField } from '$lib/types/public';
 * @import {
 * AssetReferenceMatcher,
 * AssetReferenceTarget,
 * } from '$lib/services/assets/reference-matcher';
 */

/**
 * Find the targets the given field refers to, and replace the references if the targets have a new
 * URL.
 * @param {object} args Arguments.
 * @param {AssetReferenceMatcher} args.matcher Matcher.
 * @param {string} args.collectionName Collection name.
 * @param {Entry} args.entry Entry.
 * @param {FlattenedEntryContent} args.content Value map for the collection. This will be modified
 * if a reference is replaced.
 * @param {FieldKeyPath} args.keyPath Key path of the value in the collection.
 * @param {string} args.value Value of the field.
 * @param {boolean} args.isIndexFile Whether the corresponding entry is the collection’s special
 * index file used specifically in Hugo.
 * @param {InternalCollectionFile} [args.collectionFile] Collection file. File collection only.
 * @param {InternalLocaleCode} args.locale Locale the value is found in.
 * @param {boolean} [args.displayedOnly] Whether to leave out a media URL in a Markdown or HTML body
 * that isn’t displayed, because it’s in a comment or code.
 * @param {boolean} [args.detached] Whether the entry has no file, so there’s no folder for an
 * entry-relative path to be relative to.
 * @returns {{ indexes: Set<number>, field?: Field }} Indexes of the targets found, and the field
 * config, unless the field isn’t configured.
 */
const matchField = ({
  matcher,
  collectionName,
  entry,
  content,
  keyPath,
  value,
  isIndexFile,
  collectionFile,
  locale,
  displayedOnly = false,
  detached = false,
}) => {
  /** @type {Set<number>} */
  const indexes = new Set();
  const fileName = collectionFile?.name;
  const field = getField({ collectionName, fileName, valueMap: content, keyPath, isIndexFile });

  if (!field) {
    return { indexes };
  }

  const { widget: fieldType = 'string' } = field;

  const resolveSource = createMediaSourceResolver({
    entry: detached ? undefined : entry,
    collectionName,
    fileName,
    locale,
    keyPath,
    valueMap: content,
    isIndexFile,
    fieldConfig: field,
  });

  /**
   * Resolve a value, leaving out a relative path guessed to be in an entry-relative folder when
   * there’s no entry file, as it could be a different file in every entry’s folder.
   * @param {string} src Field value or media URL.
   * @returns {MediaFieldSource | undefined} Source.
   */
  const resolve = (src) => {
    const source = resolveSource(src);

    return detached && source?.asset?.folder.entryRelative && isRelativePath(src)
      ? undefined
      : source;
  };

  if (MEDIA_FIELD_TYPES.includes(fieldType)) {
    const source = parseMediaSource(value);
    const matched = getMatchingTargets(matcher, source, resolve);
    const newURL = getNewURL(matcher, matched, source);

    matched.forEach((index) => indexes.add(index));

    if (newURL) {
      content[keyPath] = newURL;
    }

    return { indexes, field };
  }

  // Search media in a Markdown or HTML body
  if (RICH_TEXT_FIELD_TYPES.includes(fieldType)) {
    const format = getValueFormat(/** @type {MarkdownField | RichTextField} */ (field));
    const displayedURLs = displayedOnly ? getDisplayedMediaURLs(value, format) : undefined;
    let replacing = false;

    // Swap the URL within each matched image or tag only, rather than its first occurrence in the
    // text, which can be a link to the same file, the alt text, or the new URL written by a
    // previous replacement. The new value is built from the original one, so doing this again,
    // once for each collection the entry belongs to, gives the same result
    const replaced = updateRichTextMediaURLs(value, format, (url, source) => {
      if (displayedURLs && !displayedURLs.has(url)) {
        return undefined;
      }

      const matched = getMatchingTargets(matcher, source, resolve);

      if (!matched.length) {
        return undefined;
      }

      const newURL = getNewURL(matcher, matched, source);

      matched.forEach((index) => indexes.add(index));
      replacing ||= !!newURL;

      return newURL || undefined;
    });

    if (replacing) {
      content[keyPath] = replaced;
    }
  }

  return { indexes, field };
};

/**
 * Walk the given entries once looking for all the given targets, calling back for each field
 * holding any of them. However many targets are given, each value is looked at once, so looking up
 * the assets of a whole folder costs about the same as looking up one.
 * @param {AssetReferenceTarget[]} targets Targets.
 * @param {object} options Options.
 * @param {Entry[]} options.entries Entries to be searched.
 * @param {boolean} [options.every] Whether to report every field holding a target. Otherwise the
 * search of an entry stops once every target has been found in it, unless the references are
 * being replaced.
 * @param {boolean} [options.displayedOnly] Whether to leave out the media URLs in a body that
 * aren’t displayed, because they’re in a comment or code.
 * @param {(reference: AssetReference) => void} [options.onMatch] Called for each field found.
 * @param {(entry: Entry) => InternalCollection} [options.getDetachedCollection] Function returning
 * the collection of each entry, for entries that have no file to tell it from, like entry
 * templates. Such entries must never be listed or saved.
 * @returns {Entry[][]} Entries holding each target, in the order of the targets, each list in the
 * order given.
 */
const findAssetReferences = (
  targets,
  { entries, every = false, displayedOnly = false, onMatch, getDetachedCollection },
) => {
  const matcher = createMatcher(
    targets.map((target) =>
      target.url === undefined ? target : { ...target, url: getComparableAssetURL(target.url) },
    ),
  );

  const exhaustive = every || targets.some(({ newURL }) => !!newURL);
  /** @type {Entry[][]} */
  const results = targets.map(() => []);

  entries.forEach((entry) => {
    const { locales } = entry;
    /**
     * Collections associated with the entry, along with what each needs for matching a field.
     * @type {{
     * collection: InternalCollection,
     * isIndexFile: boolean,
     * files: (InternalCollectionFile | undefined)[],
     * }[] | undefined}
     */
    let collections;
    /** @type {Set<number>} */
    const found = new Set();
    /**
     * Check whether the rest of the entry can be skipped.
     * @returns {boolean} Result.
     */
    const isDone = () => !exhaustive && found.size === targets.length;

    for (const [locale, { content }] of Object.entries(locales)) {
      for (const [keyPath, value] of Object.entries(content)) {
        if (typeof value !== 'string' || !value) continue;
        // Pre-filter: skip values that can’t possibly refer to the targets, avoiding the expensive
        // getField() call for the vast majority of fields.
        if (!matcher.resolves && !mayReferToTargets(matcher, content, keyPath, value)) continue;

        // Resolved only once a value passes the pre-filter, as most entries have none that does
        collections ??= (
          getDetachedCollection ? [getDetachedCollection(entry)] : getAssociatedCollections(entry)
        ).map((collection) => {
          // An entry without a file is neither a collection file nor an index file
          if (getDetachedCollection) {
            return { collection, isIndexFile: false, files: [undefined] };
          }

          const collectionFiles = getCollectionFilesByEntry(collection, entry);

          return {
            collection,
            isIndexFile: isCollectionIndexFile(collection, entry),
            files: collectionFiles.length ? collectionFiles : [undefined],
          };
        });

        for (const { collection, isIndexFile, files } of collections) {
          const matchArgs = {
            matcher,
            collectionName: collection.name,
            entry,
            content,
            keyPath,
            locale,
            displayedOnly,
            detached: !!getDetachedCollection,
          };

          const matches = files.map((collectionFile) =>
            matchField({ ...matchArgs, value, isIndexFile, collectionFile }),
          );

          matches.forEach(({ indexes, field }, index) => {
            indexes.forEach((i) => found.add(i));

            if (indexes.size && onMatch) {
              onMatch({
                entry,
                collection,
                collectionFile: files[index],
                isIndexFile,
                targetIndexes: [...indexes],
                locale,
                keyPath,
                // The field is known to be configured, as nothing matches otherwise
                fieldConfig: /** @type {Field} */ (field),
              });
            }
          });

          if (isDone()) break;
        }

        if (isDone()) break;
      }

      if (isDone()) break;
    }

    found.forEach((index) => {
      results[index].push(entry);
    });
  });

  return results;
};

/**
 * Find entries by an asset URL, and replace the URL if needed.
 * @param {string} url Asset’s public or blob URL.
 * @param {object} [options] Options.
 * @param {Entry[]} [options.entries] Entries to be searched.
 * @param {string} [options.newURL] New URL to replace the found URL.
 * @returns {Promise<Entry[]>} Found (and replaced) entries.
 */
export const getEntriesByAssetURL = async (
  url,
  { entries = allEntries.current, newURL = '' } = {},
) => findAssetReferences([{ url, newURL }], { entries })[0];

/**
 * Find the entries holding each of the given targets, and replace the references to the targets
 * that have a new URL, in one pass over the entries. Synchronous, for a caller that can’t wait,
 * like a derived state; see {@link getEntriesByAssets} otherwise.
 * @param {AssetReferenceTarget[]} targets Targets.
 * @param {object} [options] Options.
 * @param {Entry[]} [options.entries] Entries to be searched.
 * @param {(entry: Entry) => InternalCollection} [options.getDetachedCollection] Function returning
 * the collection of each entry, for entries that have no file, like entry templates.
 * @returns {Entry[][]} Found (and replaced) entries for each target, in the order of the targets.
 */
export const findEntriesByAssets = (
  targets,
  { entries = allEntries.current, getDetachedCollection } = {},
) => findAssetReferences(targets, { entries, getDetachedCollection });

/**
 * Find the entries holding each of the given targets, and replace the references to the targets
 * that have a new URL, in one pass over the entries.
 * @param {AssetReferenceTarget[]} targets Targets.
 * @param {object} [options] Options.
 * @param {Entry[]} [options.entries] Entries to be searched.
 * @returns {Promise<Entry[][]>} Found (and replaced) entries for each target, in the order of the
 * targets.
 */
export const getEntriesByAssets = async (targets, options) => findEntriesByAssets(targets, options);

/**
 * Get the entries using any of the given targets, each listed once, however many of the targets it
 * uses.
 * @param {AssetReferenceTarget[]} targets Targets.
 * @returns {Promise<Entry[]>} Entries.
 */
export const getEntriesUsingTargets = async (targets) =>
  targets.length ? [...new Set((await getEntriesByAssets(targets)).flat())] : [];

/**
 * Find every field holding any of the given targets in the given entries, in one pass over them.
 * Synchronous, for a caller that can’t wait, like a derived state; see {@link getAssetReferences}
 * otherwise.
 * @param {AssetReferenceTarget[]} targets Targets.
 * @param {object} [options] Options.
 * @param {Entry[]} [options.entries] Entries to be searched.
 * @param {boolean} [options.displayedOnly] Whether to leave out the media URLs in a body that
 * aren’t displayed, because they’re in a comment or code.
 * @returns {AssetReference[]} References, in the order found. An entry in more than one collection
 * is reported once per collection the field resolves in, and a field holding several of the targets
 * is reported once, with the indexes of them all.
 */
export const findAssetReferenceFields = (
  targets,
  { entries = allEntries.current, displayedOnly = false } = {},
) => {
  /** @type {AssetReference[]} */
  const references = [];

  /**
   * Record a field found.
   * @param {AssetReference} reference Reference.
   */
  const onMatch = (reference) => {
    references.push(reference);
  };

  findAssetReferences(targets, { entries, every: true, displayedOnly, onMatch });

  return references;
};

/**
 * Find every field holding any of the given targets in the given entries, in one pass over them.
 * @param {AssetReferenceTarget[]} targets Targets.
 * @param {object} [options] Options.
 * @param {Entry[]} [options.entries] Entries to be searched.
 * @param {boolean} [options.displayedOnly] Whether to leave out the media URLs in a body that
 * aren’t displayed, because they’re in a comment or code.
 * @returns {Promise<AssetReference[]>} References, in the order found. An entry that belongs to
 * more than one collection is reported once per collection the field resolves in, and a field
 * holding several of the targets is reported once, with the indexes of them all.
 */
export const getAssetReferences = async (targets, options) =>
  findAssetReferenceFields(targets, options);
