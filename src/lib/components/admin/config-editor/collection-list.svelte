<!--
  @component
  The collections and singletons of the configuration, which can be added, reordered and deleted,
  along with the settings and fields, or files, of the one selected. They can be put in collection
  groups, which are listed between the root collections and singletons, as in the sidebar. A group
  can be edited, reordered, deleted along with its items, or ungrouped, which moves its items back
  to the root. Deleting a collection leaves its content files in the repository.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import {
    Alert,
    Button,
    ConfirmationDialog,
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
  import AddItemDialog from '$lib/components/admin/config-editor/add-item-dialog.svelte';
  import CollectionFiles from '$lib/components/admin/config-editor/collection-files.svelte';
  import FieldTree from '$lib/components/admin/config-editor/field-tree.svelte';
  import GroupSelect from '$lib/components/admin/config-editor/group-select.svelte';
  import ListLayout from '$lib/components/admin/config-editor/list-layout.svelte';
  import ListToolbar from '$lib/components/admin/config-editor/list-toolbar.svelte';
  import SchemaForm from '$lib/components/admin/config-editor/schema-form.svelte';
  import {
    COLLECTION_LIST_KEYS,
    getCollectionGroups,
  } from '$lib/services/config/collection-holders';
  import {
    addCollectionGroup,
    checkNewCollectionGroupName,
    findCollectionLocation,
    getCollectionAddTarget,
    moveCollectionItemToGroup,
    removeCollectionGroup,
    ungroupCollectionGroup,
  } from '$lib/services/config/editor/collection-groups';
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
  import { canHaveCompanionFiles } from '$lib/services/config/editor/companion-files';
  import { createListDrag } from '$lib/services/config/editor/drag.svelte';
  import { moveListItemBy, moveListItemTo } from '$lib/services/config/editor/list';

  /**
   * @import { CollectionListKey } from '$lib/services/config/collection-holders';
   * @import { CollectionItemKind } from '$lib/services/config/editor/collections';
   */

  /**
   * @typedef {object} Props
   * @property {Record<string, any>} config Configuration being edited, a deep state.
   * @property {(name: string) => void} onOpenFieldset Function called to edit a fieldset.
   */

  /** @type {Props} */
  let { config, onOpenFieldset } = $props();

  /**
   * Item or collection group selected. It’s a part of the configuration, so it’s kept raw rather
   * than proxied again, and found by identity, so the selection follows it as it moves, even to
   * another group.
   * @type {Record<string, any> | undefined}
   */
  let selected = $state.raw();
  let showAddDialog = $state(false);
  let showAddGroupDialog = $state(false);
  let showUngroupDialog = $state(false);
  /** @type {Exclude<CollectionItemKind, 'divider'>} */
  let addingKind = $state('entry');
  /**
   * Root or group the item being added goes to, kept as the dialog opens.
   * @type {Record<string, any> | undefined}
   */
  let addingTarget = $state.raw();
  let selectedTab = $state(
    /** @type {'settings' | 'fields' | 'index_file' | 'companion_files'} */ ('settings'),
  );

  const formId = $props.id();
  // Items can be dragged within their own list, and groups among themselves
  const drag = createListDrag({ onMove: moveListItemTo });

  const groups = $derived(getCollectionGroups(config));
  // `undefined` once the item has been removed, e.g. along with its list
  const location = $derived(selected ? findCollectionLocation(config, selected) : undefined);
  /** @type {Record<string, any> | undefined} */
  const selectedItem = $derived(location ? selected : undefined);
  const selectedGroup = $derived(location?.isGroup ? selectedItem : undefined);
  /* v8 ignore start -- only read while no group is selected, along with an item */
  const itemLocation = $derived(location && !location.isGroup ? location : undefined);
  /* v8 ignore stop */
  const selectedIndex = $derived(location ? location.index : -1);
  // The group of the selected item, unless it’s in the root
  const ownGroup = $derived(
    itemLocation && itemLocation.holder !== config ? itemLocation.holder : undefined,
  );

  /* v8 ignore start -- only read once an item is selected */
  const selectedKind = $derived(
    itemLocation && selectedItem
      ? getCollectionItemKind(selectedItem, itemLocation.listKey)
      : undefined,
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
  /* v8 ignore start -- only read once an item is selected */
  const companionSupported = $derived(
    selectedKind === 'entry' && !!selectedItem && canHaveCompanionFiles(selectedItem),
  );
  // Files already in the configuration can be seen and deleted even if they’re not supported
  const showCompanionTab = $derived(
    companionSupported ||
      (selectedKind === 'entry' && Array.isArray(selectedItem?.companion_files)),
  );
  /* v8 ignore stop */
  // A tab goes away along with what it’s about, like the index file turned off in the settings
  const activeTab = $derived(
    (selectedTab === 'index_file' && !indexFile) ||
      (selectedTab === 'companion_files' && !showCompanionTab)
      ? 'settings'
      : selectedTab,
  );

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
   * Add an item to a list of the root or a group, and select it.
   * @param {Record<string, any>} holder Configuration or group.
   * @param {CollectionListKey} listKey List.
   * @param {Record<string, any>} item Item.
   */
  const addItem = (holder, listKey, item) => {
    const index = addCollectionItem(holder, listKey, item);

    // The item as added to the list, which is its proxy
    selected = holder[listKey][index];
  };

  /**
   * Move the selected item or group up or down by one.
   * @param {-1 | 1} offset Where to move it: `-1` up, `1` down.
   */
  const moveSelected = (offset) => {
    if (location?.isGroup) {
      moveListItemBy(location.list, location.index, offset);
      return;
    }

    /* v8 ignore next -- the buttons are disabled without a selection */
    if (itemLocation) {
      moveCollectionItem(itemLocation.holder, itemLocation.listKey, selectedIndex, offset);
    }
  };

  /**
   * Delete the selected item or group.
   */
  const deleteSelected = () => {
    if (selectedGroup) {
      removeCollectionGroup(config, selectedGroup);
    } else {
      // The button is disabled without a selection, so it’s an item here
      const { listKey, holder } = /** @type {NonNullable<typeof itemLocation>} */ (itemLocation);

      removeCollectionItem(holder, listKey, selectedIndex, config);
    }

    selected = undefined;
  };

  /**
   * Open the dialog adding a collection or singleton.
   * @param {Exclude<CollectionItemKind, 'divider'>} kind Kind of the item to add.
   */
  const openAddDialog = (kind) => {
    addingKind = kind;
    addingTarget = getCollectionAddTarget(config, selectedItem);
    showAddDialog = true;
  };

  /* v8 ignore start -- only read once an item is selected */
  const deleteMessage = $derived.by(() => {
    if (!selectedItem) {
      return '';
    }

    if (selectedGroup) {
      return _('config_editor.delete_collection_group_confirm', {
        values: { name: getItemLabel(selectedGroup) },
      });
    }

    if (selectedKind === 'divider') {
      return _('config_editor.delete_divider_confirm');
    }

    return _('config_editor.delete_confirm', {
      values: { name: getItemLabel(selectedItem) },
    });
  });
  /* v8 ignore stop */
</script>

{#snippet itemOptions(
  /** @type {Record<string, any>} */ holder,
  /** @type {CollectionListKey} */ listKey,
)}
  {#each holder[listKey] ?? [] as item, index (item)}
    <Option
      label={getListItemLabel(item, listKey)}
      selected={selected === item}
      onSelect={() => {
        selected = item;
      }}
      {...drag.itemProps(holder[listKey], index)}
    />
  {/each}
{/snippet}

<ListLayout>
  {#snippet list()}
    <ListToolbar
      ariaLabel={_('config_editor.collections')}
      index={selectedIndex}
      length={location?.list.length ?? 0}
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
              onclick={() =>
                addItem(
                  getCollectionAddTarget(config, selectedItem),
                  'collections',
                  createDivider(),
                )}
            />
            <MenuItem
              label={_('config_editor.collection_group')}
              onclick={() => {
                showAddGroupDialog = true;
              }}
            />
          </Menu>
        {/snippet}
      </MenuButton>
    </ListToolbar>
    <Listbox ariaLabel={_('config_editor.collections')}>
      {#if config.collections?.length}
        <OptionGroup label={_('config_editor.collections')}>
          {@render itemOptions(config, 'collections')}
        </OptionGroup>
      {/if}
      {#each groups as group (group)}
        <OptionGroup label={getItemLabel(group)}>
          <!-- The heading can’t be selected, so the group has an option of its own -->
          <Option
            label={_('config_editor.group_settings')}
            selected={selected === group}
            onSelect={() => {
              selected = group;
            }}
            {...drag.itemProps(config.collection_groups, config.collection_groups.indexOf(group))}
          />
          {#each COLLECTION_LIST_KEYS as listKey (listKey)}
            {@render itemOptions(group, listKey)}
          {/each}
        </OptionGroup>
      {/each}
      {#if config.singletons?.length}
        <OptionGroup label={_('config_editor.singletons')}>
          {@render itemOptions(config, 'singletons')}
        </OptionGroup>
      {/if}
    </Listbox>
  {/snippet}
  {#snippet settings()}
    {#if selectedGroup}
      {#key selectedGroup}
        <h3>{getItemLabel(selectedGroup)}</h3>
        <SchemaForm
          definitionName="CollectionGroup"
          target={selectedGroup}
          exclude={COLLECTION_LIST_KEYS}
        />
        <div role="none">
          <Button
            variant="secondary"
            label={_('config_editor.ungroup_collections')}
            onclick={() => {
              showUngroupDialog = true;
            }}
          >
            {#snippet startIcon()}
              <Icon name="tab_close" />
            {/snippet}
          </Button>
        </div>
      {/key}
    {:else if selectedItem && selectedKind && itemLocation}
      {#key selectedItem}
        <h3>{getListItemLabel(selectedItem, itemLocation.listKey)}</h3>
        {#if groups.length}
          <GroupSelect
            label={_('config_editor.collection_group')}
            {groups}
            current={ownGroup}
            noneLabel={_('config_editor.no_collection_group')}
            onMove={(group) => {
              moveCollectionItemToGroup(config, selectedItem, group);
            }}
          />
        {/if}
        {#if definitionName}
          <TabList ariaLabel={getListItemLabel(selectedItem, itemLocation.listKey)}>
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
            {#if showCompanionTab}
              <Tab
                label={_('config_editor.companion_files')}
                selected={activeTab === 'companion_files'}
                aria-controls="{formId}-companion-files"
                onSelect={() => {
                  selectedTab = 'companion_files';
                }}
              />
            {/if}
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
          {#if showCompanionTab}
            <TabPanel id="{formId}-companion-files">
              {#if !companionSupported}
                <Alert status="warning">
                  {_('config_editor.companion_files_unsupported')}
                </Alert>
              {/if}
              <CollectionFiles
                collection={selectedItem}
                {config}
                {onOpenFieldset}
                companion
                canAdd={companionSupported}
              />
            </TabPanel>
          {/if}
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
      /** @type {Record<string, any>} */ (addingTarget),
      addingKind === 'singleton' ? 'singletons' : 'collections',
      createCollectionItem({ kind: addingKind, name, label, path }),
    );
  }}
/>

<AddItemDialog
  bind:open={showAddGroupDialog}
  title={_('config_editor.add_collection_group')}
  checkName={(name) => checkNewCollectionGroupName(name, config)}
  invalidNameKey="invalid_field"
  onAdd={(group) => {
    selected = addCollectionGroup(config, group);
  }}
/>

<ConfirmationDialog
  bind:open={showUngroupDialog}
  title={_('config_editor.ungroup_collections')}
  okLabel={_('config_editor.ungroup_collections')}
  onOk={() => {
    ungroupCollectionGroup(config, /** @type {Record<string, any>} */ (selected));
    selected = undefined;
  }}
>
  {_('config_editor.ungroup_collections_confirm')}
</ConfirmationDialog>
