<!--
  @component
  The dialog to review the files changed in the Asset Library: what’s changed, with a thumbnail and
  a comment button on each file, a summary with the buttons to comment, ask for changes or approve,
  who has been asked to review and the conversation.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Alert, Dialog, Icon, Toast } from '@sveltia/ui';

  import AssetPreview from '$lib/components/assets/shared/asset-preview.svelte';
  import RequestReview from '$lib/components/workflow/reviews/request-review.svelte';
  import ReviewCommentField from '$lib/components/workflow/reviews/review-comment-field.svelte';
  import { allAssets } from '$lib/services/assets/state';
  import { getBaseName } from '$lib/services/utils/file';
  import { getRequestChanges, getRequestMetadata } from '$lib/services/workflow/asset-branch';
  import { moveAssetRequest } from '$lib/services/workflow/asset-requests';

  /**
   * @import { WorkflowPullRequest } from '$lib/types/private';
   * @import { ReviewDraft } from '$lib/services/workflow/reviews/draft.svelte';
   * @import { FieldComment } from '$lib/services/workflow/reviews/records';
   */

  /**
   * @typedef {object} Props
   * @property {boolean} [open] Whether the dialog is open.
   * @property {WorkflowPullRequest} [request] Pull request with a number, while it’s open.
   */

  /** @type {Props} */
  let { open = $bindable(false), request = undefined } = $props();

  const KIND_LABELS = {
    upload: 'workflow.review.file_uploaded',
    delete: 'workflow.review.file_deleted',
    metadata: 'workflow.review.file_metadata',
  };

  let showSubmittedToast = $state(false);
  /** @type {HTMLElement | undefined} */
  let fileList = $state();

  // Only read while there’s a request
  const current = $derived(/** @type {WorkflowPullRequest} */ (request));
  const metadata = $derived(
    new Map(getRequestMetadata(current).map(({ path, text }) => [path, text])),
  );
  // What the branch holds, else the published file, e.g. for one that is deleted
  const files = $derived(
    getRequestChanges(current).map(({ path, kind }) => ({
      path,
      kind,
      name: getBaseName(path),
      asset:
        allAssets.current.find(
          (asset) => asset.path === path && asset.workflow?.branch === current.branch,
        ) ?? allAssets.current.find((asset) => asset.path === path),
    })),
  );

  /**
   * Get how to go to the file a comment is on.
   * @param {FieldComment} comment Comment.
   * @returns {(() => void) | undefined} Function, or `undefined` if the file is no longer changed.
   */
  const getFileHandler = ({ path }) => {
    if (!files.some((file) => file.path === path)) {
      return undefined;
    }

    return () => {
      const item = /** @type {HTMLElement} */ (
        fileList?.querySelector(`[data-path="${CSS.escape(path)}"]`)
      );

      item.scrollIntoView({ block: 'nearest' });
      item.focus();
    };
  };
</script>

<Dialog
  title={_('workflow.review.review')}
  size="large"
  bind:open
  showOk={false}
  showCancel={false}
  showClose
>
  {#if request}
    {#key request.branch}
      <RequestReview
        pullRequest={request}
        move={(status, options) => moveAssetRequest(request, status, options)}
        paths={files.map(({ path }) => path)}
        getFieldHandler={getFileHandler}
        onSubmitted={() => {
          showSubmittedToast = true;
          open = false;
        }}
      >
        {#snippet children(/** @type {ReviewDraft} */ draft)}
          <ul bind:this={fileList} aria-label={_('workflow.review.changes')}>
            {#each files as { path, kind, name, asset } (path)}
              {const label = $derived(
                _('workflow.review.comment_on_field', { values: { label: name } }),
              )}
              <li tabindex="-1" data-path={path}>
                <span role="none" class="thumbnail">
                  {#if asset}
                    <AssetPreview kind={asset.kind} {asset} variant="tile" checkerboard />
                  {:else}
                    <Icon name="draft" />
                  {/if}
                </span>
                <span role="none" class="details">
                  <span role="none" class="name" title={path}><bdi>{name}</bdi></span>
                  <span role="none" class="kind">{_(KIND_LABELS[kind])}</span>
                </span>
                <div role="none" class="comment">
                  <ReviewCommentField
                    {draft}
                    target={{ path, label: name }}
                    buttonLabel={_('workflow.review.comment')}
                    buttonName={label}
                    textLabel={label}
                  />
                </div>
                <!-- The metadata is shown on the site, so it’s read before it’s approved -->
                {#if metadata.has(path)}
                  <details class="metadata">
                    <summary>
                      <bdi>{_('asset_request_file_metadata', { values: { path: name } })}</bdi>
                    </summary>
                    <pre>{metadata.get(path) ?? _('asset_request_metadata_unavailable')}</pre>
                  </details>
                {/if}
              </li>
            {/each}
          </ul>
        {/snippet}
      </RequestReview>
    {/key}
  {/if}
</Dialog>

<Toast bind:show={showSubmittedToast}>
  <Alert status="success">{_('workflow.review.submitted')}</Alert>
</Toast>

<style>
  ul {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    column-gap: 12px;
    row-gap: 4px;
  }

  .thumbnail {
    display: flex;
    flex: none;
    justify-content: center;
    align-items: center;
    overflow: hidden;
    border-radius: var(--sui-control-md-border-radius);
    width: 48px;
    height: 48px;
    background-color: var(--sui-color-background-secondary);
  }

  .details {
    display: flex;
    flex: 1 1 0;
    flex-direction: column;
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .kind {
    color: var(--sui-color-text-secondary);
    font-size: var(--sui-font-size-sm);
  }

  .comment:has(:global(.pending-comment)),
  .metadata {
    flex-basis: 100%;
  }

  .metadata pre {
    margin: 4px 0 0;
    overflow: auto;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    font-size: var(--sui-font-size-sm);
  }
</style>
