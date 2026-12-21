<script>
  import { _ } from '@sveltia/i18n';
  import { ResizableHandle, ResizablePane, ResizablePaneGroup } from '@sveltia/ui';

  import { hasOverlay } from '$lib/services/app/navigation';
  import { getSidebarWidth, saveSidebarWidth } from '$lib/services/app/ui-settings';
  import { env } from '$lib/services/user/env.svelte';

  /**
   * @import { Snippet } from 'svelte';
   */

  /**
   * @typedef {object} Props
   * @property {string} [class] CSS class name on the button.
   * @property {string} [uiSettingsKey] Key for storing UI settings in IndexedDB. If not provided,
   * the sidebar width will not be persisted.
   * @property {Snippet} [primarySidebar] Primary sidebar content.
   * @property {Snippet} [main] Main content.
   */

  /** @type {Props & Record<string, any>} */
  let {
    class: className = '',
    uiSettingsKey = undefined,
    primarySidebar = undefined,
    main = undefined,
    ...rest
  } = $props();

  /** @type {HTMLElement | undefined} */
  let container = $state();
  /** @type {number | undefined} */
  let sidebarWidth = $state();

  /**
   * Restore the sidebar width from the UI settings, or use the default width if not set.
   */
  const restoreSidebarWidth = async () => {
    if (!uiSettingsKey) return;

    sidebarWidth = await getSidebarWidth(uiSettingsKey);
  };

  /**
   * Save the sidebar width to the UI settings.
   * @param {number} percent Sidebar width as a percentage of the container’s width.
   */
  const onResize = async (percent) => {
    // The panes are only shown once the width has been restored, which takes a settings key, and
    // the container is there by then
    const { clientWidth } = /** @type {HTMLElement} */ (container);

    await saveSidebarWidth(
      /** @type {string} */ (uiSettingsKey),
      Math.round(clientWidth * (percent / 100)),
    );
  };

  $effect.pre(() => {
    void [hasOverlay.current];

    // `ResizablePaneGroup` doesn’t work well when the container is inert, so we need to wait until
    // the overlay is actually gone before restoring the sidebar width.
    window.requestAnimationFrame(() => {
      if (!hasOverlay.current) {
        restoreSidebarWidth();
      }
    });
  });
</script>

<div
  role="group"
  id="page-container"
  class="outer {className}"
  inert={hasOverlay.current}
  {...rest}
  bind:this={container}
>
  {#if env.isSmallScreen || !primarySidebar || !main}
    {@render primarySidebar?.()}
    {@render main?.()}
  {:else if sidebarWidth !== undefined}
    <ResizablePaneGroup
      onResize={({ sizes }) => {
        onResize(sizes[0]);
      }}
    >
      <ResizablePane defaultSize="{sidebarWidth}px" minSize="160px" maxSize="480px">
        {@render primarySidebar()}
      </ResizablePane>
      <ResizableHandle ariaLabel={_('primary_sidebar')} />
      <ResizablePane>
        {@render main()}
      </ResizablePane>
    </ResizablePaneGroup>
  {/if}
</div>

<style>
  .outer {
    flex: auto;
    display: flex;
    overflow: hidden;

    &[inert] {
      display: none;
    }

    :global {
      .primary-sidebar {
        display: flex;
        flex-direction: column;
        flex: none;
        overflow-y: auto;
        height: 100%;

        @media (width < 768px) {
          flex: auto;
          width: auto;
          background-color: var(--sui-color-background);
        }

        /* Mobile header */
        header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 0 10px;
          height: var(--sui-toolbar-primary-size);

          h2 {
            padding: 0 10px;
            font-size: var(--sui-font-size-xl);
          }
        }

        .sui.search-bar {
          margin-inline: 12px;
          --sui-textbox-background-color: var(--sui-color-background-tertiary);
        }

        [role='radiogroup'] {
          width: 100%;
        }

        [role='listbox'] {
          margin: 8px;
          border-width: 0;
          background-color: transparent;

          button {
            display: flex;
            justify-content: flex-start;
            border-radius: var(--sui-control-md-border-radius);
            width: 100%;
            text-align: start;

            @media (pointer: coarse) {
              height: 48px;
            }

            &:not(:first-child) {
              margin-top: 4px;
            }

            &:not(:focus) {
              border-color: transparent;
            }

            span {
              flex: none;
            }

            .label {
              flex: auto;
              overflow: hidden;
            }

            .icon {
              transition: color 200ms;
            }

            .icon.check {
              display: none;
            }

            .count {
              padding: 2px;
              color: var(--sui-color-text-tertiary);
              font-size: var(--sui-font-size-sm);
              transition: color 200ms;
            }
          }

          [role='option'][aria-selected='true'] {
            color: var(--sui-color-text-strong);
            background-color: var(--sui-color-background-selected);

            .count {
              color: var(--sui-color-text-strong);
            }
          }

          [role='option'].dragover {
            color: var(--cms-highlight-text-color) !important;
            background-color: var(--cms-highlight-color) !important;

            .count {
              color: inherit;
            }
          }
        }

        /* Styled like the listbox above, so the two sidebars look alike */
        [role='tree'] {
          margin: 8px;
          border-width: 0;
          background-color: transparent;

          /* No item can expand, so the space kept for the chevrons is dropped */
          &.flat .chevron.placeholder {
            display: none;
          }

          [role='treeitem'] {
            > .row {
              border-radius: var(--sui-control-md-border-radius);

              @media (pointer: coarse) {
                min-height: 48px;
              }

              .icon {
                flex: none;
                transition: color 200ms;
              }

              .count {
                flex: none;
                padding: 2px;
                color: var(--sui-color-text-tertiary);
                font-size: var(--sui-font-size-sm);
                transition: color 200ms;
              }
            }

            &[aria-selected='true'] > .row .count {
              color: var(--sui-color-text-strong);
            }

            &.dragover > .row {
              color: var(--cms-highlight-text-color) !important;
              background-color: var(--cms-highlight-color) !important;

              .count {
                color: inherit;
              }
            }
          }
        }

        .sui.divider {
          margin: 8px 0;
        }
      }
    }
  }
</style>
