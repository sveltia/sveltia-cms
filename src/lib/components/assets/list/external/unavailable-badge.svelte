<!--
  @component
  Pill marking a linked file that couldn’t be loaded, e.g. because it has been deleted, so that it
  stands out in the asset list.
-->
<script>
  import { _ } from '@sveltia/i18n';

  import StatusPill from '$lib/components/common/status-pill.svelte';
</script>

<StatusPill tone="error" label={_('file_unavailable')} />
