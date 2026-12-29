<!--
  @component
  The input of an option listing strings, numbers and booleans, like the `values` option of a
  Relation field filter: each value with the choice of its type, and a button adding one. A value
  being entered is left out of the list until it has one.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Button, Icon } from '@sveltia/ui';

  import ChoiceInput from '$lib/components/admin/config-editor/choice-input.svelte';

  /**
   * @typedef {object} Props
   * @property {string} labelId ID of the element labeling the inputs.
   * @property {unknown} value Value of the option: a list, a single value if `single`, or
   * `undefined`.
   * @property {boolean} [single] Whether a single value is saved on its own rather than in a list,
   * unless the option already holds a list.
   * @property {(value: string | number | boolean | any[] | undefined) => void} onChange Function
   * called with the new value, or `undefined` once every value is removed.
   */

  /** @type {Props} */
  let { labelId, value, single = false, onChange } = $props();

  const id = $props.id();

  /**
   * Rows shown while one of them has no value yet, which the option can’t hold.
   * @type {unknown[] | undefined}
   */
  let draft = $state.raw();
  /** Changed as a row is removed, so the inputs of the rows after it start afresh. */
  let revision = $state(0);

  /**
   * Get the values of the option as rows.
   * @returns {unknown[]} Rows.
   */
  const getValueRows = () => {
    if (value === undefined) {
      return [];
    }

    return Array.isArray(value) ? value : [value];
  };

  const rows = $derived(draft ?? getValueRows());

  /**
   * Save the rows that have a value.
   * @param {unknown[]} next Rows.
   */
  const update = (next) => {
    const wasList = Array.isArray(value);
    // An empty string on its own would remove the option, and the row being typed in with it
    const blank = single && !wasList && next.length === 1 && next[0] === '';
    const saved = blank ? [] : next.filter((item) => item !== undefined);

    draft = saved.length < next.length ? next : undefined;

    if (!saved.length) {
      onChange(undefined);
    } else {
      onChange(
        single && !wasList && saved.length === 1
          ? /** @type {string | number | boolean} */ (saved[0])
          : saved,
      );
    }
  };
</script>

<div role="none" class="values">
  {#key revision}
    {#each rows as row, index (index)}
      <!-- Named by the option and the position, as the values have no names of their own -->
      <div role="none" class="row">
        <span id="{id}-{index}" hidden>{index + 1}</span>
        <ChoiceInput
          labelId="{labelId} {id}-{index}"
          value={row}
          values={['true', 'false']}
          text
          number
          keepBlank
          emptyLabel={_('config_editor.choose_value')}
          numberLabel={_('config_editor.number')}
          onChange={(newValue) => {
            if (newValue !== row) {
              update(rows.with(index, newValue));
            }
          }}
        />
        <Button
          variant="ghost"
          iconic
          aria-label={_('config_editor.delete_value')}
          aria-describedby="{id}-{index}"
          tooltip={_('config_editor.delete_value')}
          onclick={() => {
            revision += 1;
            update(rows.toSpliced(index, 1));
          }}
        >
          {#snippet startIcon()}
            <Icon name="delete" />
          {/snippet}
        </Button>
      </div>
    {/each}
  {/key}
  <Button
    variant="secondary"
    label={_('config_editor.add_value')}
    onclick={() => {
      draft = [...rows, undefined];
    }}
  >
    {#snippet startIcon()}
      <Icon name="add" />
    {/snippet}
  </Button>
</div>

<style>
  .values {
    display: flex;
    flex: auto;
    flex-direction: column;
    align-items: flex-start;
    gap: 8px;
    min-width: 0;
  }

  .row {
    display: flex;
    align-items: center;
    align-self: stretch;
    gap: 8px;

    /* Only the text and number shrink to keep the row on a single line */
    & > :global(.select) {
      flex: none;
    }

    & > :global(.number-input) {
      flex: 0 1 160px;
      min-width: 0;
    }
  }
</style>
