/*
 * The conversation about a pull request. This only depends on what is stored, so the sidebar in the
 * main bundle can call it.
 */

import { getAllItems, getStored, sortByDate } from '$lib/services/workflow/reviews/items';
import { createOutdatedCheck } from '$lib/services/workflow/reviews/opinions';
import { stripRecords } from '$lib/services/workflow/reviews/records';
import { readItem } from '$lib/services/workflow/reviews/trust';

/**
 * @import { ReviewThread, ReviewVerdict, WorkflowPullRequest } from '$lib/types/private';
 * @import { FieldComment } from '$lib/services/workflow/reviews/records';
 * @import { ReadItem, ReviewAuthor } from '$lib/services/workflow/reviews/trust';
 */

/**
 * Something said by someone.
 * @typedef {object} TimelineMessage
 * @property {string} id Item ID.
 * @property {ReviewAuthor} [author] Author, if the account still exists.
 * @property {Date} [date] Date, if known.
 * @property {string} text Markdown.
 * @property {string} [url] URL on the Git service.
 * @property {boolean} outsider Whether the author isn’t known to be able to write to the
 * repository, and hasn’t opened the pull request either.
 */

/**
 * A field comment with its replies.
 * @typedef {object} TimelineFieldComment
 * @property {string} id Comment ID.
 * @property {string} path CMS path of the file.
 * @property {string} [locale] Locale.
 * @property {string} [field] Key path of the field.
 * @property {string} label Label of what is commented on.
 * @property {string} body Markdown.
 * @property {ReviewAuthor} [author] Author.
 * @property {Date} [date] Date.
 * @property {boolean} resolved Whether it has been resolved.
 * @property {TimelineMessage[]} replies Replies, oldest first.
 */

/**
 * A review in the timeline.
 * @typedef {TimelineMessage & TimelineReviewProps} TimelineReview
 */

/**
 * Properties of a review in the timeline.
 * @typedef {object} TimelineReviewProps
 * @property {'review'} type Entry type.
 * @property {ReviewVerdict} verdict Outcome.
 * @property {boolean} dismissed Whether it has been dismissed.
 * @property {boolean} outdated Whether the pull request has been updated since.
 * @property {TimelineFieldComment[]} fieldComments Comments on fields.
 */

/**
 * A general comment in the timeline.
 * @typedef {TimelineMessage & { type: 'comment' }} TimelineComment
 */

/**
 * A thread started on the Git service.
 * @typedef {object} TimelineThread
 * @property {'thread'} type Entry type.
 * @property {string} id Thread ID.
 * @property {Date} [date] Date of the first comment.
 * @property {string} [path] File path.
 * @property {number} [line] Line number.
 * @property {boolean} resolved Whether it has been resolved.
 * @property {boolean} canReply Whether the CMS can reply.
 * @property {boolean} canResolve Whether the user can resolve and reopen it.
 * @property {TimelineMessage[]} comments Comments, oldest first.
 */

/**
 * An entry of the timeline.
 * @typedef {TimelineReview | TimelineComment | TimelineThread} TimelineEntry
 */

/**
 * Create a message of the timeline.
 * @param {ReadItem} read Item.
 * @param {string} text Text.
 * @returns {TimelineMessage} Message.
 */
const toMessage = ({ item: { id, date, url, trusted }, author }, text) => ({
  id,
  author,
  date,
  text,
  url,
  outsider: !trusted && !!author,
});

/**
 * Field comments of all the items.
 * @typedef {object} CollectedComments
 * @property {Map<string, TimelineFieldComment>} byId By comment ID.
 * @property {Map<string, TimelineFieldComment[]>} byItem By the ID of the item holding them.
 */

/**
 * Collect the field comments of all the items. The first to claim an ID keeps it.
 * @param {ReadItem[]} reads Items, oldest first.
 * @returns {CollectedComments} Field comments.
 */
const collectFieldComments = (reads) => {
  /** @type {Map<string, TimelineFieldComment>} */
  const byId = new Map();
  /** @type {Map<string, TimelineFieldComment[]>} */
  const byItem = new Map();

  reads.forEach(({ item, parsed, author }) => {
    const own = (parsed?.comments ?? []).flatMap((/** @type {FieldComment} */ comment) => {
      if (byId.has(comment.id)) {
        return [];
      }

      const entry = { ...comment, author, date: item.date, resolved: false, replies: [] };

      byId.set(comment.id, entry);

      return [entry];
    });

    byItem.set(item.id, own);
  });

  return { byId, byItem };
};

/**
 * Get which field comment each item replies to: by its record, or by following, in a thread on the
 * Git service, a reply made in the CMS.
 * @param {ReadItem[]} reads Items.
 * @param {ReviewThread[]} threads Threads.
 * @param {Map<string, TimelineFieldComment>} fieldComments Field comments by ID.
 * @returns {Map<string, TimelineFieldComment>} Targets, keyed by item ID.
 */
const getReplyTargets = (reads, threads, fieldComments) => {
  /** @type {Map<string, TimelineFieldComment>} */
  const targets = new Map();

  reads.forEach(({ item, parsed }) => {
    const target = parsed?.reply && fieldComments.get(parsed.reply.to);

    if (target) {
      targets.set(item.id, target);
    }
  });

  threads.forEach(({ comments: [first, ...others] }) => {
    const target = targets.get(first.id);

    if (target) {
      others.forEach(({ id }) => targets.set(id, target));
    }
  });

  return targets;
};

/**
 * Get the conversation about a pull request, oldest first, undated entries first. Replies to field
 * comments are listed with them, and the records that resolve them aren’t listed at all. A thread
 * on the Git service lists what is left of it.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 * @returns {TimelineEntry[]} Entries. Empty until the activity has been read.
 */
export const getReviewTimeline = (pullRequest) => {
  const { activity } = getStored(pullRequest);

  if (!activity) {
    return [];
  }

  const reads = getAllItems(pullRequest);
  const reviewIds = new Set(activity.reviews.map(({ id }) => id));
  const commentIds = new Set(activity.comments.map(({ id }) => id));
  const isOutdated = createOutdatedCheck(reads, pullRequest);
  const { byId, byItem } = collectFieldComments(reads);
  const targets = getReplyTargets(reads, activity.threads, byId);
  /**
   * Items not to be listed in their thread.
   * @type {Set<string>}
   */
  const listed = new Set();
  /** @type {TimelineEntry[]} */
  const entries = [];

  reads.forEach((read) => {
    const { item, parsed } = read;
    const target = targets.get(item.id);

    if (parsed?.resolve) {
      const resolved = byId.get(parsed.resolve.to);

      if (resolved) {
        resolved.resolved = parsed.resolve.resolved;
      }

      listed.add(item.id);

      return;
    }

    const text = parsed ? parsed.text : stripRecords(item.body);

    if (target) {
      target.replies.push(toMessage(read, text));
      listed.add(item.id);

      return;
    }

    const own = /** @type {TimelineFieldComment[]} */ (byItem.get(item.id));
    const isReview = reviewIds.has(item.id) || !!parsed?.review;
    // Field comments are listed under a review, even if its own record doesn’t count
    const verdict = read.verdict ?? (own.length ? 'commented' : undefined);

    // A plain thread comment stays in its thread
    if (!isReview && !commentIds.has(item.id) && !own.length) {
      return;
    }

    listed.add(item.id);

    if (verdict && (isReview || own.length)) {
      // A review that only holds comments on lines, listed as threads, has nothing to show
      if (verdict === 'commented' && !item.dismissed && !text && !own.length) {
        return;
      }

      entries.push({
        ...toMessage(read, text),
        type: 'review',
        verdict,
        dismissed: !!item.dismissed,
        outdated: isOutdated(read),
        fieldComments: own,
      });
    } else if (text) {
      entries.push({ ...toMessage(read, text), type: 'comment' });
    }
  });

  activity.threads.forEach(({ comments, ...thread }) => {
    const rest = comments.filter(({ id }) => !listed.has(id));

    if (rest.length) {
      entries.push({
        ...thread,
        type: 'thread',
        date: rest[0].date,
        comments: rest.map((item) =>
          toMessage(readItem(item, pullRequest), stripRecords(item.body)),
        ),
      });
    }
  });

  return sortByDate(entries);
};

/**
 * Count the field comments and threads still to be resolved.
 * @param {WorkflowPullRequest | undefined} pullRequest Pull request.
 * @returns {number} Count. Zero until the activity has been read.
 */
export const getUnresolvedCount = (pullRequest) => {
  if (!pullRequest) {
    return 0;
  }

  return getReviewTimeline(pullRequest).reduce((count, entry) => {
    if (entry.type === 'thread') {
      return count + (entry.resolved ? 0 : 1);
    }

    return entry.type === 'review'
      ? count + entry.fieldComments.filter(({ resolved }) => !resolved).length
      : count;
  }, 0);
};
