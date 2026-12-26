<!--
  @component
  Warn whoever is about to publish a pull request of the files in it that aren’t ordinary media or
  documents, which may run a script on the site, or be read by its build. Renders nothing without
  such a file.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Alert } from '@sveltia/ui';

  import { getActiveFilePaths } from '$lib/services/workflow/verify';

  /**
   * @import { WorkflowFile } from '$lib/types/private';
   */

  /**
   * @typedef {object} Props
   * @property {WorkflowFile[]} [files] Files of the pull request.
   */

  /** @type {Props} */
  let { files = [] } = $props();

  const paths = $derived(getActiveFilePaths(files));
</script>

{#if paths.length}
  <Alert status="warning">
    {_('publish_active_files')}
    <ul>
      {#each paths as path (path)}
        <li><bdi>{path}</bdi></li>
      {/each}
    </ul>
  </Alert>
{/if}

<style>
  ul {
    margin-block: 4px 0;
    padding-inline-start: 20px;
    max-height: 120px;
    overflow-y: auto;
    word-break: break-all;
  }
</style>
