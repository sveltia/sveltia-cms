<!--
  @component
  The CMS configuration, which developers can edit. The editor is kept in the `config-editor` chunk
  and rendered once the chunk is loaded. If the chunk can’t be loaded, e.g. when the user is
  offline, the error is left to the page’s error boundary, whose button to try again renders this
  again.
-->
<script>
  import MainArea from '$lib/components/admin/main-area.svelte';
  import { configEditorChunk } from '$lib/services/config/editor-loader';

  /**
   * @typedef {object} Props
   * @property {string} title Title of the section.
   */

  /** @type {Props} */
  let { title } = $props();

  /** @type {Error | undefined} */
  let loadError = $state();

  const ConfigEditor = $derived(
    configEditorChunk.loaded.current ? configEditorChunk.get().ConfigEditor : undefined,
  );

  configEditorChunk.load().catch((error) => {
    loadError = error;
  });

  $effect(() => {
    if (loadError) {
      throw loadError;
    }
  });
</script>

{#if ConfigEditor}
  <ConfigEditor {title} />
{:else}
  <MainArea {title}>
    <div role="none"></div>
  </MainArea>
{/if}
