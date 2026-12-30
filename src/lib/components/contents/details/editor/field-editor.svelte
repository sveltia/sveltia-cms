<script>
  import { _ } from '@sveltia/i18n';
  import { Alert, Button, Menu, MenuButton, Spacer } from '@sveltia/ui';
  import { tick } from 'svelte';

  import ErrorBoundary from '$lib/components/common/error-boundary.svelte';
  import RequiredMark from '$lib/components/common/required-mark.svelte';
  import CopyMenuItems from '$lib/components/contents/details/editor/copy-menu-items.svelte';
  import FieldEditorGroup from '$lib/components/contents/details/editor/field-editor-group.svelte';
  import GenerateFieldButton from '$lib/components/contents/details/editor/generate-field-button.svelte';
  import ResetMenuItems from '$lib/components/contents/details/editor/reset-menu-items.svelte';
  import TranslateButton from '$lib/components/contents/details/editor/translate-button.svelte';
  import ValidationError from '$lib/components/contents/details/editor/validation-error.svelte';
  import { CustomEditor, getEditor } from '$lib/components/contents/details/fields';
  import { customFieldTypeRegistry } from '$lib/services/api/registries';
  import { isDraftReadonly } from '$lib/services/config/readonly';
  import { isDraftFieldHidden } from '$lib/services/contents/draft/conditions';
  import { getHeldKeyPaths } from '$lib/services/contents/draft/held-values';
  import { getEntryDraftContext } from '$lib/services/contents/draft/state.svelte';
  import { deferDraftWrite } from '$lib/services/contents/draft/update/deferred';
  import { canResetField, resetField } from '$lib/services/contents/draft/update/reset';
  import { isFieldChanged, revertChanges } from '$lib/services/contents/draft/update/revert';
  import { getFieldValueMapSnapshot } from '$lib/services/contents/draft/value-map.svelte';
  import { getFallbackPlaceholder } from '$lib/services/contents/editor/fallback-placeholder';
  import {
    getFieldEditorContext,
    isInEditorComponent,
    setFieldEditorContext,
  } from '$lib/services/contents/editor/field-context';
  import {
    getEditorFieldConfig,
    getFieldEditorFlags,
    getFieldInputLabels,
    TRANSLATABLE_FIELD_TYPES,
  } from '$lib/services/contents/editor/field-flags';
  import {
    focusAddFieldButton,
    focusFieldControl,
  } from '$lib/services/contents/editor/field-focus';
  import { getFieldLocaleAccess } from '$lib/services/contents/editor/locale';
  import { createResetMenuState } from '$lib/services/contents/editor/reset-menu.svelte';
  import {
    getCurrentValue,
    getFieldKind,
    isFieldMultiple,
    isFieldRequired,
  } from '$lib/services/contents/entry/fields';
  import { hasCondition } from '$lib/services/contents/fields/condition-shape';
  import { isAutoNowField } from '$lib/services/contents/fields/date-time/auto-now';
  import { isAutoIncrementField } from '$lib/services/contents/fields/number/auto-increment';
  import { isFieldCollapsed } from '$lib/services/contents/fields/on-demand';
  import { getSeoPlaceholder } from '$lib/services/contents/fields/seo/fallback';
  import { isFieldUnset, isFieldUnsettable } from '$lib/services/contents/fields/unset';
  import { getDraftI18nConfig } from '$lib/services/contents/i18n/config';
  import { getFieldLabel, getLocalizedOption } from '$lib/services/contents/i18n/options';
  import { createRawState } from '$lib/services/utils/state.svelte';
  import { sanitizeHelpText } from '$lib/services/utils/string';
  import { isPendingDeletion } from '$lib/services/workflow';

  /**
   * @import { Component } from 'svelte';
   * @import {
   * DraftValueStoreKey,
   * EntryDraft,
   * FieldContext,
   * FieldEditorContext,
   * InternalLocaleCode,
   * TypedFieldKeyPath,
   * } from '$lib/types/private';
   * @import { FieldResetAction } from '$lib/services/contents/draft/update/reset';
   * @import { CustomField, Field, FieldKeyPath } from '$lib/types/public';
   */

  const parent = getFieldEditorContext();

  /**
   * @typedef {object} Props
   * @property {InternalLocaleCode} locale Current pane’s locale.
   * @property {FieldKeyPath} keyPath Field key path.
   * @property {TypedFieldKeyPath} typedKeyPath Typed field key path.
   * @property {Field} fieldConfig Field configuration.
   * @property {FieldContext} [context] Where the field is rendered.
   * @property {string} [componentName] Name of the parent rich text editor component, if any.
   * @property {DraftValueStoreKey} [valueStoreKey] Key to store the values in {@link EntryDraft}.
   * @property {boolean} [inline] Whether to render only the field’s control, without the label,
   * the hint or the validation message, to be placed within a line of text, as an editor component
   * in the `inline` mode does. A Select or Relation field then always shows a dropdown list, as
   * radio buttons wouldn’t fit.
   * @property {boolean} [hasAddFieldMenu] Whether the field list this field is in ends with the Add
   * Field button, so a field with the `on_demand` option can be hidden while it has no value.
   */

  const entryDraft = getEntryDraftContext();

  /** @type {Props} */
  let {
    locale,
    keyPath,
    typedKeyPath,
    fieldConfig,
    context: fieldContext = parent.fieldContext ?? undefined,
    componentName,
    valueStoreKey = parent.valueStoreKey ?? 'currentValues',
    inline = false,
    hasAddFieldMenu = false,
  } = $props();

  const fieldId = $props.id();

  /**
   * Write a value coming from the widget editor back to the entry draft. Widget editors sync their
   * local state to this binding from an `$effect`, so the write is deferred; see
   * {@link deferDraftWrite}.
   * @param {any} value New value.
   */
  const writeValue = (value) => {
    // Only primitive value fields support two-way binding. Updating an array and object in the
    // draft store has to be handled in each field editor.
    /* v8 ignore next 3 */
    if (typeof value === 'object' && value !== null) {
      return;
    }

    const draft = entryDraft.current;
    const store = valueStoreKey;
    const _locale = locale;
    const _keyPath = keyPath;

    deferDraftWrite(() => {
      /* v8 ignore next 3 -- the editor may have been closed in the meantime */
      if (draft) {
        draft[store][_locale][_keyPath] = value;
      }
    });
  };

  /** @type {{ current: Component | undefined }} */
  const extraHint = createRawState();

  const inEditorComponent = $derived(isInEditorComponent(valueStoreKey));
  const { widget: fieldType = 'string' } = $derived(fieldConfig);
  const hint = $derived(getLocalizedOption({ config: fieldConfig, option: 'hint', locale }) ?? '');
  const required = $derived(isFieldRequired({ fieldConfig, locale }));
  const multiple = $derived(isFieldMultiple(fieldConfig));
  const { prefix, suffix, beforeInputLabel, afterInputLabel, hasExtraLabels } = $derived(
    getFieldInputLabels(fieldConfig),
  );
  const isList = $derived(fieldType === 'list' || multiple);
  const originalValues = $derived(entryDraft.current?.originalValues);
  const { allLocales } = $derived(getDraftI18nConfig(entryDraft.current));
  // Without i18n, the only locale is the one being edited, which leaves none
  const otherLocales = $derived(allLocales.filter((l) => l !== locale));
  // Only the field’s own values are depended on, so the editor isn’t updated whenever another
  // field in the entry changes
  const valueMap = $derived(
    getFieldValueMapSnapshot(entryDraft.current, locale, keyPath, valueStoreKey),
  );
  // Whether the field is shown, and whether it follows the default locale, in this locale
  const {
    canTranslate,
    isDuplicated,
    areKeysDuplicated,
    isShown: canEdit,
  } = $derived(
    getFieldLocaleAccess({
      draft: entryDraft.current,
      fieldConfig,
      keyPath,
      locale,
      valueMap,
      inEditorComponent,
    }),
  );
  // A field hidden by its `condition` option is not rendered. The fields holding it hide their
  // subfields themselves. A rich text editor component’s fields don’t support the option yet. Only
  // the fields the condition reads are depended on, and only for a field that has one
  const conditionHidden = $derived(
    !inEditorComponent &&
      hasCondition(fieldConfig) &&
      isDraftFieldHidden({ draft: entryDraft.current, locale, keyPath, reactive: true }),
  );
  const canCopy = $derived(!inEditorComponent && canTranslate && otherLocales.length);
  const canRevert = $derived(!inEditorComponent && !isDuplicated);
  const customFieldType = $derived(customFieldTypeRegistry.get(fieldType));
  const currentValue = $derived(
    getCurrentValue({ valueMap, keyPath, isList, isCustomFieldType: !!customFieldType }),
  );
  const isRevertDisabled = $derived(
    !isFieldChanged({
      currentValueMap: valueMap,
      originalValueMap: originalValues?.[locale] ?? {},
      keyPath,
    }) && !getHeldKeyPaths(entryDraft.current, locale, keyPath).length,
  );
  const validity = $derived(entryDraft.current?.validities[locale][keyPath]);
  const fieldLabel = $derived(getFieldLabel({ config: fieldConfig, locale }));
  // An entry awaiting deletion is shown for reference only. Unlike `readonly`, which is also set
  // for a duplicated locale, this hides the options that would change the content
  const pendingDeletion = $derived(isPendingDeletion(entryDraft.current?.originalEntry));
  // An entry in a read-only collection, or a read-only collection file, is shown for reference only
  // as well
  const draftReadonly = $derived(isDraftReadonly(entryDraft.current));
  const locked = $derived(pendingDeletion || draftReadonly);
  // A DateTime field with the `auto_now` option is set on save, so it can’t be edited, and it’s
  // hidden while the entry is being created because it has no meaningful value until then. The
  // option is ignored in a rich text editor component, whose values aren’t set on save
  const autoNow = $derived(!inEditorComponent && isAutoNowField(fieldConfig));
  // A Number field with the `auto_increment` option is numbered on save, the same way. It only
  // applies to a field holding one value per entry of an entry collection
  /* v8 ignore start -- The field is only rendered along with a draft, but the draft can be gone
  while the editor is torn down */
  const autoIncrement = $derived(
    !!entryDraft.current &&
      isAutoIncrementField({
        fieldConfig,
        collection: entryDraft.current.collection,
        isIndexFile: entryDraft.current.isIndexFile,
        keyPath,
        inEditorComponent,
      }),
  );
  /* v8 ignore stop */
  const autoSet = $derived(autoNow || autoIncrement);
  const { hidden, readonly, subfieldsReadonly } = $derived(
    getFieldEditorFlags({
      fieldConfig,
      autoSet,
      locked,
      isDuplicated,
      isNew: !!entryDraft.current?.isNew,
      parentReadonly: !!parent.readonly,
    }),
  );
  // With the `fallback_placeholders` i18n option, the default locale’s value is shown as the
  // placeholder of an optional field left empty in another locale, to tell what the site falls back
  // to there. Only the field’s own values in the default locale are depended on, and only for a
  // field that qualifies. An empty property of an SEO field falls back to another field of the
  // entry in the same locale first
  const fallbackPlaceholder = $derived.by(() => {
    const args = {
      draft: entryDraft.current,
      fieldConfig,
      keyPath,
      locale,
      valueMap,
      inEditorComponent,
      readonly,
    };

    return getSeoPlaceholder(args) ?? getFallbackPlaceholder({ ...args, typedKeyPath });
  });

  setFieldEditorContext(
    // svelte-ignore state_referenced_locally
    /** @type {FieldEditorContext} */ ({
      fieldContext,
      parentComponentNames: [...(parent.parentComponentNames ?? []), componentName].filter(Boolean),
      extraHint,
      valueStoreKey,
      /**
       * Get whether the field editors below are rendered right away.
       * @returns {boolean | undefined} Result.
       */
      get eagerFields() {
        return parent.eagerFields;
      },
      /**
       * Get whether the subfields can’t be edited because this field can’t be.
       * @returns {boolean} Result.
       */
      get readonly() {
        return subfieldsReadonly;
      },
    }),
  );

  // With the `unset_optional_fields` output option, an optional field can be left unset
  const unsettable = $derived(
    !inEditorComponent && isFieldUnsettable({ fieldConfig, keyPath, locale }),
  );
  // An Object field has a button of its own to add it
  const unset = $derived(unsettable && fieldType !== 'object' && isFieldUnset(valueMap, keyPath));
  // A field with the `on_demand` option is hidden while unset, and added with the Add Field button
  const collapsed = $derived(
    hasAddFieldMenu &&
      !inEditorComponent &&
      isFieldCollapsed({ draft: entryDraft.current, fieldConfig, keyPath, locale, valueMap }),
  );
  // A field can be restored to its default value or cleared, unless it can’t be edited or its keys
  // follow the default locale, as with a KeyValue field using the `duplicate_keys` i18n strategy
  const canReset = $derived(!inEditorComponent && !readonly && !areKeysDuplicated);
  // The field’s reset actions are taken right away rather than confirmed in a dialog, so only the
  // availability is used
  const resetMenu = createResetMenuState(() => {
    const draft = /** @type {EntryDraft} */ (entryDraft.current);
    const args = { draft, valueMap, fieldConfig, keyPath, locale };

    return {
      restore: canResetField({ ...args, action: 'restore' }),
      clear: canResetField(args),
      ...(unsettable ? { unset: canResetField({ ...args, action: 'unset' }) } : {}),
    };
  });

  /** @type {HTMLElement | undefined} */
  let fieldWrapper = $state();

  /**
   * Give a field left unset a value, then move the focus to its input, as the button just pressed
   * is gone.
   */
  const setUnsetValue = async () => {
    const draft = /** @type {EntryDraft} */ (entryDraft.current);

    resetField({ draft, fieldConfig, keyPath, locale, action: 'set' });
    await tick();
    // The wrapper stays while the field does, and the button just pressed was in it
    focusFieldControl(fieldWrapper);
  };

  /**
   * Take an action chosen from the field’s menu. A field with the `on_demand` option can be hidden
   * by it, which takes away the focused menu button, so move the focus to the Add Field button
   * then.
   * @param {'revert' | FieldResetAction} action Action.
   */
  const resetFieldValue = async (action) => {
    const draft = /** @type {EntryDraft} */ (entryDraft.current);
    // Look up the field list before the field may be gone
    const container = fieldWrapper?.closest('.field')?.parentElement;

    if (action === 'revert') {
      revertChanges({ draft, locale, keyPath });
    } else {
      resetField({ draft, fieldConfig, keyPath, locale, action });
    }

    await tick();

    if (collapsed && container) {
      await focusAddFieldButton(container);
    }
  };

  const invalid = $derived(validity?.valid === false);
  const editorFieldConfig = $derived(getEditorFieldConfig({ fieldConfig, inline }));
  const editorProps = $derived({
    locale,
    keyPath,
    typedKeyPath,
    fieldId,
    fieldLabel,
    fieldConfig: editorFieldConfig,
    readonly,
    required,
    invalid,
  });
</script>

{#snippet beforeInput()}
  {#if beforeInputLabel}
    <div role="none" class="before-input">{@html sanitizeHelpText(beforeInputLabel)}</div>
  {/if}
  {#if prefix}
    <div role="none" class="prefix">{prefix}</div>
  {/if}
{/snippet}

{#snippet afterInput()}
  {#if suffix}
    <div role="none" class="suffix">{suffix}</div>
  {/if}
  {#if afterInputLabel}
    <div role="none" class="after-input">{@html sanitizeHelpText(afterInputLabel)}</div>
  {/if}
{/snippet}

{#if entryDraft.current && canEdit && fieldType !== 'hidden' && inline}
  <!-- Only the field types with a compact control can be inline, which excludes a custom one; see
  `isInlineComponentFieldList()` -->
  {const Editor = $derived(getEditor(fieldConfig))}
  <span
    role="none"
    class="field inline"
    data-field-type={fieldType}
    data-key-path={keyPath}
    data-typed-key-path={typedKeyPath}
  >
    <!-- The control is labelled with this, as it is with the heading otherwise -->
    <span id="{fieldId}-label" hidden>{fieldLabel}</span>
    <ErrorBoundary>
      <Editor
        {...editorProps}
        inline
        bind:currentValue={() => currentValue, (value) => writeValue(value)}
      />
    </ErrorBoundary>
  </span>
{:else if entryDraft.current && canEdit && !(conditionHidden || collapsed || fieldType === 'hidden')}
  <FieldEditorGroup
    aria-label={_('x_field', { values: { field: fieldLabel } })}
    data-field-type={fieldType}
    data-key-path={keyPath}
    data-typed-key-path={typedKeyPath}
    {hidden}
  >
    <header role="none">
      <h4 role="none" id="{fieldId}-label" class="selectable-text">{fieldLabel}</h4>
      {#if !readonly && required}
        <RequiredMark />
      {/if}
      <Spacer flex />
      <GenerateFieldButton
        {fieldConfig}
        {fieldLabel}
        {locale}
        {keyPath}
        {typedKeyPath}
        {readonly}
        {inEditorComponent}
      />
      {#if canCopy && !draftReadonly && TRANSLATABLE_FIELD_TYPES.includes(fieldType)}
        <TranslateButton size="small" {locale} {otherLocales} {keyPath} />
      {/if}
      <!-- Every option in the menu edits the content, which a read-only entry doesn’t allow -->
      {#if !draftReadonly && (canCopy || canRevert || canReset)}
        <MenuButton
          variant="ghost"
          size="small"
          iconic
          disabled={pendingDeletion}
          popupPosition="bottom-right"
          aria-label={_('show_field_options')}
          onclick={resetMenu.update}
          onkeydown={resetMenu.update}
        >
          {#snippet popup()}
            <Menu ariaLabel={_('field_options')}>
              {#if canCopy}
                <CopyMenuItems {locale} {otherLocales} {keyPath} submenu />
              {/if}
              <!-- A field that can be copied from another locale can be reverted as well, so the
              menu always offers it -->
              <ResetMenuItems
                scope="field"
                separator={!!canCopy}
                available={{
                  revert: !isRevertDisabled,
                  ...(canReset ? resetMenu.availability : {}),
                }}
                onSelect={resetFieldValue}
              />
            </Menu>
          {/snippet}
        </MenuButton>
      {/if}
    </header>
    {#if validity?.valid === false}
      <ValidationError id="{fieldId}-error">
        {entryDraft.current?.validationMessages[locale][keyPath]?.join(' ')}
      </ValidationError>
    {/if}
    <div
      bind:this={fieldWrapper}
      role="none"
      class={['field-wrapper', { 'has-extra-labels': hasExtraLabels }]}
    >
      <ErrorBoundary>
        {#if unset}
          <div role="none" class="unset">
            <span>{_('not_set')}</span>
            {#if canReset}
              <Button
                variant="tertiary"
                size="small"
                label={_('set_value')}
                onclick={() => setUnsetValue()}
              />
            {/if}
          </div>
        {:else if customFieldType}
          {@render beforeInput()}
          <CustomEditor
            {...{ ...editorProps, fieldConfig: /** @type {CustomField} */ (fieldConfig) }}
            control={customFieldType.control}
            {currentValue}
          />
          {@render afterInput()}
        {:else if getFieldKind(fieldConfig) === 'unknown'}
          <Alert status="warning">
            {_('unsupported_field_type_x', { values: { name: fieldType } })}
          </Alert>
        {:else}
          {const Editor = $derived(getEditor(fieldConfig))}
          {@render beforeInput()}
          <Editor
            {...editorProps}
            placeholder={fallbackPlaceholder}
            bind:currentValue={() => currentValue, (value) => writeValue(value)}
          />
          {@render afterInput()}
        {/if}
      </ErrorBoundary>
    </div>
    {#if !readonly && (hint || extraHint.current)}
      {const ExtraHint = $derived(extraHint.current)}
      <div role="none" class="footer selectable-text">
        {#if hint}
          <p class="hint">{@html sanitizeHelpText(hint)}</p>
        {/if}
        {#if !unset}
          <ExtraHint {fieldConfig} {locale} {currentValue} placeholder={fallbackPlaceholder} />
        {/if}
      </div>
    {/if}
  </FieldEditorGroup>
{/if}

<style>
  .field-wrapper {
    &.has-extra-labels {
      display: flex;
      align-items: center;
      justify-content: flex-start;
      gap: 4px;
    }

    :global {
      :is(input[type='text'], textarea) {
        width: 100%;
      }

      /* A native color, date or time input is still styled for a custom field type that renders
        one. The built-in editors use Sveltia UI components instead, which have the `sui` class and
        styles of their own, so they’re left out */

      input:is([type='color']:not(.sui), [type='number']) {
        border-width: 1px;
        border-color: var(--sui-color-border);
        border-radius: var(--sui-control-md-border-radius);
        height: var(--sui-button-md-height);
        color: inherit;
        background-color: var(--sui-textbox-background-color);
      }

      input:is([type='file'], [type='checkbox']) {
        color: inherit;
      }

      & > div {
        color: inherit;
      }

      input:is([type='date'], [type='datetime-local'], [type='time']):not(.sui) {
        margin: var(--sui-focus-ring-width);
        border-width: var(--sui-textbox-border-width, 1px);
        border-color: var(--sui-color-border);
        border-radius: var(--sui-control-md-border-radius);
        padding: var(--sui-textbox-singleline-padding);
        width: auto;
        height: var(--sui-textbox-height);
        color: var(--sui-textbox-color);
        background-color: var(--sui-textbox-background-color);
        font-family: var(--sui-textbox-font-family);
        font-size: var(--sui-textbox-font-size);
        text-transform: uppercase;

        &:disabled {
          opacity: 0.4;
        }
      }

      input[aria-invalid='true']:is(
          [type='color'],
          [type='date'],
          [type='datetime-local'],
          [type='time']
        ):not(.sui) {
        border-color: var(--sui-color-error-border);
      }

      input:read-only {
        /* Make readonly inputs selectable */
        -webkit-user-select: text;
        user-select: text;
        pointer-events: auto;
      }
    }
  }

  .unset {
    display: flex;
    gap: 8px;
    align-items: center;
    color: var(--sui-color-text-tertiary);
  }

  .before-input,
  .after-input,
  .prefix,
  .suffix {
    color: var(--sui-color-text-secondary);
    white-space: nowrap;
  }

  .hint {
    flex: auto;
    margin-inline: var(--sui-focus-ring-width) !important;
    margin-block: var(--sui-focus-ring-width) 0 !important;
    font-size: var(--sui-font-size-sm);
    line-height: var(--sui-line-height-normal);
    color: var(--sui-color-text-tertiary);
  }

  .footer {
    display: flex;
    gap: 16px;
    justify-content: flex-end;
    margin-top: 4px;

    /* The length meter of an SEO field takes the whole line below the hint */
    &:has(:global(.length-meter)) {
      flex-wrap: wrap;
      row-gap: 4px;
    }
  }
</style>
