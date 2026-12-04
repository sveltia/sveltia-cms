<!--
  @component
  The workflow page, which is kept in the `workflow` chunk and rendered once the chunk is loaded. If
  the chunk can’t be loaded, e.g. when the user is offline, the error is left to the page’s error
  boundary, whose button to try again renders this again. Unlike the rest of the directory, this
  stays in the main bundle, as the router imports it.
-->
<script>
  import { workflowServices } from '$lib/services/workflow/backend';

  /** @type {Error | undefined} */
  let loadError = $state();

  const WorkflowPage = $derived(
    workflowServices.loaded.current ? workflowServices.get().WorkflowPage : undefined,
  );

  workflowServices.load().catch((error) => {
    loadError = error;
  });

  $effect(() => {
    if (loadError) {
      throw loadError;
    }
  });
</script>

{#if WorkflowPage}
  <WorkflowPage />
{/if}
