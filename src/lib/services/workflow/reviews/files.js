/*
 * The files of an entry shown in the Review dialog. Publishing merges the companion files a pull
 * request changes along with the main file, so a reviewer has to see them all.
 */

import { getCollectionLabel } from '$lib/services/contents/collection';
import { getCompanionFileEntries } from '$lib/services/contents/collection/companions';
import { MAIN_FILE } from '$lib/services/contents/draft/file-drafts';
import { removeWorkflow } from '$lib/services/workflow/companion-files';
import { createReviewRevision } from '$lib/services/workflow/reviews/view';

/**
 * @import { Entry, EntryDraft, UnpublishedEntry } from '$lib/types/private';
 * @import { Revision } from '$lib/services/contents/entry/revisions/fetch';
 */

/**
 * A file of the entry under review.
 * @typedef {object} ReviewFile
 * @property {string} name Companion file name, or {@link MAIN_FILE}.
 * @property {string} label Label.
 * @property {EntryDraft} draft Draft of the file, which gives the fields.
 * @property {Revision | undefined} from Published version, or `undefined` for a new file.
 * @property {Revision} to Version in the pull request, without an entry if the file is deleted.
 * @property {boolean} deleted Whether the pull request deletes the file.
 * @property {Entry} entry Entry giving the paths comments are kept with: the version in the pull
 * request, or the published one for a deleted file.
 */

/**
 * Get the files of an entry to be reviewed: the main file, changed or not, then the companion files
 * the pull request changes.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Main draft.
 * @param {UnpublishedEntry} args.entry Entry under review.
 * @param {Entry | undefined} args.publishedEntry Published version of the entry.
 * @returns {ReviewFile[]} Files.
 */
export const getReviewFiles = ({ draft, entry, publishedEntry }) => {
  const { collectionName, companionFiles: versions = [] } = entry.workflow;

  // A new entry can take over a companion file left without one, which the reviewer has to see too
  const published = getCompanionFileEntries(
    collectionName,
    publishedEntry ?? removeWorkflow(entry),
  );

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
  ];
};
