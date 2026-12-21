import { _ } from '@sveltia/i18n';

import { getRequestChanges } from '$lib/services/workflow/asset-branch';

/**
 * @import { WorkflowPullRequest } from '$lib/types/private';
 */

/**
 * Get the strings of the dialog asking for confirmation before the given asset pull request is
 * discarded or published, worded for what it changes: discarding throws the uploaded files away but
 * leaves the published ones as they are, and publishing a deletion takes a file off the site.
 * @param {WorkflowPullRequest | undefined} request Pull request, if any.
 * @param {'discard' | 'publish'} action Action.
 * @returns {{ title: string, message: string }} Strings.
 */
export const getAssetRequestDialogStrings = (request, action) => {
  const kinds = new Set(request ? getRequestChanges(request).map(({ kind }) => kind) : []);

  if (action === 'discard') {
    return {
      title: _('asset_discard_confirm_title'),
      message: _(
        kinds.has('upload') ? 'asset_discard_confirm_uploads' : 'asset_discard_confirm_other',
      ),
    };
  }

  return {
    title: _('asset_publish_confirm_title'),
    message: ['upload', 'delete', 'metadata']
      .filter((kind) => kinds.has(/** @type {any} */ (kind)))
      .map((kind) => _(`asset_publish_confirm_${kind}`))
      .join(' '),
  };
};
