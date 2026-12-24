<!--
  @component
  The toolbar of a list in the configuration editor: the controls adding items, given by the list,
  followed by buttons moving the selected item up or down, unless the order of the list doesn’t
  matter, and deleting it once confirmed.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Button, ButtonGroup, ConfirmationDialog, Icon, Toolbar } from '@sveltia/ui';

  /**
   * @import { Snippet } from 'svelte';
   */

  /**
   * @typedef {object} Props
   * @property {string} ariaLabel Accessible name of the toolbar.
   * @property {Snippet} [children] Controls adding items, shown first.
   * @property {number} [index] Index of the selected item in the list, or `-1` if no item is
   * selected, or the selected one can’t be moved.
   * @property {number} [length] Number of items in the list.
   * @property {boolean} canDelete Whether an item is selected, which can be deleted.
   * @property {string} deleteMessage Question asked before the selected item is deleted.
   * @property {string} [deleteDescriptionId] ID of the element describing the Delete button, e.g.
   * telling why the selected item can’t be deleted.
   * @property {(offset: -1 | 1) => void} [onMove] Function called to move the selected item up
   * (`-1`) or down (`1`). If omitted, there are no buttons moving the item.
   * @property {() => void} onDelete Function called to delete the selected item, once confirmed.
   */

  /** @type {Props} */
  let {
    ariaLabel,
    children,
    index = -1,
    length = 0,
    canDelete,
    deleteMessage,
    deleteDescriptionId,
    onMove,
    onDelete,
  } = $props();

  let showDeleteDialog = $state(false);
</script>

<!-- The buttons that don’t fit in a narrow column go to another line -->
<Toolbar {ariaLabel} wrap>
  {@render children?.()}
  <!-- Moved to another line together -->
  <ButtonGroup>
    {#if onMove}
      <Button
        variant="ghost"
        iconic
        aria-label={_('move_up')}
        disabled={index < 1}
        onclick={() => onMove(-1)}
      >
        {#snippet startIcon()}
          <Icon name="arrow_upward" />
        {/snippet}
      </Button>
      <Button
        variant="ghost"
        iconic
        aria-label={_('move_down')}
        disabled={index === -1 || index >= length - 1}
        onclick={() => onMove(1)}
      >
        {#snippet startIcon()}
          <Icon name="arrow_downward" />
        {/snippet}
      </Button>
    {/if}
    <Button
      variant="ghost"
      iconic
      aria-label={_('delete')}
      aria-describedby={deleteDescriptionId}
      disabled={!canDelete}
      onclick={() => {
        showDeleteDialog = true;
      }}
    >
      {#snippet startIcon()}
        <Icon name="delete" />
      {/snippet}
    </Button>
  </ButtonGroup>
</Toolbar>

<ConfirmationDialog
  bind:open={showDeleteDialog}
  title={_('delete')}
  okLabel={_('delete')}
  onOk={onDelete}
>
  {deleteMessage}
</ConfirmationDialog>
