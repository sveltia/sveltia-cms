<!--
  @component
  Implement the preview for a Relation field.
  @see https://decapcms.org/docs/widgets/#Relation
  @see https://sveltiacms.app/docs/fields/relation
-->
<script>
  import { getEntryDraftContext } from '$lib/services/contents/draft/state.svelte';
  import { createTargetEntryGetter } from '$lib/services/contents/fields/relation/editor';
  import { getFieldOptions } from '$lib/services/contents/fields/relation/helpers/field-options';
  import { getPreviewLabels } from '$lib/services/contents/fields/relation/helpers/preview';
  import { getUnlistedEntries } from '$lib/services/contents/fields/relation/quick-add/host';
  import { getCanonicalLocale, getDirection, getListFormatter } from '$lib/services/contents/i18n';

  /**
   * @import { FieldPreviewProps } from '$lib/types/private';
   * @import { RelationField } from '$lib/types/public';
   */

  /**
   * @typedef {object} Props
   * @property {RelationField} fieldConfig Field configuration.
   * @property {string | string[] | undefined} currentValue Field value.
   */

  const entryDraft = getEntryDraftContext();

  /** @type {FieldPreviewProps & Props} */
  let { locale, fieldConfig, currentValue } = $props();

  const listFormatter = $derived(getListFormatter(locale));
  // The entries created from the editor are shown by their labels, like the saved ones
  const getTargetEntries = $derived(
    createTargetEntryGetter({ draft: entryDraft.current, fieldConfig }),
  );
  const options = $derived(
    getFieldOptions({
      locale,
      fieldConfig,
      getTargetEntries,
      pendingEntries: getUnlistedEntries(entryDraft.current),
    }),
  );
  const refValues = $derived(getPreviewLabels({ fieldConfig, currentValue, options }));
</script>

{#if refValues.length}
  <p lang={getCanonicalLocale(locale)} dir={getDirection(locale)}>
    {listFormatter.format(refValues)}
  </p>
{/if}
