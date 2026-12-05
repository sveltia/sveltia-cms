<!--
  @component
  The toolbar of a list in the configuration editor: the controls adding items, given by the list,
  followed by buttons moving the selected item up or down, and deleting it once confirmed.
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
   * @property {boolean} canMoveUp Whether the selected item can be moved up.
   * @property {boolean} canMoveDown Whether the selected item can be moved down.
   * @property {boolean} canDelete Whether an item is selected, which can be deleted.
   * @property {string} deleteMessage Question asked before the selected item is deleted.
   * @property {(offset: -1 | 1) => void} onMove Function called to move the selected item up
   * (`-1`) or down (`1`).
   * @property {() => void} onDelete Function called to delete the selected item, once confirmed.
   */

  /** @type {Props} */
  let { ariaLabel, children, canMoveUp, canMoveDown, canDelete, deleteMessage, onMove, onDelete } =
    $props();

  let showDeleteDialog = $state(false);
</script>

<!-- The buttons that don’t fit in a narrow column go to another line -->
<Toolbar {ariaLabel} wrap>
  {@render children?.()}
  <!-- Moved to another line together -->
  <ButtonGroup>
    <Button
      variant="ghost"
      iconic
      aria-label={_('move_up')}
      disabled={!canMoveUp}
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
      disabled={!canMoveDown}
      onclick={() => onMove(1)}
    >
      {#snippet startIcon()}
        <Icon name="arrow_downward" />
      {/snippet}
    </Button>
    <Button
      variant="ghost"
      iconic
      aria-label={_('delete')}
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
