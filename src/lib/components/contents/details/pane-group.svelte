<!--
  @component
  The editor panes of a file of an entry: one, or two side by side with a handle to resize them and
  a button to swap them.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import {
    Button,
    Group,
    Icon,
    ResizableHandle,
    ResizablePane,
    ResizablePaneGroup,
    Spacer,
  } from '@sveltia/ui';

  import PaneBody from '$lib/components/contents/details/pane-body.svelte';
  import PaneHeader from '$lib/components/contents/details/pane-header.svelte';
  import { getEntryDraftContext } from '$lib/services/contents/draft/state.svelte';
  import {
    getPaneLabel,
    getPaneSizes,
    getPaneSplit,
    savePaneSplit,
  } from '$lib/services/contents/editor/panes';
  import { afterPendingFieldUpdates } from '$lib/services/contents/editor/pending';
  import {
    attachPreviewFullscreen,
    fullscreenPaneId,
    isPreviewFullscreenAvailable,
  } from '$lib/services/contents/editor/preview-fullscreen.svelte';

  /**
   * @import { EntryEditorPane } from '$lib/types/private';
   */

  /**
   * @typedef {object} Props
   * @property {{ current: ?EntryEditorPane }} firstPane First pane’s mode and locale.
   * @property {{ current: ?EntryEditorPane }} secondPane Second pane’s mode and locale.
   * @property {string | undefined} paneStateKey Key the pane sizes are saved under.
   * @property {string} [idSuffix] Suffix of the element IDs, which tells the panes of the files of
   * an entry apart.
   * @property {boolean} [hidden] Whether the panes are those of a file not currently shown.
   */

  const entryDraft = getEntryDraftContext();

  /** @type {Props} */
  let { firstPane, secondPane, paneStateKey, idSuffix = '', hidden = false } = $props();

  /**
   * Width of the first pane in pixels, used to place the pane swap button over the gutter between
   * the panes. The button sits next to the resize handle rather than inside it: the handle is a
   * focusable `separator`, and a button nested in it is an interactive control inside another one.
   * @type {number}
   */
  let firstPaneWidth = $state(0);
  /** @type {HTMLElement | undefined} */
  let firstPaneContentArea = $state();
  /** @type {HTMLElement | undefined} */
  let secondPaneContentArea = $state();

  const [firstPaneSize, secondPaneSize, minPaneSize] = $derived(
    getPaneSizes({
      firstPane: firstPane.current,
      secondPane: secondPane.current,
      split: getPaneSplit(paneStateKey),
    }),
  );

  /**
   * Swap the panes.
   */
  const swapPanes = () => {
    afterPendingFieldUpdates(() => {
      [firstPane.current, secondPane.current] = [secondPane.current, firstPane.current];
    });
  };
</script>

{#snippet pane(
  /** @type {'first' | 'second'} */ position,
  /** @type {EntryEditorPane} */ { locale, mode },
)}
  {const thisPane = $derived(position === 'first' ? firstPane : secondPane)}
  {const thatPane = $derived(position === 'first' ? secondPane : firstPane)}
  {const paneId = $derived(`${position}-pane-header${idSuffix}`)}
  {const fullscreen = $derived(fullscreenPaneId.current === paneId)}
  <!-- A non-modal `<dialog>` is just a box, until it’s shown as a modal in fullscreen mode. Until
    then, it’s an unnamed `group`, which screen readers pass over -->
  <dialog
    open
    class="pane-wrapper"
    role={fullscreen ? undefined : 'group'}
    aria-label={fullscreen ? getPaneLabel({ locale, mode }) : undefined}
    {@attach attachPreviewFullscreen({
      paneId,
      /**
       * Check whether the pane can be in fullscreen mode.
       * @returns {boolean} Result.
       */
      isAvailable: () =>
        !hidden && isPreviewFullscreenAvailable(entryDraft.current, thisPane.current),
    })}
  >
    <Group
      class="pane"
      ariaLabel={getPaneLabel({ locale, mode })}
      data-locale={locale}
      data-mode={mode}
    >
      <PaneHeader id={paneId} {thisPane} {thatPane} />
      {#if position === 'first'}
        <PaneBody
          id={`first-pane-body${idSuffix}`}
          {thisPane}
          bind:thisPaneContentArea={firstPaneContentArea}
          thatPaneContentArea={secondPaneContentArea}
        />
      {:else}
        <PaneBody
          id={`second-pane-body${idSuffix}`}
          {thisPane}
          bind:thisPaneContentArea={secondPaneContentArea}
          thatPaneContentArea={firstPaneContentArea}
        />
      {/if}
    </Group>
  </dialog>
{/snippet}

{#if firstPane.current && secondPane.current}
  <ResizablePaneGroup
    onResize={({ sizes }) => {
      /* v8 ignore next -- there’s no key without a collection, and then no draft */
      if (paneStateKey) {
        savePaneSplit(paneStateKey, sizes[0]);
      }
    }}
  >
    <ResizablePane defaultSize={firstPaneSize} minSize={minPaneSize}>
      <div role="none" class="pane-measure" bind:clientWidth={firstPaneWidth}>
        {@render pane('first', firstPane.current)}
      </div>
    </ResizablePane>
    <ResizableHandle ariaLabel={getPaneLabel(firstPane.current)} />
    <ResizablePane defaultSize={secondPaneSize} minSize={minPaneSize}>
      {@render pane('second', secondPane.current)}
    </ResizablePane>
  </ResizablePaneGroup>
  <Button
    class="swap-button"
    iconic
    size="small"
    variant="tertiary"
    tooltip={_('swap_panes')}
    aria-label={_('swap_panes')}
    style="--gutter-position: {firstPaneWidth}px"
    onclick={swapPanes}
  >
    <Icon name="swap_horiz" />
  </Button>
{:else if firstPane.current}
  {@render pane('first', firstPane.current)}
{:else if secondPane.current}
  {@render pane('second', secondPane.current)}
{:else}
  <Spacer flex />
{/if}

<style>
  .pane-wrapper {
    display: contents;
    /* Reset the color the browser gives a `<dialog>`, which its content would inherit */
    color: inherit;

    /* Fill the page in fullscreen mode */
    &:modal {
      position: fixed;
      inset: 0;
      display: flex;
      flex-direction: column;
      box-sizing: border-box;
      margin: 0;
      border: 0;
      padding: env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom)
        env(safe-area-inset-left);
      width: 100dvw;
      height: 100dvh;
      max-width: none;
      max-height: none;
      overflow: hidden;
      color: var(--sui-color-text);
      background-color: var(--sui-color-background);

      &::backdrop {
        background: transparent;
      }
    }

    :global {
      & > .pane {
        flex: auto;
        height: 100%;
        overflow: hidden;
        display: flex;
        flex-direction: column;
      }
    }
  }

  .pane-measure {
    display: flex;
    flex-direction: column;
    height: 100%;
  }
</style>
