<!--
  @component
  Edit options menu button, shared by repository assets and assets on external locations. The
  caller provides the handlers for the built-in Edit, Rename, Move and Replace items, and any extra
  items.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Divider, Menu, MenuButton, MenuItem } from '@sveltia/ui';

  /**
   * @import { Snippet } from 'svelte';
   */

  /**
   * @typedef {object} Props
   * @property {boolean} [readOnly] Whether every edit operation is unavailable, e.g. for an Open
   * Authoring contributor.
   * @property {boolean} [canEdit] Whether the asset can be edited.
   * @property {boolean} [canRename] Whether the asset can be renamed.
   * @property {boolean} [canReplace] Whether the asset can be replaced.
   * @property {boolean} [canMove] Whether the asset can be moved to another folder.
   * @property {() => void} [onEdit] Called when the Edit item is selected. The item is omitted
   * when this is not given, which means the location doesn’t support the operation at all, or it’s
   * turned off with an `asset_library` option.
   * @property {() => void} [onRename] Called when the Rename item is selected. Same as above.
   * @property {() => void} [onReplace] Called when the Replace item is selected. Same as above.
   * @property {() => void} [onMove] Called when the Move item is selected. Same as above.
   * @property {Snippet} [extraItems] Items placed at the top of the menu.
   * @property {Snippet} [moreItems] Items placed at the bottom of the menu, after a divider.
   */

  /** @type {Props} */
  let {
    readOnly = false,
    canEdit = false,
    canRename = false,
    canReplace = false,
    canMove = false,
    onEdit = undefined,
    onRename = undefined,
    onReplace = undefined,
    onMove = undefined,
    extraItems = undefined,
    moreItems = undefined,
  } = $props();
</script>

<MenuButton variant="ghost" iconic popupPosition="bottom-right" aria-label={_('show_edit_options')}>
  {#snippet popup()}
    <Menu ariaLabel={_('edit_options')}>
      {@render extraItems?.()}
      {#if onEdit}
        <MenuItem
          variant="ghost"
          label={_('edit')}
          aria-label={_('edit_asset')}
          disabled={readOnly || !canEdit}
          onclick={onEdit}
        />
      {/if}
      {#if onRename}
        <MenuItem
          variant="ghost"
          label={_('rename')}
          aria-label={_('rename_asset')}
          disabled={readOnly || !canRename}
          onclick={onRename}
        />
      {/if}
      {#if onMove}
        <MenuItem
          variant="ghost"
          label={_('move')}
          aria-label={_('move_asset')}
          disabled={readOnly || !canMove}
          onclick={onMove}
        />
      {/if}
      {#if onReplace}
        <MenuItem
          variant="ghost"
          label={_('replace')}
          aria-label={_('replace_asset')}
          disabled={readOnly || !canReplace}
          onclick={onReplace}
        />
      {/if}
      {#if moreItems}
        <Divider />
        {@render moreItems()}
      {/if}
    </Menu>
  {/snippet}
</MenuButton>
