<!--
  @component
  Tabs for the field groups of the entry, an Object field, a List field item or a rich text editor
  component, with a panel for each. Without a group to choose from, the panel is shown alone.
-->
<script>
  import { _ } from '@sveltia/i18n';

  import ErrorTabs from '$lib/components/contents/details/error-tabs.svelte';
  import { createVisitedTabs } from '$lib/services/contents/editor/visited-tabs';

  /**
   * @import { Snippet } from 'svelte';
   * @import { FieldGroupInfo } from '$lib/types/private';
   */

  /**
   * @typedef {object} Props
   * @property {FieldGroupInfo[]} groups Shown groups. Tabs are only shown for more than one.
   * @property {string | undefined} selectedName Name of the selected group.
   * @property {string[]} invalidNames Names of the groups with an invalid field.
   * @property {(name: string) => void} onSelect Function called when a tab is selected.
   * @property {Snippet<[name: string, isFirst: boolean]>} panel Content of a panel, given the group
   * name, which is empty if the fields aren’t grouped.
   * @property {boolean} [sticky] Whether the tabs are kept in view while scrolled, as those of the
   * entry are.
   * @property {boolean} [eager] Whether every panel is rendered from the start, the unselected ones
   * hidden, rather than once its tab is selected.
   */

  /** @type {Props} */
  let {
    groups,
    selectedName,
    invalidNames,
    onSelect,
    panel,
    sticky = false,
    eager = false,
  } = $props();

  // With a single group, there’s nothing to choose from
  const showTabs = $derived(groups.length > 1);
  const visit = createVisitedTabs();
  // The fields of a group are rendered once it’s selected, then only hidden while another one is
  const panels = $derived.by(() => {
    if (!showTabs) {
      return [{ key: '', name: groups[0]?.name ?? '', isFirst: true }];
    }

    const visitedNames = visit(/** @type {string} */ (selectedName));

    return groups
      .filter(({ name }) => eager || visitedNames.has(name))
      .map(({ name }) => ({ key: name, name, isFirst: name === groups[0].name }));
  });
  // Unique to the component, as there can be many, e.g. in the items of a list
  const id = $props.id();
  const tabIdPrefix = `field-group-tab-${id}`;
</script>

{#if showTabs}
  <div role="none" class={sticky ? 'field-groups' : undefined}>
    <ErrorTabs
      tabs={groups}
      {selectedName}
      {invalidNames}
      ariaLabel={_('field_groups')}
      idPrefix={tabIdPrefix}
      {onSelect}
    />
  </div>
{/if}
{#each panels as { key, name, isFirst } (key)}
  <div
    role={showTabs ? 'tabpanel' : 'none'}
    aria-labelledby={showTabs ? `${tabIdPrefix}-${name}` : undefined}
    hidden={showTabs && name !== selectedName}
  >
    {@render panel(name, isFirst)}
  </div>
{/each}

<style>
  /* Kept in view while the fields are scrolled, so another group is always a click away */
  .field-groups {
    position: sticky;
    top: 0;
    /* Above the sticky toolbars of the fields, which slide under the tabs as they scroll out */
    z-index: 101;
    background-color: var(--sui-color-background);
  }

  /* The toolbars of the List fields and rich text editors below the tabs stick under them */
  .field-groups ~ [role='tabpanel'] {
    --sui-text-editor-inner-toolbar-top: calc(var(--sui-tab-height) + 1px);
  }
</style>
