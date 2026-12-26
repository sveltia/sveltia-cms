<!--
  @component
  Handles to resize the preview frame in the responsive design mode: its side and bottom edges,
  which can also be moved with the arrow keys, and the corner between them. They’re positioned in
  the parent element, which leaves room for them around the frame.
  @see https://www.w3.org/WAI/ARIA/apg/patterns/windowsplitter/
-->
<script>
  import { _, isRTL } from '@sveltia/i18n';

  import {
    getSizeForDrag,
    getSizeForKey,
    MAX_SIZE,
    MIN_SIZE,
  } from '$lib/services/contents/editor/preview-size';

  /**
   * @typedef {object} Props
   * @property {string} controls ID of the element that’s resized.
   * @property {number} width Current width of the frame.
   * @property {number} height Current rendered height of the frame.
   * @property {number} scale Current scale of the frame, which must stay the same during a drag.
   * @property {number} availableWidth Width of the area the frame is shown in.
   * @property {(changes: { width?: number, height?: number }) => void} onResize Function called
   * with the new dimensions of what has changed, each time the pointer moves during a drag.
   * @property {() => void} onResizeEnd Function called once the size is settled.
   */

  /** Handles that can also be moved with the keyboard. */
  const EDGES = /** @type {('side' | 'bottom')[]} */ (['side', 'bottom']);

  /** @type {Props} */
  const { controls, width, height, scale, availableWidth, onResize, onResizeEnd } = $props();

  /**
   * Where the drag in progress has started, if any.
   * @type {{
   * edge: 'side' | 'bottom' | 'corner', x: number, y: number, width: number, height: number
   * } | undefined}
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

  /**
   * Get the attributes that let a handle be dragged.
   * @param {'side' | 'bottom' | 'corner'} edge Handle.
   * @returns {Record<string, any>} Attributes.
   */
  const getDragAttrs = (edge) => ({
    class: ['handle', edge, { dragging: start?.edge === edge }],
    /* eslint-disable jsdoc/require-jsdoc */
    onpointerdown: (/** @type {PointerEvent & { currentTarget: HTMLElement }} */ event) => {
      if (event.button !== 0) {
        return;
      }

      // Don’t select the text the pointer passes over
      event.preventDefault();
      // Keep getting the events over the frame
      event.currentTarget.setPointerCapture(event.pointerId);
      start = { edge, x: event.clientX, y: event.clientY, width, height };
    },
    onpointermove: (/** @type {PointerEvent} */ { clientX, clientY }) => {
      if (start) {
        const { x, y, ...size } = start;

        onResize(
          getSizeForDrag({
            ...size,
            dx: clientX - x,
            dy: clientY - y,
            scale,
            availableWidth,
            rtl: isRTL(),
          }),
        );
      }
    },
    /* eslint-enable jsdoc/require-jsdoc */
    onpointerup: endDrag,
    onlostpointercapture: endDrag,
  });
</script>

{#each EDGES as edge (edge)}
  {const side = $derived(edge === 'side')}
  {const value = $derived(side ? width : height)}
  <!-- A separator that can be moved is a widget -->
  <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <div
    role="separator"
    tabindex="0"
    {...getDragAttrs(edge)}
    aria-orientation={side ? 'vertical' : 'horizontal'}
    aria-label={_(side ? 'resize_preview_width' : 'resize_preview_height')}
    aria-controls={controls}
    aria-valuenow={value}
    aria-valuemin={MIN_SIZE}
    aria-valuemax={MAX_SIZE}
    aria-valuetext="{value}px"
    onkeydown={(event) => {
      const { key, shiftKey } = event;
      const changes = getSizeForKey({ edge, key, shiftKey, rtl: isRTL(), width, height });

      if (changes) {
        event.preventDefault();
        onResize(changes);
        onResizeEnd();
      }
    }}
  ></div>
{/each}
<div aria-hidden="true" {...getDragAttrs('corner')}></div>

<style>
  .handle {
    position: absolute;
    touch-action: none;
    transition: background-color 200ms;

    &:is(:hover, :focus-visible, .dragging) {
      background-color: var(--sui-color-accent-translucent-light);
    }

    &.side {
      inset-block: 0 12px;
      inset-inline-end: 0;
      width: 12px;
      cursor: ew-resize;
    }

    &.bottom {
      inset-inline: 12px;
      inset-block-end: 0;
      height: 12px;
      cursor: ns-resize;
    }

    &.corner {
      inset-inline-end: 0;
      inset-block-end: 0;
      width: 12px;
      height: 12px;
      cursor: nwse-resize;

      &:dir(rtl) {
        cursor: nesw-resize;
      }
    }
  }
</style>
