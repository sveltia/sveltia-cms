<script>
  import { _ } from '@sveltia/i18n';
  import { Option, OptionGroup, Select } from '@sveltia/ui';

  import {
    getSelectedTranslatorOptionValue,
    getTranslatorOptionGroups,
    selectTranslator,
  } from '$lib/services/integrations/translators';

  /**
   * @import { TranslatorOption } from '$lib/services/integrations/translators';
   */

  const selectedValue = $derived(getSelectedTranslatorOptionValue());
</script>

{#snippet options(/** @type {TranslatorOption[]} */ list)}
  {#each list as { label, value } (value)}
    <Option {label} {value} selected={value === selectedValue} />
  {/each}
{/snippet}

<Select
  ariaLabel={_('prefs.i18n.translators.default.select_service')}
  value={selectedValue}
  onChange={(event) => {
    selectTranslator(event.detail.value);
  }}
>
  {#each getTranslatorOptionGroups() as { label, options: list }, index (index)}
    {#if label}
      <OptionGroup {label}>
        {@render options(list)}
      </OptionGroup>
    {:else}
      {@render options(list)}
    {/if}
  {/each}
</Select>
