<!--
  @component
  A toolbar button that opens the list of notifications: the changes the signed-in user is asked to
  review, and their own changes a reviewer has asked them to revise. The badge shows how many there
  are. It’s hidden if the workflow has no review.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Menu, MenuButton, MenuItem } from '@sveltia/ui';

  import BadgedIcon from '$lib/components/common/badged-icon.svelte';
  import NotificationItem from '$lib/components/global/toolbar/items/notification-item.svelte';
  import {
    loadNotificationAuthors,
    reviewNotifications,
    reviewNotificationsEnabled,
  } from '$lib/services/workflow/reviews/notifications';

  const notifications = $derived(reviewNotifications.current);
  const count = $derived(notifications.length);

  const label = $derived(
    count ? _('show_notifications_count', { values: { count } }) : _('show_notifications'),
  );

  $effect(() => {
    loadNotificationAuthors();
  });
</script>

{#if reviewNotificationsEnabled.current}
  <div role="none" class="wrapper">
    <MenuButton
      variant="ghost"
      iconic
      popupPosition="bottom-right"
      tooltip={label}
      aria-label={label}
    >
      {#snippet endIcon()}
        <BadgedIcon name="notifications" {count} />
      {/snippet}
      {#snippet popup()}
        <Menu ariaLabel={_('notifications')}>
          {#each notifications as notification (notification.id)}
            <NotificationItem {notification} />
          {:else}
            <MenuItem label={_('no_notifications')} disabled />
          {/each}
        </Menu>
      {/snippet}
    </MenuButton>
  </div>
{/if}

<style>
  .wrapper {
    display: contents;
  }
</style>
