<!--
  @component
  Menu button adding one of the fields with the `on_demand` option that have no value to the field
  list it’s at the end of. Nothing is shown if there’s none to add.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Icon, Menu, MenuButton, MenuItem } from '@sveltia/ui';
  import { tick } from 'svelte';

  import { getEntryDraftContext } from '$lib/services/contents/draft/state.svelte';
  import {
    getFieldEditorContext,
    isInEditorComponent,
  } from '$lib/services/contents/editor/field-context';
  import { focusAddedField } from '$lib/services/contents/editor/field-focus';
  import { addOnDemandField, getAddableFields } from '$lib/services/contents/editor/on-demand';
  import { getFieldLabel } from '$lib/services/contents/i18n/options';

  /**
   * @import { OnDemandField } from '$lib/services/contents/editor/on-demand';
   * @import { EntryDraft, InternalLocaleCode } from '$lib/types/private';
   */

  /**
   * @typedef {object} Props
   * @property {InternalLocaleCode} locale Current pane’s locale.
   * @property {OnDemandField[]} fields Fields of the list.
   */

  const entryDraft = getEntryDraftContext();
  const parent = getFieldEditorContext();

  /** @type {Props} */
  let { locale, fields } = $props();

  /** @type {HTMLElement | undefined} */
  let wrapper = $state();

  const addableFields = $derived(
    getAddableFields({
      draft: entryDraft.current,
      locale,
      // A rich text editor component’s fields don’t support the option, so they’re never hidden
      fields: isInEditorComponent(parent.valueStoreKey) ? [] : fields,
      parentReadonly: !!parent.readonly,
    }),
  );

  /**
   * Add a field, then move the focus to it.
   * @param {OnDemandField} field Field.
   */
  const addField = async ({ fieldConfig, keyPath }) => {
    // The button is gone if this is the last field to add, so look up the list first
    const container = /** @type {HTMLElement} */ (wrapper?.parentElement);

    addOnDemandField({
      // The menu is only shown while the draft is there
      draft: /** @type {EntryDraft} */ (entryDraft.current),
      locale,
      fieldConfig,
      keyPath,
    });
    await tick();
    await focusAddedField(container, keyPath);
  };
</script>

{#if addableFields.length}
  <div role="none" class="add-field" bind:this={wrapper}>
    <MenuButton variant="tertiary" size="small" label={_('add_field')}>
      {#snippet startIcon()}
        <Icon name="add" />
      {/snippet}
      {#snippet endIcon()}{/snippet}
      {#snippet popup()}
        <Menu ariaLabel={_('add_field')}>
          {#each addableFields as field (field.keyPath)}
            <MenuItem
              label={getFieldLabel({ config: field.fieldConfig, locale })}
              onclick={() => addField(field)}
            />
          {/each}
        </Menu>
      {/snippet}
    </MenuButton>
  </div>
{/if}

<style>
  .add-field {
    margin-inline: auto;
    padding: var(--field-editor-padding);
    max-width: calc(768px + var(--field-editor-padding) * 2);
  }
</style>
