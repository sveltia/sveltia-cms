<!--
  @component
  The choice between an item of a list written as a name only, and as an object with options.
-->
<script>
  import ChoiceInput from '$lib/components/admin/config-editor/choice-input.svelte';

  /**
   * @typedef {object} Props
   * @property {string} name Name of the item.
   * @property {Record<string, any> | undefined} value Object of the item, or `undefined` for one
   * written as a name.
   * @property {(customized: boolean) => void} onChange Function called with whether the item is to
   * be an object.
   */

  /** @type {Props} */
  let { name, value, onChange } = $props();

  const formId = $props.id();
</script>

<div role="none" class="choice">
  <code id="{formId}-label">{name}</code>
  <ChoiceInput
    labelId="{formId}-label"
    {value}
    custom
    onChange={(newValue) => {
      onChange(!!newValue);
    }}
  />
</div>

<style>
  .choice {
    display: flex;
    align-items: center;
    gap: 8px;
  }
</style>
