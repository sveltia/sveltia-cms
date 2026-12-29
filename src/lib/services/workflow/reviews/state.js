/*
 * What is known about the reviews of the open pull requests. This is a leaf module, as the main
 * bundle reads it, while loading and changing the reviews is done in the `workflow` chunk.
 */

import { createRawState } from '$lib/services/utils/state.svelte';

/**
 * @import { ReviewActivity, ReviewState } from '$lib/types/private';
 */

/**
 * Loading state of everything said about a pull request. The activity read before is kept while
 * it’s read again, and after a failure.
 * @typedef {object} ReviewActivityState
 * @property {'loading' | 'loaded' | 'error'} status Status.
 * @property {ReviewActivity} [activity] Activity.
 */

/**
 * Verdicts given on the open pull requests, keyed by number.
 * @type {{ current: Record<number, ReviewState> }}
 */
export const reviewStates = createRawState({});

/**
 * Everything said about the pull requests looked at, keyed by number.
 * @type {{ current: Record<number, ReviewActivityState> }}
 */
export const reviewActivities = createRawState({});

/**
 * Warning to show in a toast, with the i18n key of its message. A new object is set each time, so
 * the same warning is shown again. The UI sets it back to `undefined` once shown.
 * @type {{ current: { key: string } | undefined }}
 */
export const reviewNotice = createRawState();

/**
 * Reviews of change sets and asset requests being written, keyed by branch, so that what has been
 * written is still there after leaving the page or closing the dialog. Each is with the head commit
 * it’s about.
 * @type {Map<string, { draft: import('./draft.svelte').ReviewDraft, headSHA?: string }>}
 */
export const requestDrafts = new Map();

/**
 * Forget the reviews, e.g. on signing out.
 */
export const resetReviews = () => {
  reviewStates.current = {};
  reviewActivities.current = {};
  reviewNotice.current = undefined;
  requestDrafts.clear();
};
