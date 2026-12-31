/**
 * Update the links in the RichText and Markdown fields of entries when the pages they lead to go to
 * another URL.
 */

import { allEntries } from '$lib/services/contents';
import { getCollection } from '$lib/services/contents/collection';
import { getBaseCollectionName } from '$lib/services/contents/collection/companion-names';
import { getExistingCompanionFileEntries } from '$lib/services/contents/collection/companions';
import { getField } from '$lib/services/contents/entry/fields';
import {
  getLinkContexts,
  getNewPagePath,
  getPageChanges,
} from '$lib/services/contents/entry/links/page-paths';
import {
  getBranchRelocations,
  getRelocations,
} from '$lib/services/contents/entry/links/relocations';
import { isEntryReadonly } from '$lib/services/contents/entry/readonly';
import { isRichTextField } from '$lib/services/contents/entry/relations/components';
import { getValueFormat } from '$lib/services/contents/fields/rich-text';
import { updateRichTextLinks } from '$lib/services/contents/fields/rich-text/links';
import { hasMathOption } from '$lib/services/contents/fields/rich-text/math';
import { getFieldSyntax } from '$lib/services/contents/fields/rich-text/syntax';
import { getUpdatedEntry, isWorkflowEnabled } from '$lib/services/workflow';
import { isExternalReviewCollection } from '$lib/services/workflow/external-review';

/**
 * @import {
 * CascadeTarget,
 * Entry,
 * FlattenedEntryContent,
 * InternalCollection,
 * InternalLocaleCode,
 * UnpublishedEntry,
 * } from '$lib/types/private';
 * @import { FieldKeyPath } from '$lib/types/public';
 * @import { EntryCollectionContext } from '$lib/services/contents/entry/contexts';
 * @import { Relocation, RelocationArgs } from '$lib/services/contents/entry/links/relocations';
 */

/**
 * Entry with its links updated, and where the first field with one is configured.
 * @typedef {object} LinkUpdate
 * @property {Entry} entry Updated copy of the entry.
 * @property {EntryCollectionContext} context Collection and collection file.
 */

/**
 * @typedef {object} LinkUpdater
 * @property {boolean} active Whether any URL changes. If not, there are no links to update.
 * @property {(entry: Entry, contexts?: EntryCollectionContext[]) => LinkUpdate | undefined} find
 * Function updating the links in an entry. The places the entry is configured in are looked up by
 * its path by default. It returns `undefined` if there’s no link to update.
 * @property {(entry: Entry, contexts?: EntryCollectionContext[]) => Entry} update Function doing
 * the same, but returning the given entry as is if there’s no link to update.
 */

/**
 * Get a text that any link to a page has in it, encoded or not: the longest run of letters, digits,
 * slashes and hyphens in the key of the URL. No editor encodes an ASCII character among them.
 * @param {string} key Key of the URL.
 * @returns {string[]} Text, and the same text percent-encoded in upper and lower case.
 */
const getSearchTexts = (key) => {
  const [text] = (key.match(/[\p{L}\p{N}/-]+/gu) ?? ['']).sort((a, b) => b.length - a.length);
  const encodedText = encodeURI(text);

  return [text, encodedText, encodedText.replace(/%../g, (code) => code.toLowerCase())];
};

/**
 * Create a function updating the links to pages that go to another URL. All the links are replaced
 * at once, so one page taking the old URL of another doesn’t matter.
 * @param {Relocation[]} relocations Entries that may be at another URL.
 * @returns {LinkUpdater} Updater.
 */
export const createLinkUpdater = (relocations) => {
  const changes = getPageChanges(relocations);
  const searchTexts = [...new Set([...changes.keys()].flatMap(getSearchTexts))];

  /**
   * Update the links in a field value.
   * @param {object} args Arguments.
   * @param {FlattenedEntryContent} args.content Content holding the value.
   * @param {FieldKeyPath} args.keyPath Key path of the value.
   * @param {InternalLocaleCode} args.locale Locale of the content.
   * @param {EntryCollectionContext} args.context Collection and collection file of the entry.
   * @returns {string | undefined} New value, or `undefined` if there’s nothing to update.
   */
  const updateValue = ({ content, keyPath, locale, context }) => {
    const { collection, collectionFile, isIndexFile } = context;

    const fieldConfig = getField({
      collectionName: collection.name,
      fileName: collectionFile?.name,
      valueMap: content,
      keyPath,
      isIndexFile,
    });

    if (!fieldConfig || !isRichTextField(fieldConfig)) {
      return undefined;
    }

    const value = updateRichTextLinks(
      content[keyPath],
      {
        format: getValueFormat(fieldConfig),
        syntax: getFieldSyntax({ fieldConfig, keyPath, draft: /** @type {any} */ (context) }),
        hasMath: hasMathOption(fieldConfig),
      },
      (url) => getNewPagePath(changes, url, locale),
    );

    return value === content[keyPath] ? undefined : value;
  };

  /**
   * Update the links in an entry.
   * @type {LinkUpdater['find']}
   */
  const find = (entry, givenContexts) => {
    /** @type {EntryCollectionContext[] | undefined} */
    let contexts = givenContexts;
    /** @type {EntryCollectionContext | undefined} */
    let foundContext;

    if (!changes.size) {
      return undefined;
    }

    const locales = Object.fromEntries(
      Object.entries(entry.locales).map(([locale, localizedEntry]) => {
        const { content } = localizedEntry;
        /** @type {FlattenedEntryContent} */
        const updates = {};

        Object.entries(content ?? {}).forEach(([keyPath, value]) => {
          // The field of a value takes long to look up, and few values have a link to the pages
          if (typeof value !== 'string' || !searchTexts.some((text) => value.includes(text))) {
            return;
          }

          contexts ??= getLinkContexts(entry);

          contexts.some((context) => {
            const newValue = updateValue({ content, keyPath, locale, context });

            if (newValue === undefined) {
              return false;
            }

            updates[keyPath] = newValue;
            foundContext ??= context;

            return true;
          });
        });

        return [
          locale,
          Object.keys(updates).length
            ? { ...localizedEntry, content: { ...content, ...updates } }
            : localizedEntry,
        ];
      }),
    );

    return foundContext ? { entry: { ...entry, locales }, context: foundContext } : undefined;
  };

  return {
    active: !!changes.size,
    find,
    /**
     * Update the links in an entry, if any.
     * @type {LinkUpdater['update']}
     */
    update: (entry, contexts) => find(entry, contexts)?.entry ?? entry,
  };
};

/**
 * Check whether the links in an entry are left alone because the entry can’t be written along with
 * the one being saved. Its links can still be redirected, so that doesn’t stop the save: it’s
 * read-only, its collection is reviewed externally while that of the saved entry isn’t, in which
 * case the save couldn’t be published from the CMS, or it’s stored in a file with other entries,
 * which a pull request would replace with the one entry.
 * @param {LinkUpdate} update Updated entry.
 * @param {InternalCollection} collection Collection of the entry being saved.
 * @returns {boolean} Result.
 */
const isLeftAlone = ({ entry, context }, collection) => {
  // A companion file is reviewed along with its entry
  const baseCollection = getCollection(getBaseCollectionName(context.collection.name));

  return (
    isEntryReadonly(entry) ||
    (entry.arrayIndex !== undefined && isWorkflowEnabled(collection)) ||
    (isExternalReviewCollection(baseCollection) && !isExternalReviewCollection(collection))
  );
};

/**
 * Update the links in the published entries that aren’t written for another reason.
 * @param {object} args Arguments.
 * @param {LinkUpdater} args.links Updater.
 * @param {InternalCollection} args.collection Collection of the entry being saved.
 * @param {Entry} args.originalEntry Entry before the save. Neither the entry itself nor its
 * companion files, which are saved along with it, are looked into.
 * @param {Iterable<string>} [args.excludeIds] IDs of further entries to leave alone.
 * @param {Entry[]} [args.entries] Entries to look into, the published ones by default.
 * @returns {CascadeTarget[]} Entries with their links updated.
 */
export const collectLinkTargets = ({
  links,
  collection,
  originalEntry,
  excludeIds = [],
  entries = allEntries.current,
}) => {
  if (!links.active) {
    return [];
  }

  const excluded = new Set([
    originalEntry.id,
    ...getExistingCompanionFileEntries(collection.name, [originalEntry]).map(({ id }) => id),
    ...excludeIds,
  ]);

  return entries.flatMap((entry) => {
    const update = excluded.has(entry.id) ? undefined : links.find(entry);

    if (!update || isLeftAlone(update, collection)) {
      return [];
    }

    const { collection: entryCollection, collectionFile } = update.context;

    return [{ entry: update.entry, collection: entryCollection, collectionFile }];
  });
};

/**
 * Find all the published entries with a link to a page that goes to another URL when an entry is
 * saved.
 * @param {RelocationArgs & { originalEntry: Entry }} args Arguments.
 * @returns {CascadeTarget[]} Entries with their links updated.
 */
export const findLinkTargets = (args) =>
  collectLinkTargets({ ...args, links: createLinkUpdater(getRelocations(args)) });

/**
 * Create the function updating the links in the files of the entry being saved, which can lead to
 * the entry itself. Those of an entry in a pull request can have either the published URL or the
 * one an earlier save has given.
 * @param {RelocationArgs} args Arguments.
 * @returns {LinkUpdater} Updater.
 */
export const createOwnLinkUpdater = ({ originalEntry, ...args }) => {
  const publishedEntry = /** @type {Partial<UnpublishedEntry> | undefined} */ (originalEntry)
    ?.workflow
    ? getUpdatedEntry(/** @type {UnpublishedEntry} */ (originalEntry))
    : undefined;

  return createLinkUpdater(
    publishedEntry
      ? getBranchRelocations({
          ...args,
          publishedEntry,
          branchEntry: /** @type {Entry} */ (originalEntry),
        })
      : getRelocations({ ...args, originalEntry }),
  );
};
