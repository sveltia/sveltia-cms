<!--
  @component
  Tabs for the field groups of the entry, an Object field, a List field item or a rich text editor
  component, with a panel for each. Without a group to choose from, the panel is shown alone.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Tab, TabList } from '@sveltia/ui';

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
  /**
   * Names of the groups that have been selected. Not a state, as it only changes along with the
   * selected group.
   * @type {string[]}
   */
  const visitedNames = [];
  // The fields of a group are rendered once it’s selected, then only hidden while another one is. A
  // field editor can hold more than the draft does: the undo history of a rich text editor, or the
  // `isValid()` method of a custom field, without which an invalid value would be saved
  const panels = $derived.by(() => {
    if (!showTabs) {
      return [{ key: '', name: groups[0]?.name ?? '', isFirst: true }];
    }

    if (!visitedNames.includes(/** @type {string} */ (selectedName))) {
      visitedNames.push(/** @type {string} */ (selectedName));
    }

    return groups
      .filter(({ name }) => eager || visitedNames.includes(name))
      .map(({ name }) => ({ key: name, name, isFirst: name === groups[0].name }));
  });
  // Unique to the component, as there can be many, e.g. in the items of a list
  const id = $props.id();
  const tabIdPrefix = `field-group-tab-${id}`;

  /** @type {HTMLElement | undefined} */
  let tabsWrapper = $state();

  $effect(() => {
    void selectedName;

    // A group can be selected without its tab being clicked, e.g. to show an error, so bring the
    // tab into view when the tabs are scrolled sideways
    const tab = tabsWrapper?.querySelector('[role="tab"][aria-selected="true"]');

    if (!tab) {
      return;
    }

    if (sticky) {
      tab.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
    } else {
      // Scrolling the tab into view would also scroll the pane to a field far down it
      const list = /** @type {HTMLElement} */ (tab.closest('[role="tablist"]'));
      const listRect = list.getBoundingClientRect();
      const tabRect = tab.getBoundingClientRect();

      const offset =
        Math.min(0, tabRect.left - listRect.left) || Math.max(0, tabRect.right - listRect.right);

      list.scrollBy({ left: offset, behavior: 'instant' });
    }
  });
</script>

{#if showTabs}
  <!-- The tabs have no `aria-controls`: the tab list would take over showing the panels, which
    are only rendered once their tab is selected -->
  <div role="none" class={sticky ? 'field-groups' : 'nested-field-groups'} bind:this={tabsWrapper}>
    <TabList ariaLabel={_('field_groups')}>
      {#each groups as { name, label } (name)}
        {const hasError = $derived(invalidNames.includes(name))}
        <Tab
          id="{tabIdPrefix}-{name}"
          {label}
          aria-label={hasError ? `${label} ${_('field_group_error_short')}` : undefined}
          class={hasError ? 'error' : ''}
          selected={name === selectedName}
          onSelect={() => {
            onSelect(name);
          }}
        />
      {/each}
    </TabList>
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

  .field-groups,
  .nested-field-groups {
    :global {
      /* Scrolled sideways when the tabs don’t fit, as in a narrow pane */
      .tab-list[aria-orientation='horizontal'] {
        margin: 0;
        padding-inline: var(--field-editor-padding, 16px);
        overflow-x: auto;
        scrollbar-width: none;
      }

      .tab {
        flex: none;
      }

      /* Marked with a dot rather than an icon, which would move the tabs after it, while the tab
        list only moves its selection indicator when a tab is selected or the list is resized */

      .tab.error {
        color: var(--sui-color-error-text);

        &::after {
          position: absolute;
          inset-block-start: 8px;
          inset-inline-end: 2px;
          width: 6px;
          height: 6px;
          border-radius: 50%;
          background-color: currentColor;
          content: '';
        }
      }
    }
  }
</style>
