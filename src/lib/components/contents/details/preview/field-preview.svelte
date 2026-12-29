<script>
  import ErrorBoundary from '$lib/components/common/error-boundary.svelte';
  import { CustomPreview, getPreview } from '$lib/components/contents/details/fields';
  import { customFieldTypeRegistry } from '$lib/services/api/registries';
  import { isDraftFieldHidden } from '$lib/services/contents/draft/conditions';
  import { getEntryDraftContext } from '$lib/services/contents/draft/state.svelte';
  import { writePreviewValue } from '$lib/services/contents/draft/update/preview';
  import { getFieldValueMapSnapshot } from '$lib/services/contents/draft/value-map.svelte';
  import {
    highlightEditorField,
    isInteractiveTarget,
    isTextSelected,
    rememberSelection,
  } from '$lib/services/contents/editor/fields';
  import { getFieldLocaleAccess } from '$lib/services/contents/editor/locale';
  import { getCurrentValue, isFieldMultiple } from '$lib/services/contents/entry/fields';
  import { hasCondition } from '$lib/services/contents/fields/condition-shape';
  import { isFieldLeftUnset } from '$lib/services/contents/fields/unset';
  import { getFieldLabel } from '$lib/services/contents/i18n/options';

  /**
   * @import { InternalLocaleCode, TypedFieldKeyPath } from '$lib/types/private';
   * @import { CustomField, Field, FieldKeyPath, VisibleField } from '$lib/types/public';
   */

  /**
   * @typedef {object} Props
   * @property {InternalLocaleCode} locale Current pane’s locale.
   * @property {FieldKeyPath} keyPath Field key path.
   * @property {TypedFieldKeyPath} typedKeyPath Typed field key path.
   * @property {Field} fieldConfig Field configuration.
   * @property {boolean} [showLabel] Whether to show the field label/header. Defaults to `true`.
   */

  const entryDraft = getEntryDraftContext();
  /** ID of the draft being previewed. The preview is rendered again for another one. */
  const draftId = entryDraft.current?.id;

  /** @type {Props} */
  let { locale, keyPath, typedKeyPath, fieldConfig, showLabel = true } = $props();

  const { widget: fieldType = 'string' } = $derived(fieldConfig);
  const { preview = true } = $derived(/** @type {VisibleField} */ (fieldConfig));
  const fieldLabel = $derived(getFieldLabel({ config: fieldConfig, locale }));
  const multiple = $derived(isFieldMultiple(fieldConfig));
  const isList = $derived(fieldType === 'list' || multiple);
  const valueMap = $derived(getFieldValueMapSnapshot(entryDraft.current, locale, keyPath));
  // A field duplicated along with an ancestor is shown in the other locales like in `FieldEditor`
  const { isShown } = $derived(
    getFieldLocaleAccess({ draft: entryDraft.current, fieldConfig, keyPath, locale, valueMap }),
  );
  // Like in `FieldEditor`, the fields holding this one hide their subfields themselves
  const conditionHidden = $derived(
    hasCondition(fieldConfig) &&
      isDraftFieldHidden({ draft: entryDraft.current, locale, keyPath, reactive: true }),
  );
  const customFieldType = $derived(customFieldTypeRegistry.get(fieldType));
  /* v8 ignore start -- only read with a field configuration, which can be missing; see below */
  const Preview = $derived(fieldConfig ? getPreview(fieldConfig) : undefined);
  /* v8 ignore stop */
  const currentValue = $derived(
    getCurrentValue({ valueMap, keyPath, isList, isCustomFieldType: !!customFieldType }),
  );
  // A field left unset has nothing to show, not even the value an empty one would, like `false`
  const unset = $derived(
    !!fieldConfig && isFieldLeftUnset({ fieldConfig, keyPath, locale, valueMap }),
  );
  const previewProps = $derived({ locale, keyPath, typedKeyPath, fieldConfig, currentValue });

  /**
   * Write a value given by a custom field preview to the entry draft.
   * @param {any} value New value.
   */
  const handleChange = (value) => {
    writePreviewValue({ draft: entryDraft.current, draftId, locale, keyPath, value });
  };
</script>

<!-- Render nothing for a missing field configuration, e.g. when a custom preview template asks
  for a key path that isn’t a configured field. The derived values above are read past the check -->
{#if fieldConfig && fieldType !== 'hidden' && preview && isShown && !unset && !conditionHidden}
  <!-- A click is only a shortcut to the field in the Edit Pane, which the keyboard reaches with the
    Tab key anyway, so the field is neither a tab stop nor a group here. The label, if shown, is a
    heading that tells which field it is -->
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <section
    role="none"
    data-field-type={fieldType}
    data-key-path={keyPath}
    data-typed-key-path={typedKeyPath}
    onmousedowncapture={rememberSelection}
    onclick={(event) => {
      event.stopPropagation();

      // Leave the text the user has just selected alone, and let a custom preview be interacted
      // with without moving the focus away
      if (!isTextSelected(event) && !(customFieldType?.preview && isInteractiveTarget(event))) {
        highlightEditorField({ locale, keyPath });
      }
    }}
  >
    {#if showLabel}
      <h4>{fieldLabel}</h4>
    {/if}
    <ErrorBoundary>
      {#if customFieldType?.preview}
        <CustomPreview
          {...{ ...previewProps, fieldConfig: /** @type {CustomField} */ (fieldConfig) }}
          preview={customFieldType.preview}
          onChange={handleChange}
        />
      {:else if Preview}
        <Preview {...previewProps} />
      {/if}
    </ErrorBoundary>
  </section>
{/if}

<style>
  :global(.entry-preview) section {
    overflow: hidden;
    /* Don’t set margin here because it makes scroll sync bumpy. The inline padding is here rather
      than on the document, so the hover background covers the width */
    padding: 12px var(--entry-preview-padding-inline);
    transition: background-color 200ms;

    /* Show which field a click would highlight: only the innermost one under the pointer, as a
      click picks that one. Not on a touch screen, where the hover state sticks after a tap */

    @media (hover: hover) {
      /* Not in fullscreen mode, where a click does nothing */
      &:hover:not(:has([data-key-path]:hover), :global(:modal *)) {
        background-color: color-mix(in srgb, var(--sui-color-background-hover) 50%, transparent);
      }
    }

    h4 {
      color: var(--sui-color-text-secondary);
      font-size: var(--sui-font-size-sm);

      &:not(:last-child) {
        margin-bottom: 8px;
      }
    }

    :global {
      & > * {
        margin-inline: auto;
        max-width: 768px;
      }

      p {
        margin: 8px auto 0;
      }

      img {
        max-height: 800px !important;
      }

      .sui.alert {
        margin-block: 16px;
      }
    }
  }

  @media (width < 768px) {
    /* Remove the padding to make an image or an embedded video full-width */
    :global(.entry-preview) section > :global(p:has(img, iframe, video)) {
      margin-inline: calc(var(--entry-preview-padding-inline) * -1);
    }

    /* A top-level field, which is wrapped for the Edit Pane to find it before it’s rendered */
    :global(.entry-preview > [data-lazy-key-path]) {
      & > section:is([data-field-type='file'], [data-field-type='image']):has(:global(img)),
      & > section:is([data-field-type='video']):has(:global(:is(video, iframe))),
      & > section:is([data-field-type='string']):has(:global(iframe)) {
        overflow: visible;
      }

      & > section:is([data-field-type='file'], [data-field-type='image']) :global(img) {
        width: 100%;
        max-height: none !important;
      }

      & > section:is([data-field-type='video']) :global(video) {
        width: 100%;
      }
    }
  }
</style>
