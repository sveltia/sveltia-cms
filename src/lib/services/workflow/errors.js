import { _ } from '@sveltia/i18n';

import { getErrorMessage } from '$lib/services/backends/git/shared/errors';
import { PUBLISH_REFUSED, TAG_REF_PREFIX } from '$lib/services/backends/git/shared/publish-refusal';

/**
 * @import { PublishRefusal } from '$lib/services/backends/git/shared/publish-refusal';
 */

/**
 * Messages for a refused publish of an entry, by {@link PublishRefusal} reason.
 */
const ENTRY_REFUSAL_KEYS = {
  entry_changed: 'workflow.publish_refused_entry_changed',
  svg_images: 'workflow.publish_refused_svg_images',
  other_changes: 'workflow.publish_refused_other_changes',
};

/**
 * Messages for a refused publish of a change set.
 */
const CHANGE_SET_REFUSAL_KEYS = {
  entry_changed: 'change_set.publish_refused_changed',
  other_changes: 'change_set.publish_refused_other',
};

/**
 * Messages for a refused publish of files changed in the Asset Library.
 */
const ASSET_REQUEST_REFUSAL_KEYS = {
  entry_changed: 'assets_publish_refused_changed',
  other_changes: 'assets_publish_refused_other',
};

/**
 * Get the message for a refused publish of anything when a Git reference is read instead of the
 * configured branch.
 * @param {string} ref Full name of the reference.
 * @returns {string} Localized message.
 */
const getRefConflictMessage = (ref) =>
  ref.startsWith(TAG_REF_PREFIX)
    ? _('workflow.publish_refused_tag_conflict', {
        values: { tag: ref.slice(TAG_REF_PREFIX.length) },
      })
    : _('workflow.publish_refused_ref_conflict', { values: { ref } });

/**
 * Create a function that gets the message to show when a workflow action has failed. A refused
 * publish says what the pull request holds, and a localized error from the backend what stands in
 * the way, e.g. another request open from the workflow branch, neither of which trying again would
 * change. See {@link getErrorMessage}.
 * @param {Record<string, string>} refusalKeys I18n keys of the refused publish messages.
 * @returns {(ex: any, fallback: string) => string} Function taking the error thrown by the action,
 * and the I18n key of the message for any other failure, and returning the localized message.
 */
const createErrorMessageGetter = (refusalKeys) => (ex, fallback) => {
  if (ex?.message !== PUBLISH_REFUSED) {
    return getErrorMessage(ex, fallback);
  }

  const { reason, ref } = /** @type {PublishRefusal} */ (ex.cause);

  if (reason === 'ref_conflict') {
    return getRefConflictMessage(/** @type {string} */ (ref));
  }

  return _(refusalKeys[reason] ?? refusalKeys.other_changes);
};

/**
 * Get the message to show when an action on an entry has failed.
 */
export const getWorkflowErrorMessage = createErrorMessageGetter(ENTRY_REFUSAL_KEYS);

/**
 * Get the message to show when an action on a change set has failed.
 */
export const getChangeSetErrorMessage = createErrorMessageGetter(CHANGE_SET_REFUSAL_KEYS);

/**
 * Get the message to show when an action on files changed in the Asset Library has failed.
 */
export const getAssetRequestErrorMessage = createErrorMessageGetter(ASSET_REQUEST_REFUSAL_KEYS);
