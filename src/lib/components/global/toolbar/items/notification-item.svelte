<!--
  @component
  A notification in the menu of the toolbar button: what the user is asked for, and the title of
  what it’s about, which is opened when the item is selected.
-->
<script>
  import { _, locale as appLocale } from '@sveltia/i18n';
  import { Icon, MenuItem } from '@sveltia/ui';

  import { getUnpublishedEntryLabel } from '$lib/services/workflow/board';
  import { getChangeSetName } from '$lib/services/workflow/change-set-state';
  import { formatReviewerNames } from '$lib/services/workflow/reviews/badge';
  import { openReviewNotification } from '$lib/services/workflow/reviews/notifications';

  /**
   * @import { ReviewNotification } from '$lib/services/workflow/reviews/notifications';
   */

  /**
   * @typedef {object} Props
   * @property {ReviewNotification} notification Notification.
   */

  /** @type {Props} */
  let { notification } = $props();

  const { type, names, pullRequest, entry, changeSet } = $derived(notification);

  const title = $derived.by(() => {
    // The label of an entry can be localized
    void appLocale.current;

    if (entry) {
      return getUnpublishedEntryLabel(entry);
    }

    return changeSet
      ? getChangeSetName(pullRequest.branch)
      : _('change_set.files', { values: { count: pullRequest.files.length } });
  });
</script>

<div role="none" class="wrapper">
  <MenuItem
    onclick={() => {
      openReviewNotification(notification);
    }}
  >
    {#snippet startIcon()}
      <Icon name={type === 'changes_requested' ? 'feedback' : 'rate_review'} />
    {/snippet}
    <span role="none" class="message">
      {_(`workflow.review_notifications.${type}`, {
        values: { names: formatReviewerNames(names) },
      })}
    </span>
    <span role="none" class="title"><bdi>{title}</bdi></span>
  </MenuItem>
</div>

<style>
  .wrapper {
    display: contents;

    :global(.menuitem) {
      --sui-menu-item-height: auto;
      --sui-menu-item-padding: 8px 16px;
      --sui-menu-item-gap: 12px;
      max-width: 400px;
    }
  }

  span {
    display: block;
    text-align: start;
    white-space: normal;
    overflow-wrap: anywhere;
  }

  .message {
    color: var(--sui-color-text-secondary);
    font-size: var(--sui-font-size-sm);
  }
</style>
