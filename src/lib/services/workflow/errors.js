import { _ } from '@sveltia/i18n';

import { getErrorMessage } from '$lib/services/backends/git/shared/errors';

/**
 * @import { PublishRefusal } from '$lib/services/workflow/verify';
 */

/**
 * Message of the error thrown when publishing is refused, whose `cause` is a
 * {@link PublishRefusal}.
 */
export const PUBLISH_REFUSED = 'publish_refused';

/**
 * Get the message to show when an Editorial Workflow action has failed. A refused publish says what
 * the pull request holds, and a localized error from the backend what stands in the way, e.g.
 * another request open from the workflow branch, neither of which trying again would change. See
 * {@link getErrorMessage}.
 * @param {any} ex Error thrown by the action.
 * @param {string} fallback I18n key of the message for any other failure.
 * @returns {string} Localized message.
 */
export const getWorkflowErrorMessage = (ex, fallback) => {
  if (ex?.message !== PUBLISH_REFUSED) {
    return getErrorMessage(ex, fallback);
  }

  const { reason } = /** @type {PublishRefusal} */ (ex.cause);

  if (reason === 'entry_changed') {
    return _('workflow.publish_refused_entry_changed');
  }

  if (reason === 'svg_images') {
    return _('workflow.publish_refused_svg_images');
  }

  return _('workflow.publish_refused_other_changes');
};
