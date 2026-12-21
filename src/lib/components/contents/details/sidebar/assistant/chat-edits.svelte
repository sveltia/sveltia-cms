<!--
  @component
  Changes to the entry proposed in an answer of the AI Assistant, to be reviewed one by one, or
  applied at once.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Button } from '@sveltia/ui';

  import ChatEdit from '$lib/components/contents/details/sidebar/assistant/chat-edit.svelte';
  import { getEditState } from '$lib/services/contents/editor/assistant/edits';

  /**
   * @import { AssistantEdit } from '$lib/services/contents/editor/assistant/edits';
   * @import { AssistantChat } from '$lib/services/contents/editor/assistant/session.svelte';
   * @import { EntryDraft } from '$lib/types/private';
   */

  /**
   * @typedef {object} Props
   * @property {AssistantEdit[]} edits Changes.
   * @property {AssistantChat} chat Chat they were proposed in.
   * @property {EntryDraft} draft Entry draft.
   */

  /** @type {Props} */
  let { edits, chat, draft } = $props();

  const id = $props.id();

  // A field the user has changed since is left for them to decide on its own
  const applicableEdits = $derived(
    edits.filter((edit) => {
      const { canApply, changed } = getEditState(draft, edit);

      return canApply && !changed;
    }),
  );
</script>

<section class="edits" aria-labelledby="{id}-title">
  <header>
    <h4 id="{id}-title">{_('entry_sidebar.assistant.edits.title')}</h4>
    {#if applicableEdits.length > 1}
      <Button
        variant="secondary"
        size="small"
        label={_('entry_sidebar.assistant.edits.apply_all')}
        onclick={() => chat.applyEdits(draft, applicableEdits)}
      />
    {/if}
  </header>
  {#each edits as edit (edit.id)}
    <ChatEdit {edit} {chat} {draft} />
  {/each}
</section>

<style>
  .edits {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  header {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  h4 {
    flex: auto;
    /* The panel gives the headings of its sections a padding */
    padding: 0 !important;
  }
</style>
