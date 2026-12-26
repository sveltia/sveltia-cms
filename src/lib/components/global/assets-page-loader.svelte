<!--
  @component
  The Asset Library page, which is kept in the `assets` chunk.
-->
<script>
  import ChunkComponent from '$lib/components/common/chunk-component.svelte';
  import { assetsChunk } from '$lib/services/assets/assets-loader';
</script>

<ChunkComponent chunk={assetsChunk} exportName="AssetsPage" />
