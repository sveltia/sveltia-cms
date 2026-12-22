<!--
  @component
  The input of an option that takes more than one kind of value: a list to choose the option’s
  default, one of its values, or another kind of value. **Text** shows a text input, **List** a
  multi-line input for a list of strings, and **Custom** an object, whose own form the containing
  form shows.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Option, Select, TextInput } from '@sveltia/ui';
  import { isObject } from '@sveltia/utils/object';

  import LinesInput from '$lib/components/admin/config-editor/lines-input.svelte';
  import {
    CHOICE_LIST_VALUE,
    CHOICE_OBJECT_VALUE,
    CHOICE_TEXT_VALUE,
    fromChoiceValue,
    getSelectValues,
    toChoiceValue,
  } from '$lib/services/config/editor/option-values';

  /**
   * @typedef {object} Props
   * @property {string} labelId ID of the element labeling the inputs.
   * @property {unknown} value Value of the option.
   * @property {string[]} [values] Values to choose from, booleans as `true` and `false`.
   * @property {boolean} [text] Whether to offer entering any text.
   * @property {boolean} [list] Whether to offer entering a list of strings.
   * @property {boolean} [custom] Whether to offer an object, whose form the containing form shows.
   * @property {string} [emptyLabel] Label of the choice leaving the option out. Default: “Default”.
   * @property {(value: string | boolean | string[] | Record<string, any> | undefined) => void}
   * onChange Function called with the new value, or `undefined` to leave the option out.
   */

  /** @type {Props} */
  let {
    labelId,
    value,
    values,
    text = false,
    list = false,
    custom = false,
    emptyLabel,
    onChange,
  } = $props();

  /**
   * Text or a list chosen, which keeps its input shown while it’s empty, when the option is left
   * out.
   * @type {typeof CHOICE_TEXT_VALUE | typeof CHOICE_LIST_VALUE | undefined}
   */
  let chosen = $state();

  const selectedValue = $derived(chosen ?? toChoiceValue(value, { values, text, list }));
</script>

<Select
  aria-labelledby={labelId}
  value={selectedValue}
  onChange={(event) => {
    const { value: newValue } = event.detail;

    // Text or a list is entered in the input next to the list. Until then the option is left out,
    // unless it holds one already, e.g. as the list reports its value
    if (newValue === CHOICE_TEXT_VALUE || newValue === CHOICE_LIST_VALUE) {
      chosen = newValue;

      if (toChoiceValue(value, { text, list }) !== newValue) {
        onChange(undefined);
      }

      return;
    }

    chosen = undefined;

    // Keep the options of an object chosen again, e.g. as the list reports its value
    if (newValue !== CHOICE_OBJECT_VALUE || !isObject(value)) {
      onChange(fromChoiceValue(newValue));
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
  {#if custom}
    <Option
      value={CHOICE_OBJECT_VALUE}
      label={_('config_editor.custom')}
      selected={selectedValue === CHOICE_OBJECT_VALUE}
    />
  {/if}
</Select>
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
{/if}
