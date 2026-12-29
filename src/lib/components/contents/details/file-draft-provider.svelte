<!--
  @component
  Give the components below the draft of a companion file of the entry, in place of that of the
  main file.
-->
<script>
  import {
    EntryDraftState,
    setEntryDraftContext,
    setEntryDraftRoot,
  } from '$lib/services/contents/draft/state.svelte';

  /**
   * @import { Snippet } from 'svelte';
   * @import { EntryDraft } from '$lib/types/private';
   */

  /**
   * @typedef {object} Props
   * @property {EntryDraft} draft Draft of the file.
   * @property {Snippet} children Editor components.
   */

  /** @type {Props} */
  let { draft, children } = $props();

  const entryDraft = setEntryDraftContext(new EntryDraftState());

  // svelte-ignore state_referenced_locally
  entryDraft.current = draft;

  // The draft is replaced as a whole, e.g. once the entry is saved
  $effect.pre(() => {
    entryDraft.current = draft;
  });
</script>

<!-- The rich text editor components are mounted outside the component tree, and find the draft
  through the DOM -->
<div
  role="none"
  class="file-draft-root"
  {@attach (/** @type {HTMLElement} */ element) => setEntryDraftRoot(element, entryDraft)}
>
  {@render children()}
</div>

<style>
  .file-draft-root {
    display: contents;
  }
</style>
