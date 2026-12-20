<script>
  import { _ } from '@sveltia/i18n';
  import { Tab, TabList, VisibilityObserver } from '@sveltia/ui';

  import FieldEditor from '$lib/components/contents/details/editor/field-editor.svelte';
  import PathEditor from '$lib/components/contents/details/editor/path-editor.svelte';
  import { getEntryDraftContext } from '$lib/services/contents/draft/state.svelte';
  import {
    getFieldGroups,
    getGroupFields,
    getInvalidFieldGroupNames,
    getSelectedFieldGroup,
    getSelectedGroupFields,
    selectFieldGroup,
  } from '$lib/services/contents/editor/field-groups.svelte';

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
  // With a single group, there’s nothing to choose from
  const showTabs = $derived(fieldGroups.length > 1);
  /**
   * Names of the groups that have been selected. Not a state, as it only changes along with the
   * selected group.
   * @type {string[]}
   */
  const visitedGroupNames = [];
  // The fields of a group are rendered once it’s selected, then only hidden while another one is. A
  // field editor can hold more than the draft does: the undo history of a rich text editor, or the
  // `isValid()` method of a custom field, without which an invalid value would be saved
  const panels = $derived.by(() => {
    if (!showTabs) {
      return [{ name: '', fields: getSelectedGroupFields(entryDraft.current) }];
    }

    if (!visitedGroupNames.includes(/** @type {string} */ (selectedGroupName))) {
      visitedGroupNames.push(/** @type {string} */ (selectedGroupName));
    }

    return fieldGroups
      .filter(({ name }) => visitedGroupNames.includes(name))
      .map(({ name }) => ({ name, fields: getGroupFields(entryDraft.current, name) }));
  });
  const hasPathEditor = $derived(
    entryDraft.current?.currentPath !== undefined && !entryDraft.current?.isIndexFile,
  );
  // Unique to the editor, as a Relation field’s quick-add dialog can show another one
  const id = $props.id();
  const tabIdPrefix = `field-group-tab-${id}`;

  /** @type {HTMLElement | undefined} */
  let tabsWrapper = $state();

  $effect(() => {
    void selectedGroupName;

    // A group can be selected without its tab being clicked, e.g. to show an error, so bring the
    // tab into view when the tabs are scrolled sideways
    tabsWrapper
      ?.querySelector('[role="tab"][aria-selected="true"]')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
  });
</script>

<VisibilityObserver>
  {#if showTabs}
    <!-- The tabs have no `aria-controls`: the tab list would take over showing the panels, which
      are only rendered once their tab is selected -->
    <div role="none" class="field-groups" bind:this={tabsWrapper}>
      <TabList ariaLabel={_('field_groups')}>
        {#each fieldGroups as { name, label } (name)}
          {const hasError = $derived(invalidGroupNames.includes(name))}
          <Tab
            id="{tabIdPrefix}-{name}"
            {label}
            aria-label={hasError ? `${label} ${_('field_group_error_short')}` : undefined}
            class={hasError ? 'error' : ''}
            selected={name === selectedGroupName}
            onSelect={() => {
              selectFieldGroup(entryDraft.current, name);
            }}
          />
        {/each}
      </TabList>
    </div>
  {/if}
  {#each panels as { name, fields } (name)}
    <div
      role={showTabs ? 'tabpanel' : 'none'}
      aria-labelledby={showTabs ? `${tabIdPrefix}-${name}` : undefined}
      hidden={showTabs && name !== selectedGroupName}
    >
      <!-- In the first group, as the folder is chosen before anything else -->
      {#if hasPathEditor && (!showTabs || name === fieldGroups[0].name)}
        <PathEditor {locale} />
      {/if}
      {#each fields as fieldConfig (fieldConfig.name)}
        <VisibilityObserver>
          <FieldEditor
            keyPath={fieldConfig.name}
            typedKeyPath={fieldConfig.name}
            {locale}
            {fieldConfig}
          />
        </VisibilityObserver>
      {/each}
    </div>
  {/each}
</VisibilityObserver>

<style>
  /* Kept in view while the fields are scrolled, so another group is always a click away */
  .field-groups {
    position: sticky;
    top: 0;
    z-index: 2;
    background-color: var(--sui-color-background);

    :global {
      /* Scrolled sideways when the tabs don’t fit, as in a narrow pane */
      .tab-list[aria-orientation='horizontal'] {
        margin: 0;
        padding-inline: var(--field-editor-padding);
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
