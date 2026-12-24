<!--
  @component
  Radio buttons to select the file format of an image to be created. Nothing is shown if there is no
  choice.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Radio, RadioGroup } from '@sveltia/ui';

  import { IMAGE_FORMAT_LABELS } from '$lib/services/utils/media/image';

  /**
   * @import { RasterImageFormat, VectorImageFormat } from '$lib/types/public';
   */

  /**
   * @typedef {object} Props
   * @property {readonly (RasterImageFormat | VectorImageFormat)[]} formats Formats to choose from,
   * like `webp`.
   * @property {string} value Selected format.
   * @property {(format: any) => void} onChange Called with the new format.
   */

  /** @type {Props} */
  let { formats, value, onChange } = $props();
</script>

{#if formats.length > 1}
  <RadioGroup
    ariaLabel={_('image_creation.format')}
    onChange={({ detail }) => {
      onChange(detail.value);
    }}
  >
    {#each formats as format (format)}
      <Radio value={format} checked={format === value}>{IMAGE_FORMAT_LABELS[format]}</Radio>
    {/each}
  </RadioGroup>
{/if}
