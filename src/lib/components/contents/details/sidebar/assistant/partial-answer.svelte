<!--
  @component
  An answer of the AI model that is still being received.
-->
<script>
  import { _ } from '@sveltia/i18n';

  import MessageBody from '$lib/components/contents/details/sidebar/assistant/message-body.svelte';
  import { parsePartialAnswer } from '$lib/services/contents/editor/assistant/answer';
  import { renderPartialMarkdown } from '$lib/services/utils/safe-markdown';

  /**
   * @typedef {object} Props
   * @property {string} answer Answer so far.
   */

  /** @type {Props} */
  let { answer } = $props();

  const { text, editing } = $derived(parsePartialAnswer(answer));
</script>

<div role="none" class="answer">
  {#if text}
    <MessageBody html={renderPartialMarkdown(text)} />
  {/if}
  {#if editing}
    <div role="status" class="note">{_('entry_sidebar.assistant.edits.preparing')}</div>
  {/if}
</div>

<style>
  .answer {
    padding: 8px 0;
    overflow-wrap: anywhere;
  }

  .note {
    color: var(--sui-color-text-secondary);
  }
</style>
