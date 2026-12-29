<!--
  @component
  Where the user writes a message to the AI Assistant: the context sent along, the message box, the
  model picker and the Send button, which stops the request while it’s in flight.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Button, Icon, Spacer, TextArea } from '@sveltia/ui';

  import ChatAttachments from '$lib/components/contents/details/sidebar/assistant/chat-attachments.svelte';
  import ModelPreferenceSelector from '$lib/components/settings/controls/model-preference-selector.svelte';
  import {
    getPastedFiles,
    MAX_ATTACHMENTS,
  } from '$lib/services/contents/editor/assistant/attachments';
  import { assistantModelPreference } from '$lib/services/contents/editor/assistant/model';
  import { isWebSearchUnsupported } from '$lib/services/contents/editor/assistant/web-search';
  import { firecrawl } from '$lib/services/integrations/web-search/firecrawl';
  import { prefs } from '$lib/services/user/prefs.svelte';

  /**
   * @import { AssistantChat } from '$lib/services/contents/editor/assistant/session.svelte';
   */

  /**
   * @typedef {object} Props
   * @property {AssistantChat} chat Chat.
   * @property {string | undefined} localeLabel Name of the locale being edited, if the entry has
   * several locales.
   * @property {boolean} [canSearchWeb] Whether the user can have the model search the web.
   * @property {() => void} onAttach Function to open the file picker.
   * @property {() => void} onSend Function to send the message.
   */

  /** @type {Props} */
  let { chat, localeLabel, canSearchWeb = false, onAttach, onSend } = $props();

  const { attachmentError } = $derived(chat);
  const searchUnsupported = $derived(isWebSearchUnsupported({ canSearchWeb }));
  const canSend = $derived(chat.canSend && !searchUnsupported);

  /**
   * Leave text dragged over the message box to the browser, which inserts it, rather than to the
   * drop zone around the panel, which only takes files.
   * @param {DragEvent} event Event.
   */
  const leaveTextDrag = (event) => {
    if (!event.dataTransfer?.types.includes('Files')) {
      event.stopPropagation();
    }
  };

  const contextLabel = $derived(
    localeLabel
      ? _('entry_sidebar.assistant.entry_context_with_locale', { values: { locale: localeLabel } })
      : _('entry_sidebar.assistant.entry_context'),
  );
</script>

<div role="none" class="composer">
  <div role="none" class="context">
    <Button
      variant="tertiary"
      size="small"
      pressed={chat.includeEntry}
      class="context-chip"
      aria-label={_('entry_sidebar.assistant.include_entry')}
      tooltip={_('entry_sidebar.assistant.include_entry')}
      onclick={() => {
        chat.includeEntry = !chat.includeEntry;
      }}
    >
      <Icon name={chat.includeEntry ? 'article' : 'visibility_off'} />
      <span class={[{ excluded: !chat.includeEntry }]}>{contextLabel}</span>
    </Button>
    {#if canSearchWeb}
      <Button
        variant="tertiary"
        size="small"
        pressed={!!prefs.assistantWebSearch}
        class="context-chip"
        aria-label={_('entry_sidebar.assistant.web_search.toggle')}
        tooltip={_('entry_sidebar.assistant.web_search.toggle_description', {
          values: { service: firecrawl.serviceLabel },
        })}
        disabled={chat.pending}
        onclick={() => {
          prefs.assistantWebSearch = !prefs.assistantWebSearch;
        }}
      >
        <Icon name="travel_explore" />
        <span>{_('entry_sidebar.assistant.web_search.toggle')}</span>
      </Button>
    {/if}
  </div>
  {#if chat.attachments.length}
    <ChatAttachments
      attachments={chat.attachments}
      onRemove={(attachmentId) => chat.removeAttachment(attachmentId)}
    />
  {/if}
  {#if chat.reading}
    <div role="status" class="note">{_('entry_sidebar.assistant.attachments.reading')}</div>
  {/if}
  {#if attachmentError}
    <div role="alert" class="error">
      {_(`entry_sidebar.assistant.attachments.problems.${attachmentError.problem}`, {
        values: { name: attachmentError.name, count: MAX_ATTACHMENTS },
      })}
    </div>
  {/if}
  {#if chat.visionNeeded}
    <div role="alert" class="error">
      {_('entry_sidebar.assistant.attachments.vision_needed')}
    </div>
  {/if}
  {#if searchUnsupported}
    <div role="alert" class="error">
      {_('entry_sidebar.assistant.web_search.unsupported')}
    </div>
  {/if}
  <TextArea
    bind:value={chat.input}
    aria-label={_('entry_sidebar.assistant.message_label')}
    placeholder={_('entry_sidebar.assistant.placeholder')}
    flex
    autoResize
    onpaste={(/** @type {ClipboardEvent} */ event) => {
      const files = getPastedFiles(event.clipboardData);

      if (files.length) {
        event.preventDefault();
        chat.attachFiles(files);
      }
    }}
    ondragover={leaveTextDrag}
    ondrop={leaveTextDrag}
    onkeydown={(/** @type {KeyboardEvent} */ event) => {
      // Enter sends the message, Shift+Enter starts a new line. Enter that confirms an IME
      // conversion, e.g. while typing Japanese, doesn’t send it. Safari fires the event once the
      // composition is over, and only its `keyCode` tells that it belongs to the IME
      if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.keyCode !== 229) {
        event.preventDefault();

        if (canSend) {
          onSend();
        }
      }
    }}
  />
  <div role="none" class="footer">
    <Button
      variant="ghost"
      size="small"
      iconic
      aria-label={_('entry_sidebar.assistant.attachments.attach')}
      tooltip={_('entry_sidebar.assistant.attachments.attach')}
      onclick={onAttach}
    >
      <Icon name="attach_file" />
    </Button>
    <ModelPreferenceSelector
      ariaLabel={_('entry_sidebar.assistant.select_model')}
      preference={assistantModelPreference}
      variant="ghost"
      size="small"
      disabled={chat.pending}
    />
    <Spacer flex />
    {#if chat.pending}
      <Button
        variant="secondary"
        size="small"
        iconic
        aria-label={_('entry_sidebar.assistant.stop')}
        tooltip={_('entry_sidebar.assistant.stop')}
        onclick={() => chat.stop()}
      >
        <Icon name="stop" />
      </Button>
    {:else}
      <Button
        variant="primary"
        size="small"
        iconic
        aria-label={_('entry_sidebar.assistant.send')}
        tooltip={_('entry_sidebar.assistant.send')}
        disabled={!canSend}
        onclick={onSend}
      >
        <Icon name="arrow_upward" />
      </Button>
    {/if}
  </div>
</div>

<style>
  .composer {
    --sui-textbox-multiline-padding: 12px;

    flex: none;
    display: flex;
    flex-direction: column;
    gap: 4px;
    border-top: 1px solid var(--sui-color-border-secondary);
    padding: 8px;
  }

  .context,
  .footer {
    display: flex;
    align-items: center;
    gap: 4px;
    min-width: 0;
  }

  .context {
    flex-wrap: wrap;
  }

  /* A message is usually short, so the box starts small and grows with the text */
  .composer :global(textarea) {
    min-height: 64px;
  }

  .context :global(.context-chip) {
    gap: 4px;
    max-width: 100%;
  }

  .excluded {
    text-decoration: line-through;
  }

  .error {
    color: var(--sui-color-error-text);
    font-size: var(--sui-font-size-sm);
  }

  .note {
    color: var(--sui-color-text-tertiary);
    font-size: var(--sui-font-size-sm);
  }
</style>
