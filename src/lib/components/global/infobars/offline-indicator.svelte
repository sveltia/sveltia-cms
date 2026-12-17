<!--
  @component
  Notice shown while the browser is offline. The user can keep working on what’s loaded already, so
  this only tells them what to expect. It goes away by itself once the connection is restored. The
  browser can be wrong about being offline, so the notice can be dismissed, here and in the editor
  alike, until the connection is lost again.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Infobar } from '@sveltia/ui';

  import { offline, offlineNoticeDismissed } from '$lib/services/app/connectivity';
  import { backend } from '$lib/services/backends';
</script>

{#if offline.current && !offlineNoticeDismissed.current}
  <Infobar
    status="warning"
    --sui-infobar-message-justify-content="center"
    onDismiss={() => {
      offlineNoticeDismissed.current = true;
    }}
  >
    <!-- The local and test backends save the changes to the device -->
    {_(backend.current?.isGit ? 'offline_notice.remote' : 'offline_notice.local')}
  </Infobar>
{/if}
