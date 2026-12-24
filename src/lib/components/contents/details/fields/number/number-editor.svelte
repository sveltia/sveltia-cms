<!--
  @component
  Implement the editor for a Number field.
  @see https://decapcms.org/docs/widgets/#Number
  @see https://sveltiacms.app/docs/fields/number
-->
<script>
  import { NumberInput, Slider } from '@sveltia/ui';

  import {
    getNumberFieldValue,
    getNumberInputValue,
    getSliderRange,
    isFloatType,
  } from '$lib/services/contents/fields/number/helpers';
  import { deferUnlessDestroyed, syncValues } from '$lib/services/utils/state.svelte';

  /**
   * @import { FieldEditorProps } from '$lib/types/private';
   * @import { NumberField } from '$lib/types/public';
   */

  /**
   * @typedef {object} Props
   * @property {NumberField} fieldConfig Field configuration.
   * @property {string | number | null | undefined} currentValue Field value.
   */

  /** @type {FieldEditorProps & Props} */
  let {
    fieldId,
    fieldConfig,
    currentValue = $bindable(),
    required = true,
    readonly = false,
    invalid = false,
    placeholder = undefined,
    inline = false,
  } = $props();

  /** @type {number | undefined} */
  let inputValue = $state();
  /**
   * Text in the input, which `inputValue` is `undefined` for if it can’t be parsed as a number.
   */
  let inputText = $state('');

  const { min, max, step = 1 } = $derived(fieldConfig);
  const sliderRange = $derived(inline ? undefined : getSliderRange(fieldConfig));
  // An empty field, or one holding text that isn’t a number, has no value on the slider
  const sliderValue = $derived(
    Number.isFinite(inputValue) ? /** @type {number} */ (inputValue) : null,
  );

  /**
   * Get the input value, or the text in the input if it holds something other than a number, so
   * that text is stored and reported as invalid rather than silently stored as an empty value.
   * @returns {number | string | undefined} Input value.
   */
  const getInput = () => (inputValue === undefined && inputText.trim() ? inputText : inputValue);

  // Sync `inputValue` with `currentValue` in both directions, casting the value according to the
  // `value_type` configuration
  const { updateInput } = syncValues(
    () => currentValue,
    (value) => {
      currentValue = value;
    },
    getInput,
    (input) => {
      // A string, the text in the input, is only converted from the stored value when it’s the
      // input already, so it never gets here
      inputValue = /** @type {number | undefined} */ (input);
    },
    (value) => getNumberInputValue({ currentValue: value, fieldConfig, inputValue: getInput() }),
    (input) => getNumberFieldValue({ inputValue: input, fieldConfig }),
  );

  /**
   * Put the number picked with the slider in the input, replacing any text there.
   * @param {number | null} value Slider value.
   */
  const setSliderValue = (value) => {
    inputText = '';
    // The slider only reports numbers
    inputValue = /** @type {number} */ (value);
  };

  // Ensure synchronization on blur, unless the blur comes from the editor being torn down
  const handleBlur = deferUnlessDestroyed(updateInput);
</script>

<NumberInput
  bind:value={inputValue}
  {min}
  {max}
  {step}
  fractional={isFloatType(fieldConfig)}
  {readonly}
  {required}
  {invalid}
  {placeholder}
  aria-labelledby="{fieldId}-label"
  aria-errormessage="{fieldId}-error"
  oninput={(event) => {
    inputText = /** @type {HTMLInputElement} */ (event.target).value;
  }}
  onblur={handleBlur}
/>
{#if sliderRange}
  <div role="none" class="number-slider">
    <Slider
      {...sliderRange}
      bind:value={() => sliderValue, setSliderValue}
      {readonly}
      {invalid}
      ariaLabelledby="{fieldId}-label"
    />
  </div>
{/if}

<style>
  /* The slider goes after the input, or after the labels next to it, like a unit, and wraps below
  them in a narrow pane */

  :global(.field-wrapper:has(> .number-slider)) {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    column-gap: 4px;
  }

  .number-slider {
    order: 1;
    flex: 1 1 120px;
    max-width: 200px;
    /* Fill the row rather than take the fixed default width */
    --sui-slider-base-width: 100%;

    :global(.sui.slider) {
      display: block;
    }
  }
</style>
