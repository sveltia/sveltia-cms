<!--
  @component
  Content of the AI Assistant panel: the chat about the entry with an AI model, kept for each entry
  in the browser. It’s kept in the `ai` chunk, which the panel loads.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Button, Icon } from '@sveltia/ui';

  import DropZone from '$lib/components/assets/shared/drop-zone.svelte';
  import ChatComposer from '$lib/components/contents/details/sidebar/assistant/chat-composer.svelte';
  import ChatMessage from '$lib/components/contents/details/sidebar/assistant/chat-message.svelte';
  import PartialAnswer from '$lib/components/contents/details/sidebar/assistant/partial-answer.svelte';
  import WebSearchApiKeyDialog from '$lib/components/contents/details/sidebar/assistant/web-search-api-key-dialog.svelte';
  import ModelApiKeyDialog from '$lib/components/settings/controls/model-api-key-dialog.svelte';
  import { getEntryDraftContext } from '$lib/services/contents/draft/state.svelte';
  import { editorFirstPane } from '$lib/services/contents/editor';
  import { ACCEPTED_FILE_TYPES } from '$lib/services/contents/editor/assistant/attachments';
  import { assistantModelPreference } from '$lib/services/contents/editor/assistant/model';
  import { getAssistantChat } from '$lib/services/contents/editor/assistant/session.svelte';
  import { getChatKey } from '$lib/services/contents/editor/assistant/storage';
  import { getLocaleName } from '$lib/services/contents/i18n';
  import { DEFAULT_LOCALE_KEY } from '$lib/services/contents/i18n/config/constants';

  /**
   * @import { EntryDraft } from '$lib/types/private';
   */

  /**
   * Keys of the suggested messages shown in an empty chat.
   */
  const SUGGESTIONS = ['summarize', 'proofread', 'title', 'description'];

  const entryDraft = getEntryDraftContext();

  // The panel is only rendered for an open draft
  const draft = $derived(/** @type {EntryDraft} */ (entryDraft.current));
  const chatKeyId = $derived(JSON.stringify(getChatKey(draft)));
  const chat = $derived(getAssistantChat(JSON.parse(chatKeyId)));
  // The locale of the first pane, which is the one being edited, or else the default one
  const locale = $derived(editorFirstPane.current?.locale ?? draft.defaultLocale);
  // An entry without i18n has no locale to name, and the chip then just says “This entry”
  const localeLabel = $derived(locale === DEFAULT_LOCALE_KEY ? undefined : getLocaleName(locale));
  const lastMessage = $derived(chat.messages.at(-1));

  /** @type {HTMLElement | undefined} */
  let log = $state();
  /** @type {DropZone | undefined} */
  let dropZone = $state();
  /**
   * Whether the end of the messages is in view. A plain variable, as it’s not to be depended on.
   */
  let atEnd = true;

  /**
   * Send the message the user has written.
   */
  const send = () => {
    chat.send({ draft, locale });
  };

  /**
   * Scroll to the end of the messages. Instantly, as a smooth scroll can be overtaken by the next
   * one.
   */
  const scrollToEnd = () => {
    log?.scrollTo({ top: log.scrollHeight, behavior: 'instant' });
    // The `scroll` event comes later, if at all
    atEnd = true;
  };

  $effect(() => {
    // Show the latest message whenever one is added, once it’s rendered, unless it’s an answer and
    // the user has scrolled up to read something
    const fromUser = chat.messages.at(-1)?.role === 'user';

    void chat.messages.length;
    void chat.pending;

    if (fromUser || atEnd) {
      scrollToEnd();
    }
  });

  $effect(() => {
    // Follow the answer being received, and what is searched for, in the same way
    if ((chat.partialAnswer || chat.searchQuery) && atEnd) {
      scrollToEnd();
    }
  });
</script>

<!-- A dropped file is checked by its content, as the type of a text file is often missing -->
<DropZone
  bind:this={dropZone}
  accept={ACCEPTED_FILE_TYPES}
  multiple
  filterDroppedFiles={false}
  onDrop={({ files }) => {
    chat.attachFiles(files);
  }}
>
  <div role="none" class="wrapper">
    <div
      role="log"
      class="messages"
      aria-label={_('entry_sidebar.assistant.messages')}
      aria-busy={chat.pending}
      bind:this={log}
      onscroll={() => {
        const { scrollTop, scrollHeight, clientHeight } = /** @type {HTMLElement} */ (log);

        atEnd = scrollHeight - scrollTop - clientHeight < 40;
      }}
    >
      {#if !chat.loaded}
        <div role="none" class="note">{_('loading')}</div>
      {:else if !chat.messages.length && !chat.pending}
        <div role="none" class="empty">
          <Icon name="auto_awesome" />
          <p>{_('entry_sidebar.assistant.empty')}</p>
          <!-- A suggestion is sent from the message box, so it would replace the text there -->
          <div role="none" class="suggestions">
            {#each SUGGESTIONS as key (key)}
              {const text = $derived(_(`entry_sidebar.assistant.suggestions.${key}`))}
              <Button
                variant="secondary"
                size="small"
                label={text}
                lines={3}
                disabled={!!chat.input.trim()}
                onclick={() => {
                  chat.input = text;
                  send();
                }}
              />
            {/each}
          </div>
        </div>
      {/if}
      {#each chat.messages as message (message.id)}
        <ChatMessage
          {message}
          {chat}
          {draft}
          onRetry={message === lastMessage && message.role === 'error' && !chat.pending
            ? () => chat.retry({ draft, locale })
            : undefined}
        />
      {/each}
      {#if chat.partialAnswer}
        <PartialAnswer answer={chat.partialAnswer} />
      {/if}
      {#if chat.searchQuery}
        <div role="status" class="note">
          {_('entry_sidebar.assistant.web_search.searching', {
            values: { query: chat.searchQuery },
          })}
        </div>
      {:else if chat.pending && !chat.partialAnswer}
        <div role="status" class="note">{_('entry_sidebar.assistant.thinking')}</div>
      {/if}
    </div>
    <ChatComposer
      {chat}
      {localeLabel}
      canSearchWeb={draft.canSearchWeb}
      onAttach={() => {
        dropZone?.openFilePicker();
      }}
      onSend={send}
    />
  </div>
</DropZone>

<ModelApiKeyDialog
  preference={assistantModelPreference}
  strKeyPrefix="entry_sidebar.assistant"
  title={_('entry_sidebar.assistant.title')}
/>

<WebSearchApiKeyDialog />

<style>
  .wrapper {
    display: flex;
    flex-direction: column;
    height: 100%;
  }

  .messages {
    flex: auto;
    overflow: auto;
    padding: 8px 16px;
  }

  .note {
    padding: 8px 0;
    color: var(--sui-color-text-secondary);
  }

  .empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
    padding: 24px 0;
    color: var(--sui-color-text-secondary);
    text-align: center;

    :global(.icon) {
      font-size: 32px;
    }
  }

  .suggestions {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 8px;
    width: 100%;

    :global(.button) {
      justify-content: flex-start;
      height: auto;
      padding-block: 6px;
      text-align: start;
      white-space: normal;
    }
  }
</style>
