<!--
  @component
  The input of the `default_template` option of an entry collection: a list to choose one of the
  collection’s entry templates, or a text input while there is none to list.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Option, Select, TextInput } from '@sveltia/ui';

  import { canListTemplates, getTemplateChoices } from '$lib/services/config/editor/templates';
  import { getEntryTemplates } from '$lib/services/contents/templates';

  /**
   * @typedef {object} Props
   * @property {string} labelId ID of the element labeling the input.
   * @property {unknown} value Value of the option.
   * @property {unknown} collectionName Collection name, which its templates are stored under.
   * @property {(value: string | undefined) => void} onChange Function called with the new value,
   * or `undefined` to leave the option out.
   */

  /** @type {Props} */
  let { labelId, value, collectionName, onChange } = $props();

  const templates = $derived(
    typeof collectionName === 'string' ? getEntryTemplates(collectionName) : [],
  );
  const selectedValue = $derived(typeof value === 'string' ? value : '');
</script>

{#if canListTemplates(templates, value)}
  <Select
    aria-labelledby={labelId}
    value={selectedValue}
    onChange={(event) => {
      const { value: newValue } = event.detail;

      // The list also reports its value as it opens, which must not change the configuration
      if (newValue !== selectedValue) {
        onChange(newValue || undefined);
      }
    }}
  >
    <Option value="" label={_('config_editor.default')} selected={selectedValue === ''} />
    {#each getTemplateChoices(templates, value) as choice (choice.value)}
      <Option value={choice.value} label={choice.label} selected={selectedValue === choice.value} />
    {/each}
  </Select>
{:else}
  <TextInput
    flex
    aria-labelledby={labelId}
    spellcheck="false"
    bind:value={() => selectedValue, onChange}
  />
{/if}
