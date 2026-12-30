<!--
  @component
  Implement the preview for a DateTime field with the `fields` option, which holds an object: the
  date in the time zone picked next to it.
  @see https://sveltiacms.app/docs/fields/datetime
-->
<script>
  import DateTimePreview from '$lib/components/contents/details/fields/date-time/date-time-preview.svelte';
  import { getEntryDraftContext } from '$lib/services/contents/draft/state.svelte';
  import { getFieldValueMapSnapshot } from '$lib/services/contents/draft/value-map.svelte';
  import { getDateTimeKeyPaths } from '$lib/services/contents/fields/date-time/properties';
  import { getZonedFieldConfig } from '$lib/services/contents/fields/date-time/zoned';

  /**
   * @import {
   * ExpandedDateTimeField,
   * FieldPreviewProps,
   * TypedFieldKeyPath,
   * } from '$lib/types/private';
   * @import { DateTimeField } from '$lib/types/public';
   */

  /**
   * @typedef {object} Props
   * @property {ExpandedDateTimeField} fieldConfig Field configuration.
   */

  const entryDraft = getEntryDraftContext();

  /** @type {FieldPreviewProps & Props} */
  let { locale, keyPath, typedKeyPath, fieldConfig } = $props();

  const paths = $derived(getDateTimeKeyPaths(fieldConfig, keyPath));
  const dateTypedKeyPath = $derived(
    /** @type {TypedFieldKeyPath} */ (`${typedKeyPath}.${paths.dateTimeField.name}`),
  );
  const valueMap = $derived(getFieldValueMapSnapshot(entryDraft.current, locale, keyPath));
  // Built as a whole, as the preview doesn’t read every one of its props
  const previewProps = $derived({
    locale,
    keyPath: paths.dateKeyPath,
    typedKeyPath: dateTypedKeyPath,
    fieldConfig: getZonedFieldConfig(
      /** @type {DateTimeField} */ (paths.dateTimeField),
      paths.zoneKeyPath ? valueMap[paths.zoneKeyPath] : undefined,
    ),
    currentValue: valueMap[paths.dateKeyPath],
  });
</script>

<DateTimePreview {...previewProps} />
