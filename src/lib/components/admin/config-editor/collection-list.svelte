<!--
  @component
  The collections and singletons of the configuration, which can be added, reordered and deleted,
  along with the settings and fields, or files, of the one selected. Deleting a collection leaves
  its content files in the repository.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import {
    Icon,
    Listbox,
    Menu,
    MenuButton,
    MenuItem,
    Option,
    OptionGroup,
    Tab,
    TabList,
    TabPanel,
  } from '@sveltia/ui';
  import { isObject } from '@sveltia/utils/object';

  import AddCollectionDialog from '$lib/components/admin/config-editor/add-collection-dialog.svelte';
  import CollectionFiles from '$lib/components/admin/config-editor/collection-files.svelte';
  import FieldTree from '$lib/components/admin/config-editor/field-tree.svelte';
  import ListLayout from '$lib/components/admin/config-editor/list-layout.svelte';
  import ListToolbar from '$lib/components/admin/config-editor/list-toolbar.svelte';
  import SchemaForm from '$lib/components/admin/config-editor/schema-form.svelte';
  import {
    addCollectionItem,
    checkNewCollectionName,
    createCollectionItem,
    createDivider,
    getCollectionItemDefinition,
    getCollectionItemKind,
    getItemLabel,
    moveCollectionItem,
    removeCollectionItem,
  } from '$lib/services/config/editor/collections';
  import { createListDrag } from '$lib/services/config/editor/drag.svelte';
  import { moveListItemTo } from '$lib/services/config/editor/list';

  /**
   * @import {
   * CollectionItemKind,
   * CollectionListKey,
   * } from '$lib/services/config/editor/collections';
   */

  /**
   * @typedef {object} Props
   * @property {Record<string, any>} config Configuration being edited, a deep state.
   * @property {(name: string) => void} onOpenFieldset Function called to edit a fieldset.
   */

  /** @type {Props} */
  let { config, onOpenFieldset } = $props();

  /** @type {CollectionListKey[]} */
  const LIST_KEYS = ['collections', 'singletons'];

  /**
   * Item selected, along with the list it’s in. The item is a part of the configuration, so it’s
   * kept raw rather than proxied again, and found by identity, so the selection follows it as it
   * moves.
   * @type {{ listKey: CollectionListKey, item: Record<string, any> } | undefined}
   */
  let selected = $state.raw();
  let showAddDialog = $state(false);
  /** @type {Exclude<CollectionItemKind, 'divider'>} */
  let addingKind = $state('entry');
  let selectedTab = $state(/** @type {'settings' | 'fields' | 'index_file'} */ ('settings'));

  const formId = $props.id();
  // Items can be dragged within their own list: the collections, or the singletons
  const drag = createListDrag({ onMove: moveListItemTo });

  /** @type {Record<string, any>[]} */
  const selectedList = $derived(selected ? (config[selected.listKey] ?? []) : []);
  // `-1` once the item has been removed, e.g. along with its list
  const selectedIndex = $derived(selected ? selectedList.indexOf(selected.item) : -1);
  /** @type {Record<string, any> | undefined} */
  const selectedItem = $derived(selectedIndex === -1 ? undefined : selected?.item);

  /* v8 ignore start -- only read once an item is selected */
  const selectedKind = $derived(
    selected && selectedItem ? getCollectionItemKind(selectedItem, selected.listKey) : undefined,
  );
  const definitionName = $derived(
    selectedKind ? getCollectionItemDefinition(selectedKind) : undefined,
  );
  /* v8 ignore stop */

  /**
   * Index file of the selected entry collection, if it has options of its own, which can include
   * fields.
   * @type {Record<string, any> | undefined}
   */
  const indexFile = $derived(
    selectedKind === 'entry' && isObject(selectedItem?.index_file)
      ? selectedItem.index_file
      : undefined,
  );
  // The tab goes away along with the index file, e.g. as it’s turned off in the settings
  const activeTab = $derived(selectedTab === 'index_file' && !indexFile ? 'settings' : selectedTab);

  /**
   * Get the label of a list item.
   * @param {Record<string, any>} item Item.
   * @param {CollectionListKey} listKey List the item is in.
   * @returns {string} Label.
   */
  const getListItemLabel = (item, listKey) => {
    if (getCollectionItemKind(item, listKey) === 'divider') {
      return _('config_editor.divider');
    }

    return getItemLabel(item);
  };

  /**
   * Add an item to a list and select it.
   * @param {CollectionListKey} listKey List.
   * @param {Record<string, any>} item Item.
   */
  const addItem = (listKey, item) => {
    const index = addCollectionItem(config, listKey, item);

    // The item as added to the list, which is its proxy
    selected = { listKey, item: config[listKey][index] };
  };

  /**
   * Move the selected item up or down by one.
   * @param {-1 | 1} offset Where to move the item: `-1` up, `1` down.
   */
  const moveSelected = (offset) => {
    /* v8 ignore next -- the buttons are disabled without a selection */
    if (selected) {
      moveCollectionItem(config, selected.listKey, selectedIndex, offset);
    }
  };

  /**
   * Delete the selected item.
   */
  const deleteSelected = () => {
    /* v8 ignore next -- the button is disabled without a selection */
    if (selected) {
      removeCollectionItem(config, selected.listKey, selectedIndex);
      selected = undefined;
    }
  };

  /**
   * Open the dialog adding a collection or singleton.
   * @param {Exclude<CollectionItemKind, 'divider'>} kind Kind of the item to add.
   */
  const openAddDialog = (kind) => {
    addingKind = kind;
    showAddDialog = true;
  };

  /* v8 ignore start -- only read once an item is selected */
  const deleteMessage = $derived.by(() => {
    if (!selected || !selectedItem) {
      return '';
    }

    if (selectedKind === 'divider') {
      return _('config_editor.delete_divider_confirm');
    }

    return _('config_editor.delete_confirm', {
      values: { name: getListItemLabel(selectedItem, selected.listKey) },
    });
  });
  /* v8 ignore stop */
</script>

<ListLayout>
  {#snippet list()}
    <ListToolbar
      ariaLabel={_('config_editor.collections')}
      index={selectedIndex}
      length={selectedList.length}
      canDelete={!!selectedItem}
      {deleteMessage}
      onMove={moveSelected}
      onDelete={deleteSelected}
    >
      <MenuButton
        variant="secondary"
        label={_('config_editor.add_item')}
        popupPosition="bottom-left"
      >
        {#snippet startIcon()}
          <Icon name="add" />
        {/snippet}
        {#snippet popup()}
          <Menu ariaLabel={_('config_editor.add_item')}>
            <MenuItem
              label={_('config_editor.entry_collection')}
              onclick={() => openAddDialog('entry')}
            />
            <MenuItem
              label={_('config_editor.file_collection')}
              onclick={() => openAddDialog('file')}
            />
            <MenuItem
              label={_('config_editor.singleton')}
              onclick={() => openAddDialog('singleton')}
            />
            <MenuItem
              label={_('config_editor.divider')}
              onclick={() => addItem('collections', createDivider())}
            />
          </Menu>
        {/snippet}
      </MenuButton>
    </ListToolbar>
    <Listbox ariaLabel={_('config_editor.collections')}>
      {#each LIST_KEYS as listKey (listKey)}
        {#if config[listKey]?.length}
          <OptionGroup label={_(`config_editor.${listKey}`)}>
            {#each config[listKey] as item, index (item)}
              <Option
                label={getListItemLabel(item, listKey)}
                selected={selected?.item === item}
                onSelect={() => {
                  selected = { listKey, item };
                }}
                {...drag.itemProps(config[listKey], index)}
              />
            {/each}
          </OptionGroup>
        {/if}
      {/each}
    </Listbox>
  {/snippet}
  {#snippet settings()}
    {#if selectedItem && selectedKind}
      {#key selectedItem}
        <h3>
          {getListItemLabel(selectedItem, /** @type {CollectionListKey} */ (selected?.listKey))}
        </h3>
        {#if definitionName}
          <TabList
            ariaLabel={getListItemLabel(
              selectedItem,
              /** @type {CollectionListKey} */ (selected?.listKey),
            )}
          >
            <Tab
              label={_('config_editor.settings')}
              selected={activeTab === 'settings'}
              aria-controls="{formId}-settings"
              onSelect={() => {
                selectedTab = 'settings';
              }}
            />
            <Tab
              label={_(selectedKind === 'file' ? 'config_editor.files' : 'config_editor.fields')}
              selected={activeTab === 'fields'}
              aria-controls="{formId}-fields"
              onSelect={() => {
                selectedTab = 'fields';
              }}
            />
            {#if indexFile}
              <Tab
                label={_('index_file')}
                selected={activeTab === 'index_file'}
                aria-controls="{formId}-index-file"
                onSelect={() => {
                  selectedTab = 'index_file';
                }}
              />
            {/if}
          </TabList>
          <TabPanel id="{formId}-settings">
            <SchemaForm {definitionName} target={selectedItem} exclude={['divider']} />
          </TabPanel>
          <TabPanel id="{formId}-fields">
            {#if selectedKind === 'file'}
              <CollectionFiles collection={selectedItem} {config} {onOpenFieldset} />
            {:else}
              <FieldTree holder={selectedItem} {config} {onOpenFieldset} />
            {/if}
          </TabPanel>
          {#if indexFile}
            <TabPanel id="{formId}-index-file">
              {#key indexFile}
                <FieldTree
                  holder={indexFile}
                  {config}
                  {onOpenFieldset}
                  optional
                  emptyMessage={indexFile.fields === undefined &&
                  indexFile.field_groups === undefined
                    ? _('config_editor.index_file_no_fields')
                    : undefined}
                />
              {/key}
            </TabPanel>
          {/if}
        {:else}
          <p>{_('config_editor.no_options')}</p>
        {/if}
      {/key}
    {/if}
  {/snippet}
</ListLayout>

<AddCollectionDialog
  bind:open={showAddDialog}
  kind={addingKind}
  checkName={(name) => checkNewCollectionName(name, config)}
  onAdd={({ name, label, path }) => {
    addItem(
      addingKind === 'singleton' ? 'singletons' : 'collections',
      createCollectionItem({ kind: addingKind, name, label, path }),
    );
  }}
/>
