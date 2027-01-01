/*
 * The entries of other collections that ride along in a pull request, as they’re listed to the
 * user. Publishing merges them with the entry the pull request was opened for, and nothing makes
 * that entry refer to them, so they have to be shown before that.
 */

import { _ } from '@sveltia/i18n';
import { unique } from '@sveltia/utils/array';

import { allEntries } from '$lib/services/contents';
import { getCollection, getCollectionLabel } from '$lib/services/contents/collection';
import { getEntryPaths } from '$lib/services/contents/entry/paths';
import { getEntrySummary } from '$lib/services/contents/entry/summary';

/**
 * @import { CompanionEntry, Entry } from '$lib/types/private';
 */

/**
 * A companion entry as it’s listed before it’s published.
 * @typedef {object} CompanionEntryItem
 * @property {CompanionEntry} companion Companion entry.
 * @property {string} label Collection label and title.
 * @property {string[]} paths File paths.
 * @property {Entry | undefined} publishedEntry Published version, which an edited entry has.
 */

/**
 * Get the name of a companion entry: its collection’s singular label and its title. The collection
 * may have been removed from the configuration since the entry was saved, which leaves the slug.
 * @param {CompanionEntry} companion Companion entry.
 * @returns {string} Label, e.g. `Author: Ada Lovelace`.
 */
export const getCompanionEntryLabel = ({ collectionName, entry }) => {
  const collection = getCollection(collectionName);

  if (collection?._type !== 'entry') {
    return entry.slug;
  }

  return _('workflow.companion_entry', {
    values: {
      collection: getCollectionLabel(collection, { useSingular: true }),
      title: getEntrySummary(collection, entry),
    },
  });
};

/**
 * Get the companion entries to be listed before they’re published. An edited one keeps the ID of
 * its published version; one whose published version is gone is as good as new.
 * @param {CompanionEntry[]} companions Companion entries.
 * @returns {CompanionEntryItem[]} Items, in the same order.
 */
export const getCompanionEntryItems = (companions) =>
  companions.map((companion) => {
    const { entry, edited } = companion;

    const publishedEntry = edited
      ? allEntries.current.find(({ id }) => id === entry.id)
      : undefined;

    return {
      companion,
      label: getCompanionEntryLabel(companion),
      // A renamed entry, or one with a locale turned off, changes a published path it no longer has
      paths: unique([
        ...getEntryPaths(entry),
        ...(publishedEntry ? getEntryPaths(publishedEntry) : []),
      ]),
      publishedEntry,
    };
  });
