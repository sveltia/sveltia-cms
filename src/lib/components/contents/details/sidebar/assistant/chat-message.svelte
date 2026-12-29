<!--
  @component
  A message of an AI Assistant chat: the user’s, the model’s, rendered from Markdown, or an error.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Button, Icon } from '@sveltia/ui';

  import ChatAttachments from '$lib/components/contents/details/sidebar/assistant/chat-attachments.svelte';
  import ChatEdits from '$lib/components/contents/details/sidebar/assistant/chat-edits.svelte';
  import ChatSources from '$lib/components/contents/details/sidebar/assistant/chat-sources.svelte';
  import MessageBody from '$lib/components/contents/details/sidebar/assistant/message-body.svelte';
  import { parseAnswer } from '$lib/services/contents/editor/assistant/answer';
  import { renderSafeMarkdown } from '$lib/services/utils/safe-markdown';

  /**
   * @import { AssistantChat } from '$lib/services/contents/editor/assistant/session.svelte';
   * @import { AssistantMessage } from '$lib/services/contents/editor/assistant/storage';
   * @import { EntryDraft } from '$lib/types/private';
   */

  /**
   * @typedef {object} Props
   * @property {AssistantMessage} message Message.
   * @property {AssistantChat} chat Chat the message belongs to.
   * @property {EntryDraft} draft Entry draft the chat is about.
   * @property {() => void} [onRetry] Function to ask again, given for the error that ends the chat.
   */

  /** @type {Props} */
  let { message, chat, draft, onRetry = undefined } = $props();

  const { role, modelName, edits, attachments, sources } = $derived(message);
  // The changes proposed in an answer are shown on their own
  const { text, unreadable } = $derived(
    role === 'assistant' ? parseAnswer(message.text) : { text: message.text, unreadable: false },
  );
</script>

<div role="none" class="message {role}">
  {#if role === 'user'}
    {#if attachments}
      <ChatAttachments {attachments} />
    {/if}
    <div role="none" class="bubble selectable-text">{text}</div>
  {:else if role === 'assistant'}
    {#if text}
      <MessageBody html={renderSafeMarkdown(text)} />
    {/if}
    {#if edits}
      <ChatEdits {edits} {chat} {draft} />
    {/if}
    {#if unreadable}
      <div role="none" class="details">{_('entry_sidebar.assistant.edits.unreadable')}</div>
    {/if}
    {#if Array.isArray(sources)}
      <ChatSources {sources} />
    {/if}
    <div role="none" class="footer">
      <span class="model">{modelName}</span>
      <Button
        variant="ghost"
        size="small"
        iconic
        aria-label={_('copy')}
        tooltip={_('copy')}
        onclick={() => {
          // The browser can refuse, e.g. when the page isn’t focused, which leaves nothing to do
          navigator.clipboard.writeText(text).catch(() => {});
        }}
      >
        <Icon name="content_copy" />
      </Button>
    </div>
  {:else}
    <div role="alert" class="error">
      <div role="none">{_('entry_sidebar.assistant.error')}</div>
      <div role="none" class="details selectable-text">{text}</div>
      {#if onRetry}
        <Button variant="secondary" size="small" label={_('try_again')} onclick={onRetry} />
      {/if}
    </div>
  {/if}
</div>

<style>
  .message {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 8px 0;
    overflow-wrap: anywhere;
  }

  .user {
    align-items: flex-end;
  }

  .bubble {
    border-radius: var(--sui-control-md-border-radius);
    padding: 8px 12px;
    max-width: 85%;
    background-color: var(--sui-color-background-secondary);
    white-space: pre-wrap;
  }

  .footer {
    display: flex;
    align-items: center;
    gap: 4px;
  }

  .model {
    flex: auto;
    color: var(--sui-color-text-tertiary);
    font-size: var(--sui-font-size-sm);
  }

  .error {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 4px;
    color: var(--sui-color-error-text);
  }

  .details {
    font-size: var(--sui-font-size-sm);
  }
</style>
