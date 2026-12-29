<!--
  @component
  Two number inputs for an option holding a pair of numbers, like the `center` of a Map field. The
  option is only saved once both numbers are entered; until then it’s left out, while the inputs
  keep what was typed.
-->
<script>
  import { NumberInput } from '@sveltia/ui';

  import { isNumberPair } from '$lib/services/config/editor/option-values';

  /**
   * @typedef {object} Props
   * @property {string} labelId ID of the element labeling the inputs.
   * @property {unknown} value Value of the option, a pair of numbers, or `undefined`.
   * @property {(value: number[] | undefined) => void} onChange Function called with the pair once
   * both numbers are entered, or `undefined` while either is missing.
   */

  /** @type {Props} */
  let { labelId, value, onChange } = $props();

  const id = $props.id();

  /**
   * Numbers typed, which only matter while the pair is incomplete and so isn’t saved.
   * @type {(number | undefined)[]}
   */
  let typed = $state([undefined, undefined]);

  const numbers = $derived(isNumberPair(value) ? value : typed);

  /**
   * Set one of the numbers.
   * @param {number} index Position in the pair.
   * @param {number | undefined} number Number, or `undefined` if the input is empty.
   */
  const setNumber = (index, number) => {
    // The inputs report their value as they’re shown, which mustn’t change anything
    if (numbers[index] === number) {
      return;
    }

    const next = [numbers[0], numbers[1]];

    next[index] = number;
    typed = next;
    onChange(isNumberPair(next) ? next : undefined);
  };
</script>

<div role="none" class="pair">
  {#each [0, 1] as index (index)}
    <!-- Named by the option and the position, as the two have no names of their own -->
    <span id={`${id}-${index}`} hidden>{index + 1}</span>
    <NumberInput
      aria-labelledby={`${labelId} ${id}-${index}`}
      fractional
      bind:value={
        () => numbers[index],
        (number) => {
          setNumber(index, number);
        }
      }
    />
  {/each}
</div>

<style>
  .pair {
    display: flex;
    flex: auto;
    gap: 8px;
    min-width: 0;

    /* Let the two share a narrow column */
    & > :global(.number-input) {
      flex: 0 1 160px;
      min-width: 0;
    }
  }
</style>
