<!--
  @component
  Implement the editor for a Relation field.
  @see https://decapcms.org/docs/widgets/#Relation
  @see https://sveltiacms.app/docs/fields/relation
-->
<script>
  import { _, locale as appLocale } from '@sveltia/i18n';
  import { Button, Icon, Menu, MenuButton, MenuItem } from '@sveltia/ui';

  import QuickAddDialog from '$lib/components/contents/details/fields/relation/quick-add-dialog.svelte';
  import SelectEditor from '$lib/components/contents/details/fields/select/select-editor.svelte';
  import { getCollection } from '$lib/services/contents/collection';
  import { getEntryDraftContext } from '$lib/services/contents/draft/state.svelte';
  import { getEditorEntryValues } from '$lib/services/contents/editor/entry-values';
  import { getFieldEditorContext } from '$lib/services/contents/editor/field-context';
  import {
    createTargetEntryGetter,
    getCreateChoices,
    getEditChoices,
  } from '$lib/services/contents/fields/relation/editor';
  import { getFieldOptions } from '$lib/services/contents/fields/relation/helpers/field-options';
  import { selectPendingEntry } from '$lib/services/contents/fields/relation/quick-add/create';
  import {
    getEditableEntries,
    replaceEntryValues,
  } from '$lib/services/contents/fields/relation/quick-add/edit';
  import { getUnlistedEntries } from '$lib/services/contents/fields/relation/quick-add/host';

  /**
   * @import {
   * Entry,
   * FieldEditorProps,
   * InternalEntryCollection,
   * } from '$lib/types/private';
   * @import { RelationField, SelectField } from '$lib/types/public';
   */

  /**
   * @typedef {object} Props
   * @property {RelationField} fieldConfig Field configuration.
   * @property {string | string[] | undefined} currentValue Field value.
   */

  const entryDraft = getEntryDraftContext();

  const { valueStoreKey = 'currentValues' } = getFieldEditorContext();
  // The entry the field belongs to: the draft, or the row in the bulk editor, which has no draft
  const editorEntry = getEditorEntryValues();

  /** @type {FieldEditorProps & Props} */
  let {
    locale,
    keyPath,
    typedKeyPath,
    fieldId,
    fieldLabel,
    fieldConfig,
    currentValue = $bindable(),
    required = true,
    readonly = false,
    invalid = false,
  } = $props();

  let showQuickAddDialog = $state(false);
  /**
   * Entry to edit with the dialog, or `undefined` to create a new one.
   * @type {Entry | undefined}
   */
  let editingEntry = $state.raw();
  /**
   * Collection the dialog was last opened for.
   * @type {InternalEntryCollection | undefined}
   */
  let openedCollection = $state.raw();
  /**
   * Whether the dialog has been opened, which keeps it mounted while it closes, even if the field
   * no longer offers to create or edit an entry by then.
   */
  let dialogOpened = $state(false);

  // The entries created from this field, or another one referring to the same collection, are
  // offered along with the saved ones until they’re saved too
  const getTargetEntries = $derived(
    createTargetEntryGetter({ draft: entryDraft.current, fieldConfig }),
  );
  /** @type {SelectField} */
  const selectFieldConfig = $derived({
    ...fieldConfig,
    widget: 'select',
    options: getFieldOptions({
      locale,
      fieldConfig,
      getTargetEntries,
      currentLocaleValues: editorEntry.getValues(locale),
      currentSlug: editorEntry.getSlug(locale),
      // A filter can refer to a field that isn’t localized, which only has a value in the default
      // locale
      sharedValues: editorEntry.getSharedValues(locale),
      /**
       * Check whether a field a filter refers to is hidden, so its value doesn’t count.
       * @param {string} fieldKeyPath Key path of the field.
       * @returns {boolean} Result.
       */
      isFieldHidden: (fieldKeyPath) => editorEntry.isFieldHidden(locale, fieldKeyPath),
      // A label can refer to another pending entry through a Relation field of the entry
      pendingEntries: getUnlistedEntries(entryDraft.current),
    }),
  });
  /* v8 ignore start -- the app locale is always set once the UI strings are loaded */
  // `appLocale.current` is a key, because `getCollectionLabel` can return a localized label
  const createChoices = $derived(
    readonly || !entryDraft.current || !appLocale.current
      ? []
      : getCreateChoices({ fieldConfig, draft: entryDraft.current }),
  );
  /* v8 ignore stop */
  // The selected entries that can be edited with the dialog
  const editableEntries = $derived(
    readonly || !entryDraft.current
      ? []
      : getEditableEntries({
          draft: entryDraft.current,
          locale,
          fieldConfig,
          getTargetEntries,
          currentValue,
        }),
  );
  /* v8 ignore start -- the app locale is always set once the UI strings are loaded */
  const editChoices = $derived(
    appLocale.current ? getEditChoices(editableEntries) : { items: [], name: undefined },
  );
  /* v8 ignore stop */
  const hasDialogActions = $derived(!!createChoices.length || !!editChoices.items.length);
  // The collection the dialog creates or edits an entry in. Until it’s opened, one that the field
  // offers is used, as the dialog needs a collection to be rendered. An entry can only be edited in
  // an entry collection, see `canEditEntry()`
  const dialogCollection = $derived(
    openedCollection ??
      createChoices[0]?.collection ??
      /** @type {InternalEntryCollection} */ (getCollection(editChoices.items[0]?.collectionName)),
  );

  /**
   * Open the dialog to create a new entry, or edit the given one.
   * @param {InternalEntryCollection} collection Collection of the entry.
   * @param {Entry} [entry] Entry to edit.
   */
  const openDialog = (collection, entry) => {
    dialogOpened = true;
    openedCollection = collection;
    editingEntry = entry;
    showQuickAddDialog = true;
  };

  /**
   * Open the dialog to edit a selected entry.
   * @param {{ entry: Entry, collectionName: string }} item Entry to edit.
   */
  const openEditDialog = ({ entry, collectionName }) => {
    openDialog(/** @type {InternalEntryCollection} */ (getCollection(collectionName)), entry);
  };
</script>

<div role="none" class="wrapper">
  <SelectEditor
    {locale}
    {keyPath}
    {typedKeyPath}
    {fieldId}
    {fieldLabel}
    fieldConfig={selectFieldConfig}
    bind:currentValue
    {readonly}
    {required}
    {invalid}
  />
  {#if hasDialogActions}
    <div role="none" class="actions">
      {#if createChoices.length > 1}
        <MenuButton variant="tertiary" size="small" label={_('add')}>
          {#snippet startIcon()}
            <Icon name="add" />
          {/snippet}
          {#snippet endIcon()}{/snippet}
          {#snippet popup()}
            <Menu ariaLabel={_('add')}>
              {#each createChoices as { collection, name, hasRoom } (collection.name)}
                <MenuItem
                  label={name}
                  disabled={!hasRoom}
                  aria-haspopup="dialog"
                  onclick={() => {
                    openDialog(collection);
                  }}
                />
              {/each}
            </Menu>
          {/snippet}
        </MenuButton>
      {:else if createChoices.length}
        {const [{ collection, name, hasRoom }] = $derived(createChoices)}
        <Button
          variant="tertiary"
          size="small"
          label={_('add_x', { values: { name } })}
          disabled={!hasRoom}
          aria-haspopup="dialog"
          onclick={() => {
            openDialog(collection);
          }}
        >
          {#snippet startIcon()}
            <Icon name="add" />
          {/snippet}
        </Button>
      {/if}
      {#if fieldConfig.multiple && editChoices.items.length}
        <MenuButton
          variant="tertiary"
          size="small"
          label={editChoices.name ? _('edit_x', { values: { name: editChoices.name } }) : _('edit')}
        >
          {#snippet startIcon()}
            <Icon name="edit" />
          {/snippet}
          {#snippet endIcon()}{/snippet}
          {#snippet popup()}
            <Menu ariaLabel={_('relation_field.select_entry_to_edit')}>
              {#each editChoices.items as item (item.entry.id)}
                <MenuItem
                  label={item.label}
                  aria-haspopup="dialog"
                  onclick={() => {
                    openEditDialog(item);
                  }}
                />
              {/each}
            </Menu>
          {/snippet}
        </MenuButton>
      {:else if editChoices.items.length}
        {const [item] = $derived(editChoices.items)}
        <Button
          variant="tertiary"
          size="small"
          label={_('edit_x', { values: { name: item.label } })}
          aria-haspopup="dialog"
          onclick={() => {
            openEditDialog(item);
          }}
        >
          {#snippet startIcon()}
            <Icon name="edit" />
          {/snippet}
        </Button>
      {/if}
    </div>
  {/if}
  {#if hasDialogActions || dialogOpened}
    <QuickAddDialog
      bind:open={showQuickAddDialog}
      collection={dialogCollection}
      {fieldConfig}
      entry={editingEntry}
      onAdd={(pendingEntry, previousEntry) => {
        /* v8 ignore next -- the entry is only added while the draft is being edited */
        if (!entryDraft.current) {
          return;
        }

        const args = { draft: entryDraft.current, keyPath, valueStoreKey, fieldConfig };

        if (previousEntry) {
          replaceEntryValues({ ...args, previousEntry, entry: pendingEntry.entry });
        } else {
          selectPendingEntry({ ...args, locale, pendingEntry });
        }
      }}
    />
  {/if}
</div>

<style>
  .wrapper {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .actions {
    display: flex;
  }
</style>
