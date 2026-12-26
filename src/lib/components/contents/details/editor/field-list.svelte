<!--
  @component
  Editors of the fields of an entry, an Object field or a List field item, followed by the button
  to add the ones with the `on_demand` option that have no value.
-->
<script>
  import { VisibilityObserver } from '@sveltia/ui';

  import AddFieldButton from '$lib/components/contents/details/editor/add-field-button.svelte';
  import FieldEditor from '$lib/components/contents/details/editor/field-editor.svelte';
  import { getFieldEditorContext } from '$lib/services/contents/editor/field-context';
  import { isOnDemandField } from '$lib/services/contents/fields/on-demand';

  /**
   * @import { FieldContext, InternalLocaleCode, TypedFieldKeyPath } from '$lib/types/private';
   * @import { Field, FieldKeyPath } from '$lib/types/public';
   */

  /**
   * @typedef {object} FieldListItem
   * @property {Field} fieldConfig Field configuration.
   * @property {FieldKeyPath} keyPath Field key path.
   * @property {TypedFieldKeyPath} typedKeyPath Typed field key path.
   * @property {FieldContext} [context] Where the field is rendered.
   */

  /**
   * @typedef {object} Props
   * @property {InternalLocaleCode} locale Current pane’s locale.
   * @property {FieldListItem[]} fields Fields of the list.
   */

  const context = getFieldEditorContext();

  /** @type {Props} */
  let { locale, fields } = $props();
</script>

{#each fields as field (field.fieldConfig.name)}
  <!-- A field with the `on_demand` option is rendered right away, as it takes up no space while
    hidden, and is focused as soon as it’s added -->
  <VisibilityObserver eager={context.eagerFields || isOnDemandField(field.fieldConfig)}>
    <FieldEditor {...field} {locale} hasAddFieldMenu />
  </VisibilityObserver>
{/each}
<!-- Only a list with a field that can be hidden needs the button -->
{#if fields.some(({ fieldConfig }) => isOnDemandField(fieldConfig))}
  <AddFieldButton {locale} {fields} />
{/if}
