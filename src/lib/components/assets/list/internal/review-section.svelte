<!--
  @component
  Section of the asset details for a file whose upload, deletion or metadata edit from the Asset
  Library is waiting for review in a pull request: it says so, lists what the pull request changes,
  and lets the user publish or discard it.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Alert, Button, Toast } from '@sveltia/ui';

  import AssetRequestDialogs from '$lib/components/assets/shared/asset-request-dialogs.svelte';
  import StatusBadge from '$lib/components/workflow/status-badge.svelte';
  import { refreshFocusedAssets } from '$lib/services/assets/data';
  import {
    getAssetReview,
    getRequestChanges,
    getRequestMetadata,
  } from '$lib/services/workflow/asset-branch';
  import {
    canManageAssetRequest,
    canPublishAssetRequest,
    getNextAssetRequestStage,
  } from '$lib/services/workflow/asset-stages';
  import { WORKFLOW_STATUS_LABELS } from '$lib/services/workflow/constants';
  import { getWorkflowErrorMessage, PUBLISH_REFUSED } from '$lib/services/workflow/errors';
  import { discardAssetRequest, publishAssetRequest } from '$lib/services/workflow/operations';

  /**
   * @import { Asset } from '$lib/types/private';
   */

  /**
   * @typedef {object} Props
   * @property {Asset} asset Asset.
   */

  /** @type {Props} */
  let { asset } = $props();

  const review = $derived(getAssetReview(asset));
  const request = $derived(review?.request);
  const changes = $derived(request ? getRequestChanges(request) : []);
  const metadata = $derived(request ? getRequestMetadata(request) : []);
  const allowed = $derived(!!request && canManageAssetRequest(request));
  // An asset pull request moves through the stages on the Editorial Workflow page, and can only be
  // published from the last one
  const nextStage = $derived(request ? getNextAssetRequestStage(request) : undefined);
  const publishable = $derived(!!request && canPublishAssetRequest(request));
  let showDiscardDialog = $state(false);
  let showPublishDialog = $state(false);
  let busy = $state(false);
  let failure = $state('');
  let failed = $state(false);

  /**
   * Get the message to show when the action has failed. A refused publish says so in terms of
   * files, not entries.
   * @param {any} ex Error thrown by the action.
   * @param {string} fallbackKey I18n key of the message for any other failure.
   * @returns {string} Localized message.
   */
  const getFailureText = (ex, fallbackKey) => {
    if (ex?.message !== PUBLISH_REFUSED) {
      return getWorkflowErrorMessage(ex, fallbackKey);
    }

    return _(
      ex.cause?.reason === 'entry_changed'
        ? 'assets_publish_refused_changed'
        : 'assets_publish_refused_other',
    );
  };

  /**
   * Publish or discard the pull request, and report a failure.
   * @param {typeof publishAssetRequest} action Action.
   * @param {string} fallbackKey I18n key of the message for a failure that has no message of its
   * own.
   */
  const run = async (action, fallbackKey) => {
    busy = true;

    try {
      await action(/** @type {NonNullable<typeof request>} */ (request));
      // The asset is the published one now, or the one it replaced, or gone
      refreshFocusedAssets((a) => a.path);
    } catch (/** @type {any} */ ex) {
      // eslint-disable-next-line no-console
      console.error(ex);
      failure = getFailureText(ex, fallbackKey);
      failed = true;
    } finally {
      busy = false;
    }
  };
</script>

{#if request}
  <section class="review">
    <h4>{_('asset_awaiting_review')}</h4>
    <p><StatusBadge status={request.status} /></p>
    <p>
      {_(
        {
          upload: 'asset_awaiting_review_note',
          delete: 'asset_awaiting_review_delete_note',
          metadata: 'asset_awaiting_review_metadata_note',
        }[review?.kind ?? 'upload'],
      )}
    </p>
    <ul class="changes">
      {#each changes as { path, kind } (path)}
        <li>
          <bdi>
            {kind === 'upload'
              ? path
              : _(
                  kind === 'delete' ? 'asset_request_file_deleted' : 'asset_request_file_metadata',
                  {
                    values: { path },
                  },
                )}
          </bdi>
        </li>
      {/each}
    </ul>
    <!-- The metadata is shown on the site, so it’s read before it’s published -->
    {#each metadata as { path, text } (path)}
      <details class="metadata">
        <summary>
          <bdi>{_('asset_request_file_metadata', { values: { path } })}</bdi>
        </summary>
        <pre>{text ?? _('asset_request_metadata_unavailable')}</pre>
      </details>
    {/each}
    {#if allowed && !publishable && nextStage}
      <p>
        {_('asset_awaiting_stage_note', {
          values: { stage: _(WORKFLOW_STATUS_LABELS[nextStage]) },
        })}
      </p>
    {/if}
    {#if allowed}
      <div class="buttons">
        <Button
          variant="primary"
          label={_('publish')}
          disabled={busy || !publishable}
          onclick={() => {
            showPublishDialog = true;
          }}
        />
        <Button
          variant="secondary"
          label={_('discard')}
          disabled={busy}
          onclick={() => {
            showDiscardDialog = true;
          }}
        />
      </div>
    {/if}
  </section>
  <AssetRequestDialogs
    {request}
    bind:showPublish={showPublishDialog}
    bind:showDiscard={showDiscardDialog}
    onPublish={() => run(publishAssetRequest, 'assets_publish_failed')}
    onDiscard={() => run(discardAssetRequest, 'assets_discard_failed')}
  />
  <Toast bind:show={failed}>
    <Alert status="error">{failure}</Alert>
  </Toast>
{/if}

<style>
  .changes {
    margin: 0;
    padding-inline-start: 20px;
    overflow-wrap: anywhere;
  }

  .metadata pre {
    margin: 4px 0 0;
    overflow: auto;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    font-size: var(--sui-font-size-sm);
  }

  .buttons {
    display: flex;
    gap: 8px;
  }
</style>
