<!--
  @component
  A component kept in a chunk of the CMS bundle, which is rendered with the given props once the
  chunk is loaded. If the chunk can’t be loaded, e.g. when the user is offline, the error is left to
  the page’s error boundary, whose button to try again renders this again.
-->
<script>
  /**
   * @import { Component, Snippet } from 'svelte';
   * @import { LazyModule } from '$lib/services/api/lazy-module';
   */

  /**
   * @typedef {object} Props
   * @property {LazyModule<any>} chunk Loader of the chunk.
   * @property {string} exportName Name the chunk exports the component as.
   * @property {Snippet} [placeholder] Content to show until the chunk is loaded.
   */

  /** @type {Props & Record<string, any>} */
  let { chunk, exportName, placeholder = undefined, ...props } = $props();

  /** @type {Error | undefined} */
  let loadError = $state();

  const LoadedComponent = $derived(
    /** @type {Component<any> | undefined} */ (
      chunk.loaded.current ? chunk.get()[exportName] : undefined
    ),
  );

  $effect(() => {
    chunk.load().catch((error) => {
      loadError = error;
    });
  });

  $effect(() => {
    if (loadError) {
      throw loadError;
    }
  });
</script>

{#if LoadedComponent}
  <LoadedComponent {...props} />
{:else}
  {@render placeholder?.()}
{/if}
