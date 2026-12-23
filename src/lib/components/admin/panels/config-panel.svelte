<!--
  @component
  The CMS configuration, which developers can edit. The editor is kept in the `config-editor` chunk.
-->
<script>
  import MainArea from '$lib/components/admin/main-area.svelte';
  import ChunkComponent from '$lib/components/common/chunk-component.svelte';
  import { configEditorChunk } from '$lib/services/config/editor-loader';

  /**
   * @typedef {object} Props
   * @property {string} title Title of the section.
   */

  /** @type {Props} */
  let { title } = $props();
</script>

<ChunkComponent chunk={configEditorChunk} exportName="ConfigEditor" {title}>
  {#snippet placeholder()}
    <MainArea {title}>
      <div role="none"></div>
    </MainArea>
  {/snippet}
</ChunkComponent>
