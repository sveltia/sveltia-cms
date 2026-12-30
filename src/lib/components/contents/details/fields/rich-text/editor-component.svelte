<script>
  import { _ } from '@sveltia/i18n';
  import { Button, Dialog, Spacer, VisibilityObserver } from '@sveltia/ui';
  import equal from 'fast-deep-equal';
  import { onMount } from 'svelte';
  import { on } from 'svelte/events';

  import Image from '$lib/components/assets/shared/image.svelte';
  import RemoveButton from '$lib/components/common/remove-button.svelte';
  import FieldEditor from '$lib/components/contents/details/editor/field-editor.svelte';
  import NestedFieldGroupTabs from '$lib/components/contents/details/editor/nested-field-group-tabs.svelte';
  import ObjectHeader from '$lib/components/contents/details/fields/object/object-header.svelte';
  import ObjectSummary from '$lib/components/contents/details/fields/object/object-summary.svelte';
  import { isInlineComponentFieldList } from '$lib/services/config/parser/editor-components';
  import {
    getEntryDraftByElement,
    setEntryDraftContext,
    setEntryDraftRoot,
  } from '$lib/services/contents/draft/state.svelte';
  import { deferDraftWrite } from '$lib/services/contents/draft/update/deferred';
  import { getValueMapSnapshot } from '$lib/services/contents/draft/value-map.svelte';
  import { setFieldEditorContext } from '$lib/services/contents/editor/field-context';
  import { revealInvalidNestedFieldGroups } from '$lib/services/contents/editor/nested-field-groups';
  import { awaitPendingFieldUpdates } from '$lib/services/contents/editor/pending';
  import { getDraftFieldArgs } from '$lib/services/contents/entry/fields';
  import { getFieldsInGroup, hasFieldGroupTabs } from '$lib/services/contents/fields/field-groups';
  import { getUnlistedEntries } from '$lib/services/contents/fields/relation/quick-add/host';
  import {
    handleComponentBlockKeyDown,
    handleComponentPlaceholderKeyDown,
  } from '$lib/services/contents/fields/rich-text/components/keyboard';
  import {
    getComponentDisplayValues,
    getComponentSummary,
  } from '$lib/services/contents/fields/rich-text/components/summary';
  import { getComponentThumbnail } from '$lib/services/contents/fields/rich-text/components/thumbnail';
  import {
    followReadonly,
    getParentComponentNames,
  } from '$lib/services/contents/fields/rich-text/components/utils';
  import { validateComponentValues } from '$lib/services/contents/fields/rich-text/components/validate';
  import {
    deleteKeysByPrefix,
    deleteOwnKeysByPrefix,
    flattenWithPrefix,
    getValuesByPrefix,
    reconcileComponentValues,
  } from '$lib/services/contents/fields/rich-text/components/values';
  import { createStableDerivedState, watch } from '$lib/services/utils/state.svelte';

  /**
   * @import { EntryDraftState } from '$lib/services/contents/draft/state.svelte';
   * @import {
   * DraftValueStoreKey,
   * EntryDraft,
   * FieldEditorContext,
   * FieldGroupInfo,
   * InternalLocaleCode,
   * MediaFieldSource,
   * TypedFieldKeyPath,
   * } from '$lib/types/private';
   * @import { EditorComponentMode, Field, FieldKeyPath, RawEntryContent } from '$lib/types/public';
   */

  /**
   * Entry draft state of the editor this component is rendered in. Lexical mounts the component
   * outside the Svelte component tree, so the state can’t come from the context; it’s looked up
   * through the DOM once the component is in place, along with the locale and key path below.
   * @type {EntryDraftState | undefined}
   */
  let entryDraft = $state();

  // The field editors rendered below expect the state in the context, which has to be set now,
  // before the state is resolved, so hand them a stand-in that follows it
  setEntryDraftContext({
    /**
     * Get the current draft.
     * @returns {EntryDraft | null | undefined} Draft.
     */
    get current() {
      return entryDraft?.current;
    },
    /* v8 ignore start -- only the entry editor toolbar and overlay, which are never rendered within
    a component, replace the draft or check whether it’s been modified */
    /**
     * Replace the current draft.
     * @param {EntryDraft | null | undefined} draft Draft.
     */
    set current(draft) {
      if (entryDraft) {
        entryDraft.current = draft;
      }
    },
    /**
     * Get whether the current draft has been modified.
     * @returns {boolean} Result.
     */
    get modified() {
      return entryDraft?.modified ?? false;
    },
    /* v8 ignore stop */
  });

  /**
   * Names of the components this one is nested in, the outermost first. They’re looked up through
   * the DOM like the draft state, as the context doesn’t reach here, and handed down to the field
   * editors below, so a rich text field among them knows every component it’s nested in.
   * @type {string[]}
   */
  let parentComponentNames = $state.raw([]);
  /**
   * Whether the rich text field this component is in can’t be edited, e.g. with the `readonly`
   * option or in a locale that follows the default one. It’s also looked up through the DOM, and
   * handed down to the field editors below, which are otherwise unaware of it.
   */
  let readonly = $state(false);
  /**
   * Whether the field editors are rendered right away, as this component, or one it’s nested in,
   * has field groups. A field in a tab that isn’t selected would otherwise never be rendered, and a
   * value only written by its editor, such as a UUID, would be missing from the text.
   */
  let eagerFields = $state(false);

  setFieldEditorContext(
    /** @type {FieldEditorContext} */ ({
      /**
       * Get the names of the components this one is nested in.
       * @returns {string[]} Names.
       */
      get parentComponentNames() {
        return parentComponentNames;
      },
      /**
       * Get whether the field editors are rendered right away.
       * @returns {boolean} Result.
       */
      get eagerFields() {
        return eagerFields;
      },
      /**
       * Get whether the fields can’t be edited.
       * @returns {boolean} Result.
       */
      get readonly() {
        return readonly;
      },
    }),
  );

  /**
   * @typedef {object} Props
   * @property {string} componentName Rich text editor component name.
   * @property {string} label Field label.
   * @property {EditorComponentMode} [mode] Editing mode for the component. Default: `'block'`.
   * @property {boolean} [inline] Whether the component is inline. Default: `false`.
   * @property {boolean} [collapsed] Whether to collapse the object by default (`block` mode only).
   * Default: `false`.
   * @property {string} [summary] Summary template for the placeholder text (`dialog` mode) or the
   * collapsed block (`block` mode), e.g. `{{title}}`.
   * @property {string} [thumbnail] Name of an Image or File field whose image is displayed as a
   * thumbnail in the placeholder (`dialog` mode) or the collapsed block (`block` mode), e.g.
   * `icon`.
   * @property {Field[]} fields Subfield definitions.
   * @property {FieldGroupInfo[]} [fieldGroups] Field groups of the component, shown as tabs, except
   * in inline mode.
   * @property {Record<string, any> | undefined} values Value map.
   * @property {Record<string, any>} [initialValues] Values a freshly inserted component starts with
   * in place of the defaults of the same top-level fields, as returned by the component’s
   * `onInsert` function.
   * @property {(event: CustomEvent) => void} [onChange] Custom `change` event handler. It receives
   * an `update` event with the values, or a `remove` event, whose detail is `{ cancelled: true }`
   * when the insertion of a new component is cancelled in the dialog, rather than the component
   * removed.
   */

  /** @type {Props} */
  let {
    componentName,
    label,
    mode = 'block',
    inline = false,
    collapsed = false,
    summary,
    thumbnail,
    fields,
    fieldGroups = undefined,
    values,
    initialValues,
    onChange = () => undefined,
  } = $props();

  const fieldId = $props.id();

  /** @type {HTMLElement | undefined} */
  let wrapper = $state();
  /** @type {InternalLocaleCode} */
  let locale = $state('');
  /** @type {FieldKeyPath} */
  let keyPath = $state('');
  // Block mode only
  /** @type {TypedFieldKeyPath} */
  let typedKeyPath = $state('');
  /** @type {boolean} */
  // svelte-ignore state_referenced_locally
  let expanded = $state(!collapsed);
  // Dialog mode only
  /** @type {boolean} */
  let dialogOpen = $state(false);
  /**
   * Snapshot of values when dialog opens, used to restore on cancel.
   * @type {Record<string, any> | undefined}
   */
  let valuesSnapshot = $state(undefined);
  /**
   * Whether this is a freshly inserted component (no existing values). Initialized once in
   * `onMount` so it doesn’t change when `values` is later assigned defaults.
   */
  let isNewComponent = $state(false);

  /**
   * Whether the component has any fields to edit. A component without fields can still be used as
   * a placeholder, but there is nothing to expand or collapse in block mode, or to edit in a dialog
   * in dialog mode.
   */
  const shownFields = $derived(getFieldsInGroup(fields));
  const hasFields = $derived(shownFields.length > 0);
  /**
   * Whether the field’s control is rendered within the text (inline mode). The fields are checked
   * when the configuration is parsed, but a component registered later isn’t, so one with fields
   * the mode can’t have falls back to the block mode.
   */
  const inlineControl = $derived(mode === 'inline' && isInlineComponentFieldList(fields));
  /**
   * Names of this component and those it’s nested in, which the components nested in its fields
   * read with {@link getParentComponentNames}.
   */
  const componentPath = $derived(JSON.stringify([...parentComponentNames, componentName]));

  /* v8 ignore start -- the key paths are resolved together once the component is in place */
  const keyPathPrefix = $derived(!keyPath ? '' : `${keyPath}:${fieldId}:`);
  const typedKeyPathPrefix = $derived(!typedKeyPath ? '' : `${typedKeyPath}:${fieldId}:`);
  /* v8 ignore stop */
  /**
   * Get the wrapper element.
   * @returns {HTMLElement | undefined} Wrapper.
   */
  export const getElement = () => wrapper;

  /**
   * Handle a key pressed within the block, once the field controls in it have handled the key. The
   * listener is added with `on()` in the bubble phase rather than as an `onkeydown` attribute or in
   * the capture phase: Svelte delegates `keydown` to the root, which the event must not reach, and
   * stopping it any earlier would keep it from the controls, e.g. the Enter key in a list or the
   * arrow keys in a combobox. `on()` runs the delegated listeners below the block first.
   * @param {KeyboardEvent} event `keydown` event.
   */
  const handleBlockKeyDown = (event) => {
    handleComponentBlockKeyDown(event, {
      wrapper,
      readonly,
      /**
       * Remove the block.
       * @returns {void}
       */
      onRemove: () => onChange(new CustomEvent('remove')),
    });
  };

  /**
   * Key to store the current values in the {@link entryDraft}. Usually `currentValues`, but we use
   * `extraValues` here to store additional values for a rich text editor component.
   * @type {DraftValueStoreKey}
   */
  const valueStoreKey = 'extraValues';
  /**
   * Previous values for the editor component, used to detect changes (block mode only).
   * @type {RawEntryContent | undefined}
   */
  let previousValues = undefined;
  /**
   * Whether `values` has just been replaced with the data of the node with {@link setValues}, e.g.
   * after an undo, so the values are written to the draft as they are, and not reported back to the
   * node, which would add a step to the history and drop what can be redone.
   */
  let valuesFromNode = false;
  /**
   * Whether `values` has just been replaced with those this component has reported to the node. The
   * draft may have newer ones by then, e.g. when a component is inserted in a field of a component
   * that’s new itself, so the values must not be written back to it.
   */
  let valuesReported = false;
  /**
   * Whether the component has been unmounted, after which a deferred write must not put its values
   * back into the draft. A plain variable, as it’s read outside of any reactive context.
   */
  let unmounted = false;
  /**
   * Plain copies of the draft, locale and key path prefix, updated from an effect, which the
   * teardown reads instead of the reactive state: reading a derived value in a teardown makes
   * Svelte walk the graph below it, which costs exponentially more with each level of nesting.
   * @type {{ draft?: EntryDraft | null, locale: InternalLocaleCode, keyPathPrefix: string }}
   */
  let teardownState = { locale: '', keyPathPrefix: '' };

  /**
   * Current values for the editor component. These values are stored in the {@link entryDraft}
   * under the `extraValues` key, with the key path prefixed with the parent field’s key path, e.g.
   * `body:c12:image`.
   *
   * The values are picked out of a snapshot of all the `extraValues`, which changes whenever any
   * component in the entry is edited. The prefixed key paths aren’t subtrees the value map keeps a
   * version of, so the values are kept as long as they’re the same instead, and what depends on
   * them only reacts to a change of this component’s own values.
   */
  const _currentValues = createStableDerivedState(() => {
    if (!(entryDraft?.current && locale && keyPath)) {
      return undefined;
    }

    return getValuesByPrefix(
      getValueMapSnapshot(entryDraft.current, locale, valueStoreKey),
      keyPathPrefix,
    );
  });
  /** @type {RawEntryContent | undefined} */
  const currentValues = $derived(_currentValues.current);

  /**
   * Attach the draft state to the element holding the fields in the dialog (dialog mode only). The
   * dialog is rendered outside the entry editor, so a component nested in a rich text field there
   * would otherwise never find the draft with {@link getEntryDraftByElement}; the element also
   * carries the locale in its `data-locale` attribute, while the field editors carry the key paths.
   * @param {HTMLElement} element Element.
   */
  const attachEntryDraft = (element) => {
    if (entryDraft) {
      setEntryDraftRoot(element, entryDraft);
    }
  };

  /**
   * Replace the component values with the data of the node, which changes without the component
   * knowing when the change is undone or redone.
   * @param {Record<string, any>} newValues New values.
   * @param {object} [options] Options.
   * @param {boolean} [options.reported] Whether the values are those the component has reported to
   * the node itself.
   */
  export const setValues = (newValues, { reported = false } = {}) => {
    if (!equal(newValues, values)) {
      valuesFromNode = !reported;
      valuesReported = reported;
      values = newValues;
    }
  };

  /**
   * Open the dialog and take a snapshot of current values (dialog mode only).
   */
  const openDialog = () => {
    // There is nothing to edit, so the component is inserted and kept as is
    if (!hasFields) {
      return;
    }

    /* v8 ignore next -- the values are set up before the dialog can be opened */
    valuesSnapshot = currentValues ? { ...currentValues } : undefined;
    dialogOpen = true;
  };

  /**
   * Handle a key pressed on the placeholder (dialog mode only). The listener is added with `on()`
   * rather than as an `onkeydown` attribute, which Svelte delegates to the root, so the rich text
   * editor would act on the key first.
   * @param {KeyboardEvent} event `keydown` event.
   */
  const handlePlaceholderKeyDown = (event) => {
    handleComponentPlaceholderKeyDown(event, {
      readonly,
      onOpen: openDialog,
      /**
       * Remove the component.
       * @returns {void}
       */
      onRemove: () => onChange(new CustomEvent('remove')),
    });
  };

  /**
   * Restore values from snapshot, used on cancel (dialog mode only).
   */
  const restoreValues = () => {
    const draft = entryDraft?.current;

    /* v8 ignore next -- the dialog is only open while the draft is there, with a snapshot */
    if (draft && locale && keyPath && valuesSnapshot) {
      // Clear current values
      deleteKeysByPrefix(draft[valueStoreKey][locale], keyPathPrefix);
      // Restore snapshot
      Object.assign(draft[valueStoreKey][locale], flattenWithPrefix(valuesSnapshot, keyPathPrefix));
    }
  };

  /**
   * Handle remove action (dialog mode only).
   */
  const handleRemove = () => {
    dialogOpen = false;
    onChange(new CustomEvent('remove'));
  };

  /**
   * Handle OK button click. Validates fields and only closes if valid (dialog mode only). A change
   * just made in a rich text field in the dialog, including one in a component nested there, only
   * reaches the draft a moment later, so wait for it first, or the previous values would be used.
   */
  const handleOk = async () => {
    await awaitPendingFieldUpdates();

    const draft = entryDraft?.current;

    /* v8 ignore next 3 -- the dialog can only be confirmed while the draft is being edited */
    if (!draft) {
      return;
    }

    if (validateComponentValues({ draft, locale, keyPathPrefix })) {
      isNewComponent = false;
      dialogOpen = false;
      onChange(new CustomEvent('update', { detail: currentValues }));
      valuesSnapshot = undefined;
    } else {
      // Show the tabs with the errors
      revealInvalidNestedFieldGroups(draft, { locale, prefix: keyPathPrefix });
    }
  };

  /**
   * Handle Cancel button click. Restores values from snapshot and closes dialog (dialog mode only).
   * If the component was newly inserted, cancel the insertion instead of leaving it with empty
   * state, which brings back the text it has replaced.
   */
  const handleCancel = () => {
    if (isNewComponent) {
      dialogOpen = false;
      onChange(new CustomEvent('remove', { detail: { cancelled: true } }));
    } else {
      restoreValues();
      dialogOpen = false;
      valuesSnapshot = undefined;
    }
  };

  /**
   * The asset or URL of a thumbnail that couldn’t be shown, which is then replaced with the text.
   * Raw, as a deep state would wrap the asset in a proxy that never equals the asset itself.
   * @type {MediaFieldSource['asset'] | string | undefined}
   */
  let brokenThumbnail = $state.raw();

  /**
   * The image to display as a thumbnail in the placeholder or collapsed block, taken from the field
   * named with the `thumbnail` option. The draft is required to look up the field’s collection.
   * Only the dialog mode placeholder and the collapsed block read this, so it’s never worked out
   * while a block is expanded.
   * @type {MediaFieldSource | undefined}
   */
  const thumbnailSource = $derived.by(() => {
    const draft = entryDraft?.current;

    if (!draft) {
      return undefined;
    }

    const source = getComponentThumbnail({
      thumbnailFieldName: thumbnail,
      values: getComponentDisplayValues({ currentValues, values, fields }),
      componentName,
      collectionName: draft.collectionName,
      fileName: draft.fileName,
      isIndexFile: draft.isIndexFile,
      entry: draft.originalEntry,
      files: draft.files,
      locale,
    });

    return source && (source.asset ?? source.url) !== brokenThumbnail ? source : undefined;
  });

  /**
   * Replace a thumbnail that couldn’t be shown with the text.
   */
  const handleThumbnailError = () => {
    const { asset, url } = /** @type {MediaFieldSource} */ (thumbnailSource);

    brokenThumbnail = asset ?? url;
  };

  /**
   * The summary of the component: the formatted summary template if it produces anything, or the
   * first string field’s value otherwise. It falls back to the `values` prop when `currentValues`
   * has no field data yet, e.g. on initial render or before the store has been notified with the
   * values.
   */
  const componentSummary = $derived.by(() => {
    const draft = entryDraft?.current;

    return getComponentSummary({
      template: summary,
      currentValues,
      values,
      fields,
      locale,
      fieldArgs: draft
        ? {
            ...getDraftFieldArgs(draft, { componentName }),
            pendingEntries: getUnlistedEntries(draft),
          }
        : undefined,
    });
  });
  /**
   * The text to display in the placeholder (dialog mode only): the summary, or the component label
   * as a last resort, which is omitted when a thumbnail is shown. The collapsed block (block mode)
   * shows the summary only, as its header shows the label.
   */
  const displayText = $derived(componentSummary || (thumbnailSource ? '' : label));
  const summaryId = `object-${fieldId}-summary`;
  // Whether the collapsed block has anything to show, which also describes the block
  const showSummary = $derived(hasFields && !expanded && !!(componentSummary || thumbnailSource));

  onMount(() => {
    // Requested before the frame below, so the state is known by the time the field editors render
    const stopFollowingReadonly = followReadonly(wrapper, (value) => {
      readonly = value;
    });

    window.requestAnimationFrame(() => {
      // The component may have been removed before the frame came, e.g. by an undo right after
      // inserting it, in which case it must neither write to the draft nor open the dialog
      if (unmounted) {
        return;
      }

      // Get the draft state, locale and key path from the closest containers
      entryDraft = getEntryDraftByElement(wrapper);
      // Before the locale and key path, which render the field editors: they read the names once
      parentComponentNames = getParentComponentNames(wrapper);

      eagerFields =
        hasFieldGroupTabs(fields, fieldGroups) ||
        !!wrapper?.parentElement?.closest('[data-eager-fields]');

      const localeContainer = /** @type {HTMLElement} */ (wrapper?.closest('[data-locale]'));
      const keyPathContainer = /** @type {HTMLElement} */ (wrapper?.closest('[data-key-path]'));

      locale = /** @type {string} */ (localeContainer?.dataset.locale);
      keyPath = /** @type {string} */ (keyPathContainer?.dataset.keyPath);

      if (mode !== 'dialog') {
        typedKeyPath = /** @type {string} */ (keyPathContainer?.dataset.typedKeyPath);
      }

      // Capture whether this is a newly inserted component (before $effect assigns defaults)
      isNewComponent = !values;

      // Auto-open dialog for freshly inserted components (dialog mode only)
      if (mode === 'dialog' && isNewComponent) {
        openDialog();
      }
    });

    return () => {
      // Read the plain copies: reading reactive state here would make Svelte walk the graph below
      const { draft, locale: _locale, keyPathPrefix: _keyPathPrefix } = teardownState;

      unmounted = true;
      stopFollowingReadonly();

      // Remove the values and validities from the draft when the component is unmounted. The
      // deletion is deferred like a write, as an unmount can happen while an effect is running. The
      // prefix carries the ID of this component instance, so nothing else, e.g. the component
      // mounted again in its place, can have written values under it in the meantime
      if (draft) {
        deferDraftWrite(() => {
          deleteKeysByPrefix(draft[valueStoreKey][_locale], _keyPathPrefix);
          // Deleting a value drops the text held back from it, but a field may not have one yet
          deleteKeysByPrefix(draft.heldValues?.[_locale], _keyPathPrefix);
          deleteKeysByPrefix(draft.validities[_locale], _keyPathPrefix);
        });
      }
    };
  });

  // Keep plain copies of what the teardown above needs
  $effect(() => {
    teardownState = {
      draft: entryDraft?.current,
      locale,
      keyPathPrefix,
    };
  });

  watch(
    () => [values, locale, keyPath],
    () => {
      if (entryDraft?.current && locale && keyPath) {
        const fromNode = valuesFromNode;
        const reported = valuesReported;

        valuesFromNode = false;
        valuesReported = false;

        if (reported) {
          return;
        }

        const reconciledValues = reconcileComponentValues({
          values,
          initialValues,
          fields,
          componentName,
          locale,
          defaultLocale: entryDraft.current.defaultLocale,
        });

        // Only reassign when something actually changed, or this would run forever
        if (reconciledValues !== values) {
          values = reconciledValues;
        }

        // The node already holds these values, so they don’t have to be reported to it (block mode)
        if (fromNode) {
          previousValues = values;
        }

        if (!equal(values, currentValues)) {
          const draftState = /** @type {EntryDraftState} */ (entryDraft);

          const flatValues = flattenWithPrefix(
            /** @type {Record<string, any>} */ (values),
            keyPathPrefix,
          );

          // This runs from an effect, so the write to the draft is deferred. The draft is looked up
          // again, as it may have been replaced by then, e.g. reset after a save
          deferDraftWrite(() => {
            const draft = draftState.current;

            // Lexical unmounts the component on its own schedule, which may come after the draft
            // has been closed
            /* v8 ignore next 3 -- the editor is closed between the effect and this microtask */
            if (!draft) {
              return;
            }

            if (!unmounted) {
              // The node’s data replaces the values as a whole, e.g. a list item an undo removes,
              // while the components nested in the fields keep theirs
              if (fromNode) {
                deleteOwnKeysByPrefix(draft[valueStoreKey][locale], keyPathPrefix);
              }

              Object.assign(draft[valueStoreKey][locale], flatValues);
            }
          });
        }

        // A new component without fields skips the dialog, so it’s inserted right away (dialog mode
        // only; block mode reports the values whenever they change)
        if (mode === 'dialog' && !hasFields && isNewComponent) {
          isNewComponent = false;
          onChange(new CustomEvent('update', { detail: values }));
        }
      }
    },
  );

  // Block mode: forward onChange whenever currentValues change
  watch(
    () => [mode, currentValues],
    () => {
      if (mode !== 'dialog' && !equal(previousValues, currentValues)) {
        onChange(new CustomEvent('update', { detail: currentValues }));
        previousValues = currentValues;
      }
    },
  );
</script>

{#snippet fieldEditors(
  /**
   * @type {{
   * editorFields: Field[],
   * typedPrefix: string,
   * observe: boolean,
   * inline?: boolean,
   * }}
   */ { editorFields, typedPrefix, observe, inline: inlineField = false },
)}
  {#each editorFields as fieldConfig (fieldConfig.name)}
    {#snippet fieldEditor()}
      <FieldEditor
        {locale}
        keyPath="{keyPathPrefix}{fieldConfig.name}"
        typedKeyPath="{typedPrefix}{fieldConfig.name}"
        {fieldConfig}
        context="rich-text-editor-component"
        {componentName}
        {valueStoreKey}
        inline={inlineField}
      />
    {/snippet}
    {#if observe && !eagerFields}
      <VisibilityObserver>
        {@render fieldEditor()}
      </VisibilityObserver>
    {:else}
      {@render fieldEditor()}
    {/if}
  {/each}
{/snippet}

{#snippet groupedFieldEditors(
  /** @type {{ typedPrefix: string, observe: boolean }} */ { typedPrefix, observe },
)}
  <NestedFieldGroupTabs
    draft={entryDraft?.current}
    {locale}
    {fields}
    {fieldGroups}
    groupsKey={keyPathPrefix}
    eager={eagerFields}
  >
    {#snippet panel(editorFields)}
      {@render fieldEditors({ editorFields, typedPrefix, observe })}
    {/snippet}
  </NestedFieldGroupTabs>
{/snippet}

{#if mode === 'dialog'}
  <!-- Dialog mode: compact placeholder that opens a dialog on click, unless there are no fields;
  it can still be focused then, to be removed with the Backspace key -->
  <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
  <span
    role={hasFields ? 'button' : 'img'}
    class={[
      'component',
      inline ? 'inline' : 'block',
      'placeholder',
      { static: !hasFields, 'thumbnail-only': !!thumbnailSource && !displayText },
    ]}
    bind:this={wrapper}
    contenteditable="false"
    tabindex="0"
    aria-label={label}
    title={label}
    data-key-path-prefix={keyPathPrefix}
    data-component-name={componentName}
    onclick={() => {
      openDialog();
    }}
    {@attach (element) => on(element, 'keydown', handlePlaceholderKeyDown)}
  >
    {#if thumbnailSource}
      <Image
        asset={thumbnailSource.asset}
        src={thumbnailSource.url}
        variant="icon"
        cover
        onError={handleThumbnailError}
      />
    {/if}
    {#if displayText}
      <span role="none">{displayText}</span>
    {/if}
  </span>

  {#if hasFields}
    <Dialog
      title={label}
      bind:open={dialogOpen}
      size="large"
      showOk={false}
      showCancel={false}
      onCancel={() => {
        // The Escape key dismisses the dialog just like the Cancel button
        handleCancel();
      }}
    >
      <div
        role="none"
        class="fields"
        data-locale={locale}
        data-component-path={componentPath}
        data-eager-fields={eagerFields || undefined}
        {@attach attachEntryDraft}
      >
        {#if locale && keyPath}
          {@render groupedFieldEditors({ typedPrefix: keyPathPrefix, observe: false })}
        {/if}
      </div>
      {#snippet footer()}
        <!-- A read-only component can only be viewed, so the dialog can only be dismissed -->
        {#if !readonly}
          <Button
            variant="secondary"
            label={_('remove')}
            onclick={() => {
              handleRemove();
            }}
          />
        {/if}
        <Spacer flex={true} />
        {#if !readonly}
          <Button
            variant="primary"
            label={_(isNewComponent ? 'insert' : 'update')}
            onclick={() => {
              handleOk();
            }}
          />
        {/if}
        <Button
          variant="secondary"
          label={_('cancel')}
          onclick={() => {
            handleCancel();
          }}
        />
      {/snippet}
    </Dialog>
  {/if}
{:else if inlineControl}
  <!-- Inline mode: the control of the only field, right within the text -->
  <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
  <span
    role="group"
    class="component inline-field"
    bind:this={wrapper}
    contenteditable="false"
    tabindex="0"
    aria-label={label}
    title={label}
    data-key-path-prefix={keyPathPrefix}
    data-component-name={componentName}
    data-component-path={componentPath}
    data-eager-fields={eagerFields || undefined}
    {@attach (element) => on(element, 'keydown', handleBlockKeyDown)}
  >
    {#if locale && keyPath}
      {@render fieldEditors({
        editorFields: shownFields,
        typedPrefix: typedKeyPathPrefix,
        observe: false,
        inline: true,
      })}
    {/if}
  </span>
{:else}
  <!-- Block mode: expandable block with ObjectHeader -->
  <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
  <div
    role="group"
    class={[
      'component',
      inline ? 'inline' : 'block',
      'wrapper',
      { expanded: hasFields && expanded },
    ]}
    bind:this={wrapper}
    contenteditable="false"
    tabindex="0"
    aria-label={label}
    aria-describedby={showSummary ? summaryId : undefined}
    data-key-path-prefix={keyPathPrefix}
    data-component-name={componentName}
    data-component-path={componentPath}
    data-eager-fields={eagerFields || undefined}
    {@attach (element) => on(element, 'keydown', handleBlockKeyDown)}
  >
    <ObjectHeader
      {label}
      controlId="object-{fieldId}-item-list"
      expandable={hasFields}
      bind:expanded
    >
      {#snippet endContent()}
        {#if !readonly}
          <RemoveButton
            onclick={() => {
              onChange(new CustomEvent('remove'));
            }}
          />
        {/if}
      {/snippet}
    </ObjectHeader>
    {#if hasFields}
      <div role="none" class="item-list" id="object-{fieldId}-item-list">
        {#if locale && keyPath && expanded}
          {@render groupedFieldEditors({ typedPrefix: typedKeyPathPrefix, observe: true })}
        {:else if showSummary}
          <ObjectSummary
            summary={componentSummary}
            thumbnail={thumbnailSource}
            id={summaryId}
            onThumbnailError={handleThumbnailError}
          />
        {/if}
      </div>
    {/if}
  </div>
{/if}

<style>
  .component {
    &.block {
      display: block;

      &:not(:first-child) {
        margin-top: var(--sui-paragraph-margin);
      }

      &:not(:last-child) {
        margin-bottom: var(--sui-paragraph-margin);
      }
    }

    &.inline {
      display: inline-block;
    }
  }

  .wrapper {
    border-width: 2px;
    border-color: var(--sui-color-border-secondary);
    border-radius: var(--sui-control-md-border-radius);
    width: 100%;
    color: var(--sui-color-text-secondary); /* Reset color within a link */
    background-color: var(--sui-color-background);
    /* The same for the corners of the sticky toolbar of an editor in the component, which would
      otherwise have the color of the dialog the component is in, if any */
    --sui-text-editor-surface-color: var(--sui-color-background);
    white-space: normal;
    -webkit-user-select: none;
    user-select: none;

    &:focus {
      outline-color: var(--sui-focus-ring-color);
    }

    /* Make the input fields compact within the built-in image component */
    &:is(
      [data-component-name='image'],
      [data-component-name='linked-image'],
      [data-component-name='uncaptioned-image'],
      [data-component-name='uncaptioned-linked-image']
    ) {
      :global {
        @media (768px <= width) {
          /* Hide the bottom border */
          [data-field-type]::after {
            display: none;
          }

          [data-field-type='string'] {
            display: flex;
            align-items: center;
            gap: 8px;
            padding-block: 0 16px;

            h4 {
              margin-bottom: 0 !important;
            }

            .field-wrapper {
              flex: auto;
            }
          }
        }

        button {
          margin: var(--sui-focus-ring-width);
        }
      }
    }
  }

  .inline-field {
    /* Make the controls as compact as the text around them allows */
    --sui-textbox-singleline-min-width: 8em;
    --sui-number-input-min-width: 8em;
    --sui-combobox-min-width: 6em;
    display: inline-flex;
    align-items: center;
    vertical-align: middle;
    margin-inline: 2px;
    border-radius: var(--sui-control-md-border-radius);
    padding: 2px;
    background-color: var(--sui-color-background-secondary);
    white-space: normal;
    -webkit-user-select: none;
    user-select: none;

    &:focus {
      outline: 2px solid var(--sui-focus-ring-color);
      outline-offset: 1px;
    }

    :global {
      .field.inline {
        display: inline-flex;
        align-items: center;
      }

      /* Only the control itself, not the text box within a number input */
      .field.inline > .sui:is(.text-input, .number-input, .combobox) {
        margin: 0;
        width: auto;
      }
    }
  }

  .placeholder {
    --icon-size: 20px; /* Thumbnail size */
    align-items: center;
    gap: 0.4em;
    border: dashed 1px currentColor;
    border-color: hsl(from currentColor h s l / 0.5);
    border-radius: 2px;
    padding-inline: 0.4em;
    cursor: pointer;
    -webkit-user-select: none;
    user-select: none;

    &:not(.static):hover {
      border-color: currentColor;
    }

    &:focus {
      outline: 2px solid var(--sui-focus-ring-color);
      outline-offset: 1px;
    }

    &.inline {
      display: inline-flex;
    }

    &.block {
      display: flex;
      width: fit-content;
    }

    /* Center the thumbnail on the line rather than sitting it on the baseline */
    &:has(:global(.preview)) {
      vertical-align: middle;
    }

    &.thumbnail-only {
      padding: 2px;
    }

    /* A component without fields can’t be edited */
    &.static {
      cursor: default;
    }
  }

  .fields {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }
</style>
