<!--
  @component
  Implement the dialog to create a new entry in the collection a Relation field refers to, or edit
  one selected in the field, without leaving the entry being edited. The entry is not saved on its
  own: it’s added to the parent draft as a pending entry, selected in the field, and committed
  together with the parent entry. A pending entry can be opened again and changed until then.
  @see https://github.com/sveltia/sveltia-cms/issues/493
  @see https://github.com/sveltia/sveltia-cms/issues/1129
-->
<script>
  import { _, locale as appLocale } from '@sveltia/i18n';
  import { Alert, Button, Dialog, Spacer, Toast } from '@sveltia/ui';
  import { untrack } from 'svelte';

  import DisabledLocaleState from '$lib/components/contents/details/disabled-locale-state.svelte';
  import EntryEditor from '$lib/components/contents/details/editor/entry-editor.svelte';
  import SlugEditor from '$lib/components/contents/details/editor/slug-editor.svelte';
  import ValidationErrorsToast from '$lib/components/contents/details/editor/validation-errors-toast.svelte';
  import LocaleSwitcher from '$lib/components/contents/details/locale-switcher.svelte';
  import { getCollectionLabel } from '$lib/services/contents/collection';
  import { revokeDraftFileURLs } from '$lib/services/contents/draft';
  import { initEntryDraftEditor } from '$lib/services/contents/draft/editor.svelte';
  import {
    EntryDraftState,
    getEntryDraftContext,
    setEntryDraftContext,
  } from '$lib/services/contents/draft/state.svelte';
  import {
    countInvalidFields,
    getEntryErrorMessages,
    validateAndRevealErrors,
  } from '$lib/services/contents/draft/validate/reveal';
  import { setFieldEditorContext } from '$lib/services/contents/editor/field-context';
  import { awaitPendingFieldUpdates } from '$lib/services/contents/editor/pending';
  import { needsSlugInput } from '$lib/services/contents/editor/slug';
  import {
    addPendingEntries,
    createPendingEntry,
    getNestedPendingEntries,
    isPendingEntryMoved,
    revertSaveTimeValues,
  } from '$lib/services/contents/fields/relation/quick-add/create';
  import {
    buildQuickAddDraft,
    isEditUnchanged,
  } from '$lib/services/contents/fields/relation/quick-add/edit';
  import { createRawState } from '$lib/services/utils/state.svelte';

  /**
   * @import {
   * Entry,
   * EntryDraft,
   * EntryEditorPane,
   * FieldEditorContext,
   * InternalEntryCollection,
   * PendingEntry,
   * } from '$lib/types/private';
   * @import { RelationField } from '$lib/types/public';
   */

  /**
   * @typedef {object} Props
   * @property {boolean} [open] Whether the dialog is open.
   * @property {InternalEntryCollection} collection Collection to create or edit an entry in.
   * @property {RelationField} fieldConfig Configuration of the Relation field the entry is created
   * or edited from.
   * @property {Entry} [entry] Entry to edit, as the field offers it: an existing entry, or one
   * pending on the parent draft. A new entry is created without it.
   * @property {(pendingEntry: PendingEntry, previousEntry?: Entry) => void} onAdd Called with the
   * entry once it’s been added to the parent draft, along with the entry as it was before when it
   * has been edited.
   */

  /** @type {Props} */
  let { open = $bindable(false), collection, fieldConfig, entry = undefined, onAdd } = $props();

  // The parent draft is the one provided by the editor this dialog is opened from. The new entry’s
  // draft is provided to the field editors below in its place, so they edit the new entry
  const parentDraft = getEntryDraftContext();
  const entryDraft = setEntryDraftContext(new EntryDraftState());

  // The fields of the entry are rendered at the top level of its draft, like in the entry editor,
  // not as the subfields of the Relation field, which may be in a rich text editor component whose
  // values are stored in `extraValues` instead of `currentValues`
  setFieldEditorContext(/** @type {FieldEditorContext} */ ({}));

  /**
   * Locale being edited. The dialog has a single pane, so the locale switcher is the only way to
   * get to the other locales.
   * @type {{ current: ?EntryEditorPane }}
   */
  const pane = createRawState(/** @type {?EntryEditorPane} */ (null));

  const componentId = $props.id();

  /** @type {HTMLElement | undefined} */
  let wrapper = $state();
  let adding = $state(false);
  /** Whether the entry has been added, so the draft is kept when the dialog closes. */
  let added = false;
  let showValidationToast = $state(false);
  let errorCount = $state(0);
  /** @type {string[]} */
  let entryErrorMessages = $state.raw([]);
  let showErrorToast = $state(false);
  let showMoveToast = $state(false);
  /** Whether the entry being edited has been changed by someone else since it was edited. */
  let changedSince = $state(false);
  /** Entry being edited, as it was when the dialog was opened. */
  let previousEntry = $state.raw(/** @type {Entry | undefined} */ (undefined));
  /** Incremented each time a draft is started, so a draft started earlier can tell it’s stale. */
  let draftCount = 0;
  /** Aborts the default value providers running for a draft that is no longer wanted. */
  let draftController = new AbortController();
  /** Whether a draft is being started, which the default value providers can hold up. */
  let starting = $state(false);

  /* v8 ignore start -- the app locale is always set once the UI strings are loaded */
  // `appLocale.current` is a key, because `getCollectionLabel` can return a localized label
  const name = $derived(
    appLocale.current ? getCollectionLabel(collection, { useSingular: true }) : '',
  );
  /* v8 ignore stop */
  const { i18nEnabled, allLocales, defaultLocale } = $derived(collection._i18n);
  const hasMultipleLocales = $derived(i18nEnabled && allLocales.length > 1);
  const editing = $derived(!!previousEntry);

  /**
   * Show the error toast for an unexpected error, and log the error.
   * @param {unknown} ex Error.
   */
  const reportError = (ex) => {
    showErrorToast = true;
    // eslint-disable-next-line no-console
    console.error(ex);
  };

  /**
   * Start a draft for the dialog: a new entry, or the entry to edit. See
   * {@link buildQuickAddDraft}.
   */
  const startDraft = async () => {
    draftCount += 1;
    draftController.abort();
    draftController = new AbortController();

    const count = draftCount;
    const editingEntry = entry;

    previousEntry = editingEntry;
    changedSince = false;
    starting = true;

    // The dialog is only opened from a field editor while the draft is there
    const { draft, changedSince: changedSinceEdited } = await buildQuickAddDraft({
      collection,
      parentDraft: /** @type {EntryDraft} */ (parentDraft.current),
      entry: editingEntry,
      signal: draftController.signal,
    });

    // The dialog may have been closed, or opened again for another entry, in the meantime
    if (count !== draftCount || !open) {
      revokeDraftFileURLs(draft);

      return;
    }

    starting = false;
    entryDraft.current = draft;
    pane.current = { mode: 'edit', locale: defaultLocale };
    changedSince = changedSinceEdited;
    added = false;
  };

  /**
   * Discard the draft once the dialog is closed. Its files are only kept when the entry has been
   * added, as they go into the commit.
   */
  const discardDraft = () => {
    if (!added) {
      revokeDraftFileURLs(entryDraft.current);
    }

    // A draft still being started is not to be shown
    draftCount += 1;
    draftController.abort();
    starting = false;
    entryDraft.current = undefined;
    pane.current = null;
    previousEntry = undefined;
  };

  /**
   * Validate the draft and add it to the parent draft as a pending entry.
   */
  const add = async () => {
    const draft = entryDraft.current;

    /* v8 ignore next 3 -- the button is only there while the draft is being edited */
    if (!draft || !parentDraft.current) {
      return;
    }

    adding = true;

    try {
      // Wait for what was just typed to reach the draft first, e.g. in a rich text editor, which
      // converts its content with a short delay, or the change would be taken for no change at all
      await awaitPendingFieldUpdates();

      // The dialog can be closed with the Escape key in the meantime
      if (!open || entryDraft.current !== draft) {
        return;
      }

      // Nothing to save for an entry opened only to have a look
      if (isEditUnchanged({ draft, parentDraft: parentDraft.current })) {
        open = false;

        return;
      }

      // The entry is committed along with the parent, so it has to be complete. Wait for custom
      // validators to report, the same way a save does
      if (
        !(await validateAndRevealErrors({ draft, enforceRequired: true, awaitFieldUpdates: false }))
      ) {
        errorCount = countInvalidFields(draft.validities);
        entryErrorMessages = getEntryErrorMessages(draft.validities);
        showValidationToast = true;

        return;
      }

      const pendingEntry = await createPendingEntry({
        draft,
        parentDraft: parentDraft.current,
        fieldConfig,
      });

      // The dialog can be closed with the Escape key in the meantime, and even opened again. The
      // draft is then discarded, along with the URLs of its files, so the entry is not to be added
      if (!open || entryDraft.current !== draft) {
        return;
      }

      if (isPendingEntryMoved(pendingEntry)) {
        revertSaveTimeValues({ draft, pendingEntry });
        showMoveToast = true;

        return;
      }

      // The entries created or edited from the entry’s own Relation fields come along with it
      addPendingEntries(parentDraft.current, [
        ...getNestedPendingEntries({ draft, parentDraft: parentDraft.current }),
        pendingEntry,
      ]);
      onAdd(pendingEntry, previousEntry);
      added = true;
      open = false;
    } catch (ex) {
      reportError(ex);
    } finally {
      adding = false;
    }
  };

  $effect(() => {
    if (open) {
      untrack(() => {
        startDraft().catch((ex) => {
          starting = false;
          reportError(ex);
        });
      });
    }
  });

  // Register the editor root and resolve the Compute fields the same way the main editor does
  initEntryDraftEditor(
    () => entryDraft,
    () => wrapper,
  );
</script>

<Dialog
  bind:open
  title={_(editing ? 'relation_field.edit_entry_title' : 'create_entry_title', {
    values: { name },
  })}
  size="large"
  showOk={false}
  showCancel={false}
  onClose={() => {
    discardDraft();
  }}
>
  {#snippet headerExtra()}
    {#if hasMultipleLocales && entryDraft.current}
      <LocaleSwitcher id="{componentId}-header" thisPane={pane} />
    {/if}
  {/snippet}
  <div role="none" class="wrapper" bind:this={wrapper}>
    <p class="hint">
      {_(editing ? 'relation_field.edit_together_hint' : 'relation_field.save_together_hint', {
        values: { name },
      })}
    </p>
    {#if changedSince}
      <Alert status="warning">
        {_('relation_field.changed_since_edit', { values: { name } })}
      </Alert>
    {/if}
    {#if entryDraft.current && pane.current}
      {const { locale } = $derived(pane.current)}
      <!-- A rich text editor component, mounted outside the component tree, reads the locale from
        `data-locale` through the DOM, like in the entry editor’s pane -->
      <div role="none" id="{componentId}-body" class="fields" data-locale={locale}>
        <!-- There’s no sidebar with the Slug panel in the dialog, so a slug that has to be typed
          in is edited here. Otherwise, the slug template fills it -->
        {#if !entryDraft.current.currentLocales[locale]}
          <!-- A disabled locale has no values to edit, so it has to be enabled first, like in the
            entry editor’s pane -->
          <DisabledLocaleState {locale} />
        {:else}
          {#if needsSlugInput(entryDraft.current) && entryDraft.current.slugEditor[locale]}
            {#key locale}
              <SlugEditor {locale} />
            {/key}
          {/if}
          <EntryEditor {locale} />
        {/if}
      </div>
    {:else if starting}
      <div role="status">{_('loading_entries', { values: { count: 1 } })}</div>
    {/if}
  </div>
  {#snippet footer()}
    <Spacer flex={true} />
    <Button
      variant="primary"
      label={_(editing ? 'update' : 'add')}
      disabled={adding || !entryDraft.current}
      onclick={() => {
        add();
      }}
    />
    <Button
      variant="secondary"
      label={_('cancel')}
      disabled={adding}
      onclick={() => {
        open = false;
      }}
    />
  {/snippet}
</Dialog>

<ValidationErrorsToast
  bind:show={showValidationToast}
  count={errorCount}
  entryMessages={entryErrorMessages}
/>

<Toast bind:show={showErrorToast}>
  <Alert status="error">
    {_(editing ? 'relation_field.edit_failed' : 'relation_field.add_failed', {
      values: { name },
    })}
  </Alert>
</Toast>

<Toast bind:show={showMoveToast}>
  <Alert status="error">
    {_('relation_field.move_unsupported', { values: { name } })}
  </Alert>
</Toast>

<style>
  .wrapper {
    --field-editor-padding: 16px;
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .hint {
    margin: 0;
    color: var(--sui-color-text-secondary);
    font-size: var(--sui-font-size-sm);
  }

  .fields {
    display: flex;
    flex-direction: column;
  }
</style>
