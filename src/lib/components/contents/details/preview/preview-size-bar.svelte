<!--
  @component
  Controls of the responsive design mode of the Preview Pane: the size menu, the width and height,
  the rotate button and the zoom menu.
-->
<script>
  import { _, locale as appLocale } from '@sveltia/i18n';
  import { Button, Icon, NumberInput, Option, Select } from '@sveltia/ui';

  import {
    findSizeIndex,
    isValidDimension,
    MAX_SIZE,
    MIN_SIZE,
    rotateSize,
    ZOOM_OPTIONS,
  } from '$lib/services/contents/editor/preview-size';

  /**
   * @import { PreviewSize, PreviewViewportSettings } from '$lib/types/private';
   */

  /**
   * @typedef {object} Props
   * @property {PreviewSize[]} sizes Sizes offered.
   * @property {PreviewViewportSettings} viewport Current state of the mode.
   * @property {(changes: Partial<PreviewViewportSettings>) => void} onChange Function called with
   * the changes made by the user.
   */

  /** @type {Props} */
  const { sizes, viewport, onChange } = $props();

  const sizeIndex = $derived(findSizeIndex(sizes, viewport));

  /**
   * Get the name of a size.
   * @param {PreviewSize} size Size.
   * @returns {string} Name.
   */
  const getSizeLabel = ({ label, key }) => label ?? _(`preview_size_${key}`);

  /**
   * Format a zoom value.
   * @param {number | 'fit'} zoom Zoom.
   * @returns {string} Label.
   */
  const getZoomLabel = (zoom) =>
    zoom === 'fit'
      ? _('preview_zoom_fit')
      : new Intl.NumberFormat(/** @type {string} */ (appLocale.current), {
          style: 'percent',
        }).format(zoom);

  /**
   * Save the width or height typed in an input, or put back the current value if the text isn’t a
   * valid size. An empty height makes the frame fill the pane’s height.
   * @param {'width' | 'height'} key Dimension.
   * @param {Event} event `change` event, which is only raised once the user has finished typing.
   */
  const commit = (key, event) => {
    const input = /** @type {HTMLInputElement} */ (event.target);
    // Accept the full-width digits an input method may give
    const text = input.value.normalize('NFKC').trim();
    const value = Number(text);

    if (key === 'height' && !text) {
      onChange({ height: undefined });
    } else if (text && isValidDimension(value)) {
      onChange({ [key]: value });
    } else {
      input.value = String(viewport[key] ?? '');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
  };
</script>

<div role="group" class="bar" aria-label={_('preview_size_controls')}>
  <Select
    class="size"
    ariaLabel={_('preview_size')}
    value={sizeIndex}
    onChange={({ detail: { value } }) => {
      const size = sizes[value];

      // The menu also reports its initial value, which mustn’t undo a rotation. “Custom” only
      // names the current size
      if (value !== sizeIndex && size) {
        onChange({ width: size.width, height: size.height });
      }
    }}
  >
    {#each sizes as size, index (index)}
      <Option value={index} label={getSizeLabel(size)} selected={index === sizeIndex} />
    {/each}
    {#if sizeIndex === -1}
      <Option value={-1} label={_('preview_size_custom')} selected />
    {/if}
  </Select>
  <div role="none" class="dimensions">
    <NumberInput
      ariaLabel={_('preview_width')}
      value={viewport.width}
      min={MIN_SIZE}
      max={MAX_SIZE}
      step={-1}
      onchange={(/** @type {Event} */ event) => {
        commit('width', event);
      }}
    />
    <span aria-hidden="true">×</span>
    <NumberInput
      ariaLabel={_('preview_height')}
      value={viewport.height}
      placeholder={_('preview_height_auto')}
      min={MIN_SIZE}
      max={MAX_SIZE}
      step={-1}
      onchange={(/** @type {Event} */ event) => {
        commit('height', event);
      }}
    />
  </div>
  <Button
    variant="ghost"
    iconic
    disabled={viewport.height === undefined}
    aria-label={_('rotate_preview')}
    tooltip={_('rotate_preview')}
    onclick={() => {
      onChange(rotateSize(viewport));
    }}
  >
    {#snippet startIcon()}
      <Icon name="screen_rotation" />
    {/snippet}
  </Button>
  <Select
    class="zoom"
    ariaLabel={_('preview_zoom')}
    value={viewport.zoom}
    onChange={({ detail: { value } }) => {
      if (value !== viewport.zoom) {
        onChange({ zoom: value });
      }
    }}
  >
    {#each ZOOM_OPTIONS as zoom (zoom)}
      <Option value={zoom} label={getZoomLabel(zoom)} selected={zoom === viewport.zoom} />
    {/each}
  </Select>
</div>

<style>
  .bar {
    display: flex;
    flex: none;
    flex-wrap: wrap;
    justify-content: center;
    align-items: center;
    gap: 4px;
    padding: 4px 8px;
    border-block-end: 1px solid var(--sui-color-border-secondary);

    :global {
      .sui.select {
        min-width: 0;

        &.size {
          width: 120px;
        }

        &.zoom {
          width: 120px;
        }
      }

      .sui.number-input {
        width: 68px;
        min-width: 0;
      }
    }
  }

  .dimensions {
    display: flex;
    align-items: center;
    gap: 2px;
  }
</style>
