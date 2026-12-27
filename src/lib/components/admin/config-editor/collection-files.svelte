<!--
  @component
  The files of a file collection, or the companion files of an entry collection, which can be
  added, reordered and deleted, along with the settings and fields of the one selected. Deleting a
  file leaves its content files in the repository.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Button, Icon, Listbox, Option } from '@sveltia/ui';

  import AddCollectionDialog from '$lib/components/admin/config-editor/add-collection-dialog.svelte';
  import FieldTree from '$lib/components/admin/config-editor/field-tree.svelte';
  import ListToolbar from '$lib/components/admin/config-editor/list-toolbar.svelte';
  import SchemaForm from '$lib/components/admin/config-editor/schema-form.svelte';
  import {
    addCollectionFile,
    checkNewCollectionFileName,
    createCollectionFile,
    getItemLabel,
    removeCollectionFile,
  } from '$lib/services/config/editor/collections';
  import {
    addCompanionFile,
    checkNewCompanionFileName,
    createCompanionFile,
    removeCompanionFile,
  } from '$lib/services/config/editor/companion-files';
  import { createListDrag } from '$lib/services/config/editor/drag.svelte';
  import { moveListItemBy, moveListItemTo } from '$lib/services/config/editor/list';

  /**
   * @typedef {object} Props
   * @property {Record<string, any>} collection File collection, or entry collection with
   * companion files, a deep state.
   * @property {Record<string, any>} config Configuration being edited, a deep state.
   * @property {(name: string) => void} onOpenFieldset Function called to edit a fieldset.
   * @property {boolean} [companion] Whether to edit the companion files of an entry collection.
   * @property {boolean} [canAdd] Whether a file can be added.
   */

  /** @type {Props} */
  let { collection, config, onOpenFieldset, companion = false, canAdd = true } = $props();

  /**
   * File selected. It’s a part of the collection, so it’s kept raw rather than proxied again, and
   * found by identity, so the selection follows it as it moves.
   * @type {Record<string, any> | undefined}
   */
  let selected = $state.raw();
  let showAddDialog = $state(false);

  // Files can be dragged within the list
  const drag = createListDrag({ onMove: moveListItemTo });

  /** @type {Record<string, any>[]} */
  const files = $derived.by(() => {
    const list = companion ? collection.companion_files : collection.files;

    return Array.isArray(list) ? list : [];
  });
  const listLabel = $derived(
    _(companion ? 'config_editor.companion_files' : 'config_editor.files'),
  );
  // `-1` once the file has been removed
  const selectedIndex = $derived(selected ? files.indexOf(selected) : -1);
  /** @type {Record<string, any> | undefined} */
  const selectedFile = $derived(selectedIndex === -1 ? undefined : selected);
</script>

<div role="none" class="wrapper">
  <div role="none" class="list">
    <ListToolbar
      ariaLabel={listLabel}
      index={selectedIndex}
      length={files.length}
      canDelete={!!selectedFile}
      deleteMessage={_(
        companion
          ? 'config_editor.delete_companion_file_confirm'
          : 'config_editor.delete_file_confirm',
        { values: { name: getItemLabel(selectedFile) } },
      )}
      onMove={(offset) => {
        moveListItemBy(files, selectedIndex, offset);
      }}
      onDelete={() => {
        (companion ? removeCompanionFile : removeCollectionFile)(collection, selectedIndex);
        selected = undefined;
      }}
    >
      <Button
        variant="secondary"
        label={_(companion ? 'config_editor.add_companion_file' : 'config_editor.add_file')}
        disabled={!canAdd}
        onclick={() => {
          showAddDialog = true;
        }}
      >
        {#snippet startIcon()}
          <Icon name="add" />
        {/snippet}
      </Button>
    </ListToolbar>
    <Listbox ariaLabel={listLabel}>
      {#each files as file, index (file)}
        <Option
          label={getItemLabel(file)}
          selected={selected === file}
          onSelect={() => {
            selected = file;
          }}
          {...drag.itemProps(files, index)}
        />
      {/each}
    </Listbox>
  </div>
  <div role="none" class="settings">
    {#if selectedFile}
      {#key selectedFile}
        <h4>{getItemLabel(selectedFile)}</h4>
        {#if companion}
          <SchemaForm definitionName="CompanionFile" target={selectedFile} exclude={['fields']} />
        {:else}
          <!-- `admin` is for singletons; one already set is shown, so it can be removed -->
          <SchemaForm
            definitionName="CollectionFile"
            target={selectedFile}
            exclude={'admin' in selectedFile ? ['fields'] : ['fields', 'admin']}
          />
        {/if}
        <h5>{_('config_editor.fields')}</h5>
        <FieldTree holder={selectedFile} {config} {onOpenFieldset} />
      {/key}
    {/if}
  </div>
</div>

<AddCollectionDialog
  bind:open={showAddDialog}
  kind={companion ? 'companion_file' : 'collection_file'}
  checkName={(name) =>
    companion
      ? checkNewCompanionFileName(name, collection)
      : checkNewCollectionFileName(name, collection)}
  onAdd={({ name, label, path }) => {
    selected = companion
      ? addCompanionFile(collection, createCompanionFile({ name, label, path }))
      : addCollectionFile(collection, createCollectionFile({ name, label, path }));
  }}
/>

<style>
  .wrapper {
    display: flex;
    flex-direction: column;
    gap: 24px;
  }

  .list {
    display: flex;
    flex-direction: column;
    gap: 8px;
    max-width: 480px;
  }

  .settings {
    display: flex;
    flex-direction: column;
    gap: 16px;
    min-width: 0;

    h4,
    h5 {
      margin: 0;
    }

    h4 {
      font-size: var(--sui-font-size-lg);
    }

    h5 {
      font-size: var(--sui-font-size-md);
    }
  }
</style>
