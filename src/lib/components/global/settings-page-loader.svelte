<!--
  @component
  The Settings page, which is kept in the `settings` chunk.
-->
<script>
  import ChunkComponent from '$lib/components/common/chunk-component.svelte';
  import { settingsChunk } from '$lib/services/app/settings-loader';
</script>

<ChunkComponent chunk={settingsChunk} exportName="SettingsPage" />
