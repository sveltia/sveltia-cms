<script>
  import { _ } from '@sveltia/i18n';
  import { Option, OptionGroup, Radio, RadioGroup, Select } from '@sveltia/ui';

  import {
    addGroupToLabels,
    getEmptyOptionValue,
    getOptionValueType,
    groupOptions,
  } from '$lib/services/contents/fields/select/helpers';

  /**
   * @import { SelectFieldSelectorOption, SelectFieldSelectorProps } from '$lib/types/private';
   * @import { SelectFieldValue } from '$lib/types/public';
   */

  /**
   * @typedef {object} Props
   * @property {SelectFieldValue | undefined} currentValue Field value.
   */

  /** @type {SelectFieldSelectorProps & Props} */
  let {
    fieldId,
    fieldConfig,
    currentValue = $bindable(),
    required = true,
    readonly = false,
    invalid = false,
    options,
  } = $props();

  const { dropdown_threshold: dropdownThreshold = 5 } = $derived(fieldConfig);
  /** Whether one of the options already clears the value, so no “unselected” option is needed. */
  const hasEmptyOption = $derived(options.some(({ value }) => value === null || value === ''));
  /**
   * Options to render, with an extra “unselected” option prepended so the user can clear the value
   * if the field is optional. This is derived rather than written back to the `options` prop from
   * an `$effect`. An effect that reads and writes the same state renders the field twice, and the
   * second pass tears down and rebuilds every option, because the `{#each}` key contains the
   * option index and prepending invalidates all of them. Worse, the write happens inside a running
   * reaction, where Svelte cannot memoize its dirty-marking traversal, so the cost grows with the
   * depth of the editor tree — a select nested in a list can lock up the browser for minutes.
   * @type {SelectFieldSelectorOption[]}
   */
  const allOptions = $derived(
    !required && !hasEmptyOption
      ? [
          {
            label: _('unselected_option'),
            value: getEmptyOptionValue(options[0]?.value),
            searchValue: '',
          },
          ...options,
        ]
      : options,
  );
</script>

{#snippet option(/** @type {SelectFieldSelectorOption} */ { label, value, searchValue })}
  <Option
    {label}
    {value}
    valueType={getOptionValueType(value)}
    {searchValue}
    selected={value === currentValue}
    wrap
  />
{/snippet}

{#if allOptions.length > dropdownThreshold}
  <Select
    bind:value={currentValue}
    {readonly}
    {required}
    {invalid}
    aria-labelledby="{fieldId}-label"
    aria-errormessage="{fieldId}-error"
  >
    {#each groupOptions(allOptions) as { group, items }, runIndex (`${runIndex}-${group}`)}
      {#if group}
        <OptionGroup class="field-option-group" label={group}>
          {#each items as item (`${item.index}-${item.option.value}`)}
            {@render option(item.option)}
          {/each}
        </OptionGroup>
      {:else}
        {#each items as item (`${item.index}-${item.option.value}`)}
          {@render option(item.option)}
        {/each}
      {/if}
    {/each}
  </Select>
{:else}
  <RadioGroup
    {readonly}
    {required}
    {invalid}
    aria-labelledby="{fieldId}-label"
    aria-errormessage="{fieldId}-error"
    onChange={({ detail: { value } }) => {
      currentValue = value;
    }}
  >
    {#each addGroupToLabels(allOptions) as { label, value }, index (`${index}-${value}`)}
      <Radio
        {label}
        {value}
        valueType={getOptionValueType(value)}
        checked={value === currentValue}
      />
    {/each}
  </RadioGroup>
{/if}

<style>
  :global(.sui.option-group.field-option-group:not(:has(.sui.option:not([hidden])))) {
    /* A group whose options are all filtered out keeps its heading otherwise. The options are moved
      into a popup outside the component, so the rule can’t be scoped */
    display: none;
  }
</style>
