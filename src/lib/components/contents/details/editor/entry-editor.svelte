<script>
  import { VisibilityObserver } from '@sveltia/ui';

  import FieldGroupTabs from '$lib/components/contents/details/editor/field-group-tabs.svelte';
  import FieldList from '$lib/components/contents/details/editor/field-list.svelte';
  import PathEditor from '$lib/components/contents/details/editor/path-editor.svelte';
  import { getEntryDraftContext } from '$lib/services/contents/draft/state.svelte';
  import {
    getFieldGroups,
    getGroupFields,
    getInvalidFieldGroupNames,
    getSelectedFieldGroup,
    selectFieldGroup,
  } from '$lib/services/contents/editor/field-groups.svelte';
  import { getShownFields } from '$lib/services/contents/fields/field-groups';

  /**
   * @import { InternalLocaleCode } from '$lib/types/private';
   */

  /**
   * @typedef {object} Props
   * @property {InternalLocaleCode} locale Current pane’s locale.
   */

  const entryDraft = getEntryDraftContext();

  /** @type {Props} */
  let { locale } = $props();

  const fieldGroups = $derived(getFieldGroups(entryDraft.current));
  const selectedGroupName = $derived(getSelectedFieldGroup(entryDraft.current)?.name);
  const invalidGroupNames = $derived(getInvalidFieldGroupNames(entryDraft.current, locale));
  const hasPathEditor = $derived(
    entryDraft.current?.currentPath !== undefined && !entryDraft.current?.isIndexFile,
  );
</script>

<VisibilityObserver>
  <FieldGroupTabs
    groups={fieldGroups}
    selectedName={selectedGroupName}
    invalidNames={invalidGroupNames}
    sticky
    onSelect={(name) => {
      selectFieldGroup(entryDraft.current, name);
    }}
  >
    {#snippet panel(name, isFirst)}
      <!-- In the first group, as the folder is chosen before anything else -->
      {#if hasPathEditor && isFirst}
        <PathEditor {locale} />
      {/if}
      <FieldList
        {locale}
        fields={(name
          ? getGroupFields(entryDraft.current, name)
          : getShownFields(entryDraft.current?.fields ?? [])
        ).map((fieldConfig) => ({
          fieldConfig,
          keyPath: fieldConfig.name,
          typedKeyPath: fieldConfig.name,
        }))}
      />
    {/snippet}
  </FieldGroupTabs>
</VisibilityObserver>
