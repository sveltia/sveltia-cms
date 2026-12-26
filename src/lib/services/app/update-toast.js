/**
 * @import { UpdateToastState } from '$lib/types/private';
 */

/**
 * State of a content or asset updates toast with nothing to report. Every flag has to be here, as
 * `bind:show` breaks on a missing one.
 * @type {UpdateToastState}
 */
export const UPDATE_TOAST_DEFAULT_STATE = {
  saved: false,
  moved: false,
  renamed: false,
  deleted: false,
  folderCreated: false,
  folderRenamed: false,
  folderDeleted: false,
  deletionPending: false,
  discarded: false,
  deletionCancelled: false,
  alreadyPublished: false,
  submitted: false,
  published: false,
  count: 1,
};

/**
 * Create the state of a content or asset updates toast.
 * @param {Partial<UpdateToastState>} [changes] Properties that differ from
 * {@link UPDATE_TOAST_DEFAULT_STATE}.
 * @returns {UpdateToastState} New state.
 */
export const createUpdateToast = (changes) => ({ ...UPDATE_TOAST_DEFAULT_STATE, ...changes });
