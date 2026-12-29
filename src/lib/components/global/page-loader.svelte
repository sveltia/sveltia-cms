<!--
  @component
  A page kept in a chunk of the CMS bundle: the Asset Library, the settings or the workflow.
-->
<script>
  import ChunkComponent from '$lib/components/common/chunk-component.svelte';
  import { settingsChunk } from '$lib/services/app/settings-loader';
  import { assetsChunk } from '$lib/services/assets/assets-loader';
  import { workflowServices } from '$lib/services/workflow/backend';

  /**
   * @typedef {object} Props
   * @property {'assets' | 'settings' | 'workflow'} name Page name.
   */

  const PAGES = {
    assets: { chunk: assetsChunk, exportName: 'AssetsPage' },
    settings: { chunk: settingsChunk, exportName: 'SettingsPage' },
    workflow: { chunk: workflowServices, exportName: 'WorkflowPage' },
  };

  /** @type {Props} */
  let { name } = $props();
</script>

<!-- Start over with each page, so a failure to load one isn’t carried over to the next -->
{#key name}
  <ChunkComponent {...PAGES[name]} />
{/key}
