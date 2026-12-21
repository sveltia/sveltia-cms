<!--
  @component
  The AI Assistant panel, where the user chats with an AI model about the entry. The chat is kept in
  the `ai` chunk and rendered once the chunk is loaded.
-->
<script>
  import { _ } from '@sveltia/i18n';

  import PanelContainer from '$lib/components/contents/details/sidebar/panels/panel-container.svelte';
  import { aiServices } from '$lib/services/integrations/ai/chunk';

  /** @type {string | undefined} */
  let loadError = $state();

  const AssistantChat = $derived(
    aiServices.loaded.current ? aiServices.get().AssistantChat : undefined,
  );

  aiServices.load().catch((/** @type {Error} */ error) => {
    loadError = error.message;
  });
</script>

<PanelContainer title={_('entry_sidebar.assistant.title')}>
  {#if AssistantChat}
    <AssistantChat />
  {:else if loadError}
    <div role="alert" class="empty">{loadError}</div>
  {:else}
    <div role="none" class="empty">{_('loading')}</div>
  {/if}
</PanelContainer>
