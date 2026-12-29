<!--
  @component
  Tabs marked with a dot when what they show has an error, for the field groups and the files of an
  entry. The panels are up to the parent.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Tab, TabList } from '@sveltia/ui';

  /**
   * @typedef {object} Props
   * @property {{ name: string, label: string }[]} tabs Tabs.
   * @property {string | undefined} selectedName Name of the selected tab.
   * @property {string[]} invalidNames Names of the tabs with an invalid field.
   * @property {string} ariaLabel Accessible name of the tab list.
   * @property {string} idPrefix Prefix of the tab IDs, by which the panels are labelled.
   * @property {(name: string) => void} onSelect Function called when a tab is selected.
   */

  /** @type {Props} */
  let { tabs, selectedName, invalidNames, ariaLabel, idPrefix, onSelect } = $props();

  /** @type {HTMLElement | undefined} */
  let wrapper = $state();

  $effect(() => {
    void selectedName;

    // A tab can be selected without being clicked, e.g. to show an error, so bring it into view
    // when the tabs are scrolled sideways
    const tab = wrapper?.querySelector('[role="tab"][aria-selected="true"]');

    /* v8 ignore next 3 -- one of the tabs is always selected */
    if (!tab) {
      return;
    }

    // `scrollIntoView()` would also scroll the pane to a field far down it
    const list = /** @type {HTMLElement} */ (tab.closest('[role="tablist"]'));
    const listRect = list.getBoundingClientRect();
    const tabRect = tab.getBoundingClientRect();

    const offset =
      Math.min(0, tabRect.left - listRect.left) || Math.max(0, tabRect.right - listRect.right);

    list.scrollBy({ left: offset, behavior: 'instant' });
  });
</script>

<!-- The tabs have no `aria-controls`: the tab list would take over showing the panels, which are
  only rendered once their tab is selected -->
<div role="none" class="error-tabs" bind:this={wrapper}>
  <TabList {ariaLabel}>
    {#each tabs as { name, label } (name)}
      {const hasError = $derived(invalidNames.includes(name))}
      <Tab
        id="{idPrefix}-{name}"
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

<style>
  .error-tabs {
    flex: none;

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
