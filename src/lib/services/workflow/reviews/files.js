/*
 * The files shown in the Review dialog. Publishing merges the companion files a pull request
 * changes, and the companion entries of other collections it carries, along with the main file, so
 * a reviewer has to see them all. Nothing makes the main entry refer to a companion entry, so one
 * is shown whether or not it does.
 */

import { unique } from '@sveltia/utils/array';

import { getCollection, getCollectionLabel } from '$lib/services/contents/collection';
import { getEntryFields } from '$lib/services/contents/collection/entries/field-holder';
import { isCollectionIndexFile } from '$lib/services/contents/collection/entries/index-file';
import { MAIN_FILE } from '$lib/services/contents/draft/file-drafts';
import { DEFAULT_I18N_CONFIG } from '$lib/services/contents/i18n/config';
import { getCompanionEntryItems } from '$lib/services/workflow/companion-entries';
import { getPublishedCompanionFiles } from '$lib/services/workflow/companion-files';
import { createReviewRevision } from '$lib/services/workflow/reviews/view';

/**
 * @import {
 * CompanionEntry,
 * Entry,
 * EntryDraft,
 * InternalCollection,
 * UnpublishedEntry,
 * } from '$lib/types/private';
 * @import { Field } from '$lib/types/public';
 * @import { Revision } from '$lib/services/contents/entry/revisions/fetch';
 */

/**
 * A file of the entry under review, or a companion entry.
 * @typedef {object} ReviewFile
 * @property {string} name Companion file name, {@link MAIN_FILE}, or a unique name starting with
 * `entry:` for a companion entry.
 * @property {string} label Label.
 * @property {EntryDraft} draft Draft of the file, which gives the fields.
 * @property {Revision | undefined} from Published version, or `undefined` for a new file.
 * @property {Revision} to Version in the pull request, without an entry if the file is deleted.
 * @property {boolean} deleted Whether the pull request deletes the file.
 * @property {Entry} entry Entry giving the paths comments are kept with: the version in the pull
 * request, or the published one for a deleted file.
 * @property {string[]} [paths] File paths of a companion entry, which is set for those only.
 */

/**
 * Get what the diff of a companion entry needs of a draft of its collection: the fields, i18n
 * configuration and location of the entry. The draft open in the editor isn’t involved. Without the
 * collection, every value is listed as one no field holds.
 * @param {CompanionEntry} companion Companion entry.
 * @param {Entry | undefined} publishedEntry Published version.
 * @returns {EntryDraft} Draft, with only those properties.
 */
const createCompanionEntryDraft = ({ collectionName, entry }, publishedEntry) => {
  const found = getCollection(collectionName);
  /** @type {InternalCollection} */
  let collection;
  let isIndexFile = false;
  /** @type {Field[]} */
  let fields = [];

  if (found?._type === 'entry') {
    collection = found;
    isIndexFile = isCollectionIndexFile(collection, entry);
    fields = getEntryFields({ collection, isIndexFile });
  } else {
    const allLocales = unique([
      ...Object.keys(entry.locales),
      ...Object.keys(publishedEntry?.locales ?? {}),
    ]);

    collection = /** @type {InternalCollection} */ (
      /** @type {unknown} */ ({
        name: collectionName,
        _i18n: { ...DEFAULT_I18N_CONFIG, allLocales, defaultLocale: allLocales[0] },
      })
    );
  }

  return /** @type {EntryDraft} */ (
    /** @type {unknown} */ ({
      collectionName,
      collection,
      isIndexFile,
      fields,
      defaultLocale: collection._i18n.defaultLocale,
      originalEntry: entry,
    })
  );
};

/**
 * Get the companion entries of the entry under review, as files of the Review dialog.
 * @param {CompanionEntry[]} companions Companion entries.
 * @returns {ReviewFile[]} Files.
 */
const getCompanionEntryFiles = (companions) => {
  /** @type {Map<string, number>} */
  const counts = new Map();

  return getCompanionEntryItems(companions).map(({ companion, label, paths, publishedEntry }) => {
    const { entry } = companion;
    // Entries can share a file, with the `file` collection option, so the path alone won’t do
    const key = `${paths[0]}#${entry.subPath}`;
    const count = counts.get(key) ?? 0;

    counts.set(key, count + 1);

    return {
      // Encoded, so it can’t be taken for part of a comment key: see `getCommentKey()`. Numbered,
      // as files can be made to pass for two versions of one published entry, and a repeated name
      // would keep the whole dialog from being rendered
      name: `entry:${encodeURIComponent(key)}${count ? `:${count}` : ''}`,
      label,
      draft: createCompanionEntryDraft(companion, publishedEntry),
      from: publishedEntry ? createReviewRevision(publishedEntry) : undefined,
      to: createReviewRevision(entry),
      deleted: false,
      entry,
      paths,
    };
  });
};

/**
 * Get the files of an entry to be reviewed: the main file, changed or not, then the companion files
 * the pull request changes, then the companion entries.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Main draft.
 * @param {UnpublishedEntry} args.entry Entry under review.
 * @param {Entry | undefined} args.publishedEntry Published version of the entry.
 * @returns {ReviewFile[]} Files.
 */
export const getReviewFiles = ({ draft, entry, publishedEntry }) => {
  const { collectionName, companionFiles: versions = [], companions = [] } = entry.workflow;
  const published = getPublishedCompanionFiles({ collectionName, entry, publishedEntry });

  return [
    {
      name: MAIN_FILE,
      label: getCollectionLabel(draft.collection, { useSingular: true }),
      draft,
      from: publishedEntry ? createReviewRevision(publishedEntry) : undefined,
      to: createReviewRevision(entry),
      deleted: false,
      entry,
    },
    ...(draft.companionFiles ?? []).flatMap(({ name, label, draft: fileDraft }) => {
      const version = versions.find((item) => item.name === name);
      const publishedFile = published.find((item) => item.name === name)?.entry;
      const shownEntry = version?.entry ?? publishedFile;

      // Not changed by the pull request
      if (!version || !shownEntry) {
        return [];
      }

      return [
        {
          name,
          label,
          draft: fileDraft,
          from: publishedFile ? createReviewRevision(publishedFile) : undefined,
          to: createReviewRevision(version.entry),
          deleted: !version.entry,
          entry: shownEntry,
        },
      ];
    }),
    ...getCompanionEntryFiles(companions),
  ];
};
