/*
 * Helpers of the review UI, kept out of the components so they can be tested on their own.
 */

import { _ } from '@sveltia/i18n';

import { createLocalizedError } from '$lib/services/backends/git/shared/errors';
import { getFileDrafts, MAIN_FILE } from '$lib/services/contents/draft/file-drafts';
import { getListFormatter, getLocaleName } from '$lib/services/contents/i18n';
import { getWorkflowErrorMessage } from '$lib/services/workflow/errors';
import { submitEntryReview } from '$lib/services/workflow/operations';
import { reviewActivities, reviewStates } from '$lib/services/workflow/reviews/state';
import { getStageOfEntry, getStagesOfEntry } from '$lib/services/workflow/stages';
import { canMoveToStatus } from '$lib/services/workflow/validate';

/**
 * @import {
 * Entry,
 * EntryDraft,
 * ReviewVerdict,
 * UnpublishedEntry,
 * WorkflowPullRequest,
 * } from '$lib/types/private';
 * @import { Revision } from '$lib/services/contents/entry/revisions/fetch';
 * @import { FieldComment } from '$lib/services/workflow/reviews/records';
 * @import { ReviewAuthor } from '$lib/services/workflow/reviews/trust';
 */

/**
 * Icon and label of each outcome of a review, so it’s never told by color alone.
 * @type {Record<ReviewVerdict, { icon: string, labelKey: string }>}
 */
export const VERDICTS = {
  approved: { icon: 'check_circle', labelKey: 'workflow.review.verdict_approved' },
  changes_requested: { icon: 'error', labelKey: 'workflow.review.verdict_changes_requested' },
  commented: { icon: 'chat_bubble', labelKey: 'workflow.review.verdict_commented' },
};

/**
 * Get the name shown for the author of a review or comment.
 * @param {ReviewAuthor | undefined} author Author, `undefined` once their account has been deleted.
 * @returns {string} Name, with the account posted through, if any.
 */
export const getAuthorLabel = (author) => {
  if (!author) {
    return _('workflow.review.unknown_author');
  }

  const { name, via } = author;

  return via ? _('workflow.review.author_via', { values: { name, login: via } }) : name;
};

/**
 * Get who can read what is said about a pull request, going by the repository.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 * @returns {'public' | 'private' | 'unknown'} Visibility. `unknown` until the reviews are loaded,
 * or if the service doesn’t tell.
 */
export const getReviewVisibility = ({ number }) => {
  const isPublic =
    number === undefined
      ? undefined
      : (reviewActivities.current[number]?.activity ?? reviewStates.current[number])?.isPublic;

  if (isPublic === undefined) {
    return 'unknown';
  }

  return isPublic ? 'public' : 'private';
};

/**
 * Get the message about the reviewers asking for changes.
 * @param {object} args Arguments.
 * @param {string[]} args.names Names, an empty one standing for a deleted account.
 * @param {boolean} args.updatedSince Whether the entry has been updated since.
 * @param {string} args.locale App locale.
 * @returns {string} Message.
 */
export const getChangesRequestedMessage = ({ names, updatedSince, locale }) =>
  _(`workflow.review.changes_requested_by${updatedSince ? '_updated' : ''}`, {
    values: {
      names: getListFormatter(locale, { style: 'long' }).format(
        names.map((name) => name || _('workflow.review.unknown_author')),
      ),
    },
  });

/**
 * Get the field a comment points at, if it can still be shown in the editor: the field has to be in
 * the draft, in a locale that is enabled, and the comment on one of the entry’s files. The name of
 * a companion file is given along, so its tab can be selected.
 * @param {EntryDraft | null | undefined} draft Main draft.
 * @param {FieldComment | { path: string, locale?: string, field?: string }} comment Comment.
 * @returns {{ locale: string, keyPath: string, file?: string } | undefined} Locale, key path and
 * companion file name, or `undefined`.
 */
export const getFieldTarget = (draft, { path, locale, field }) => {
  if (!draft || !locale || !field) {
    return undefined;
  }

  const file = getFileDrafts(draft).find(({ draft: { originalEntry } }) =>
    Object.values(originalEntry?.locales ?? {}).some((item) => item.path === path),
  );

  if (!file?.draft.currentLocales[locale]) {
    return undefined;
  }

  // A locale that is enabled has values
  const keys = Object.keys(file.draft.currentValues[locale]);

  return keys.some((key) => key === field || key.startsWith(`${field}.`))
    ? { locale, keyPath: field, ...(file.name === MAIN_FILE ? {} : { file: file.name }) }
    : undefined;
};

/**
 * Get the name of a field as the Review dialog gives it, with the language if there are several.
 * @param {string} label Label of the field.
 * @param {string} locale Locale of the field.
 * @param {string[]} locales Locales of the entry.
 * @returns {string} Name.
 */
export const getFieldName = (label, locale, locales) =>
  locales.length > 1 ? `${label} (${getLocaleName(locale)})` : label;

/**
 * Get the path a comment on a whole entry or file, or on a removed locale, is kept with.
 * @param {Entry} entry Entry.
 * @param {string} defaultLocale Default locale of its collection.
 * @returns {string} Path.
 */
export const getWholePath = ({ locales }, defaultLocale) =>
  (locales[defaultLocale] ?? Object.values(locales)[0])?.path;

/**
 * Get the path of the entry’s file a comment on a field is kept with. A removed locale has none
 * of its own.
 * @param {Entry} entry Entry.
 * @param {string} locale Locale.
 * @param {string} fallback Path to use for a removed locale.
 * @returns {string} Path.
 */
export const getLocalePath = (entry, locale, fallback) => entry.locales[locale]?.path ?? fallback;

/**
 * Get the revision holding an entry, for the diff of the published and unpublished ones.
 * @param {Entry | undefined} entry Entry, or `undefined` for a file that is deleted.
 * @returns {Revision} Revision.
 */
export const createReviewRevision = (entry) => ({
  entry,
  files: {},
  deleted: false,
  unparsable: false,
});

/**
 * Get the message to show when reviewing has failed. A review that has been sent but whose status
 * change failed says so.
 * @param {any} ex Error.
 * @param {string} fallback I18n key of the message for any other error.
 * @returns {string} Localized message.
 */
export const getReviewErrorMessage = (ex, fallback) =>
  ex?.cause?.reviewSubmitted ? ex.message : getWorkflowErrorMessage(ex, fallback);

/**
 * Get what the Git service said about a failed request, which the generic message doesn’t tell.
 * @param {any} ex Error.
 * @returns {string} Message, or an empty string if there is none or the error is our own.
 */
export const getHostMessage = (ex) => {
  const { cause } = ex ?? {};

  return cause && !(cause instanceof Error) && typeof cause.message === 'string'
    ? cause.message
    : '';
};

/**
 * Submit a review from the editor. Approving an entry moves it to the ready stage, which
 * requires it to be complete, as changing the status does.
 * @param {object} args Arguments of `submitEntryReview()`, plus the draft open in the editor.
 * @param {UnpublishedEntry} args.entry Entry.
 * @param {EntryDraft | null | undefined} args.draft Entry draft.
 * @param {ReviewVerdict} args.verdict Verdict.
 * @param {string} [args.reviewedHeadSHA] Head commit shown to the user.
 * @param {string} [args.summary] Summary.
 * @param {FieldComment[]} [args.comments] Field comments.
 * @param {boolean} [args.isBranchAuthor] See `getReviewPermissions()`.
 * @returns {Promise<void>}
 * @throws {Error} When the entry is incomplete, or the review can’t be submitted.
 */
export const submitFromEditor = async ({ entry, draft, verdict, reviewedHeadSHA, ...args }) => {
  if (
    verdict === 'approved' &&
    getStageOfEntry(entry) !== 'pending_publish' &&
    getStagesOfEntry(entry).includes('pending_publish') &&
    !(await canMoveToStatus({ entry, status: 'pending_publish', draft }))
  ) {
    throw createLocalizedError('The entry is incomplete.', 'workflow.status_change_blocked');
  }

  await submitEntryReview({ entry, verdict, reviewedHeadSHA, ...args });
};
