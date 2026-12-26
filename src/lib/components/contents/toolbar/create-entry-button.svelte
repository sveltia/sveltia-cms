<script>
  import { _, locale as appLocale } from '@sveltia/i18n';
  import { Button, Divider, Icon, Menu, MenuItem, SplitButton } from '@sveltia/ui';

  import ManageTemplatesDialog from '$lib/components/contents/toolbar/manage-templates-dialog.svelte';
  import { goto } from '$lib/services/app/navigation';
  import { allEntries } from '$lib/services/contents';
  import { selectedCollection } from '$lib/services/contents/collection';
  import { canCreateIndexFile } from '$lib/services/contents/collection/entries';
  import { getIndexFile } from '$lib/services/contents/collection/entries/index-file';
  import { getMetaPathConfig, nestedFilterPath } from '$lib/services/contents/collection/nested';
  import { collectionState } from '$lib/services/contents/collection/view';
  import { getNewEntryPath } from '$lib/services/contents/editor/route';
  import { getEntryTemplates } from '$lib/services/contents/templates';
  import { canManageEntryTemplates } from '$lib/services/contents/templates/save';

  /**
   * @import { InternalEntryCollection } from '$lib/types/private';
   */

  /**
   * @typedef {object} Props
   * @property {string} collectionName Collection name.
   * @property {string} [label] Button label. If `undefined`, the button will be iconic.
   * @property {string} [keyShortcuts] Keyboard shortcuts.
   */

  /** @type {Props} */
  let { collectionName, label = undefined, keyShortcuts = undefined } = $props();

  /* v8 ignore start -- only rendered while a collection is selected, once the locale is loaded */
  const hasOptions = $derived(
    // Use `allEntries.current` as a trigger to update the state when a new entry is created
    allEntries.current && selectedCollection.current
      ? canCreateIndexFile(selectedCollection.current)
      : false,
  );
  const indexFileLabel = $derived(
    // `appLocale.current` is a key, because `getIndexFile` can return a localized label
    appLocale.current && selectedCollection.current
      ? getIndexFile(selectedCollection.current)?.label
      : '',
  );
  const defaultTemplate = $derived(
    /** @type {InternalEntryCollection | undefined} */ (selectedCollection.current)
      ?.default_template,
  );
  /* v8 ignore stop */
  const templates = $derived(getEntryTemplates(collectionName));
  const hasMenu = $derived(hasOptions || templates.length > 0);
  const ButtonComponent = $derived(hasMenu ? SplitButton : Button);
  const canManageTemplates = $derived(
    templates.length > 0 && canManageEntryTemplates(selectedCollection.current),
  );

  let showTemplatesDialog = $state(false);
  /** @type {HTMLElement | undefined} */
  let wrapper = $state();

  /**
   * Move the focus back to the button the dialog was opened from. The button is found in the DOM
   * because it’s replaced once the last template is deleted.
   */
  const focusButton = () => {
    /* v8 ignore next -- a button is always rendered */
    /** @type {HTMLButtonElement | null | undefined} */ (
      wrapper?.querySelector('button.menu-button') ?? wrapper?.querySelector('button')
    )?.focus();
  };

  /**
   * Open the content editor.
   * @param {object} [options] Options.
   * @param {boolean} [options.index] Whether to create the index file instead of a regular entry.
   * @param {string} [options.template] Entry template ID, or an empty string for a blank entry. The
   * collection’s default template applies when omitted.
   */
  const openEditor = ({ index = false, template = undefined } = {}) => {
    // Start a new entry in the folder the user is browsing, which the path editor picks up
    const dirPath =
      !index && selectedCollection.current && getMetaPathConfig(selectedCollection.current)
        ? nestedFilterPath.current
        : undefined;

    goto(getNewEntryPath(collectionName, { dirPath, template }), {
      state: { index },
      transitionType: 'forwards',
    });
  };
</script>

{#snippet indexFileItem()}
  <MenuItem label={indexFileLabel} onclick={() => openEditor({ index: true })} />
{/snippet}

{#snippet optionMenu()}
  <Menu>
    {#if templates.length}
      <!-- Without a default template, a new entry is blank anyway -->
      <MenuItem
        label={_('blank_entry')}
        onclick={() => openEditor({ template: defaultTemplate ? '' : undefined })}
      />
      {#each templates as { id, label: templateLabel } (id)}
        <MenuItem label={templateLabel} onclick={() => openEditor({ template: id })} />
      {/each}
      {#if hasOptions}
        <Divider />
        {@render indexFileItem()}
      {/if}
    {:else}
      <MenuItem label={_('entry')} onclick={() => openEditor()} />
      {@render indexFileItem()}
    {/if}
    {#if canManageTemplates}
      <Divider />
      <MenuItem
        label={_('manage_templates')}
        onclick={() => {
          showTemplatesDialog = true;
        }}
      />
    {/if}
  </Menu>
{/snippet}

<div role="none" class="wrapper" bind:this={wrapper}>
  <!-- A plain `Button` opens a popup on click whenever it’s given one, even an empty one, which
  would take the focus and make the content editor inert while it closes -->
  <ButtonComponent
    variant="primary"
    iconic={!label}
    disabled={collectionState.current.creationDisabled}
    {label}
    aria-label={_('create_new_entry')}
    {keyShortcuts}
    onclick={() => openEditor()}
    popup={hasMenu ? optionMenu : undefined}
  >
    {#snippet startIcon()}
      <Icon name="edit" />
    {/snippet}
  </ButtonComponent>
</div>

<!-- Kept outside the button, which loses its menu once no template is left -->
<ManageTemplatesDialog
  bind:open={showTemplatesDialog}
  {collectionName}
  {defaultTemplate}
  onClose={focusButton}
/>

<style>
  .wrapper {
    display: contents;
  }
</style>
