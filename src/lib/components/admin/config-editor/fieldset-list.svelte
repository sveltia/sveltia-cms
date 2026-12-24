<!--
  @component
  The fieldsets of the configuration, which can be added, renamed and deleted, along with the fields
  of the one selected. Deleting a fieldset keeps its fields wherever it’s included, so one that
  includes itself can’t be deleted while it’s included elsewhere.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Button, Icon, Listbox, Option } from '@sveltia/ui';

  import FieldTree from '$lib/components/admin/config-editor/field-tree.svelte';
  import FieldsetNameDialog from '$lib/components/admin/config-editor/fieldset-name-dialog.svelte';
  import ListLayout from '$lib/components/admin/config-editor/list-layout.svelte';
  import ListToolbar from '$lib/components/admin/config-editor/list-toolbar.svelte';
  import {
    addFieldset,
    getFieldsetHolder,
    getFieldsetNames,
    isFieldsetDeletable,
    isFieldsetUsed,
    removeFieldset,
    renameFieldset,
  } from '$lib/services/config/editor/fieldsets';

  /**
   * @typedef {object} Props
   * @property {Record<string, any>} config Configuration being edited, a deep state.
   * @property {string} [selectedName] Name of the fieldset selected.
   */

  /** @type {Props} */
  let { config, selectedName = $bindable() } = $props();

  let showAddDialog = $state(false);
  let showRenameDialog = $state(false);
  const noteId = $props.id();

  const names = $derived(getFieldsetNames(config));
  // `undefined` once the fieldset has been removed, e.g. along with the other changes discarded
  const currentName = $derived(
    selectedName !== undefined && names.includes(selectedName) ? selectedName : undefined,
  );
  const holder = $derived(
    currentName === undefined ? undefined : getFieldsetHolder(config, currentName),
  );
  const undeletable = $derived(
    currentName !== undefined && !isFieldsetDeletable(config, currentName),
  );
  /* v8 ignore start -- only read once a fieldset is selected */
  const deleteMessage = $derived(
    currentName === undefined
      ? ''
      : _(
          isFieldsetUsed(config, currentName)
            ? 'config_editor.delete_used_fieldset_confirm'
            : 'config_editor.delete_fieldset_confirm',
          { values: { name: currentName } },
        ),
  );
  /* v8 ignore stop */
</script>

<p>{_('config_editor.fieldsets_description')}</p>
<ListLayout>
  {#snippet list()}
    <ListToolbar
      ariaLabel={_('config_editor.fieldsets')}
      canDelete={currentName !== undefined && !undeletable}
      {deleteMessage}
      deleteDescriptionId={undeletable ? noteId : undefined}
      onDelete={() => {
        /* v8 ignore next -- the button is disabled without a selection */
        if (currentName !== undefined) {
          removeFieldset(config, currentName);
          selectedName = undefined;
        }
      }}
    >
      <Button
        variant="secondary"
        label={_('config_editor.add_fieldset')}
        onclick={() => {
          showAddDialog = true;
        }}
      >
        {#snippet startIcon()}
          <Icon name="add" />
        {/snippet}
      </Button>
      <Button
        variant="ghost"
        label={_('rename')}
        disabled={currentName === undefined}
        onclick={() => {
          showRenameDialog = true;
        }}
      />
    </ListToolbar>
    {#if names.length}
      <Listbox ariaLabel={_('config_editor.fieldsets')}>
        {#each names as name (name)}
          <Option
            label={name}
            selected={currentName === name}
            onSelect={() => {
              selectedName = name;
            }}
          />
        {/each}
      </Listbox>
    {:else}
      <p>{_('config_editor.no_fieldsets')}</p>
    {/if}
  {/snippet}
  {#snippet settings()}
    {#if holder}
      {#key currentName}
        <h3>{currentName}</h3>
        {#if undeletable}
          <p id={noteId}>
            {_('config_editor.recursive_fieldset_not_deletable', {
              values: { name: currentName },
            })}
          </p>
        {/if}
        <FieldTree
          {holder}
          {config}
          fieldsetName={currentName}
          onOpenFieldset={(name) => {
            selectedName = name;
          }}
        />
      {/key}
    {/if}
  {/snippet}
</ListLayout>

<FieldsetNameDialog
  bind:open={showAddDialog}
  {config}
  onSubmit={(name) => {
    addFieldset(config, name);
    selectedName = name;
  }}
/>

<!-- Started afresh for each fieldset, as the dialog starts with its name -->
{#key currentName}
  <FieldsetNameDialog
    bind:open={showRenameDialog}
    {config}
    {currentName}
    onSubmit={(newName) => {
      /* v8 ignore next -- the button is disabled without a selection */
      if (currentName !== undefined && newName !== currentName) {
        renameFieldset(config, currentName, newName);
        selectedName = newName;
      }
    }}
  />
{/key}

<style>
  p {
    margin: 0 0 16px;
  }
</style>
