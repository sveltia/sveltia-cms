import { _ } from '@sveltia/i18n';

import { getRequestChanges } from '$lib/services/workflow/asset-branch';

/**
 * @import { AssetChangeKind } from '$lib/services/workflow/asset-branch';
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

/**
 * Get the label of a file changed by an asset pull request: the given text for an upload, or a note
 * saying the file is deleted or its metadata edited.
 * @param {AssetChangeKind} kind Kind of the change.
 * @param {string} path File name or path to show.
 * @returns {string} Label.
 */
export const getAssetChangeLabel = (kind, path) => {
  if (kind === 'upload') {
    return path;
  }

  return _(kind === 'delete' ? 'asset_request_file_deleted' : 'asset_request_file_metadata', {
    values: { path },
  });
};
