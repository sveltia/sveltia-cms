<!--
  @component
  Render a card for a change set on the Editorial Workflow page, with a button to open it.
-->
<script>
  import { _, locale as appLocale } from '@sveltia/i18n';
  import { Button } from '@sveltia/ui';

  import ReviewBadge from '$lib/components/workflow/review-badge.svelte';
  import { switchChangeSet } from '$lib/services/backends/branch-selection';
  import { formatMonthDay } from '$lib/services/utils/date';
  import { getChangeSetId } from '$lib/services/workflow/branch';
  import { getChangeSetStage } from '$lib/services/workflow/change-set-stages';
  import { getChangeSetName } from '$lib/services/workflow/change-set-state';
  import { WORKFLOW_STATUS_LABELS } from '$lib/services/workflow/constants';

  /**
   * @import { WorkflowPullRequest } from '$lib/types/private';
   */

  /**
   * @typedef {object} Props
   * @property {WorkflowPullRequest} request Pull request of the change set.
   */

  /** @type {Props} */
  let { request } = $props();

  const name = $derived(getChangeSetName(request.branch));
</script>

<div role="listitem" data-change-set class="card">
  <span role="none" class="title"><bdi>{name}</bdi></span>
  <div role="none" class="meta">
    <span role="none">{_(WORKFLOW_STATUS_LABELS[getChangeSetStage(request)])}</span>
    <span role="none">
      {_('change_set.files', { values: { count: request.files.length } })}
    </span>
    {#if request.author?.name}
      <span role="none"><bdi>{request.author.name}</bdi></span>
    {/if}
    <span role="none">{formatMonthDay(request.updatedDate, appLocale.current)}</span>
  </div>
  <ReviewBadge pullRequest={request} />
  <Button
    variant="secondary"
    size="small"
    label={_('change_set.open')}
    aria-label={_('change_set.open_named', { values: { name } })}
    onclick={() => {
      switchChangeSet(/** @type {string} */ (getChangeSetId(request.branch)));
    }}
  />
</div>

<style>
  .card {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px 16px;
    padding: 12px 16px;
    border: 1px solid var(--sui-color-border-secondary);
    border-radius: var(--sui-control-md-border-radius);
    background-color: var(--sui-color-background);
  }

  .title {
    font-weight: var(--sui-font-weight-bold);
  }

  .meta {
    display: flex;
    flex: auto;
    gap: 12px;
    color: var(--sui-color-text-secondary);
    font-size: var(--sui-font-size-sm);
  }
</style>
