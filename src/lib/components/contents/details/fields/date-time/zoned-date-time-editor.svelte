<!--
  @component
  Implement the editor for a DateTime field with the `fields` option, which holds an object: the
  date with the same control as any other DateTime field, and a dropdown next to it to pick the
  time zone the date is in.
  @see https://sveltiacms.app/docs/fields/datetime
-->
<script>
  import { Combobox, Option } from '@sveltia/ui';

  import ValidationError from '$lib/components/contents/details/editor/validation-error.svelte';
  import DateTimeEditor from '$lib/components/contents/details/fields/date-time/date-time-editor.svelte';
  import { getEntryDraftContext } from '$lib/services/contents/draft/state.svelte';
  import { deferDraftWrite } from '$lib/services/contents/draft/update/deferred';
  import { getFieldValueMapSnapshot } from '$lib/services/contents/draft/value-map.svelte';
  import { getFieldEditorContext } from '$lib/services/contents/editor/field-context';
  import { isFieldRequired } from '$lib/services/contents/entry/fields';
  import {
    getInputTimeZone,
    getTimeZoneChoices,
    setDateTimeValue,
    setTimeZone,
  } from '$lib/services/contents/fields/date-time/draft';
  import { getDate } from '$lib/services/contents/fields/date-time/parse';
  import { getDateTimeSubFields } from '$lib/services/contents/fields/date-time/properties';
  import { getZonedFieldConfig } from '$lib/services/contents/fields/date-time/zoned';
  import { getTimeZoneOptionLabel } from '$lib/services/contents/fields/date-time/zones';
  import { getFieldLabel, getLocalizedOption } from '$lib/services/contents/i18n/options';
  import { sanitizeHelpText } from '$lib/services/utils/string';

  /**
   * @import {
   * DateTimePropertyField,
   * EntryDraft,
   * ExpandedDateTimeField,
   * FieldEditorContext,
   * FieldEditorProps,
   * TypedFieldKeyPath,
   * } from '$lib/types/private';
   * @import { DateTimeField, FieldKeyPath } from '$lib/types/public';
   */

  /**
   * @typedef {object} Props
   * @property {ExpandedDateTimeField} fieldConfig Field configuration, expanded from that of a
   * DateTime field.
   */

  const entryDraft = getEntryDraftContext();
  // The editor is always rendered by `<FieldEditor>`, which provides the context
  const { valueStoreKey } = /** @type {FieldEditorContext} */ (getFieldEditorContext());

  /** @type {FieldEditorProps & Props} */
  const { locale, keyPath, typedKeyPath, fieldId, fieldLabel, fieldConfig, readonly } = $props();

  const subFields = $derived(getDateTimeSubFields(fieldConfig));
  const dateTimeField = $derived(
    /** @type {DateTimeField} */ (/** @type {unknown} */ (subFields.dateTimeField)),
  );
  const timeZoneField = $derived(subFields.timeZoneField);
  const dateKeyPath = $derived(
    /** @type {FieldKeyPath} */ (`${keyPath}.${subFields.dateTimeField.name}`),
  );
  const dateTypedKeyPath = $derived(
    /** @type {TypedFieldKeyPath} */ (`${typedKeyPath}.${subFields.dateTimeField.name}`),
  );
  const zoneKeyPath = $derived(/** @type {FieldKeyPath} */ (`${keyPath}.${timeZoneField?.name}`));
  const valueMap = $derived(
    getFieldValueMapSnapshot(entryDraft.current, locale, keyPath, valueStoreKey),
  );
  const value = $derived(valueMap[dateKeyPath]);
  const storedZone = $derived(timeZoneField ? valueMap[zoneKeyPath] : undefined);
  /**
   * Time zone the date had while the user was retyping it: an input is empty until every part of
   * the date is filled in, which clears the zone.
   */
  let typedZone = $state('');
  /**
   * Time zone picked while there’s neither a date nor a zone in the draft, to be written along with
   * the first date, so the draft doesn’t get a zone without a date.
   */
  let pickedZone = $state('');
  const shownZone = $derived(storedZone || (value ? '' : pickedZone));
  const inputZone = $derived(
    getInputTimeZone({ fieldConfig, value, storedZone: shownZone || (value ? '' : typedZone) }),
  );
  const zonedConfig = $derived(getZonedFieldConfig(dateTimeField, inputZone));
  const dateReadonly = $derived(readonly || dateTimeField.readonly === true);
  const zoneReadonly = $derived(
    dateReadonly || /** @type {{ readonly?: boolean }} */ (timeZoneField)?.readonly === true,
  );
  const required = $derived(isFieldRequired({ fieldConfig: dateTimeField, locale }));
  /* v8 ignore start -- the editor is only rendered while the draft is there, and the messages are
  set along with the validity */
  const invalid = $derived(entryDraft.current?.validities[locale][dateKeyPath]?.valid === false);
  const errorMessage = $derived(
    entryDraft.current?.validationMessages[locale][dateKeyPath]?.join(' '),
  );
  /* v8 ignore stop */

  // The dropdown is only rendered for a field with a time zone, which these are read for
  const zoneField = $derived(/** @type {DateTimePropertyField} */ (timeZoneField));
  const choices = $derived(getTimeZoneChoices(zoneField, shownZone));
  // The offsets in the labels are those on the date, so they follow daylight saving time
  const labelDate = $derived(value ? getDate(value, zonedConfig, locale) : undefined);
  const zoneLabel = $derived(getFieldLabel({ config: zoneField, locale }));
  const zoneHint = $derived(
    getLocalizedOption({ config: zoneField, option: 'hint', locale }) ?? '',
  );

  /**
   * Whether the dropdown has been reached, so all of its several hundred options are needed. Only
   * the selected one is rendered until then, to keep an entry with many dates quick to open.
   */
  let reached = $state(false);

  const renderedZones = $derived(
    reached ? choices.zones : choices.zones.filter((zone) => zone === choices.selected),
  );

  // Built as a whole, as the editor doesn’t read every one of its props
  const editorProps = $derived({
    locale,
    keyPath: dateKeyPath,
    typedKeyPath: dateTypedKeyPath,
    fieldId,
    fieldLabel,
    fieldConfig: zonedConfig,
    required,
    readonly: dateReadonly,
    invalid,
    hideTimeZone: !!timeZoneField,
  });

  /** @type {HTMLElement | undefined} */
  let dateElement = $state();

  /**
   * Get the target of a write to the draft. The draft is there while the editor is.
   * @returns {{ draft: EntryDraft, locale: string, valueStoreKey: any, keyPath: FieldKeyPath,
   * fieldConfig: ExpandedDateTimeField }} Target.
   */
  const getTarget = () => ({
    draft: /** @type {EntryDraft} */ (entryDraft.current),
    locale,
    valueStoreKey,
    keyPath,
    fieldConfig,
  });

  /**
   * Write the date. The date editor writes from an effect, so the write is deferred; see
   * {@link deferDraftWrite}.
   * @param {string} newValue New date.
   */
  const writeDate = (newValue) => {
    const target = getTarget();
    const timeZone = inputZone;

    if (!newValue && dateElement?.contains(document.activeElement)) {
      typedZone = /** @type {string} */ (inputZone ?? '');
    }

    deferDraftWrite(() => {
      setDateTimeValue({ ...target, value: newValue, timeZone });
    });
  };

  /**
   * Write the time zone picked by the user, or keep it until there’s a date. A zone stored without
   * one is replaced, so a file that has it can be fixed.
   * @param {string} timeZone Time zone.
   */
  const pickTimeZone = (timeZone) => {
    typedZone = '';

    if (value || storedZone) {
      setTimeZone({ ...getTarget(), timeZone });
    } else {
      pickedZone = timeZone;
    }
  };

  // The picked zone has gone to the draft with the date, or a date has come from elsewhere
  $effect(() => {
    if (value) {
      pickedZone = '';
    }
  });
</script>

<div role="none" class="zoned-date-time">
  <div
    bind:this={dateElement}
    role="none"
    class="date"
    data-key-path={dateKeyPath}
    data-typed-key-path={dateTypedKeyPath}
    onfocusout={({ relatedTarget }) => {
      if (!dateElement?.contains(/** @type {Node | null} */ (relatedTarget))) {
        typedZone = '';
      }
    }}
  >
    {#if invalid}
      <ValidationError id="{fieldId}-error">{errorMessage}</ValidationError>
    {/if}
    <DateTimeEditor
      {...editorProps}
      bind:currentValue={() => value, (newValue) => writeDate(/** @type {string} */ (newValue))}
    />
  </div>

  {#if timeZoneField}
    <div
      role="none"
      class="time-zone"
      data-key-path={zoneKeyPath}
      data-typed-key-path={`${typedKeyPath}.${timeZoneField.name}`}
      onfocusin={() => {
        reached = true;
      }}
      onpointerdown={() => {
        reached = true;
      }}
    >
      <Combobox
        editable={false}
        value={choices.selected}
        readonly={zoneReadonly}
        aria-label={zoneLabel}
        onChange={(/** @type {CustomEvent} */ { detail }) => {
          pickTimeZone(detail.value);
        }}
      >
        {#each renderedZones as zone (zone)}
          <Option value={zone} label={getTimeZoneOptionLabel(zone, labelDate)} />
        {/each}
      </Combobox>
      {#if zoneHint && !zoneReadonly}
        <p class="hint">{@html sanitizeHelpText(zoneHint)}</p>
      {/if}
    </div>
  {/if}
</div>

<style>
  .zoned-date-time {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    gap: 8px 16px;
  }

  .time-zone {
    /* Wide enough for the longest zone names, or the dropdown cuts off all but the offset */
    flex: 1 1 360px;
    min-width: 0;
    max-width: 400px;
    --sui-combobox-min-width: 100%;
  }

  .hint {
    margin: 4px 8px 0;
    color: var(--sui-color-text-secondary);
    font-size: var(--sui-font-size-sm);
  }
</style>
