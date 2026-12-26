<script>
  import { _ } from '@sveltia/i18n';
  import { Dialog, Table, TableCell, TableRow } from '@sveltia/ui';

  import {
    NEXT_PAGE_SHORTCUT,
    PREVIOUS_PAGE_SHORTCUT,
    SAVE_SHORTCUT,
  } from '$lib/services/app/shortcuts';
  import { env } from '$lib/services/user/env.svelte';

  /**
   * @typedef {object} Props
   * @property {boolean} [open] Whether to open the dialog.
   * @property {() => void} [onClose] Custom `close` event handler.
   */

  /** @type {Props} */
  let { open = $bindable(false), onClose = undefined } = $props();

  const shortcuts = [
    { feature: 'view_content_library', keys: 'Alt+1' },
    { feature: 'view_asset_library', keys: 'Alt+2' },
    { feature: 'search', keys: 'Accel+F' },
    { feature: 'next_page', keys: NEXT_PAGE_SHORTCUT },
    { feature: 'previous_page', keys: PREVIOUS_PAGE_SHORTCUT },
    { feature: 'create_entry', keys: 'Accel+E' },
    { feature: 'save_entry', keys: SAVE_SHORTCUT },
    { feature: 'cancel_editing', keys: 'Escape' },
  ];
</script>

<Dialog
  title={_('keyboard_shortcuts')}
  size="small"
  bind:open
  showOk={false}
  showCancel={false}
  showClose={true}
  style="--sui-dialog-sm-content-max-height:auto"
  onClose={() => {
    onClose?.();
  }}
>
  <div role="none" class="wrapper">
    <Table ariaLabel={_('keyboard_shortcuts')}>
      {#each shortcuts as { feature, keys } (keys)}
        <TableRow>
          <TableCell class="feature">{_(`keyboard_shortcuts_.${feature}`)}</TableCell>
          <TableCell class="keys">
            {#each keys.split('+') as key (key)}
              <kbd>{key.replace('Accel', env.isMacOS ? '⌘' : 'Ctrl')}</kbd>
            {/each}
          </TableCell>
        </TableRow>
      {/each}
    </Table>
  </div>
</Dialog>

<style>
  .wrapper {
    display: contents;

    :global {
      .table-row {
        display: flex;
        align-items: center;
        gap: 16px;
        padding: 8px 0;
        border-top: 1px solid var(--sui-color-border-secondary);

        &:last-child {
          border-bottom: 1px solid var(--sui-color-border-secondary);
        }

        .feature {
          flex: auto;
        }

        .keys {
          display: flex;
          gap: 8px;
        }
      }
    }
  }

  kbd {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    box-sizing: border-box;
    border-color: var(--sui-color-accent-border);
    border-radius: var(--sui-border-radius-md);
    padding: 0 8px;
    height: 32px;
    min-width: 32px;
    background-color: var(--sui-color-background-tertiary);
    font-family: var(--sui-control-font-family);
    font-size: var(--sui-control-font-size);
    line-height: var(--sui-control-line-height);
  }
</style>
