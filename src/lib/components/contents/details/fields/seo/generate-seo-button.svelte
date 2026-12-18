<!--
  @component
  Button that has an AI model write the title or description of an SEO field with the `use_ai`
  option, shown next to the label of the property. It’s enabled once the title and the body of the
  entry, which the text is written from, are filled in.
-->
<script>
  import { _ } from '@sveltia/i18n';

  import GenerateButton from '$lib/components/assets/shared/generate-button.svelte';
  import { getEntryDraftContext } from '$lib/services/contents/draft/state.svelte';
  import { getFieldValueMapSnapshot } from '$lib/services/contents/draft/value-map.svelte';
  import {
    applyGeneratedSeoText,
    getSeoGenerationRequest,
    getSeoGenerationSource,
  } from '$lib/services/contents/fields/seo/generate';
  import { generateSeoText } from '$lib/services/integrations/ai/seo-generation';

  /**
   * @import { EntryDraft, InternalLocaleCode, SeoPropertyField } from '$lib/types/private';
   * @import { FieldKeyPath } from '$lib/types/public';
   */

  /**
   * @typedef {object} Props
   * @property {SeoPropertyField} fieldConfig Configuration of the subfield holding the property.
   * @property {string} fieldLabel Label of the property.
   * @property {InternalLocaleCode} locale Locale being edited.
   * @property {FieldKeyPath} keyPath Key path of the property.
   */

  const entryDraft = getEntryDraftContext();

  /** @type {Props} */
  const { fieldConfig, fieldLabel, locale, keyPath } = $props();

  const source = $derived(getSeoGenerationSource({ draft: entryDraft.current, locale }));
  const value = $derived(getFieldValueMapSnapshot(entryDraft.current, locale, keyPath)[keyPath]);

  /**
   * Get what the text is written from, which can only be sent once the title and body are filled
   * in.
   * @returns {Promise<string | undefined>} Text, or `undefined` if the user has cancelled.
   */
  const generate = async () =>
    generateSeoText(getSeoGenerationRequest(fieldConfig, locale, /** @type {any} */ (source)));

  /**
   * Write the generated text to the draft.
   * @param {string} text Text.
   */
  const apply = (text) => {
    applyGeneratedSeoText({
      draft: /** @type {EntryDraft} */ (entryDraft.current),
      locale,
      keyPath,
      fieldConfig,
      text,
    });
  };

  /* v8 ignore start -- the editor only renders the button while the draft is open */
  const context = $derived([entryDraft.current?.id, locale, source, value]);
  /* v8 ignore stop */
</script>

<GenerateButton
  label={fieldLabel}
  disabled={!source}
  failedMessage={_('seo_generation.failed')}
  {generate}
  {context}
  onGenerate={apply}
/>
