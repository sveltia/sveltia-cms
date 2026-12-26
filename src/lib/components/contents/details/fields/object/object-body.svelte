<!--
  @component
  Body of an Object field value or a complex List field item: the editors of its subfields when
  expanded, a summary when collapsed, or a warning when its type isn’t defined.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Alert } from '@sveltia/ui';

  import FieldList from '$lib/components/contents/details/editor/field-list.svelte';
  import NestedFieldGroupTabs from '$lib/components/contents/details/editor/nested-field-group-tabs.svelte';
  import ObjectSummary from '$lib/components/contents/details/fields/object/object-summary.svelte';
  import { getEntryDraftContext } from '$lib/services/contents/draft/state.svelte';
  import { getFieldEditorContext } from '$lib/services/contents/editor/field-context';
  import { getLocalizedOption } from '$lib/services/contents/i18n/options';
  import { sanitizeHelpText } from '$lib/services/utils/string';

  /**
   * @import { Snippet } from 'svelte';
   * @import {
   * FieldContext,
   * FieldGroupInfo,
   * InternalLocaleCode,
   * MediaFieldSource,
   * TypedFieldKeyPath,
   * } from '$lib/types/private';
   * @import { Field, FieldKeyPath, VariableFieldType } from '$lib/types/public';
   */

  /**
   * @typedef {object} SubFieldProps
   * @property {FieldKeyPath} keyPath Key path of the subfield.
   * @property {TypedFieldKeyPath} typedKeyPath Typed key path of the subfield.
   * @property {FieldContext} [context] Where the subfield is rendered.
   */

  /**
   * @typedef {object} Props
   * @property {InternalLocaleCode} locale Current pane’s locale.
   * @property {Field[]} subFields Subfields of the value.
   * @property {(subField: Field) => SubFieldProps} getSubFieldProps Function returning the key
   * paths and context of a subfield.
   * @property {boolean} expanded Whether the subfields are shown.
   * @property {boolean} unknownType Whether the value has a type the field doesn’t define, in which
   * case nothing can be edited.
   * @property {() => string} getSummary Function returning the summary shown while collapsed.
   * @property {() => MediaFieldSource | undefined} getThumbnail Function returning the thumbnail
   * shown along with the summary.
   * @property {Snippet} [summaryContent] Content drawn in place of the summary text while
   * collapsed, e.g. by a custom field type’s summary component.
   * @property {string} [summaryId] `id` of the summary, so the value can be labelled by it.
   * @property {VariableFieldType} [typeConfig] Configuration of the value’s variable type, whose
   * help message is shown above the subfields unless the field is read-only.
   * @property {boolean} [readonly] Whether the field is read-only.
   * @property {FieldGroupInfo[]} [fieldGroups] Field groups of the value, or of its variable type,
   * shown as tabs.
   * @property {FieldKeyPath} [groupsKey] Key path of the object or list item, which the selected
   * group is kept by. Required with `fieldGroups`.
   * @property {string} [groupsType] Variable type name of the value, if it has one.
   */

  /** @type {Props} */
  let {
    locale,
    subFields,
    getSubFieldProps,
    expanded,
    unknownType,
    getSummary,
    getThumbnail,
    summaryContent = undefined,
    summaryId = undefined,
    typeConfig = undefined,
    readonly = false,
    fieldGroups = undefined,
    groupsKey = '',
    groupsType = undefined,
  } = $props();

  // Only needed with field groups, without which the body can be shown with no draft
  const entryDraft = getEntryDraftContext();
  const editorContext = getFieldEditorContext();

  const hint = $derived(
    readonly || !typeConfig
      ? undefined
      : getLocalizedOption({ config: typeConfig, option: 'hint', locale }),
  );
</script>

{#if unknownType}
  <Alert status="warning">{_('unknown_variable_type')}</Alert>
{:else if expanded}
  {#if hint}
    <p class="type-hint">{@html sanitizeHelpText(hint)}</p>
  {/if}
  <NestedFieldGroupTabs
    draft={entryDraft?.current}
    {locale}
    fields={subFields}
    {fieldGroups}
    {groupsKey}
    type={groupsType}
    eager={editorContext.eagerFields}
  >
    {#snippet panel(fields)}
      <FieldList
        {locale}
        fields={fields.map((subField) => ({
          ...getSubFieldProps(subField),
          fieldConfig: subField,
        }))}
      />
    {/snippet}
  </NestedFieldGroupTabs>
{:else}
  <!-- The summary is only worked out while it’s shown, and only if it’s not drawn otherwise -->
  {const summary = $derived(summaryContent ? '' : getSummary())}
  {const thumbnail = $derived(getThumbnail())}
  {#if summaryContent || summary || thumbnail}
    <ObjectSummary {summary} {thumbnail} {summaryContent} id={summaryId} />
  {/if}
{/if}

<style>
  /* The warning fills the Object field value or the List field item, which clips its corners */
  :global(.object-unknown-type) {
    overflow: hidden;

    :global(.sui.alert) {
      border-width: 0;
      border-radius: 0;
    }
  }

  .type-hint {
    margin: 0 !important;
    padding: 12px var(--field-editor-padding) 0;
    font-size: var(--sui-font-size-sm);
    line-height: var(--sui-line-height-normal);
    color: var(--sui-color-text-tertiary);
  }
</style>
