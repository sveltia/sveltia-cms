<!--
  @component
  Edge of the entry editor sidebar, which can be dragged, or moved with the arrow keys, to make the
  sidebar wider or narrower. Unlike the panes of the editor, the sidebar keeps its width in pixels
  when the window is resized, so it isn’t in a `<ResizablePaneGroup>`.
  @see https://www.w3.org/WAI/ARIA/apg/patterns/windowsplitter/
-->
<script>
  import { isRTL } from '@sveltia/i18n';

  import {
    getMaxWidth,
    getValidWidth,
    getWidthForKey,
    MIN_WIDTH,
  } from '$lib/services/contents/editor/sidebar-width';

  /**
   * @typedef {object} Props
   * @property {string} ariaLabel Label, which is the title of the panel shown in the sidebar.
   * @property {string} controls ID of the element that’s resized.
   * @property {number} width Current width of the element.
   * @property {number} windowWidth Window width.
   * @property {(width: number) => void} onResize Function called with the new width, each time it
   * changes during a drag.
   * @property {() => void} onResizeEnd Function called once the width is settled.
   */

  /** @type {Props} */
  const { ariaLabel, controls, width, windowWidth, onResize, onResizeEnd } = $props();

  /**
   * Where the drag in progress has started, if any.
   * @type {{ x: number, width: number } | undefined}
   */
  let start = $state.raw();

  /**
   * Finish the drag.
   */
  const endDrag = () => {
    if (start) {
      start = undefined;
      onResizeEnd();
    }
  };
</script>

<!-- A separator that can be moved is a widget -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div
  role="separator"
  tabindex="0"
  class="handle"
  class:dragging={!!start}
  aria-orientation="vertical"
  aria-label={ariaLabel}
  aria-controls={controls}
  aria-valuenow={width}
  aria-valuemin={MIN_WIDTH}
  aria-valuemax={getMaxWidth(windowWidth)}
  aria-valuetext="{width}px"
  onpointerdown={(event) => {
    if (event.button !== 0) {
      return;
    }

    // Don’t select the text the pointer passes over
    event.preventDefault();
    // Keep getting the events over the preview, which is in an iframe
    event.currentTarget.setPointerCapture(event.pointerId);
    start = { x: event.clientX, width };
  }}
  onpointermove={({ clientX }) => {
    if (start) {
      const distance = isRTL() ? clientX - start.x : start.x - clientX;

      onResize(getValidWidth(windowWidth, start.width + distance));
    }
  }}
  onpointerup={endDrag}
  onlostpointercapture={endDrag}
  onkeydown={(event) => {
    const { key, shiftKey } = event;
    const newWidth = getWidthForKey({ key, shiftKey, rtl: isRTL(), width });

    if (newWidth !== undefined) {
      event.preventDefault();
      onResize(getValidWidth(windowWidth, newWidth));
      onResizeEnd();
    }
  }}
></div>

<style>
  .handle {
    flex: none;
    width: 8px;
    cursor: col-resize;
    touch-action: none;
    transition: background-color 200ms;

    &:is(:hover, :focus-visible, .dragging) {
      background-color: var(--sui-color-accent-translucent-light);
    }
  }
</style>
