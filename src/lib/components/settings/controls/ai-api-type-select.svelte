<!--
  @component
  Picker of the API type of a custom AI endpoint, with the option to use the default one.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Option, Select } from '@sveltia/ui';

  /**
   * @import { AiApiType } from '$lib/types/public';
   */

  /**
   * @typedef {object} Props
   * @property {AiApiType | '' | undefined} value Selected API type, or an empty value for the
   * default.
   * @property {(value: AiApiType | undefined) => void} onSelect Function called with the API type
   * the user has selected, or `undefined` for the default.
   */

  /** @type {Props} */
  const { value, onSelect } = $props();

  /** @type {AiApiType[]} */
  const API_TYPES = ['chat-completions', 'responses', 'messages'];
</script>

<Select
  ariaLabel={_('prefs.ai.custom_models.api_type')}
  value={value ?? ''}
  onChange={(event) => {
    onSelect(/** @type {AiApiType | ''} */ (event.detail.value) || undefined);
  }}
>
  <Option value="" label={_('prefs.ai.custom_models.api_type_default')} selected={!value} />
  {#each API_TYPES as type (type)}
    <Option
      value={type}
      label={_(`prefs.ai.custom_models.api_type_${type.replace('-', '_')}`)}
      selected={value === type}
    />
  {/each}
</Select>
