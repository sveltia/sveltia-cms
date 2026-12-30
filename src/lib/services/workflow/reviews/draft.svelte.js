/*
 * The review the user is writing: the summary, the comments not sent yet, and the state of sending
 * them. The components of the Review dialog share one, and the reviews of change sets and asset
 * requests can use it too.
 */

import { untrack } from 'svelte';
import { SvelteSet } from 'svelte/reactivity';

import { canGiveVerdict } from '$lib/services/workflow/reviews/permissions';
import { createCommentId } from '$lib/services/workflow/reviews/records';

/**
 * @import { ReviewVerdict } from '$lib/types/private';
 * @import { ReviewPermissions } from '$lib/services/workflow/reviews/permissions';
 * @import { FieldComment } from '$lib/services/workflow/reviews/records';
 */

/**
 * A comment that hasn’t been sent yet.
 * @typedef {FieldComment & { text?: string }} PendingComment
 */

/**
 * Get the key of the pending comment on a field, or on the whole entry or file. A change set or an
 * asset request has one for each of its files. A companion file can have a field with the same name
 * as the main file, so its name is part of the key. The path isn’t, as it can change while the
 * review is being written.
 * @param {{ path?: string, locale?: string, field?: string, file?: string }} [target] Field or
 * file.
 * @returns {string} Key.
 */
export const getCommentKey = ({ path, locale, field, file } = {}) =>
  field ? `${file ? `${file}>` : ''}${locale} ${field}` : (path ?? '');

/**
 * Get what a pending comment says: the text being edited, if any, else what was added.
 * @param {PendingComment} comment Comment.
 * @returns {string} Text.
 */
const getText = ({ text, body }) => (text ?? body).trim();

/**
 * A review being written.
 */
export class ReviewDraft {
  /**
   * Summary text.
   */
  summary = $state('');

  /**
   * Pending comments by key. A comment whose `text` is set is being edited.
   * @type {Record<string, PendingComment>}
   */
  comments = $state({});

  /**
   * Keys of the targets that have a comment field on screen.
   */
  #fieldKeys = new SvelteSet();

  /**
   * Whether the review is being sent.
   */
  submitting = $state(false);

  /**
   * Whether it has been sent, so it mustn’t be sent again.
   */
  submitted = $state(false);

  /**
   * Message of the last failure.
   */
  error = $state('');

  /**
   * Comments to send. A comment left empty isn’t one.
   * @returns {FieldComment[]} Comments.
   */
  get pendingComments() {
    return Object.values(this.comments).flatMap((comment) => {
      const body = getText(comment);
      const { text: _text, ...rest } = comment;

      return body ? [{ ...rest, body }] : [];
    });
  }

  /**
   * Keys of the pending comments without a comment field on screen, e.g. because the field has no
   * change anymore. They’re sent like any other, so they have to be listed elsewhere.
   * @returns {string[]} Keys.
   */
  get hiddenCommentKeys() {
    return Object.keys(this.comments).filter((key) => !this.#fieldKeys.has(key));
  }

  /**
   * Record that the comment field of a target is on screen.
   * @param {string} key Key of its comment.
   * @returns {() => void} Function to call once it’s gone.
   */
  addField(key) {
    untrack(() => this.#fieldKeys.add(key));

    return () => {
      untrack(() => this.#fieldKeys.delete(key));
    };
  }

  /**
   * Whether there is text that would be lost.
   * @returns {boolean} Result.
   */
  get dirty() {
    return !this.submitted && (!!this.summary.trim() || this.pendingComments.length > 0);
  }

  /**
   * Start writing the comment on a target, or editing it.
   * @param {Pick<FieldComment, 'path' | 'locale' | 'field' | 'label'> & { file?: string }} target
   * What is commented on. The `file` is the name of a companion file, which isn’t sent, as the path
   * tells the file.
   */
  edit({ file, ...target }) {
    const key = getCommentKey({ ...target, file });
    const comment = this.comments[key];

    if (comment) {
      comment.text ??= comment.body;
    } else {
      this.comments[key] = { ...target, id: createCommentId(), body: '', text: '' };
    }
  }

  /**
   * Keep what has been written in the editor of a comment.
   * @param {string} key Key of the comment.
   */
  save(key) {
    const comment = this.comments[key];
    const body = getText(comment);

    if (body) {
      comment.body = body;
      delete comment.text;
    }
  }

  /**
   * Close the editor of a comment, dropping what was typed. A new comment is removed.
   * @param {string} key Key of the comment.
   */
  cancel(key) {
    const comment = this.comments[key];

    if (comment.body) {
      delete comment.text;
    } else {
      this.remove(key);
    }
  }

  /**
   * Remove a comment.
   * @param {string} key Key of the comment.
   */
  remove(key) {
    delete this.comments[key];
  }

  /**
   * Check whether a review with the given outcome can be sent. Approving needs nothing, while the
   * others have to say something.
   * @param {ReviewVerdict} verdict Outcome.
   * @param {ReviewPermissions} permissions Permissions.
   * @returns {boolean} Result.
   */
  canSubmit(verdict, permissions) {
    return (
      canGiveVerdict(verdict, permissions) &&
      !this.submitting &&
      !this.submitted &&
      (verdict === 'approved' || !!this.summary.trim() || this.pendingComments.length > 0)
    );
  }

  /**
   * Send the review. A failure keeps everything written.
   * @param {ReviewVerdict} verdict Outcome.
   * @param {(review: { verdict: ReviewVerdict, summary: string, comments: FieldComment[] }) =>
   * Promise<void>} send Function that sends it.
   * @param {(ex: unknown) => string} getMessage Function that gets the message of a failure.
   * @returns {Promise<boolean>} Whether it has been sent.
   */
  async submit(verdict, send, getMessage) {
    this.submitting = true;
    this.error = '';

    try {
      await send({ verdict, summary: this.summary.trim(), comments: this.pendingComments });
      this.submitted = true;

      return true;
    } catch (/** @type {any} */ ex) {
      // eslint-disable-next-line no-console
      console.error(ex);
      this.error = getMessage(ex);
      this.submitted = !!ex?.cause?.reviewSubmitted;

      return false;
    } finally {
      this.submitting = false;
    }
  }
}
