<!--
  @component
  The fields of an Object field, List item or rich text editor component, in tabs if they’re in
  field groups. The selected group is kept in the entry draft, and the groups with an invalid field
  are marked.
-->
<script>
  import FieldGroupTabs from '$lib/components/contents/details/editor/field-group-tabs.svelte';
  import {
    getNestedInvalidGroupNames,
    getSelectedNestedGroup,
    selectNestedGroup,
  } from '$lib/services/contents/editor/nested-field-groups';
  import {
    getFieldsInGroup,
    getShownFieldGroups,
  } from '$lib/services/contents/fields/field-groups';

  /**
   * @import { Snippet } from 'svelte';
   * @import { EntryDraft, FieldGroupInfo, InternalLocaleCode } from '$lib/types/private';
   * @import { Field } from '$lib/types/public';
   */

  /**
   * @typedef {object} Props
   * @property {EntryDraft | null | undefined} draft Entry draft. Only needed with field groups.
   * @property {InternalLocaleCode} locale Current pane’s locale.
   * @property {Field[]} fields Fields of the object, item or component.
   * @property {FieldGroupInfo[]} [fieldGroups] Field groups holding the fields.
   * @property {string} groupsKey Key path of the object or item, or key path prefix of the
   * component, which the selected group is kept by.
   * @property {string} [type] Variable type name of the object or item, if it has one.
   * @property {boolean} [eager] Whether the fields of every group are rendered from the start.
   * @property {Snippet<[fields: Field[]]>} panel Content showing the given fields: those of a
   * group, or all of them if they’re not grouped, without those of the hidden groups.
   */

  /** @type {Props} */
  let {
    draft,
    locale,
    fields,
    fieldGroups = undefined,
    groupsKey,
    type = undefined,
    eager = false,
    panel: content,
  } = $props();

  const groups = $derived(getShownFieldGroups(fields, fieldGroups));
  const selectedName = $derived(getSelectedNestedGroup(draft, groupsKey, groups, type)?.name);
  const invalidNames = $derived(
    groups.length > 1 ? getNestedInvalidGroupNames(draft, { locale, key: groupsKey, fields }) : [],
  );
</script>

{#if groups.length}
  <FieldGroupTabs
    {groups}
    {selectedName}
    {invalidNames}
    {eager}
    onSelect={(name) => {
      selectNestedGroup(draft, groupsKey, name, type);
    }}
  >
    {#snippet panel(name)}
      {@render content(getFieldsInGroup(fields, name))}
    {/snippet}
  </FieldGroupTabs>
{:else}
  {@render content(getFieldsInGroup(fields))}
{/if}
