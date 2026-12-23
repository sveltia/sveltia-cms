<!--
  @component
  The workflow page, which is kept in the `workflow` chunk. Unlike the rest of the directory, this
  stays in the main bundle, as the router imports it.
-->
<script>
  import ChunkComponent from '$lib/components/common/chunk-component.svelte';
  import { workflowServices } from '$lib/services/workflow/backend';
</script>

<ChunkComponent chunk={workflowServices} exportName="WorkflowPage" />
