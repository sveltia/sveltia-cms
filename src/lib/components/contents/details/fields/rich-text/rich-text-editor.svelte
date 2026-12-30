<!--
  @component
  Implement the editor for a Markdown/RichText field.
  @see https://decapcms.org/docs/widgets/#Markdown
  @see https://sveltiacms.app/docs/fields/richtext
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Alert, TextEditor, Toast } from '@sveltia/ui';
  import { sleep } from '@sveltia/utils/misc';

  import SelectAssetsDialog from '$lib/components/assets/browser/select-assets-dialog-loader.svelte';
  import SelectionFeedbackDialogs from '$lib/components/contents/details/fields/file/selection-feedback-dialogs.svelte';
  import { EditorComponent } from '$lib/components/contents/details/fields/rich-text/custom-node-features';
  import EquationDialog from '$lib/components/contents/details/fields/rich-text/equation-dialog.svelte';
  import SyntaxWarning from '$lib/components/contents/details/fields/rich-text/syntax-warning.svelte';
  import { cmsConfig } from '$lib/services/config';
  import { getHeldValue, setHeldValue } from '$lib/services/contents/draft/held-values';
  import { getDraftEntryLocation } from '$lib/services/contents/draft/save/entry-path';
  import { getEntryDraftContext } from '$lib/services/contents/draft/state.svelte';
  import { deferDraftWrite } from '$lib/services/contents/draft/update/deferred';
  import { getFieldValueMapSnapshot } from '$lib/services/contents/draft/value-map.svelte';
  import {
    getFieldEditorContext,
    isInEditorComponent,
  } from '$lib/services/contents/editor/field-context';
  import { trackPendingWhile } from '$lib/services/contents/editor/pending.svelte';
  import { getField } from '$lib/services/contents/entry/fields';
  import { getMediaFieldAssetOptions } from '$lib/services/contents/fields/file/resources';
  import {
    DEFAULT_BUTTONS,
    DEFAULT_MODES,
    getValueFormat,
    NODE_NAME_MAP,
  } from '$lib/services/contents/fields/rich-text';
  import { isImageComponentId } from '$lib/services/contents/fields/rich-text/components/image';
  import { getRootFieldName } from '$lib/services/contents/fields/rich-text/components/utils';
  import { createImageInsertion } from '$lib/services/contents/fields/rich-text/image-insertion.svelte';
  import { getImageSrcFieldConfig } from '$lib/services/contents/fields/rich-text/image-uploads';
  import {
    getLinkSuggestions,
    hasLinkablePages,
  } from '$lib/services/contents/fields/rich-text/link-suggestions';
  import { hasMathOption } from '$lib/services/contents/fields/rich-text/math';
  import {
    getAvailableComponentDefs,
    getEditorComponentNames,
    getStaleExtraValueKeys,
    getToolbarButtons,
    getToolbarMenus,
    resolveAllowNestedComponents,
  } from '$lib/services/contents/fields/rich-text/options';
  import { updateStatements } from '$lib/services/contents/fields/rich-text/statements';
  import { getFieldSyntax } from '$lib/services/contents/fields/rich-text/syntax';
  import { mdxEditorSyntax } from '$lib/services/contents/fields/rich-text/syntaxes/mdx';
  import { getCanonicalLocale, getDirection } from '$lib/services/contents/i18n';
  import { getAcceptedFileTypes } from '$lib/services/integrations/media-libraries/default';
  import { syncValues, watch } from '$lib/services/utils/state.svelte';

  /**
   * @import { LinkSuggestion, TextEditorComponent, TextEditorMathRequest } from '@sveltia/ui';
   * @import {
   * ImageInsertionOptions,
   * } from '$lib/services/contents/fields/rich-text/image-insertion.svelte';
   * @import {
   * EntryDraft,
   * FieldEditorProps,
   * InternalLocaleCode,
   * ResolvedEditorComponentDefinition,
   * } from '$lib/types/private';
   * @import {
   * EditorComponentDefinition,
   * FieldKeyPath,
   * ImageField,
   * MarkdownField,
   * RichTextField,
   * } from '$lib/types/public';
   */

  /**
   * @typedef {object} Props
   * @property {MarkdownField | RichTextField} fieldConfig Field configuration.
   * @property {string | undefined} currentValue Field value.
   */

  const entryDraft = getEntryDraftContext();

  const defaultConfig = cmsConfig.current?.field_defaults?.richtext ?? {};
  /* v8 ignore start -- the editor is always rendered within a field editor */
  const { parentComponentNames, valueStoreKey } = getFieldEditorContext();
  /* v8 ignore stop */
  const inEditorComponent = isInEditorComponent(valueStoreKey);
  const componentName = parentComponentNames.at(-1);

  /** @type {FieldEditorProps & Props} */
  let {
    locale,
    keyPath,
    typedKeyPath,
    fieldId,
    fieldConfig,
    currentValue = $bindable(),
    required = true,
    readonly = false,
    invalid = false,
  } = $props();

  /** @type {HTMLElement | undefined} */
  let wrapper = $state();
  /** @type {ReturnType<typeof TextEditor> | undefined} */
  let textEditor = $state();
  /** @type {ReturnType<typeof SelectionFeedbackDialogs> | undefined} */
  let selectionFeedback = $state();
  let inputValue = $state('');

  let cleanupTimeout = 0;
  /**
   * Whether the editor has yet to write a change made by the user back to {@link inputValue}.
   */
  let pending = $state(false);
  /**
   * Text with a change the editor has held back, as it would make code run. It’s kept in the draft,
   * so it’s still there when the field is shown again, e.g. after a list item has been collapsed.
   * @type {string | undefined}
   */
  let heldInput = $state();

  const {
    // Field type-specific options
    modes: _modes = defaultConfig.modes ?? [...DEFAULT_MODES],
    buttons: _buttons = defaultConfig.buttons ?? [...DEFAULT_BUTTONS],
    use_emoji_autocomplete: useEmojiAutocomplete = defaultConfig.use_emoji_autocomplete ?? true,
    use_markdown_shortcuts: useMarkdownShortcuts = defaultConfig.use_markdown_shortcuts ?? true,
    minimal = defaultConfig.minimal ?? false,
    multiline = defaultConfig.multiline ?? true,
  } = $derived(fieldConfig);
  const format = $derived(getValueFormat(fieldConfig));
  const modes = $derived(_modes.map((name) => NODE_NAME_MAP[name]).filter(Boolean));
  /* v8 ignore start -- the editor is only rendered while the draft is there */
  const isIndexFile = $derived(entryDraft.current?.isIndexFile ?? false);
  const collectionName = $derived(entryDraft.current?.collectionName ?? '');
  /* v8 ignore stop */
  const fileName = $derived(entryDraft.current?.fileName);
  const valueMap = $derived(
    getFieldValueMapSnapshot(entryDraft.current, locale, keyPath, valueStoreKey),
  );
  const componentNames = $derived(getEditorComponentNames(fieldConfig));
  const buttons = $derived(getToolbarButtons(_buttons, componentNames));
  const menus = $derived(getToolbarMenus({ fieldConfig, componentNames }));
  const rootFieldConfig = $derived(
    inEditorComponent
      ? // Retrieve the parent Markdown or RichText field config
        /** @type {MarkdownField | RichTextField | undefined} */ (
          getField({
            collectionName,
            fileName,
            isIndexFile,
            valueMap,
            keyPath: getRootFieldName(keyPath),
          })
        )
      : fieldConfig,
  );
  const allowNestedComponents = $derived(resolveAllowNestedComponents(rootFieldConfig));
  const linkFormat = $derived(rootFieldConfig?.link_format ?? defaultConfig.link_format ?? 'url');
  const rootMultiline = $derived(rootFieldConfig?.multiline ?? defaultConfig.multiline ?? true);
  // A field within an editor component can hold HTML, even if the root field holds a syntax
  const syntax = $derived(
    format === 'html'
      ? undefined
      : getFieldSyntax({ fieldConfig: rootFieldConfig, keyPath, draft: entryDraft.current }),
  );
  // The editor has to know that the syntax is MDX to tell what would run in it
  const editorFormat = $derived(syntax?.name === mdxEditorSyntax.name ? 'mdx' : format);
  const components = $derived(
    getAvailableComponentDefs({
      fieldConfig,
      format,
      syntax,
      allowNestedComponents,
      inEditorComponent,
      parentComponentNames,
    }).map(
      (def) =>
        /** @type {TextEditorComponent} */ (
          new EditorComponent(def, {
            syntax,
            /**
             * Let the syntax add to the statements of the field a component being inserted, e.g.
             * its `import` statement.
             * @param {ResolvedEditorComponentDefinition} component Component.
             */
            onInsert: (component) => {
              // There is no place for a statement in a single line of text
              if (rootMultiline && syntax) {
                updateStatements({ syntax, component, draft: entryDraft.current, locale, keyPath });
              }
            },
          })
        ),
    ),
  );
  const imageComponent = $derived(components.find(({ id }) => isImageComponentId(id)));
  const srcFieldConfig = $derived(
    getImageSrcFieldConfig(
      /** @type {import('@sveltia/ui').TextEditorComponent & EditorComponentDefinition} */ (
        imageComponent
      ),
    ),
  );
  const assetOptions = $derived(
    getMediaFieldAssetOptions({
      collectionName,
      fileName,
      isIndexFile,
      componentName,
      typedKeyPath,
      fieldConfig: /** @type {ImageField} */ (srcFieldConfig),
    }),
  );
  const maxSize = $derived(/** @type {number} */ (assetOptions.libraryConfig.max_file_size));
  // Like the Image field, accept HEIC photos only if they’re converted on upload
  const acceptedTypes = $derived(
    getAcceptedFileTypes({
      kind: 'image',
      transformations: assetOptions.libraryConfig.transformations,
    }),
  );

  const imageInsertion = createImageInsertion(
    /**
     * Get the editor components.
     * @returns {TextEditorComponent[]} Components.
     */
    () => components,
    /**
     * Get the options for inserting images.
     * @returns {ImageInsertionOptions} Options.
     */
    () => ({
      draft: entryDraft.current,
      locale,
      assetOptions,
      srcFieldConfig,
      acceptedTypes,
      multiline,
      readonly,
      format,
      wrapper,
      editor: textEditor,
      feedback: selectionFeedback,
    }),
  );

  /**
   * Get the pages to suggest for a link.
   * @param {string} query What the user has typed.
   * @returns {LinkSuggestion[]} Suggestions.
   */
  const suggestLinks = (query) => {
    const draft = entryDraft.current;

    return getLinkSuggestions({
      query,
      locale,
      format: linkFormat,
      sourcePath:
        linkFormat === 'file' && draft ? getDraftEntryLocation(draft, locale).path : undefined,
    });
  };

  /**
   * Remove the extra values of the components that are no longer present in the editor, shortly
   * after {@link currentValue} has changed.
   */
  const scheduleExtraValueCleanup = () => {
    // Skip cleanup when used as a nested component editor
    const draft = entryDraft.current;

    if (!draft || inEditorComponent) {
      return;
    }

    window.clearTimeout(cleanupTimeout);

    // Remove values that are not present in the editor anymore. Otherwise, they will trigger
    // validation errors when the entry is saved.
    cleanupTimeout = window.setTimeout(() => {
      getStaleExtraValueKeys(
        draft.extraValues[locale],
        keyPath,
        (prefix) => !!wrapper?.querySelector(`[data-key-path-prefix="${prefix}"]`),
      ).forEach((key) => {
        delete draft.extraValues[locale][key];
      });
    }, 500);
  };

  // Sync `inputValue` with `currentValue` in both directions
  syncValues(
    () => currentValue,
    (value) => {
      currentValue = value;
    },
    () => inputValue,
    (input) => {
      inputValue = input;
    },
    (value) => (typeof value === 'string' ? value : ''),
  );

  /**
   * Get what is needed to write the held text to the draft.
   * @returns {{ draft: EntryDraft | null | undefined, locale: InternalLocaleCode,
   * keyPath: FieldKeyPath, value: any }} Draft, and the field with its value.
   */
  const getHeldField = () => ({ draft: entryDraft.current, locale, keyPath, value: currentValue });

  /**
   * Field as it was when the editor was removed, as the props can’t be relied on after that.
   * @type {ReturnType<typeof getHeldField> | undefined}
   */
  let removedField = undefined;

  $effect(() => {
    const field = getHeldField();

    // The function below is also called when the field changes, right before this
    removedField = undefined;

    return () => {
      removedField = field;
    };
  });

  /**
   * Take the text the editor holds back, or `undefined` once there’s none, and write it to the
   * draft. The editor can do so while it’s being removed, when an effect would no longer run.
   * @param {string | undefined} value Text.
   */
  const setHeldInput = (value) => {
    const removed = !!removedField;
    const field = removedField ?? getHeldField();

    heldInput = value;

    deferDraftWrite(() => {
      const { draft, locale: _locale, keyPath: _keyPath, value: baseValue } = field;
      const values = draft?.[valueStoreKey][_locale] ?? {};

      // The field may have been removed along with the editor, e.g. in a list item or a component.
      // Nobody could fix its text then, which would block the save for good. There’s no telling
      // whether one with no value has been, unless it’s a field of the entry itself
      if (
        !draft ||
        (removed &&
          (values[_keyPath] !== baseValue ||
            (value !== undefined && !(_keyPath in values) && /[.:]/.test(_keyPath))))
      ) {
        return;
      }

      setHeldValue({ draft, locale: _locale, keyPath: _keyPath, value });
    });
  };

  // Derived, so the watcher below only reacts to another text. Otherwise it could put back the
  // previous one just before the editor’s is written to the draft
  const heldValue = $derived(getHeldValue(entryDraft.current, locale, keyPath));

  // Also registered after the sync, as the editor compares the text with its value
  watch(
    () => heldValue,
    () => {
      heldInput = heldValue;
    },
  );

  // Registered after the sync above, so it runs right after the input value has been updated
  watch(
    () => currentValue,
    () => {
      scheduleExtraValueCleanup();
    },
  );

  // Cancel the pending cleanup when the component is destroyed, e.g. when the content details
  // overlay is closed. Otherwise, the callback would read reactive state belonging to a destroyed
  // effect, causing a `derived_inert` warning.
  $effect(() => () => {
    window.clearTimeout(cleanupTimeout);
  });

  // While the editor holds a change made by the user, register it as a pending update: the editor
  // converts the content to Markdown with a short delay, so a save right after a change would
  // otherwise validate and write the previous value. A dropped or pasted image is only inserted
  // once it has been processed, which can take a while, e.g. converting a large HEIC photo, so a
  // save or a locale switch has to wait for that as well
  trackPendingWhile(() => pending || imageInsertion.processing);

  const math = $derived(hasMathOption(fieldConfig, rootFieldConfig));
  /** @type {EquationDialog | undefined} */
  let equationDialog = $state();

  /**
   * Let the user write or change an equation.
   * @param {TextEditorMathRequest} request Request from the editor.
   * @returns {Promise<string | undefined>} New source.
   */
  const editMath = async (request) => equationDialog?.edit(request);
</script>

<div role="none" class="wrapper" bind:this={wrapper}>
  {#await sleep() then}
    <!--
      Reset the editor when the configuration changes. It happens when fields are reordered or
      removed in a variable type list field. @see https://github.com/sveltia/sveltia-cms/issues/480
    -->
    {#key JSON.stringify([fieldConfig, syntax?.name])}
      <TextEditor
        bind:this={textEditor}
        lang={getCanonicalLocale(locale)}
        dir={getDirection(locale)}
        format={editorFormat}
        {syntax}
        {modes}
        {buttons}
        {menus}
        components={imageInsertion.editorComponents}
        {useEmojiAutocomplete}
        {useMarkdownShortcuts}
        {math}
        editMath={math ? editMath : undefined}
        getLinkSuggestions={hasLinkablePages(cmsConfig.current) ? suggestLinks : undefined}
        {minimal}
        {multiline}
        bind:value={inputValue}
        bind:pending
        bind:heldValue={
          () => heldInput, (/** @type {string | undefined} */ value) => setHeldInput(value)
        }
        flex
        {readonly}
        {required}
        {invalid}
        aria-labelledby="{fieldId}-label"
        aria-errormessage="{fieldId}-error"
        autoResize={true}
        onpastecapture={(/** @type {ClipboardEvent} */ event) => {
          // Use `capture` to handle the event before Lexical does
          imageInsertion.onPaste(event);
        }}
        ondragover={(/** @type {DragEvent} */ event) => {
          imageInsertion.onDragOver(event);
        }}
        ondrop={(/** @type {DragEvent} */ event) => {
          imageInsertion.onDrop(event);
        }}
      />
    {/key}
  {/await}
</div>

{#if math && !readonly}
  <EquationDialog bind:this={equationDialog} />
{/if}

{#if syntax && !readonly}
  <SyntaxWarning value={inputValue} {syntax} {math} />
{/if}

{#if srcFieldConfig}
  <SelectAssetsDialog
    kind="image"
    multiple
    accept={acceptedTypes}
    draft={entryDraft.current}
    {locale}
    fieldConfig={srcFieldConfig}
    assetLibraryFolderMap={assetOptions.folderMap}
    enabledCloudServiceEntries={assetOptions.cloudServiceEntries}
    bind:open={imageInsertion.showDialog}
    bind:pendingFiles={imageInsertion.pendingFiles}
    onSelect={(resources) => {
      imageInsertion.onDialogSelect(resources);
    }}
    onClose={() => {
      imageInsertion.onDialogClose();
    }}
  />
  <SelectionFeedbackDialogs
    bind:this={selectionFeedback}
    {maxSize}
    accept={acceptedTypes}
    {locale}
    {keyPath}
    {valueStoreKey}
    {componentName}
  />
{/if}

<Toast bind:show={imageInsertion.filesRejected}>
  <Alert status="error">{_('uploading_files_failed')}</Alert>
</Toast>

<style>
  .wrapper {
    --sui-paragraph-margin: 20px;
    display: contents;

    :global {
      @media (width < 768px) {
        .sui.text-editor {
          /* Remove the section padding */
          margin: 0 calc(var(--field-editor-padding) * -1) calc(var(--field-editor-padding) * -1);
          width: calc(100% + var(--field-editor-padding) * 2);
        }

        :is(.sui.toolbar, .lexical-root, textarea) {
          border: 0;
          border-radius: 0;
        }
      }
    }
  }
</style>
