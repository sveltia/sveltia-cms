<!--
  @component
  Image being edited, with the crop area over it. The crop area is moved by dragging it and resized
  with its handles, and the image is rotated by dragging anywhere else. A pinch, on a touch screen
  or a trackpad, and the wheel zoom and pan the image.
-->
<script>
  import { _ } from '@sveltia/i18n';

  import { normalizeAngle } from '$lib/services/assets/image-editor/geometry';
  import { createImageGestures } from '$lib/services/assets/image-editor/gestures.svelte';
  import { ROTATION_MARGIN } from '$lib/services/assets/image-editor/viewport.svelte';
  import { getArrowKeyDirection } from '$lib/services/utils/keyboard';

  /**
   * @import { MediaDimensions } from '$lib/types/private';
   * @import { ImageEditor } from '$lib/services/assets/image-editor/editor.svelte';
   * @import { ImageViewport } from '$lib/services/assets/image-editor/viewport.svelte';
   */

  /**
   * @typedef {object} Props
   * @property {MediaDimensions & { url: string }} image Image.
   * @property {ImageEditor} editor Image editor.
   * @property {ImageViewport} viewport Zoom level and position of the image.
   */

  /** @type {Props} */
  let { image, editor, viewport } = $props();

  /**
   * Edges and corners of the crop area that can be dragged, each given as a direction.
   */
  const HANDLES = [
    [-1, -1],
    [0, -1],
    [1, -1],
    [-1, 0],
    [1, 0],
    [-1, 1],
    [0, 1],
    [1, 1],
  ];

  // svelte-ignore state_referenced_locally
  const gestures = createImageGestures({ editor, viewport });
  const zoom = $derived(viewport.zoom);
  const { base, crop, angle } = $derived(editor);
  const angleText = $derived(`${angle}°`);

  /**
   * Move the crop area with the arrow keys, by 10 pixels with the Shift key.
   * @param {KeyboardEvent} event Event.
   */
  const onCropKeyDown = (event) => {
    const direction = getArrowKeyDirection(event);

    if (direction) {
      const step = event.shiftKey ? 10 : 1;

      event.preventDefault();
      editor.move({ x: direction.x * step, y: direction.y * step });
    }
  };

  /**
   * Rotate the image with the arrow keys, by 15 degrees with the Shift key.
   * @param {KeyboardEvent} event Event.
   */
  const onRotatorKeyDown = (event) => {
    const direction = getArrowKeyDirection(event);

    if (direction) {
      const step = event.shiftKey ? 15 : 1;

      event.preventDefault();
      // The Up arrow key increases the value of a slider. The sum may have a rounding error
      editor.rotate(
        normalizeAngle(Math.round((angle + (direction.x - direction.y) * step) * 10) / 10),
      );
    }
  };
</script>

<div
  role="none"
  class="stage"
  style:cursor={gestures.cursor}
  bind:clientWidth={
    null,
    (width) => {
      viewport.size = { ...viewport.size, width: /** @type {number} */ (width) };
    }
  }
  bind:clientHeight={
    null,
    (height) => {
      viewport.size = { ...viewport.size, height: /** @type {number} */ (height) };
    }
  }
  onpointerdown={gestures.onPointerDown}
  onpointermove={gestures.onPointerMove}
  onlostpointercapture={gestures.onPointerEnd}
  onwheel={gestures.onWheel}
  {@attach gestures.attachPinch}
>
  <div
    role="none"
    class="center"
    style:left={`${viewport.center.x}px`}
    style:top={`${viewport.center.y}px`}
  >
    <div
      role="none"
      class="image"
      style:width={`${base.width * zoom}px`}
      style:height={`${base.height * zoom}px`}
      style:rotate={`${angle}deg`}
    >
      <img
        src={image.url}
        alt=""
        draggable="false"
        style:width={`${image.width * zoom}px`}
        style:height={`${image.height * zoom}px`}
        style:margin-left={`${-base.x * zoom}px`}
        style:margin-top={`${-base.y * zoom}px`}
        style:rotate={`${base.angle}deg`}
      />
    </div>
    <div
      role="slider"
      tabindex="0"
      class="rotator"
      aria-label={_('image_editor.rotation')}
      aria-valuemin={-180}
      aria-valuemax={180}
      aria-valuenow={angle}
      aria-valuetext={angleText}
      style:width={`${base.width * zoom + ROTATION_MARGIN * 2}px`}
      style:height={`${base.height * zoom + ROTATION_MARGIN * 2}px`}
      style:rotate={`${angle}deg`}
      onkeydown={onRotatorKeyDown}
    ></div>
    <div
      role="slider"
      tabindex="0"
      class="crop"
      aria-label={_('image_editor.crop_area')}
      aria-valuemin={-Math.round(base.width)}
      aria-valuemax={Math.round(base.width)}
      aria-valuenow={Math.round(crop.x)}
      aria-valuetext={_('image_editor.crop_area_position', {
        values: { x: Math.round(crop.x), y: Math.round(crop.y) },
      })}
      style:left={`${crop.x * zoom}px`}
      style:top={`${crop.y * zoom}px`}
      style:width={`${crop.width * zoom}px`}
      style:height={`${crop.height * zoom}px`}
      onkeydown={onCropKeyDown}
    >
      <div role="none" class="grid"></div>
      {#each HANDLES as [x, y] (`${x},${y}`)}
        <div
          role="none"
          class={['handle', { corner: x && y }]}
          data-x={x}
          data-y={y}
          style:left={`${(x + 1) * 50}%`}
          style:top={`${(y + 1) * 50}%`}
        ></div>
      {/each}
    </div>
  </div>
  {#if gestures.rotating}
    <!-- The slider gives the angle to a screen reader -->
    <div class="angle" aria-hidden="true">{angleText}</div>
  {/if}
</div>

<style>
  .stage {
    position: absolute;
    inset: 0;
    /* Keep what’s raised here, like the focused element, below the floating toolbar */
    isolation: isolate;
    overflow: hidden;
    /* Left and right are those of the image whatever the language is */
    direction: ltr;
    cursor: grab;
    touch-action: none;
    user-select: none;
  }

  .center {
    position: absolute;

    & > * {
      position: absolute;
      translate: -50% -50%;
    }
  }

  .image {
    overflow: hidden;
    /* hardcoded, the same color as the checkerboard in Photoshop */
    background-color: #fff;
    background-image: conic-gradient(#ccc 25%, transparent 25% 50%, #ccc 50% 75%, transparent 75%);
    background-size: 16px 16px;

    img {
      position: absolute;
      top: 50%;
      left: 50%;
      translate: -50% -50%;
      max-width: none;
      pointer-events: none;
    }
  }

  .rotator {
    border-radius: 4px;
    cursor: grab;

    &:focus-visible {
      outline: 2px solid var(--sui-color-accent);
      outline-offset: -2px;
    }
  }

  .crop {
    /* Stay above the rotator, which is raised by Sveltia UI while it has the focus */
    z-index: 3;
    outline: 1px solid #fff;
    /* Dim the part of the image to be removed */
    box-shadow: 0 0 0 9999px rgb(0 0 0 / 50%);
    cursor: move;

    &:focus-visible {
      outline: 2px solid var(--sui-color-accent);
    }
  }

  /* Rule of thirds */
  .grid {
    position: absolute;
    inset: 0;
    background-image:
      linear-gradient(rgb(255 255 255 / 60%) 0 0), linear-gradient(rgb(255 255 255 / 60%) 0 0),
      linear-gradient(rgb(255 255 255 / 60%) 0 0), linear-gradient(rgb(255 255 255 / 60%) 0 0);
    background-repeat: no-repeat;
    background-position:
      33.33% 0,
      66.67% 0,
      0 33.33%,
      0 66.67%;
    background-size:
      1px 100%,
      1px 100%,
      100% 1px,
      100% 1px;
    pointer-events: none;
  }

  .handle {
    position: absolute;
    display: flex;
    justify-content: center;
    align-items: center;
    width: 24px;
    height: 24px;
    translate: -50% -50%;

    &::before {
      content: '';
      pointer-events: none;
      border-radius: 4px;
      width: 8px;
      height: 8px;
      background-color: #fff;
      box-shadow: 0 0 2px rgb(0 0 0 / 80%);
    }

    &.corner {
      z-index: 1;

      &::before {
        width: 12px;
        height: 12px;
      }
    }

    /* An edge can be dragged anywhere on it */
    &[data-x='0'] {
      width: 100%;
      height: 16px;
      cursor: ns-resize;

      &::before {
        width: 20px;
      }
    }

    &[data-y='0'] {
      width: 16px;
      height: 100%;
      cursor: ew-resize;

      &::before {
        height: 20px;
      }
    }

    &:is([data-x='-1'][data-y='-1'], [data-x='1'][data-y='1']) {
      cursor: nwse-resize;
    }

    &:is([data-x='-1'][data-y='1'], [data-x='1'][data-y='-1']) {
      cursor: nesw-resize;
    }
  }

  .angle {
    position: absolute;
    z-index: 4;
    inset-block-start: 12px;
    inset-inline-start: 50%;
    translate: -50%;
    border-radius: 4px;
    padding: 4px 8px;
    color: #fff;
    background-color: rgb(0 0 0 / 80%);
    font-variant-numeric: tabular-nums;
    pointer-events: none;
  }
</style>
