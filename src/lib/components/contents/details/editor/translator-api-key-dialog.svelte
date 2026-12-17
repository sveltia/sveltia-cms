<script>
  import { _ } from '@sveltia/i18n';

  import ApiKeyDialog from '$lib/components/settings/controls/api-key-dialog.svelte';
  import TranslatorSelector from '$lib/components/settings/controls/translator-selector.svelte';
  import { showContentOverlay, translatorApiKeyDialogState } from '$lib/services/contents/editor';
  import { translator } from '$lib/services/integrations/translators';

  /**
   * Settle the promise the translation is waiting for, once. The dialog closes in any case: with a
   * key saved, or cancelled or dismissed, which leaves the translation undone.
   * @param {string} [apiKey] Saved API key.
   */
  const settle = (apiKey) => {
    const { resolve } = translatorApiKeyDialogState.current;

    translatorApiKeyDialogState.current.show = false;
    translatorApiKeyDialogState.current.resolve = undefined;
    resolve?.(apiKey);
  };

  $effect(() => {
    if (!showContentOverlay.current && translatorApiKeyDialogState.current.show) {
      // Close the dialog when the Content Editor is closed
      settle();
    }
  });
</script>

<ApiKeyDialog
  bind:open={translatorApiKeyDialogState.current.show}
  title={_('translate_fields', {
    values: { count: translatorApiKeyDialogState.current.multiple ? 2 : 1 },
  })}
  service={translator.current}
  strKeyPrefix="prefs.i18n.translators"
  onSettle={settle}
>
  <TranslatorSelector />
</ApiKeyDialog>
