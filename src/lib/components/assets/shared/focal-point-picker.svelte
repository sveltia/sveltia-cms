<!--
  @component
  Focal point picker of the Edit Metadata dialog: the image with a marker that a click, a drag or
  the arrow keys move, and a button putting the point back at the center.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Button } from '@sveltia/ui';

  import {
    CENTER_FOCAL_POINT,
    getFocalPointAt,
    getStoredFocalPoint,
    getUnsizedImageWidth,
    moveFocalPoint,
    PICKER_IMAGE_MAX_HEIGHT,
  } from '$lib/services/assets/focal-point';

  /**
   * @import { AssetFocalPoint } from '$lib/types/private';
   */

  /**
   * @typedef {object} Props
   * @property {string} src URL of the image.
   * @property {AssetFocalPoint | undefined} [focus] Focal point, or `undefined` for the center.
   * @property {string} labelId ID of the element labeling the picker.
   * @property {() => void} [onError] Function called if the image can’t be shown, e.g. a TIFF image
   * the browser can’t decode, so the picker can be left out.
   */

  /** @type {Props} */
  let { src, focus = $bindable(), labelId, onError = undefined } = $props();

  const id = $props.id();

  /** @type {HTMLElement | undefined} */
  let area = $state();
  /** Whether the marker is being dragged. */
  let dragging = $state(false);
  /**
   * Aspect ratio of an image without a size of its own, like an SVG image without the `width` and
   * `height` attributes, which would otherwise collapse.
   * @type {number | undefined}
   */
  let unsizedImageRatio = $state();

  /**
   * Give the loaded image a size if it has none of its own, measuring its aspect ratio at a fixed
   * height.
   * @param {HTMLImageElement} image Image.
   */
  const fitImage = (image) => {
    unsizedImageRatio = undefined;

    if (image.width) {
      return;
    }

    image.style.setProperty('height', '100px');
    image.style.setProperty('max-width', 'none');

    // The layout width, without a transform like the scaling of a dialog opening
    unsizedImageRatio = image.offsetWidth / 100;

    image.style.removeProperty('height');
    image.style.removeProperty('max-width');
  };

  const point = $derived(focus ?? CENTER_FOCAL_POINT);

  /**
   * Move the focal point to where the pointer is on the image.
   * @param {PointerEvent} event Event.
   */
  const moveToPointer = (event) => {
    const newPoint = getFocalPointAt({
      clientX: event.clientX,
      clientY: event.clientY,
      rect: /** @type {HTMLElement} */ (area).getBoundingClientRect(),
    });

    if (newPoint) {
      focus = newPoint;
    }
  };
</script>

<div role="none" class="picker" style:--image-max-height={`${PICKER_IMAGE_MAX_HEIGHT}px`}>
  <div
    role="slider"
    tabindex="0"
    class="area"
    class:dragging
    aria-labelledby={labelId}
    aria-describedby="{id}-hint"
    aria-valuemin={0}
    aria-valuemax={100}
    aria-valuenow={point.x}
    aria-valuetext={_('asset_metadata.focal_point_value', { values: point })}
    bind:this={area}
    onpointerdown={(event) => {
      // Not with a right click opening the context menu; a touch or pen gives the primary button
      if (event.button !== 0) {
        return;
      }

      event.preventDefault();
      area?.focus();
      area?.setPointerCapture?.(event.pointerId);
      dragging = true;
      moveToPointer(event);
    }}
    onpointermove={(event) => {
      if (dragging) {
        moveToPointer(event);
      }
    }}
    onlostpointercapture={() => {
      // When the pointer is released, or the drag is cancelled
      dragging = false;
    }}
    onkeydown={(event) => {
      const newPoint = moveFocalPoint(focus, event);

      if (newPoint) {
        event.preventDefault();
        focus = newPoint;
      }
    }}
  >
    <img
      {src}
      alt=""
      draggable="false"
      style:width={unsizedImageRatio ? getUnsizedImageWidth(unsizedImageRatio) : undefined}
      style:aspect-ratio={unsizedImageRatio}
      onload={({ currentTarget }) => fitImage(/** @type {HTMLImageElement} */ (currentTarget))}
      onerror={() => onError?.()}
    />
    <span role="none" class="marker" style:left={`${point.x}%`} style:top={`${point.y}%`}></span>
  </div>
  <p id="{id}-hint" class="hint">{_('asset_metadata.focal_point_hint')}</p>
  <div role="none" class="actions">
    <Button
      variant="tertiary"
      size="small"
      label={_('asset_metadata.focal_point_reset')}
      disabled={!getStoredFocalPoint(focus)}
      onclick={() => {
        focus = undefined;
      }}
    />
  </div>
</div>

<style>
  .picker {
    display: flex;
    flex-direction: column;
    /* For the width of an image without a size of its own */
    container-type: inline-size;
  }

  .area {
    position: relative;
    align-self: flex-start;
    cursor: crosshair;
    touch-action: none;

    &:focus-visible {
      outline: 2px solid var(--sui-primary-accent-color);
      outline-offset: 2px;
    }

    img {
      display: block;
      max-width: 100%;
      max-height: var(--image-max-height);
      user-select: none;
      pointer-events: none;
    }
  }

  .marker {
    position: absolute;
    width: 20px;
    height: 20px;
    border: 2px solid #fff;
    border-radius: 50%;
    box-shadow: 0 0 0 1px rgb(0 0 0 / 60%);
    background-color: rgb(0 0 0 / 20%);
    transform: translate(-50%, -50%);
    pointer-events: none;
  }

  /* Spaced like the other hints of the Edit Metadata dialog */
  .hint {
    margin: 4px 0 0;
    color: var(--sui-secondary-foreground-color);
    font-size: var(--sui-font-size-small);
  }

  .actions {
    display: flex;
    margin-block-start: 8px;
  }
</style>
