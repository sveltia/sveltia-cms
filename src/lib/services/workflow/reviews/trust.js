/*
 * What can be believed of a review or comment: who wrote it, and which of the records in it count.
 */

import { isAdditionsEnabled } from '$lib/services/app/additions';
import { parseBody, stripRecords } from '$lib/services/workflow/reviews/records';

/**
 * @import { ReviewItem, ReviewVerdict, WorkflowPullRequest } from '$lib/types/private';
 * @import { ParsedBody } from '$lib/services/workflow/reviews/records';
 */

/**
 * Who said something. For a review posted through the bot account of Sveltia CMS Additions, `via`
 * is the login of the bot, and the UI shows “{name} via {via}”.
 * @typedef {object} ReviewAuthor
 * @property {string} name Display name.
 * @property {string} login Username.
 * @property {string} [avatarURL] Avatar.
 * @property {string} [via] Login of the account posted through.
 */

/**
 * A review or comment with what has been read from it.
 * @typedef {object} ReadItem
 * @property {ReviewItem} item Item.
 * @property {ParsedBody | undefined} parsed Records, only for a trusted item.
 * @property {ReviewVerdict | undefined} verdict Effective verdict.
 * @property {ReviewAuthor | undefined} author Who said it.
 * @property {boolean} isEditedApproval Whether someone else has edited the record of an approval.
 */

/**
 * Check whether the service itself holds an approval or change request in an item.
 * @param {ReviewItem} item Item.
 * @returns {boolean} Result.
 */
export const hasNativeOpinion = ({ verdict }) =>
  verdict === 'approved' || verdict === 'changes_requested';

/**
 * Read the records and verdict of a review or comment. Nothing but the text of an untrusted item
 * counts, not even the verdict the service gives it, as anyone can approve a pull request of a
 * public repository under any display name. The author of a fork’s pull request can reply to and
 * resolve field comments, but their review and field comment records don’t count, as they could
 * claim an approval, someone else’s name or the ID of someone else’s comment. A record of an
 * approval only counts for a review posted through the bot account, which can’t approve its own
 * pull request on the Git service. Nobody else can review in another name: where the service
 * doesn’t tell bots from people, the account posted through is always named along with it. Nor does
 * the record of an approval count once someone else has edited the text, as anyone with enough
 * access can. A record never changes a verdict the service itself holds.
 * @param {ReviewItem} item Item.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 * @returns {ReadItem} Item with its records.
 */
export const readItem = (item, pullRequest) => {
  const forkAuthor = !!pullRequest.fork && item.author?.login === pullRequest.author?.login;
  const records = item.trusted ? parseBody(item.body) : undefined;
  // A review in another name can only be from the bot account. Any other is shown as plain text
  const isBot = isAdditionsEnabled() && !!item.author && item.isBot !== false;
  const isForged = !!records?.review?.by && !isBot;
  // Only an approval is refused, as a change request isn’t settled by a correction of its text
  const isEditedApproval = !!item.edited && records?.review?.verdict === 'approved';
  let parsed = records;

  if (records && (forkAuthor || isForged)) {
    parsed = { ...records, review: undefined, comments: [], text: stripRecords(item.body) };
  } else if (records && isEditedApproval) {
    const { comments, text } = records;

    // What the CMS adds to the text of an approval is all there may be to show
    parsed = {
      ...records,
      review: undefined,
      text: comments.length ? text : stripRecords(item.body),
    };
  }

  const by = parsed?.review?.by;
  const recorded = parsed?.review?.verdict;

  const verdict =
    !hasNativeOpinion(item) && recorded && (recorded !== 'approved' || by)
      ? recorded
      : item.verdict;

  return {
    item,
    parsed,
    verdict: item.trusted ? verdict : undefined,
    author: by ? { ...by, via: item.author?.login } : item.author,
    isEditedApproval,
  };
};

/**
 * Get the commit a review was given for. The service’s word goes before what the record says.
 * @param {Pick<ReadItem, 'item' | 'parsed'>} read Item.
 * @returns {string | undefined} Commit, if known.
 */
export const getReviewedCommit = ({ item, parsed }) => item.commitSHA ?? parsed?.review?.commit;
