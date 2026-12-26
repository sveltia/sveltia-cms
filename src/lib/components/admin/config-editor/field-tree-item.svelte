<!--
  @component
  A field or variable type in the field tree, along with its subfields or variable types, or a
  fieldset include, whose fields are defined elsewhere.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Icon, TreeItem } from '@sveltia/ui';

  // The component recursively renders itself for the children
  import FieldTreeItem from '$lib/components/admin/config-editor/field-tree-item.svelte';
  import { getItemLabel } from '$lib/services/config/editor/collections';
  import { getFieldChildList, getFieldChildren } from '$lib/services/config/editor/field-tree';
  import { getFieldType, getFieldTypeIcon } from '$lib/services/config/editor/field-types';
  import { isFieldsetInclude } from '$lib/services/config/fieldset-include';

  /**
   * @import { createListDrag } from '$lib/services/config/editor/drag.svelte';
   * @import { FieldNode } from '$lib/services/config/editor/field-types';
   */

  /**
   * @typedef {object} Props
   * @property {FieldNode} node Field or variable type to display.
   * @property {Record<string, any> | undefined} selectedItem Field or variable type selected.
   * @property {(node: FieldNode) => void} onSelectNode Called with the node the user selects.
   * @property {ReturnType<typeof createListDrag>} drag State of dragging items within their list.
   * @property {Record<string, any>[] | undefined} list List the item is in, or `undefined` for the
   * single subfield of a List field, which can’t be dragged.
   */

  /** @type {Props} */
  let { node, selectedItem, onSelectNode, drag, list } = $props();

  const { item, isType, isGroup = false } = $derived(node);
  const children = $derived(getFieldChildren(node));
  /**
   * Cancel a drag, so it doesn’t reach the item holding this one.
   * @param {DragEvent} event `dragstart` event.
   */
  const cancelDrag = (event) => {
    event.preventDefault();
    event.stopPropagation();
  };

  const childList = $derived(getFieldChildList(node));
  // The single subfield of a List field has no list to be moved in. Its drag is canceled, as it
  // would otherwise drag the List field holding it
  const dragProps = $derived(
    list ? drag.itemProps(list, list.indexOf(item)) : { ondragstart: cancelDrag },
  );

  // Open at first, and opened again when a child is added or removed, so a new one, which is
  // selected, can be seen even if the user has collapsed the item, e.g. by selecting it. The fields
  // of its field groups count too, as a field added to the holder goes in one of them. The value is
  // always `true`; reading the children only makes it start over when they change
  let expanded = $derived(
    children.map((child) => child.isGroup && getFieldChildren(child)).length >= 0,
  );
  const label = $derived(getItemLabel(item));
  const isInclude = $derived(isFieldsetInclude(item));
  const iconName = $derived.by(() => {
    if (isGroup) {
      return 'tab';
    }

    if (isInclude) {
      return 'stacks';
    }

    return isType ? 'category' : getFieldTypeIcon(getFieldType(item));
  });
</script>

{#snippet childItems()}
  {#each children as child (child.item)}
    <FieldTreeItem node={child} {selectedItem} {onSelectNode} {drag} list={childList} />
  {/each}
{/snippet}

{#snippet fieldType()}
  <span role="none" class="type">
    {#if isGroup}
      {_('config_editor.field_group')}
    {:else if isInclude}
      {_('config_editor.fieldset')}
    {:else}
      {getFieldType(item)}
    {/if}
  </span>
{/snippet}

<TreeItem
  {label}
  selected={selectedItem === item}
  bind:expanded
  items={children.length ? childItems : undefined}
  endIcon={isType && !isInclude ? undefined : fieldType}
  onSelect={() => {
    onSelectNode(node);
  }}
  {...dragProps}
>
  {#snippet startIcon()}
    <Icon name={iconName} />
  {/snippet}
</TreeItem>

<style>
  /* The icon shows the type, which is only read out as part of the item’s name */
  .type {
    position: absolute;
    overflow: hidden;
    clip-path: inset(50%);
    width: 1px;
    height: 1px;
    white-space: nowrap;
  }
</style>
