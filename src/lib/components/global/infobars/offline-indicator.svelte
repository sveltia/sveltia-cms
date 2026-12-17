<!--
  @component
  Notice shown while the browser is offline. The user can keep working on what’s loaded already, so
  this only tells them what to expect. It goes away by itself once the connection is restored. The
  browser can be wrong about being offline, so the notice can be dismissed, here and in the editor
  alike, until the connection is lost again.

  A session started offline shows content that may be out of date, and can’t save anything until
  it’s been resumed, so the notice stays until then, and offers to try again if that has failed.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Button, Infobar } from '@sveltia/ui';

  import { offlineNoticeDismissed } from '$lib/services/app/connectivity';
  import { getOfflineNotice } from '$lib/services/backends/offline-notice';
  import { resumeOfflineSession } from '$lib/services/backends/offline-session';

  const notice = $derived(getOfflineNotice());
</script>

{#if notice}
  <Infobar
    status={notice.status}
    dismissible={notice.dismissible}
    --sui-infobar-message-justify-content="center"
    onDismiss={() => {
      offlineNoticeDismissed.current = true;
    }}
  >
    {notice.message}
    {#if notice.canRetry}
      <Button
        variant="link"
        label={_('try_again')}
        onclick={() => {
          resumeOfflineSession();
        }}
      />
    {/if}
  </Infobar>
{/if}
