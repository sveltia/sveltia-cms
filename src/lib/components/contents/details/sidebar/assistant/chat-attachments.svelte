<!--
  @component
  Files attached to a message for the AI Assistant.
-->
<script>
  import { _ } from '@sveltia/i18n';

  import ChatAttachment from '$lib/components/contents/details/sidebar/assistant/chat-attachment.svelte';

  /**
   * @import { Attachment } from '$lib/services/contents/editor/assistant/attachments';
   */

  /**
   * @typedef {object} Props
   * @property {Attachment[]} attachments Attachments.
   * @property {(id: string) => void} [onRemove] Function to take a file away, if the message
   * hasn’t been sent yet.
   */

  /** @type {Props} */
  let { attachments, onRemove = undefined } = $props();
</script>

<ul aria-label={_('entry_sidebar.assistant.attachments.title')}>
  {#each attachments as attachment (attachment.id)}
    <ChatAttachment {attachment} onRemove={onRemove ? () => onRemove(attachment.id) : undefined} />
  {/each}
</ul>

<style>
  ul {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    margin: 0;
    padding: 0;
    max-width: 100%;
    list-style: none;
  }
</style>
