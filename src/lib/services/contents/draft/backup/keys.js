import { getIndexFileName } from '$lib/services/contents/collection/entries/index-file';
import { isForkEntry } from '$lib/services/workflow/forks';

/**
 * @import { Entry, EntryDraft, UnpublishedEntry } from '$lib/types/private';
 */

/**
 * Text that comes before the draft ID in the key the backup of a new entry is stored under. A file
 * name can’t start like this, so it isn’t mistaken for the `subPath` of an existing entry.
 */
const NEW_DRAFT_KEY_PREFIX = '?_draft=';
/**
 * Regular expression matching the key the backup of an existing entry is stored under: the entry’s
 * `subPath`, followed by a pull request number for an entry from a contributor’s fork.
 */
const ENTRY_KEY_REGEX = /^(.*?)(?:\?_pr=(\d+))?$/;

/**
 * Get the slug part of the key the backup of a new entry is stored under.
 * @param {string | number | undefined} draftId Draft ID.
 * @returns {string} Slug part of the key, e.g. `?_draft=1b2c`.
 */
export const getNewDraftKey = (draftId) => `${NEW_DRAFT_KEY_PREFIX}${draftId}`;

/**
 * Get the slug part of the key a draft’s backup is stored under. For an existing entry, it’s the
 * entry’s `subPath`, which is its file path relative to the collection folder, rather than its
 * slug. The collection `path` option, like `{{year}}/{{slug}}`, lets two entries share a slug, as
 * `2023/hello` and `2024/hello` do, and a backup stored under the slug would be offered to,
 * restored to, or deleted with the other entry. The `subPath` is the same as the slug for the
 * common `{{slug}}` path, so the backups stored before the change are still found there.
 * @param {object} draft Draft, or the parts of it the key is made of.
 * @param {string} [draft.id] Draft ID, which tells the drafts of new entries apart.
 * @param {EntryDraft['collection']} draft.collection Collection.
 * @param {string} [draft.fileName] Collection file name, if the entry is a collection file.
 * @param {boolean} [draft.isIndexFile] Whether the draft is for a new index file.
 * @param {Entry} [draft.originalEntry] Entry being edited. `undefined` for a new entry.
 * @returns {string} The file name for a collection file, or the entry’s `subPath` for an existing
 * entry. The index file name, e.g. `_index`, for a new index file, which has fields of its own, so
 * its backup mustn’t be offered to a new entry or the other way round. The draft ID with a prefix
 * for any other new entry, so several of them can be kept at the same time. An entry from a
 * contributor’s pull request has the pull request number appended, e.g. `hello?_pr=12`, as its
 * backup holds the contributor’s changes and mustn’t be offered to the entry opened from anywhere
 * else, nor be deleted with it.
 */
export const getBackupSlug = ({ id, collection, fileName, isIndexFile, originalEntry }) => {
  const slug =
    fileName ??
    originalEntry?.subPath ??
    (isIndexFile ? /** @type {string} */ (getIndexFileName(collection)) : getNewDraftKey(id));

  const number = isForkEntry(originalEntry)
    ? /** @type {UnpublishedEntry} */ (originalEntry).workflow.pullRequest.number
    : undefined;

  return number === undefined ? slug : `${slug}?_pr=${number}`;
};

/**
 * Parts of the key a backup is stored under. See {@link parseBackupKey}.
 * @typedef {object} BackupKeyParts
 * @property {string} [draftId] Draft ID, for a new entry.
 * @property {string} [subPath] The `subPath` of an existing entry, or the file name of a collection
 * file or a new index file.
 * @property {number} [pullRequestNumber] Number of the contributor’s pull request the entry
 * is from.
 */

/**
 * Take apart the slug part of the key a backup is stored under, as made by {@link getBackupSlug}.
 * @param {string} key Slug part of the key.
 * @returns {BackupKeyParts} Parts.
 */
export const parseBackupKey = (key) => {
  if (key.startsWith(NEW_DRAFT_KEY_PREFIX)) {
    return { draftId: key.slice(NEW_DRAFT_KEY_PREFIX.length) };
  }

  const [, subPath, number] = /** @type {RegExpMatchArray} */ (key.match(ENTRY_KEY_REGEX));

  return { subPath, pullRequestNumber: number === undefined ? undefined : Number(number) };
};
