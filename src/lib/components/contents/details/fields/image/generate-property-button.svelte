<!--
  @component
  Button that has an AI model generate a property of an image with the `use_ai` option, shown next
  to the label of the property.
-->
<script>
  import GenerateButton from '$lib/components/assets/shared/generate-button.svelte';
  import { getEntryDraftContext } from '$lib/services/contents/draft/state.svelte';
  import { getFieldEditorContext } from '$lib/services/contents/editor/field-context';
  import {
    applyGeneratedProperty,
    getImageBlob,
    getImageSource,
    getPropertyRequest,
    getPropertyValue,
  } from '$lib/services/contents/fields/image/generate';
  import { getImageSrcKeyPath } from '$lib/services/contents/fields/image/properties';
  import { analyzeImage } from '$lib/services/integrations/ai/image-analysis';

  /**
   * @import {
   * EntryDraft,
   * FieldEditorContext,
   * ImagePropertyField,
   * InternalLocaleCode,
   * TypedFieldKeyPath,
   * } from '$lib/types/private';
   * @import { FieldKeyPath } from '$lib/types/public';
   */

  /**
   * @typedef {object} Props
   * @property {ImagePropertyField} fieldConfig Configuration of the subfield holding the property.
   * @property {string} fieldLabel Label of the property.
   * @property {InternalLocaleCode} locale Locale being edited.
   * @property {FieldKeyPath} keyPath Key path of the property.
   * @property {TypedFieldKeyPath} typedKeyPath Typed key path of the property.
   */

  const entryDraft = getEntryDraftContext();
  // The button is always rendered by `<FieldEditor>`, which provides the context
  const { valueStoreKey, parentComponentNames } = /** @type {FieldEditorContext} */ (
    getFieldEditorContext()
  );

  /** @type {Props} */
  const { fieldConfig, fieldLabel, locale, keyPath, typedKeyPath } = $props();

  const srcKeyPath = $derived(getImageSrcKeyPath(fieldConfig, keyPath));
  const { src, locale: srcLocale } = $derived(
    getImageSource({ draft: entryDraft.current, valueStoreKey, locale, keyPath: srcKeyPath }),
  );

  /**
   * Get the image selected now.
   * @returns {Promise<Blob>} Image.
   */
  const getImage = () =>
    getImageBlob(
      {
        // The button is only rendered while the draft is there
        draft: /** @type {EntryDraft} */ (entryDraft.current),
        locale: srcLocale,
        valueStoreKey,
        keyPath: srcKeyPath,
        typedKeyPath: getImageSrcKeyPath(fieldConfig, typedKeyPath),
        componentName: parentComponentNames.at(-1),
      },
      src,
    );
</script>

{#if src && entryDraft.current}
  {const target = $derived({ draft: entryDraft.current, locale, valueStoreKey, keyPath })}
  <GenerateButton
    label={fieldLabel}
    generate={() => analyzeImage(getImage, getPropertyRequest(fieldConfig, locale))}
    context={[target.draft.id, locale, src, getPropertyValue(target)]}
    onGenerate={(result) => {
      applyGeneratedProperty(target, fieldConfig, result);
    }}
  />
{/if}
