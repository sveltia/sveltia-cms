<!--
  @component
  The fields of a collection, collection file or singleton, as a tree in which fields and the
  variable types of List and Object fields can be added, reordered and deleted, along with the
  settings of the one selected. A fieldset can be included instead of a field, and fields can be
  moved to a new fieldset. The fields of a collection, collection file or singleton, and those of
  an Object or List field or a variable type, can be put in field groups, which are shown as the
  children of their holder in the tree. The toolbar of the tree groups the top-level fields; the
  fields of the selected item, or those of the holder of a selected nested group, are grouped from
  the settings. Deleting a field leaves its values in the content files.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Button, ConfirmationDialog, Icon, NumberInput, Option, Select, Tree } from '@sveltia/ui';

  import AddFieldDialog from '$lib/components/admin/config-editor/add-field-dialog.svelte';
  import AddItemDialog from '$lib/components/admin/config-editor/add-item-dialog.svelte';
  import ConditionInput from '$lib/components/admin/config-editor/condition-input.svelte';
  import ExtractFieldsetDialog from '$lib/components/admin/config-editor/extract-fieldset-dialog.svelte';
  import FieldTreeItem from '$lib/components/admin/config-editor/field-tree-item.svelte';
  import ListToolbar from '$lib/components/admin/config-editor/list-toolbar.svelte';
  import OptionRow from '$lib/components/admin/config-editor/option-row.svelte';
  import SchemaForm from '$lib/components/admin/config-editor/schema-form.svelte';
  import { getItemLabel } from '$lib/services/config/editor/collections';
  import { createListDrag } from '$lib/services/config/editor/drag.svelte';
  import {
    addField,
    addFieldGroup,
    checkNewFieldGroupName,
    findFieldLocation,
    findOwnFieldGroup,
    getChildListKey,
    getFieldAddParent,
    getFieldGroupItems,
    getFieldTreeOptions,
    getNestedGroupingHolder,
    getSiblingItems,
    getTopFieldList,
    getTopFieldNodes,
    groupFields,
    hasFieldGroups,
    moveFieldToGroup,
    removeEmptyFieldLists,
    removeField,
    ungroupFields,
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
    closesFieldsetLoop,
    extractFieldset,
    getAvailableFieldsets,
    getExtractableItems,
    getFieldsetNames,
    resolveIncludes,
  } from '$lib/services/config/editor/fieldsets';
  import { moveListItemBy, moveListItemTo } from '$lib/services/config/editor/list';
  import { setNestedOptionValue } from '$lib/services/config/editor/nested-options';
  import {
    isFieldsetInclude,
    MAX_FIELDSET_DEPTH,
    MIN_FIELDSET_DEPTH,
  } from '$lib/services/config/fieldset-include';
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
   * @property {boolean} [optional] Whether the holder can do without fields, like an index file, so
   * the options are removed once their last item is.
   * @property {string} [emptyMessage] Message shown without any field. Default: “There are no
   * fields.”.
   */

  /** @type {Props} */
  let { holder, config, fieldsetName, onOpenFieldset, optional = false, emptyMessage } = $props();

  /**
   * The `max_depth` option given to a new include that closes a loop, which has to have one.
   */
  const DEFAULT_FIELDSET_DEPTH = 3;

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
  let showGroupDialog = $state(false);
  /**
   * Whether the dialog adds a group, rather than putting the fields in their first one. Kept as
   * the dialog opens, as grouping the fields would change it while the dialog closes.
   */
  let addingGroup = $state(false);
  /**
   * Holder whose fields the group dialogs act on, kept as a dialog opens.
   * @type {Record<string, any> | undefined}
   */
  let groupingHolder = $state.raw();
  let showUngroupDialog = $state(false);

  const grouped = $derived(hasFieldGroups(holder));
  const topNodes = $derived(getTopFieldNodes(holder));
  const topList = $derived(getTopFieldList(holder));
  // The location changes when the item moves, which the tree doesn’t know about
  const location = $derived(selected ? findFieldLocation(holder, selected.item) : undefined);
  // The single subfield of a List field has no list to be moved in
  const listLocation = $derived(location?.key === 'field' ? undefined : location);
  // The list holding the selected item, or the top-level one, or the fields of the selected group.
  // Nothing can be extracted from the list of groups
  const currentList = $derived.by(() => {
    if (selected?.isGroup) {
      return selected.item.fields ?? [];
    }

    if (listLocation) {
      return listLocation.list;
    }

    return grouped ? [] : holder.fields;
  });
  const isCurrentTypeList = $derived(listLocation?.key === 'types');
  // The properties of an SEO field aren’t fields, so they can’t go to a fieldset
  const extractableItems = $derived(
    getExtractableItems(currentList, isCurrentTypeList).filter(
      (item) => !isPropertyItem(listLocation?.parent ?? holder, item),
    ),
  );
  // What a new item is added next to. The names of the fields must be unique across the groups
  const addingSiblings = $derived(adding && getSiblingItems(holder, adding.parent, adding.key));
  const availableFieldsets = $derived(
    adding
      ? getAvailableFieldsets(config, {
          list: addingSiblings,
          isType: adding.key === 'types',
          currentName: fieldsetName,
          // The `fields` of the holder are those of the fieldset itself
          isTopLevel: adding.parent === holder && adding.key === 'fields',
        })
      : [],
  );
  const childListKey = $derived(selected ? getChildListKey(selected) : undefined);
  // The group a selected field is in, which it can be moved out of, along with the other groups of
  // the holder
  const ownGroup = $derived.by(() => {
    const own =
      selected && !selected.isGroup ? findOwnFieldGroup(holder, selected.item) : undefined;

    return own && { ...own, groups: getFieldGroupItems(own.holder) };
  });
  // A fieldset is included in a list of fields, so its own fields can’t be grouped
  const canGroup = $derived(fieldsetName === undefined);
  // What the group actions in the settings apply to, besides those of the top level in the toolbar
  const nestedHolder = $derived(getNestedGroupingHolder(holder, selected));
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
   * Open the dialog adding an item to a list. A field added to a holder with field groups goes in
   * its last group.
   * @param {Record<string, any>} parent Collection, file, field, variable type or field group.
   * @param {'fields' | 'types'} key Key of the list.
   */
  const openAddDialog = (parent, key) => {
    adding = { parent: getFieldAddParent(parent, key), key };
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
   * Open the dialog adding a field to the selected field group, or to the list holding the selected
   * item, or to the top level, which is the last group if the fields are grouped.
   */
  const addSibling = () => {
    if (selected?.isGroup) {
      openAddDialog(selected.item, 'fields');
    } else if (listLocation) {
      openAddDialog(listLocation.parent, /** @type {'fields' | 'types'} */ (listLocation.key));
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
   * Open the dialog putting the fields of a holder in a field group, or adding a group to it.
   * @param {Record<string, any>} target Holder of the fields.
   */
  const openGroupDialog = (target) => {
    addingGroup = hasFieldGroups(target);
    groupingHolder = target;
    showGroupDialog = true;
  };

  /**
   * Open the dialog taking the fields of a holder out of their field groups.
   * @param {Record<string, any>} target Holder of the fields.
   */
  const openUngroupDialog = (target) => {
    groupingHolder = target;
    showUngroupDialog = true;
  };

  /**
   * Delete the selected item.
   */
  const deleteSelected = () => {
    /* v8 ignore next -- the button is disabled without a selection */
    if (selected) {
      removeField(holder, selected.item);
      selected = undefined;

      if (optional) {
        removeEmptyFieldLists(holder);
      }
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
      deleteMessage={_(
        selected?.isGroup
          ? 'config_editor.delete_field_group_confirm'
          : 'config_editor.delete_field_confirm',
        { values: { name: selectedName } },
      )}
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
      {#if canGroup}
        {const groupLabel = $derived(
          _(grouped ? 'config_editor.add_field_group' : 'config_editor.group_fields'),
        )}
        <Button
          variant="ghost"
          iconic
          aria-label={groupLabel}
          tooltip={groupLabel}
          onclick={() => {
            openGroupDialog(holder);
          }}
        >
          {#snippet startIcon()}
            <Icon name="tab" />
          {/snippet}
        </Button>
        {#if grouped}
          <Button
            variant="ghost"
            iconic
            aria-label={_('config_editor.ungroup_fields')}
            tooltip={_('config_editor.ungroup_fields')}
            onclick={() => {
              openUngroupDialog(holder);
            }}
          >
            {#snippet startIcon()}
              <Icon name="tab_close" />
            {/snippet}
          </Button>
        {/if}
      {/if}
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
            list={topList}
          />
        {/each}
      </Tree>
    {:else}
      <p>{emptyMessage ?? _('config_editor.no_fields')}</p>
    {/if}
  </div>
  <div role="none" class="settings">
    {#if selected && definitionName}
      {const { item, isType } = $derived(selected)}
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
          <!-- A leftover value is shown too, so it can be removed -->
          {#if 'max_depth' in item || closesFieldsetLoop(config, item.include, fieldsetName)}
            {const labelId = $derived(`${formId}-max-depth-label`)}
            {const descriptionId = $derived(`${formId}-max-depth-description`)}
            <div role="none">
              <OptionRow name="max_depth" {labelId}>
                <NumberInput
                  aria-labelledby={labelId}
                  aria-describedby={descriptionId}
                  min={MIN_FIELDSET_DEPTH}
                  max={MAX_FIELDSET_DEPTH}
                  fractional={false}
                  bind:value={
                    () => (typeof item.max_depth === 'number' ? item.max_depth : undefined),
                    (value) => {
                      // Don’t remove a value of another type just because it’s shown as empty
                      if (value !== undefined || typeof item.max_depth === 'number') {
                        setNestedOptionValue(item, [], 'max_depth', value);
                      }
                    }
                  }
                />
              </OptionRow>
              <p id={descriptionId}>{_('config_editor.fieldset_max_depth_description')}</p>
            </div>
          {/if}
        {:else}
          {#if !isType && !selected.isGroup}
            {const type = $derived(getFieldType(item))}
            {const labelId = $derived(`${formId}-type-label`)}
            {const docsURL = $derived(getFieldTypeDocsURL(type))}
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
                {const docsLabel = $derived(
                  _('config_editor.field_type_docs', { values: { type } }),
                )}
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
          {#if ownGroup && ownGroup.groups.length > 1}
            {const labelId = $derived(`${formId}-group-label`)}
            <div role="none" class="type">
              <span role="none" id={labelId}>{_('config_editor.field_group')}</span>
              <Select
                aria-labelledby={labelId}
                value={ownGroup.group.name}
                onChange={(event) => {
                  moveFieldToGroup(ownGroup.holder, item, event.detail.value);
                }}
              >
                {#each ownGroup.groups as group (group)}
                  <Option
                    value={group.name}
                    label={getItemLabel(group)}
                    selected={group === ownGroup.group}
                  />
                {/each}
              </Select>
            </div>
          {/if}
          {#if nestedHolder}
            {const nestedGrouped = $derived(hasFieldGroups(nestedHolder))}
            <!-- Named after the holder, to tell these buttons from those of the toolbar -->
            <div role="group" aria-label={getItemLabel(nestedHolder)} class="group-actions">
              <!-- The heading names the holder unless one of its groups is selected -->
              {#if selected.isGroup}
                <span role="none">{getItemLabel(nestedHolder)}</span>
              {/if}
              <Button
                variant="secondary"
                label={_(
                  nestedGrouped ? 'config_editor.add_field_group' : 'config_editor.group_fields',
                )}
                onclick={() => {
                  openGroupDialog(nestedHolder);
                }}
              >
                {#snippet startIcon()}
                  <Icon name="tab" />
                {/snippet}
              </Button>
              {#if nestedGrouped}
                <Button
                  variant="ghost"
                  label={_('config_editor.ungroup_fields')}
                  onclick={() => {
                    openUngroupDialog(nestedHolder);
                  }}
                >
                  {#snippet startIcon()}
                    <Icon name="tab_close" />
                  {/snippet}
                </Button>
              {/if}
            </div>
          {/if}
          <SchemaForm {definitionName} target={item} exclude={getFieldTreeOptions(selected)} />
          {#if !isType && !selected.isGroup}
            <ConditionInput {config} {holder} field={item} />
          {/if}
        {/if}
      {/key}
    {/if}
  </div>
</div>

<AddFieldDialog
  bind:open={showAddDialog}
  isType={adding?.key === 'types'}
  siblings={resolveIncludes(config, addingSiblings)}
  fieldsets={availableFieldsets}
  onAdd={({ name, label, type }) => {
    addItem(createField({ name, label, type, isType: adding?.key === 'types' }));
  }}
  onInclude={(name) => {
    // Every new loop goes through the new include, so a depth on it is enough for the whole loop
    addItem(
      closesFieldsetLoop(config, name, fieldsetName)
        ? { include: name, max_depth: DEFAULT_FIELDSET_DEPTH }
        : { include: name },
    );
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

<AddItemDialog
  bind:open={showGroupDialog}
  title={_(addingGroup ? 'config_editor.add_field_group' : 'config_editor.group_fields')}
  okLabel={addingGroup ? undefined : _('config_editor.group')}
  checkName={(name) =>
    checkNewFieldGroupName(name, /** @type {Record<string, any>} */ (groupingHolder))}
  invalidNameKey="invalid_field"
  onAdd={({ name, label }) => {
    const target = /** @type {Record<string, any>} */ (groupingHolder);

    const group = addingGroup
      ? addFieldGroup(target, { name, label })
      : groupFields(target, { name, label });

    selected = { item: group, isType: false, isGroup: true };
  }}
/>

<ConfirmationDialog
  bind:open={showUngroupDialog}
  title={_('config_editor.ungroup_fields')}
  okLabel={_('config_editor.ungroup_fields')}
  onOk={() => {
    // The selected group goes away along with the others of its holder
    if (selected?.isGroup && findFieldLocation(holder, selected.item)?.parent === groupingHolder) {
      selected = undefined;
    }

    ungroupFields(/** @type {Record<string, any>} */ (groupingHolder));

    if (optional && groupingHolder === holder) {
      removeEmptyFieldLists(holder);
    }
  }}
>
  {_('config_editor.ungroup_fields_confirm')}
</ConfirmationDialog>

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
      font-size: var(--sui-font-size-md);
    }

    p {
      margin-block: 8px 0;
    }
  }

  .type,
  .group-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }
</style>
