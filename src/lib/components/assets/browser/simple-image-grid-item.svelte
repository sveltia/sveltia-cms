<script>
  import { _ } from '@sveltia/i18n';
  import { Button, Icon, Option } from '@sveltia/ui';

  /**
   * @import { Snippet } from 'svelte';
   * @import { Attachment } from 'svelte/attachments';
   * @import { ViewType } from '$lib/types/private';
   */

  /**
   * @typedef {object} Props
   * @property {string} value The `value` attribute of the option.
   * @property {string} ariaLabel Accessible name of the option, typically the file name or the
   * image description. The tile only shows a preview and a caption that isn’t part of the button’s
   * text, so without this the option would be nameless.
   * @property {string} [description] Accessible description of the option, e.g. the text a search
   * found it by.
   * @property {boolean} selected Whether the option is selected.
   * @property {ViewType} [viewType] View type.
   * @property {boolean} multiple Whether to allow selecting multiple assets.
   * @property {(event: CustomEvent) => void} onChange Custom `Change` event handler.
   * @property {() => void} [onEdit] Called when the Edit button is clicked. There is no such button
   * without it.
   * @property {Snippet} [overlay] Controls placed over the preview, e.g. a button to play a video,
   * which can’t be in the option itself. Only the buttons in it take clicks.
   * @property {Snippet} children Slot content.
   */

  /** @type {Props} */
  let {
    value,
    ariaLabel,
    description = undefined,
    selected,
    viewType = 'grid',
    multiple,
    onChange,
    onEdit = undefined,
    overlay = undefined,
    children,
  } = $props();

  /**
   * Keep the Enter and Space keys pressed on a button next to the option from the list box, which
   * would take them as a selection. The list box listens right on its element, so a delegated
   * handler would be too late.
   * @type {Attachment<HTMLElement>}
   */
  const keepKeys = (element) => {
    /**
     * Stop the event if it’s a key that clicks the button.
     * @param {KeyboardEvent} event Event.
     */
    const onKeyDown = (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.stopPropagation();
      }
    };

    element.addEventListener('keydown', onKeyDown);

    return () => {
      element.removeEventListener('keydown', onKeyDown);
    };
  };
</script>

<div
  role="none"
  class={['wrapper', viewType, { editable: !!onEdit, overlaid: !!overlay, multiple }]}
>
  <Option
    label=""
    aria-label={ariaLabel}
    aria-description={description}
    {value}
    {selected}
    {onChange}
  >
    {#snippet startIcon()}
      {#if multiple}
        <span role="none" class="icon check-background">
          <Icon name="check" class="icon check" />
        </span>
      {/if}
    {/snippet}
    {@render children?.()}
  </Option>
  {#if overlay}
    <div role="none" class="overlay" {@attach keepKeys}>
      {@render overlay()}
    </div>
  {/if}
  {#if onEdit}
    <!-- An option can’t have a button in it, so it’s placed next to the option -->
    <div role="none" class="actions" {@attach keepKeys}>
      <Button
        variant="secondary"
        size="small"
        iconic
        aria-label={_('edit_x', { values: { name: ariaLabel } })}
        onclick={() => {
          onEdit();
        }}
      >
        {#snippet startIcon()}
          <Icon name="edit" />
        {/snippet}
      </Button>
    </div>
  {/if}
</div>

<style>
  .wrapper {
    display: contents;

    &:is(.editable, .overlaid) {
      display: block;
      position: relative;
    }

    :global {
      [role='option'] {
        position: relative;

        & > .icon.check {
          display: none;
        }

        &[aria-selected='false'] {
          .check-background {
            border-color: var(--sui-checkbox-border-color);
            background-color: var(--sui-checkbox-background-color);

            .icon {
              display: none;
            }
          }
        }

        &[aria-selected='true'] {
          .check-background {
            border-color: var(--sui-color-accent-border);
            color: var(--sui-color-on-accent);
            background-color: var(--sui-color-accent);
          }
        }

        .check-background {
          display: flex;
          justify-content: center;
          align-items: center;
          border-width: 1px;
          border-radius: var(--sui-checkbox-border-radius);
          width: 20px;
          height: 20px;
          pointer-events: none;

          .icon {
            color: inherit !important;
            font-size: 20px;
          }
        }
      }
    }

    .actions,
    .overlay {
      position: absolute;
      z-index: 1;
      pointer-events: none;

      :global(button) {
        pointer-events: auto;
      }
    }

    .overlay {
      /* Cover the square preview, which comes after the padding of the option */
      inset-block-start: 4px;
      inset-inline-start: 4px;
      aspect-ratio: 1 / 1;
    }

    &.grid {
      .overlay {
        inset-inline-end: 4px;
      }

      .actions {
        /* Cover the square preview */
        inset-block-start: 4px;
        inset-inline: 4px;
        display: flex;
        justify-content: flex-end;
        align-items: flex-end;
        padding: 4px;
        aspect-ratio: 1 / 1;
      }

      :global {
        .check-background {
          position: absolute;
          inset-block-start: 8px;
          inset-inline-start: 8px;
          z-index: 1;
        }
      }
    }

    &.list {
      .overlay {
        width: 64px;
      }

      /* The checkbox with its margin and the gap come first */
      &.multiple .overlay {
        inset-inline-start: 56px;
      }

      .actions {
        inset-block: 0;
        inset-inline-end: 8px;
        display: flex;
        align-items: center;
      }

      &.editable :global([role='option']) {
        /* Leave room for the button */
        padding-inline-end: 40px;
      }

      :global {
        .check-background {
          margin-inline-start: 16px;
        }
      }
    }
  }
</style>
