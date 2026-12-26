<!--
  @component
  The input of the value of a rule in the `condition` option of a field, which depends on the
  operator and the field the rule refers to.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { NumberInput, Option, Select, TextInput } from '@sveltia/ui';

  import ChoiceInput from '$lib/components/admin/config-editor/choice-input.svelte';
  import LinesInput from '$lib/components/admin/config-editor/lines-input.svelte';
  import { getValueInput } from '$lib/services/config/editor/conditions';

  /**
   * @import { RuleDraft } from '$lib/services/config/editor/conditions';
   */

  /**
   * @typedef {object} Props
   * @property {Record<string, any>} rule Rule, a deep state.
   * @property {string} operator Operator the rule shows.
   * @property {Record<string, any> | undefined} target Field the rule refers to, if known.
   * @property {RuleDraft | undefined} draft What’s remembered about the rule.
   * @property {string} labelId ID of the element labeling the input.
   * @property {(value: unknown, text?: boolean) => void} onChange Function called with the new
   * value, or `undefined` to remove it, and whether it’s typed in a text input. Some inputs also
   * report the value they already show.
   */

  /** @type {Props} */
  let { rule, operator, target, draft, labelId, onChange } = $props();

  const value = $derived(rule[operator]);
  const input = $derived(getValueInput(rule, operator, target, draft));
</script>

{#if input.type === 'lines'}
  <LinesInput
    {labelId}
    value={value?.map(String)}
    onChange={(newValue) => {
      onChange(newValue);
    }}
  />
{:else if input.type === 'boolean'}
  {const selected = $derived(typeof value === 'boolean' ? String(value) : undefined)}
  <Select
    aria-labelledby={labelId}
    value={selected}
    onChange={(event) => {
      onChange(event.detail.value === 'true');
    }}
  >
    {#each ['true', 'false'] as choice (choice)}
      <Option value={choice} label={choice} selected={selected === choice} />
    {/each}
  </Select>
{:else if input.type === 'number'}
  <NumberInput
    aria-labelledby={labelId}
    fractional
    bind:value={
      () => value,
      (newValue) => {
        onChange(newValue);
      }
    }
  />
{:else if input.type === 'choice'}
  <ChoiceInput
    {labelId}
    {value}
    values={input.choices}
    strings
    text
    emptyLabel={_('config_editor.choose_value')}
    onChange={(newValue) => {
      onChange(newValue === undefined || newValue === '' ? undefined : String(newValue));
    }}
  />
{:else}
  <TextInput
    flex
    aria-labelledby={labelId}
    spellcheck="false"
    bind:value={
      () => String(value ?? ''),
      (newValue) => {
        onChange(newValue || undefined, true);
      }
    }
  />
{/if}
