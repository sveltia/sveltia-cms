<!--
  @component
  The input of an option that takes more than one kind of value: a list to choose the option’s
  default, one of its values, or another kind of value. **Text** shows a text input, **List** a
  multi-line input for a list of strings, and **Custom** a number input or a pair of them for a
  number or a pair of numbers, or an object, whose own form the containing form shows.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { NumberInput, Option, Select, TextInput } from '@sveltia/ui';
  import { isObject } from '@sveltia/utils/object';

  import DiscardDialog from '$lib/components/admin/config-editor/discard-dialog.svelte';
  import LinesInput from '$lib/components/admin/config-editor/lines-input.svelte';
  import PairInput from '$lib/components/admin/config-editor/pair-input.svelte';
  import { isEmptyOption } from '$lib/services/config/editor/item-list';
  import {
    CHOICE_LIST_VALUE,
    CHOICE_NUMBER_VALUE,
    CHOICE_OBJECT_VALUE,
    CHOICE_PAIR_VALUE,
    CHOICE_TEXT_VALUE,
    ENTERED_CHOICE_VALUES,
    fromChoiceValue,
    getSelectValues,
    toChoiceValue,
  } from '$lib/services/config/editor/option-values';

  /**
   * @typedef {object} Props
   * @property {string} labelId ID of the element labeling the inputs.
   * @property {unknown} value Value of the option.
   * @property {string[]} [values] Values to choose from, booleans as `true` and `false`.
   * @property {boolean} [strings] Whether the values are all strings, so `true` and `false` don’t
   * stand for booleans, and the caller turns them back into strings.
   * @property {boolean} [text] Whether to offer entering any text.
   * @property {boolean} [list] Whether to offer entering a list of strings.
   * @property {boolean} [number] Whether to offer entering a number.
   * @property {boolean} [integer] Whether the number has to be an integer.
   * @property {boolean} [pair] Whether to offer entering a pair of numbers.
   * @property {boolean} [custom] Whether to offer an object, whose form the containing form shows.
   * @property {string} [name] Name of the option, to ask before another choice discards an object
   * with settings, some of which the form may not show. If omitted, the object is discarded as is.
   * @property {string} [emptyLabel] Label of the choice leaving the option out. Default: “Default”.
   * @property {string} [numberLabel] Label of the choice entering a number. Default: “Custom”.
   * @property {boolean} [keepBlank] Whether an empty string is text rather than the option left
   * out.
   * @property {(value: string | number | boolean | any[] | Record<string, any> | undefined) =>
   * void} onChange Function called with the new value, or `undefined` to leave the option out.
   */

  /** @type {Props} */
  let {
    labelId,
    value,
    values,
    strings = false,
    text = false,
    list = false,
    number = false,
    integer = false,
    pair = false,
    custom = false,
    name = undefined,
    emptyLabel,
    numberLabel,
    keepBlank = false,
    onChange,
  } = $props();

  /**
   * Text, a list or a number chosen, which keeps its input shown while it’s empty, when the option
   * is left out.
   * @type {string | undefined}
   */
  let chosen = $state();
  /**
   * Choice waiting to be confirmed, as it discards an object.
   * @type {string}
   */
  let pending = '';
  let showDialog = $state(false);
  /** Changed as a choice is declined, so the list shows the previous one again. */
  let revision = $state(0);

  const selectedValue = $derived(
    chosen ?? toChoiceValue(value, { values, strings, text, list, number, pair, keepBlank }),
  );

  /**
   * Apply a choice.
   * @param {string} newValue Value chosen in the list.
   */
  const apply = (newValue) => {
    // Text, a list or a number is entered in the input next to the list. Until then the option is
    // left out, unless it holds one already
    if (ENTERED_CHOICE_VALUES.includes(newValue)) {
      chosen = newValue;

      if (toChoiceValue(value, { text, list, number, pair }) !== newValue) {
        onChange(undefined);
      }

      return;
    }

    chosen = undefined;
    onChange(fromChoiceValue(newValue));
  };
</script>

{#key revision}
  <Select
    aria-labelledby={labelId}
    value={selectedValue}
    onChange={(event) => {
      const { value: newValue } = event.detail;

      // The list reports its value as it’s shown, which mustn’t change anything, e.g. remove a
      // blank value in the file
      if (newValue === selectedValue) {
        return;
      }

      if (name && isObject(value) && !isEmptyOption(value)) {
        pending = newValue;
        showDialog = true;
      } else {
        apply(newValue);
      }
    }}
  >
    <Option
      value=""
      label={emptyLabel ?? _('config_editor.default')}
      selected={selectedValue === ''}
    />
    {#each getSelectValues({ kind: 'select', values }) as choice (choice)}
      <Option value={choice} label={choice} selected={selectedValue === choice} />
    {/each}
    {#if text}
      <Option
        value={CHOICE_TEXT_VALUE}
        label={_('config_editor.text')}
        selected={selectedValue === CHOICE_TEXT_VALUE}
      />
    {/if}
    {#if list}
      <Option
        value={CHOICE_LIST_VALUE}
        label={_('config_editor.list')}
        selected={selectedValue === CHOICE_LIST_VALUE}
      />
    {/if}
    {#if number}
      <Option
        value={CHOICE_NUMBER_VALUE}
        label={numberLabel ?? _('config_editor.custom')}
        selected={selectedValue === CHOICE_NUMBER_VALUE}
      />
    {/if}
    {#if pair}
      <Option
        value={CHOICE_PAIR_VALUE}
        label={_('config_editor.custom')}
        selected={selectedValue === CHOICE_PAIR_VALUE}
      />
    {/if}
    {#if custom}
      <Option
        value={CHOICE_OBJECT_VALUE}
        label={_('config_editor.custom')}
        selected={selectedValue === CHOICE_OBJECT_VALUE}
      />
    {/if}
  </Select>
{/key}
{#if selectedValue === CHOICE_TEXT_VALUE}
  <TextInput
    flex
    aria-labelledby={labelId}
    spellcheck="false"
    bind:value={
      () => (typeof value === 'string' ? value : ''),
      (newValue) => {
        // Stay on text while the input is emptied
        chosen = CHOICE_TEXT_VALUE;
        onChange(newValue);
      }
    }
  />
{:else if selectedValue === CHOICE_LIST_VALUE}
  <LinesInput
    {labelId}
    {value}
    onChange={(newValue) => {
      // Stay on a list while the input is emptied
      chosen = CHOICE_LIST_VALUE;
      onChange(newValue);
    }}
  />
{:else if selectedValue === CHOICE_NUMBER_VALUE}
  <NumberInput
    aria-labelledby={labelId}
    fractional={!integer}
    bind:value={
      () => (typeof value === 'number' ? value : undefined),
      (newValue) => {
        chosen = CHOICE_NUMBER_VALUE;
        // Typing `Infinity` gives a number that can’t be shown again
        onChange(Number.isFinite(newValue) ? newValue : undefined);
      }
    }
  />
{:else if selectedValue === CHOICE_PAIR_VALUE}
  <PairInput
    {labelId}
    {value}
    onChange={(newValue) => {
      chosen = CHOICE_PAIR_VALUE;
      onChange(newValue);
    }}
  />
{/if}
{#if name}
  <DiscardDialog
    bind:open={showDialog}
    {name}
    onOk={() => {
      apply(pending);
    }}
    onCancel={() => {
      revision += 1;
    }}
  />
{/if}
