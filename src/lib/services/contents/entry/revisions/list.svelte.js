import { _ } from '@sveltia/i18n';

import { isDraftModified } from '$lib/services/contents/draft';
import { fetchRevision } from '$lib/services/contents/entry/revisions/fetch';
import { createDraftRevision, isSameContent } from '$lib/services/contents/entry/revisions/view';
import { isUnpublishedEntry } from '$lib/services/workflow/predicates';

/**
 * @import { Entry, EntryDraft, FileCommit, UnpublishedEntry } from '$lib/types/private';
 * @import { Revision } from '$lib/services/contents/entry/revisions/fetch';
 */

/**
 * The state of a revision being loaded.
 * @typedef {{ status: 'loading' } | { status: 'error' } |
 * { status: 'loaded', revision: Revision }} RevisionState
 */

/**
 * The revisions of an entry shown in the Revisions dialog, oldest first, as on its slider: the
 * saved ones from the entry’s history, followed by the unsaved changes if there are any, or the
 * saved draft of an unpublished entry, so they can be compared with any of them. A saved revision
 * is fetched on request and kept, and one that failed to load can be tried again.
 */
export class RevisionList {
  /** @type {() => EntryDraft} */
  #getDraft;

  /** @type {() => FileCommit[]} */
  #getCommits;

  /**
   * States of the saved revisions requested so far, keyed by commit SHA. They’re replaced rather
   * than updated, so the content of a revision, which doesn’t change, isn’t wrapped in proxies.
   * @type {Record<string, RevisionState>}
   */
  #states = $state.raw({});

  /**
   * Create a list.
   * @param {object} args Arguments.
   * @param {() => EntryDraft} args.getDraft Function to get the entry draft.
   * @param {() => FileCommit[]} args.getCommits Function to get the entry’s history, newest first.
   */
  constructor({ getDraft, getCommits }) {
    this.#getDraft = getDraft;
    this.#getCommits = getCommits;
  }

  /** Entry draft. */
  draft = $derived.by(() => this.#getDraft());

  /** The saved revisions, oldest first. */
  commits = $derived.by(() => this.#getCommits().toReversed());

  /** Whether the draft has unsaved changes, shown as the newest revision. */
  unsaved = $derived.by(() => isDraftModified(this.draft));

  /**
   * Whether the entry being edited is an unpublished Editorial Workflow entry that has a history,
   * which is then the published versions of it, and no unsaved changes have taken the place of the
   * saved draft in the list. The draft is shown as the newest revision, so what the pull request
   * changes can be compared with the published versions.
   */
  savedDraft = $derived.by(
    () => !this.unsaved && this.commits.length > 0 && isUnpublishedEntry(this.draft.originalEntry),
  );

  /** Index of the unsaved changes or the saved draft, or `undefined` if there are none. */
  draftIndex = $derived.by(() =>
    this.unsaved || this.savedDraft ? this.commits.length : undefined,
  );

  /** Index of the newest revision. */
  lastIndex = $derived.by(() => this.commits.length - (this.draftIndex === undefined ? 1 : 0));

  /**
   * The unsaved changes, or the saved draft, as a revision, only read while there are some. The
   * dialog is modal, so they don’t change while it’s open.
   */
  #draftRevision = $derived.by(() =>
    this.unsaved
      ? createDraftRevision(this.draft)
      : {
          entry: /** @type {Entry} */ (this.draft.originalEntry),
          files: {},
          deleted: false,
          unparsable: false,
        },
  );

  /**
   * Update the state of a saved revision.
   * @param {string} sha Commit SHA.
   * @param {RevisionState} state New state.
   */
  #setState(sha, state) {
    this.#states = { ...this.#states, [sha]: state };
  }

  /**
   * Get the commit of the revision at the given index.
   * @param {number} index Index.
   * @returns {FileCommit | undefined} Commit, or `undefined` for the unsaved changes or an index
   * out of range.
   */
  getCommit(index) {
    return this.commits[index];
  }

  /**
   * Get the commit to show in the summary of the revision at the given index: the saved revision’s
   * own, or one made up from the pull request for the saved draft, which has no commit of its own.
   * @param {number} index Index.
   * @returns {FileCommit | undefined} Commit, or `undefined` for the unsaved changes or an index
   * out of range.
   */
  getSummaryCommit(index) {
    if (!this.savedDraft || index !== this.draftIndex) {
      return this.getCommit(index);
    }

    const { author, updatedDate } = /** @type {UnpublishedEntry} */ (this.draft.originalEntry)
      .workflow.pullRequest;

    return {
      sha: '',
      message: _('entry_sidebar.revisions.unpublished_changes'),
      authorName: author?.name ?? '',
      authorLogin: author?.login,
      authorEmail: author?.email,
      date: updatedDate,
    };
  }

  /**
   * Find the index of the revision of the given commit.
   * @param {string | undefined} sha Commit SHA.
   * @returns {number} Index, or that of the newest saved revision if the commit isn’t found.
   */
  indexOf(sha) {
    const found = this.commits.findIndex((commit) => commit.sha === sha);

    return found === -1 ? Math.max(0, this.commits.length - 1) : found;
  }

  /**
   * Get the state of the revision at the given index.
   * @param {number} index Index.
   * @returns {RevisionState | undefined} State, or `undefined` if not requested yet.
   */
  getState(index) {
    if (index === this.draftIndex) {
      return { status: 'loaded', revision: this.#draftRevision };
    }

    const commit = this.commits[index];

    return commit ? this.#states[commit.sha] : undefined;
  }

  /**
   * Get the revision at the given index, if it’s been loaded.
   * @param {number} index Index.
   * @returns {Revision | undefined} Revision.
   */
  getRevision(index) {
    const state = this.getState(index);

    return state?.status === 'loaded' ? state.revision : undefined;
  }

  /**
   * Check if the revision at the given index is the entry as it’s saved now.
   * @param {number} index Index.
   * @returns {boolean} Result.
   */
  isCurrent(index) {
    return (
      index !== this.draftIndex &&
      isSameContent(this.getRevision(index), /** @type {Entry} */ (this.draft.originalEntry))
    );
  }

  /**
   * Fetch the saved revision at the given index, unless it’s been fetched or is being fetched.
   * @param {number} index Index.
   */
  async load(index) {
    const commit = this.commits[index];

    if (!commit || this.#states[commit.sha]) {
      return;
    }

    const { originalEntry, collection, fields } = this.draft;

    this.#setState(commit.sha, { status: 'loading' });

    try {
      const revision = await fetchRevision({
        entry: /** @type {Entry} */ (originalEntry),
        collection,
        fields,
        sha: commit.sha,
      });

      this.#setState(commit.sha, { status: 'loaded', revision });
    } catch {
      this.#setState(commit.sha, { status: 'error' });
    }
  }

  /**
   * Forget the revisions that failed to load, so they’re fetched again when requested.
   */
  forgetFailures() {
    this.#states = Object.fromEntries(
      Object.entries(this.#states).filter(([, { status }]) => status !== 'error'),
    );
  }
}
