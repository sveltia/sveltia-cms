<!--
  @component
  Button that has an AI model generate a field, shown next to its label: a property of an image or
  of an SEO field with the `use_ai` option. Nothing is shown for any other field.
-->
<script>
  import GeneratePropertyButton from '$lib/components/contents/details/fields/image/generate-property-button.svelte';
  import GenerateSeoButton from '$lib/components/contents/details/fields/seo/generate-seo-button.svelte';
  import { isGeneratedImageProperty } from '$lib/services/contents/fields/image/properties';
  import { isGeneratedSeoProperty } from '$lib/services/contents/fields/seo/properties';

  /**
   * @import { InternalLocaleCode, TypedFieldKeyPath } from '$lib/types/private';
   * @import { Field, FieldKeyPath } from '$lib/types/public';
   */

  /**
   * @typedef {object} Props
   * @property {Field} fieldConfig Field configuration.
   * @property {string} fieldLabel Field label.
   * @property {InternalLocaleCode} locale Locale being edited.
   * @property {FieldKeyPath} keyPath Field key path.
   * @property {TypedFieldKeyPath} typedKeyPath Typed field key path.
   * @property {boolean} readonly Whether the field can’t be edited.
   * @property {boolean} inEditorComponent Whether the field is a subfield of a rich text editor
   * component, which doesn’t describe the page.
   */

  /** @type {Props} */
  const { fieldConfig, fieldLabel, locale, keyPath, typedKeyPath, readonly, inEditorComponent } =
    $props();
</script>

{#if !readonly}
  {#if isGeneratedImageProperty(fieldConfig)}
    <GeneratePropertyButton {fieldConfig} {fieldLabel} {locale} {keyPath} {typedKeyPath} />
  {:else if !inEditorComponent && isGeneratedSeoProperty(fieldConfig)}
    <GenerateSeoButton {fieldConfig} {fieldLabel} {locale} {keyPath} />
  {/if}
{/if}
