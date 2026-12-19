<!--
  @component
  Picker of an AI model, or of another service, whose options are grouped by service.
-->
<script>
  import { Option, OptionGroup, Select } from '@sveltia/ui';

  /**
   * @import { ModelOption, ModelOptionGroup } from '$lib/services/integrations/ai/model-options';
   */

  /**
   * @typedef {object} Props
   * @property {string} ariaLabel Label of the picker.
   * @property {ModelOptionGroup[]} groups Groups of options. One without a label is listed as is.
   * @property {string} value Value of the selected option.
   * @property {boolean} [disabled] Whether the picker is disabled.
   * @property {'ghost'} [variant] Style variant of the picker.
   * @property {'small' | 'medium'} [size] Size of the picker.
   * @property {(value: string) => void} onSelect Function called with the value of the option the
   * user has selected.
   */

  /** @type {Props} */
  const {
    ariaLabel,
    groups,
    value: selectedValue,
    disabled = false,
    variant = undefined,
    size = undefined,
    onSelect,
  } = $props();
</script>

{#snippet options(/** @type {ModelOption[]} */ list)}
  {#each list as { label, value } (value)}
    <Option {label} {value} selected={value === selectedValue} />
  {/each}
{/snippet}

<Select
  {ariaLabel}
  value={selectedValue}
  {disabled}
  {variant}
  {size}
  onChange={({ detail: { value } }) => {
    // The drop-down list also calls this once it’s shown, when the user hasn’t picked anything
    if (value !== selectedValue) {
      onSelect(value);
    }
  }}
>
  {#each groups as { label, options: list }, index (index)}
    {#if label}
      <OptionGroup {label}>
        {@render options(list)}
      </OptionGroup>
    {:else}
      {@render options(list)}
    {/if}
  {/each}
</Select>
