<!--
  @component
  The fields of a collection, collection file or singleton, as a tree in which fields and the
  variable types of List and Object fields can be added, reordered and deleted, along with the
  settings of the one selected. A fieldset can be included instead of a field, and fields can be
  moved to a new fieldset. Deleting a field leaves its values in the content files.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Button, Icon, Option, Select, Tree } from '@sveltia/ui';

  import AddFieldDialog from '$lib/components/admin/config-editor/add-field-dialog.svelte';
  import ExtractFieldsetDialog from '$lib/components/admin/config-editor/extract-fieldset-dialog.svelte';
  import FieldTreeItem from '$lib/components/admin/config-editor/field-tree-item.svelte';
  import ListToolbar from '$lib/components/admin/config-editor/list-toolbar.svelte';
  import SchemaForm from '$lib/components/admin/config-editor/schema-form.svelte';
  import { getItemLabel } from '$lib/services/config/editor/collections';
  import { createListDrag } from '$lib/services/config/editor/drag.svelte';
  import {
    addField,
    findFieldLocation,
    getChildListKey,
    getFieldChildren,
    getFieldListItems,
    getFieldTreeOptions,
    removeField,
  } from '$lib/services/config/editor/field-tree';
  import {
    changeFieldType,
    createField,
    getFieldDefinition,
    getFieldType,
    getFieldTypeDocsURL,
    getFieldTypeIcon,
    getFieldTypeOptions,
    isPropertyItem,
  } from '$lib/services/config/editor/field-types';
  import {
    extractFieldset,
    getAvailableFieldsets,
    getExtractableItems,
    getFieldsetNames,
    resolveIncludes,
  } from '$lib/services/config/editor/fieldsets';
  import { moveListItemBy, moveListItemTo } from '$lib/services/config/editor/list';
  import { isFieldsetInclude } from '$lib/services/config/fieldsets';
  import { openNewTab } from '$lib/services/utils/window';

  /**
   * @import { FieldNode } from '$lib/services/config/editor/field-types';
   */

  /**
   * @typedef {object} Props
   * @property {Record<string, any>} holder Collection, collection file or singleton holding the
   * fields, a deep state, or an object giving those of a fieldset, see `getFieldsetHolder()`.
   * @property {Record<string, any>} config Configuration being edited, a deep state.
   * @property {string} [fieldsetName] Name of the fieldset the fields are in, if any.
   * @property {(name: string) => void} onOpenFieldset Function called to edit a fieldset included
   * in the fields.
   */

  /** @type {Props} */
  let { holder, config, fieldsetName, onOpenFieldset } = $props();

  /**
   * Node selected. Its item is a part of the holder, so it’s kept raw rather than proxied again.
   * @type {FieldNode | undefined}
   */
  let selected = $state.raw();
  let showAddDialog = $state(false);
  /**
   * Where the item being added goes, and whether it’s a variable type.
   * @type {{ parent: Record<string, any>, key: 'fields' | 'types' } | undefined}
   */
  let adding = $state.raw();
  let showExtractDialog = $state(false);
  /**
   * Items checked at first in the dialog moving fields to a fieldset.
   * @type {Record<string, any>[]}
   */
  let initialExtractedItems = $state.raw([]);

  const topNodes = $derived(getFieldChildren({ item: holder, isType: true }));
  // The location changes when the item moves, which the tree doesn’t know about
  const location = $derived(selected ? findFieldLocation(holder, selected.item) : undefined);
  // The single subfield of a List field has no list to be moved in
  const listLocation = $derived(location?.key === 'field' ? undefined : location);
  // The list holding the selected item, or the top-level one
  const currentList = $derived(listLocation ? listLocation.list : holder.fields);
  const isCurrentTypeList = $derived(listLocation?.key === 'types');
  // The properties of an SEO field aren’t fields, so they can’t go to a fieldset
  const extractableItems = $derived(
    getExtractableItems(currentList, isCurrentTypeList).filter(
      (item) => !isPropertyItem(listLocation?.parent ?? holder, item),
    ),
  );
  const availableFieldsets = $derived(
    adding
      ? getAvailableFieldsets(config, {
          list: getFieldListItems(adding.parent, adding.key),
          isType: adding.key === 'types',
          currentName: fieldsetName,
        })
      : [],
  );
  const childListKey = $derived(selected ? getChildListKey(selected) : undefined);
  const formId = $props.id();
  // Fields and variable types can be dragged within the list they’re in. The selection follows
  // the item, as it’s kept as the item itself
  const drag = createListDrag({ onMove: moveListItemTo });
  /* v8 ignore start -- only read once an item is selected */
  const selectedName = $derived(selected ? getItemLabel(selected.item) : '');
  const definitionName = $derived(selected ? getFieldDefinition(selected) : undefined);
  /* v8 ignore stop */
  /* v8 ignore start -- only read once an item in a list is selected, see `ListToolbar` */
  const siblingCount = $derived(listLocation ? listLocation.list.length : 0);
  /* v8 ignore stop */

  /**
   * Open the dialog adding an item to a list.
   * @param {Record<string, any>} parent Collection, file, field or variable type holding the list.
   * @param {'fields' | 'types'} key Key of the list.
   */
  const openAddDialog = (parent, key) => {
    adding = { parent, key };
    showAddDialog = true;
  };

  /**
   * Add an item to the list the dialog was opened for, and select it.
   * @param {Record<string, any>} newItem Field, variable type or fieldset include.
   */
  const addItem = (newItem) => {
    /* v8 ignore next -- the dialog is only opened along with `adding` */
    if (adding) {
      const { parent, key } = adding;

      selected = { item: addField(parent, key, newItem), isType: key === 'types' };
    }
  };

  /**
   * Open the dialog adding an item to the list holding the selected one, or to the top level.
   */
  const addSibling = () => {
    if (listLocation) {
      openAddDialog(listLocation.parent, listLocation.key);
    } else {
      openAddDialog(holder, 'fields');
    }
  };

  /**
   * Open the dialog adding a subfield or variable type to the selected item.
   */
  const addChild = () => {
    /* v8 ignore next -- the button is disabled unless the item can have children */
    if (selected && childListKey) {
      openAddDialog(selected.item, childListKey);
    }
  };

  /**
   * Open the dialog moving fields of the list the selected item is in to a new fieldset.
   */
  const openExtractDialog = () => {
    initialExtractedItems = extractableItems.filter((item) => item === selected?.item);
    showExtractDialog = true;
  };

  /**
   * Delete the selected item.
   */
  const deleteSelected = () => {
    /* v8 ignore next -- the button is disabled without a selection */
    if (selected) {
      removeField(holder, selected.item);
      selected = undefined;
    }
  };

  /**
   * Move the selected item up or down by one.
   * @param {-1 | 1} offset Where to move the item: `-1` up, `1` down.
   */
  const moveSelected = (offset) => {
    /* v8 ignore next -- the buttons are disabled unless the item is in a list */
    if (listLocation) {
      moveListItemBy(listLocation.list, listLocation.index, offset);
    }
  };
</script>

<div role="none" class="wrapper">
  <div role="none" class="tree">
    <ListToolbar
      ariaLabel={_('config_editor.fields')}
      index={listLocation ? listLocation.index : -1}
      length={siblingCount}
      canDelete={!!selected}
      deleteMessage={_('config_editor.delete_field_confirm', { values: { name: selectedName } })}
      onMove={moveSelected}
      onDelete={deleteSelected}
    >
      <Button variant="secondary" label={_('config_editor.add_field')} onclick={addSibling}>
        {#snippet startIcon()}
          <Icon name="add" />
        {/snippet}
      </Button>
      <Button
        variant="ghost"
        label={_(
          childListKey === 'types' ? 'config_editor.add_type' : 'config_editor.add_subfield',
        )}
        disabled={!selected || !childListKey}
        onclick={addChild}
      />
      <Button
        variant="ghost"
        iconic
        aria-label={_('config_editor.extract_fieldset')}
        tooltip={_('config_editor.extract_fieldset')}
        disabled={!extractableItems.length}
        onclick={openExtractDialog}
      >
        {#snippet startIcon()}
          <Icon name="stacks" />
        {/snippet}
      </Button>
    </ListToolbar>
    {#if topNodes.length}
      <Tree ariaLabel={_('config_editor.fields')}>
        {#each topNodes as node (node.item)}
          <FieldTreeItem
            {node}
            selectedItem={selected?.item}
            onSelectNode={(newNode) => {
              selected = newNode;
            }}
            {drag}
            list={holder.fields}
          />
        {/each}
      </Tree>
    {:else}
      <p>{_('config_editor.no_fields')}</p>
    {/if}
  </div>
  <div role="none" class="settings">
    {#if selected && definitionName}
      {@const { item, isType } = selected}
      {#key item}
        <h4>{selectedName}</h4>
        {#if isFieldsetInclude(item)}
          {#if getFieldsetNames(config).includes(item.include)}
            <p>{_('config_editor.fieldset_description')}</p>
            <div role="none">
              <Button
                variant="secondary"
                label={_('config_editor.edit_fieldset')}
                onclick={() => {
                  onOpenFieldset(item.include);
                }}
              />
            </div>
          {:else}
            <p>{_('config_editor.fieldset_missing')}</p>
          {/if}
        {:else}
          {#if !isType}
            {@const type = getFieldType(item)}
            {@const labelId = `${formId}-type-label`}
            {@const docsURL = getFieldTypeDocsURL(type)}
            <div role="none" class="type">
              <span role="none" id={labelId}>{_('config_editor.field_type')}</span>
              <Select
                aria-labelledby={labelId}
                value={type}
                onChange={(event) => {
                  // A field without a type stays without one until another type is chosen
                  if (event.detail.value !== type) {
                    changeFieldType(item, event.detail.value);
                  }
                }}
              >
                {#each getFieldTypeOptions(type) as option (option)}
                  <Option value={option} label={option} selected={type === option}>
                    {#snippet startIcon()}
                      <Icon name={getFieldTypeIcon(option)} />
                    {/snippet}
                  </Option>
                {/each}
              </Select>
              {#if docsURL}
                {@const docsLabel = _('config_editor.field_type_docs', { values: { type } })}
                <Button
                  variant="ghost"
                  iconic
                  aria-label={docsLabel}
                  tooltip={docsLabel}
                  onclick={() => {
                    openNewTab(docsURL);
                  }}
                >
                  {#snippet startIcon()}
                    <Icon name="help" />
                  {/snippet}
                </Button>
              {/if}
            </div>
          {/if}
          <SchemaForm
            {definitionName}
            target={item}
            exclude={getFieldTreeOptions({ item, isType })}
          />
        {/if}
      {/key}
    {/if}
  </div>
</div>

<AddFieldDialog
  bind:open={showAddDialog}
  isType={adding?.key === 'types'}
  siblings={resolveIncludes(config, adding && getFieldListItems(adding.parent, adding.key))}
  fieldsets={availableFieldsets}
  onAdd={({ name, label, type }) => {
    addItem(createField({ name, label, type, isType: adding?.key === 'types' }));
  }}
  onInclude={(name) => {
    addItem({ include: name });
  }}
/>

<ExtractFieldsetDialog
  bind:open={showExtractDialog}
  {config}
  items={extractableItems}
  initialItems={initialExtractedItems}
  onExtract={({ name, items }) => {
    const isType = isCurrentTypeList;

    selected = {
      item: extractFieldset(config, { name, list: currentList, items, isType }),
      isType,
    };
  }}
/>

<style>
  .wrapper {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    gap: 24px;
  }

  .tree {
    display: flex;
    flex: 0 1 320px;
    flex-direction: column;
    gap: 8px;
    min-width: 240px;
  }

  .settings {
    display: flex;
    flex: 1 1 400px;
    flex-direction: column;
    gap: 16px;
    min-width: 0;

    h4 {
      margin: 0;
      font-size: var(--sui-font-size-default);
    }
  }

  .type {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }
</style>
