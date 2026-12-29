<!--
  @component
  A dropdown list in the configuration editor moving the selected item to another group, e.g. a
  field to another field group, or a collection to another collection group.
-->
<script>
  import { Option, Select } from '@sveltia/ui';

  import { getItemLabel } from '$lib/services/config/editor/collections';

  /**
   * @typedef {object} Props
   * @property {string} label Label shown next to the list.
   * @property {Record<string, any>[]} groups Groups the item can be moved to.
   * @property {Record<string, any>} [current] Group the item is in, if any.
   * @property {string} [noneLabel] Label of the choice taking the item out of its group. If
   * omitted, there’s no such choice.
   * @property {(group: Record<string, any> | undefined) => void} onMove Function called to move the
   * item to a group, or out of its group.
   */

  /** @type {Props} */
  let { label, groups, current, noneLabel, onMove } = $props();

  const labelId = $props.id();
  // A group is told by its position, as its name may be missing or repeated while it’s edited
  const value = $derived(current ? String(groups.indexOf(current)) : '');
</script>

<div role="none" class="group">
  <span role="none" id={labelId}>{label}</span>
  <Select
    aria-labelledby={labelId}
    {value}
    onChange={(event) => {
      // The list also reports its value as it opens, which must not move the item
      if (event.detail.value !== value) {
        onMove(groups[Number(event.detail.value || -1)]);
      }
    }}
  >
    {#if noneLabel}
      <Option value="" label={noneLabel} selected={!current} />
    {/if}
    {#each groups as group, index (group)}
      <Option value={String(index)} label={getItemLabel(group)} selected={group === current} />
    {/each}
  </Select>
</div>

<style>
  .group {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }
</style>
