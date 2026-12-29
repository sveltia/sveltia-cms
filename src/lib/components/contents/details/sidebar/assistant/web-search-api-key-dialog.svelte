<!--
  @component
  Dialog asking for the API key of the web search service before the AI Assistant searches the web.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { onDestroy } from 'svelte';

  import ApiKeyDialog from '$lib/components/settings/controls/api-key-dialog.svelte';
  import { webSearchKeyRequest } from '$lib/services/contents/editor/assistant/web-search';
  import { firecrawl } from '$lib/services/integrations/web-search/firecrawl';

  onDestroy(() => {
    // The panel can be closed with the dialog open, which would otherwise open again with it
    webSearchKeyRequest.current?.respond(undefined);
  });
</script>

<ApiKeyDialog
  open={!!webSearchKeyRequest.current}
  title={_('entry_sidebar.assistant.web_search.title')}
  service={firecrawl}
  strKeyPrefix="entry_sidebar.assistant.web_search"
  onSettle={(apiKey) => {
    webSearchKeyRequest.current?.respond(apiKey);
  }}
/>
