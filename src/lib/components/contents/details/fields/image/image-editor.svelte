<!--
  @component
  Implement the editor for an Image field with the `fields` option, which holds an object: the image
  with the same control as any other Image field, followed by its other properties once an image is
  selected. A field taking multiple images is edited as a List field instead.
  @see https://sveltiacms.app/docs/fields/image
-->
<script>
  import { VisibilityObserver } from '@sveltia/ui';

  import FieldEditor from '$lib/components/contents/details/editor/field-editor.svelte';
  import ValidationError from '$lib/components/contents/details/editor/validation-error.svelte';
  import FileEditor from '$lib/components/contents/details/fields/file/file-editor.svelte';
  import { getEntryDraftContext } from '$lib/services/contents/draft/state.svelte';
  import { getFieldValueMapSnapshot } from '$lib/services/contents/draft/value-map.svelte';
  import {
    getFieldEditorContext,
    isInEditorComponent,
  } from '$lib/services/contents/editor/field-context';
  import { getFieldLocaleAccess } from '$lib/services/contents/editor/locale';
  import { getKeysByPrefix } from '$lib/services/contents/entry/key-paths';
  import { removeImageProperties } from '$lib/services/contents/fields/image/fill';
  import { getImageProperty } from '$lib/services/contents/fields/image/properties';

  /**
   * @import { EntryDraft, FieldEditorContext, FieldEditorProps } from '$lib/types/private';
   * @import { Field, ImageField, ObjectFieldWithSubFields } from '$lib/types/public';
   */

  /**
   * @typedef {object} Props
   * @property {ObjectFieldWithSubFields} fieldConfig Field configuration, expanded from that of an
   * Image field.
   */

  const entryDraft = getEntryDraftContext();
  // The editor is always rendered by `<FieldEditor>`, which provides the context
  const { valueStoreKey, parentComponentNames } = /** @type {FieldEditorContext} */ (
    getFieldEditorContext()
  );

  /** @type {FieldEditorProps & Props} */
  const { locale, keyPath, typedKeyPath, fieldId, fieldLabel, fieldConfig, required, readonly } =
    $props();

  const { fields } = $derived(fieldConfig);
  // The source is always there, as it’s added to the field if it’s missing
  const srcField = $derived(
    /** @type {ImageField} */ (fields.find((field) => getImageProperty(field) === 'src')),
  );
  const otherFields = $derived(fields.filter((field) => field !== srcField));
  const srcKeyPath = $derived(`${keyPath}.${srcField.name}`);
  const srcTypedKeyPath = $derived(`${typedKeyPath}.${srcField.name}`);
  const valueMap = $derived(
    getFieldValueMapSnapshot(entryDraft.current, locale, keyPath, valueStoreKey),
  );
  const src = $derived(valueMap[srcKeyPath]);
  const hasProperties = $derived(getKeysByPrefix(valueMap, `${keyPath}.`).length > 0);
  const { isShown, isDuplicated } = $derived(
    getFieldLocaleAccess({
      draft: entryDraft.current,
      fieldConfig: srcField,
      keyPath: srcKeyPath,
      locale,
      valueMap,
      inEditorComponent: isInEditorComponent(valueStoreKey),
    }),
  );
  /**
   * Whether to show the other properties. There’s nothing to describe without an image, unless only
   * the default locale has the image.
   */
  const showProperties = $derived(otherFields.length > 0 && (!!src || (!isShown && hasProperties)));
  /* v8 ignore start -- the editor is only rendered while the draft is there, and the messages are
  set along with the validity */
  const invalid = $derived(entryDraft.current?.validities[locale][srcKeyPath]?.valid === false);
  const errorMessage = $derived(
    entryDraft.current?.validationMessages[locale][srcKeyPath]?.join(' '),
  );
  /* v8 ignore stop */

  /**
   * Get the key paths of a property.
   * @param {Field} field Subfield holding the property.
   * @returns {{ keyPath: string, typedKeyPath: string }} Key paths.
   */
  const getKeyPaths = ({ name }) => ({
    keyPath: `${keyPath}.${name}`,
    typedKeyPath: `${typedKeyPath}.${name}`,
  });

  /**
   * Write the source to the draft. The file editor clears it while a new image is processed, so the
   * other properties are kept until the image is removed for good.
   * @param {string | undefined} value New source.
   */
  const setSrc = (value) => {
    // The properties are added by the file editor once there is an image
    if (src === undefined && !value) {
      return;
    }

    // The source is only written by the editor rendered below, along with the draft
    /** @type {EntryDraft} */ (entryDraft.current)[valueStoreKey][locale][srcKeyPath] = value;
  };
</script>

<div role="none" class={[{ card: showProperties }]}>
  {#if isShown}
    <div
      role="none"
      class="source"
      data-key-path={srcKeyPath}
      data-typed-key-path={srcTypedKeyPath}
    >
      {#if invalid}
        <ValidationError id="{fieldId}-error">{errorMessage}</ValidationError>
      {/if}
      <FileEditor
        {locale}
        keyPath={srcKeyPath}
        typedKeyPath={srcTypedKeyPath}
        {fieldId}
        {fieldLabel}
        fieldConfig={srcField}
        {required}
        readonly={readonly || isDuplicated || srcField.readonly === true}
        {invalid}
        bind:currentValue={() => src, (value) => setSrc(/** @type {string | undefined} */ (value))}
        onRemove={() => {
          removeImageProperties({
            // The Remove button is only offered while the draft is there
            draft: /** @type {EntryDraft} */ (entryDraft.current),
            locale,
            valueStoreKey,
            keyPath: srcKeyPath,
            componentName: parentComponentNames.at(-1),
            fieldConfig: srcField,
          });
        }}
      />
    </div>
  {/if}

  {#if showProperties}
    <div role="none" class="properties">
      {#each otherFields as field (field.name)}
        <VisibilityObserver>
          <FieldEditor {...getKeyPaths(field)} {locale} fieldConfig={field} />
        </VisibilityObserver>
      {/each}
    </div>
  {/if}
</div>

<style>
  /* The image and its properties belong together, like the subfields of a list item */
  .card {
    border-width: 2px;
    border-color: var(--sui-color-border-secondary);
    border-radius: var(--sui-control-md-border-radius);

    .source {
      position: relative;
      padding: var(--field-editor-padding);

      /* The same separator as the one between the properties */
      &:not(:last-child)::after {
        position: absolute;
        inset: auto var(--field-editor-padding) 0;
        height: 1px;
        background-color: var(--sui-color-background-tertiary);
        content: '';
      }
    }
  }
</style>
