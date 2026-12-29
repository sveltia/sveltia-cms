<!--
  @component
  Implement the dialogs asking for confirmation before an asset pull request is published or
  discarded, worded for what the pull request changes. Used on the Editorial Workflow page and in
  the details of an asset.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { ConfirmationDialog } from '@sveltia/ui';

  import ActiveFilesWarning from '$lib/components/assets/shared/active-files-warning.svelte';
  import ReviewWarning from '$lib/components/workflow/review-warning.svelte';
  import { getAssetRequestDialogStrings } from '$lib/services/workflow/asset-dialogs';

  /**
   * @import { WorkflowPullRequest } from '$lib/types/private';
   */

  /**
   * @typedef {object} Props
   * @property {WorkflowPullRequest | undefined} request Pull request being confirmed.
   * @property {boolean} [showPublish] Whether the publish dialog is open.
   * @property {boolean} [showDiscard] Whether the discard dialog is open.
   * @property {() => unknown} onPublish Called when publishing is confirmed.
   * @property {() => unknown} onDiscard Called when discarding is confirmed.
   */

  /** @type {Props} */
  let {
    request,
    showPublish = $bindable(false),
    showDiscard = $bindable(false),
    onPublish,
    onDiscard,
  } = $props();

  const publishStrings = $derived(getAssetRequestDialogStrings(request, 'publish'));
  const discardStrings = $derived(getAssetRequestDialogStrings(request, 'discard'));
</script>

<ConfirmationDialog
  bind:open={showPublish}
  title={publishStrings.title}
  okLabel={_('publish')}
  onOk={onPublish}
>
  {publishStrings.message}
  <ReviewWarning pullRequest={request} />
  <ActiveFilesWarning files={request?.files} />
</ConfirmationDialog>

<ConfirmationDialog
  bind:open={showDiscard}
  title={discardStrings.title}
  okLabel={_('discard')}
  onOk={onDiscard}
>
  {discardStrings.message}
</ConfirmationDialog>
