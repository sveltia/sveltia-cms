<!--
  @component
  Tells the user that the CMS uses the configuration they have saved with the configuration editor
  until it’s deployed, or only once it’s deployed, as it changes the backend, or that it’s no longer
  used because the file was changed some other way in the meantime, or because it has errors. See
  `getPendingConfig()`.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Infobar } from '@sveltia/ui';

  import { pendingConfigStatus } from '$lib/services/config/pending';

  // Spelled out, so a build keeps just these of the configuration editor strings in the main bundle
  const MESSAGE_KEYS = {
    pending: 'config_editor.pending',
    discarded: 'config_editor.discarded',
    failed: 'config_editor.failed',
    waiting: 'config_editor.waiting',
  };

  const status = $derived(pendingConfigStatus.current);
</script>

{#if status !== 'none'}
  <Infobar status={status === 'pending' || status === 'waiting' ? 'info' : 'warning'}>
    {_(MESSAGE_KEYS[status])}
  </Infobar>
{/if}
