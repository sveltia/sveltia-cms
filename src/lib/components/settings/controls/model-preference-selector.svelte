<!--
  @component
  Picker of the AI model for a task, which is saved in the user preferences.
-->
<script>
  /**
   * @import { ModelPreference } from '$lib/services/integrations/ai/model-preference';
   */

  import ModelOptionSelect from '$lib/components/settings/controls/model-option-select.svelte';

  /**
   * @typedef {object} Props
   * @property {string} ariaLabel Label of the picker.
   * @property {ModelPreference} preference Choice of the model.
   * @property {boolean} [disabled] Whether the picker is disabled.
   * @property {'ghost'} [variant] Style variant of the picker.
   * @property {'small' | 'medium'} [size] Size of the picker.
   */

  /** @type {Props} */
  const {
    ariaLabel,
    preference,
    disabled = false,
    variant = undefined,
    size = undefined,
  } = $props();
</script>

<ModelOptionSelect
  {ariaLabel}
  groups={preference.getOptionGroups()}
  value={preference.getSelectedOptionValue()}
  {disabled}
  {variant}
  {size}
  onSelect={preference.select}
/>
