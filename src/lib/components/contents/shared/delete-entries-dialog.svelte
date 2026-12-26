<script>
  import { _ } from '@sveltia/i18n';
  import { Alert, ConfirmationDialog, Toast } from '@sveltia/ui';

  import CascadeDeleteNote from '$lib/components/common/cascade-delete-note.svelte';
  import { createUpdateToast } from '$lib/services/app/update-toast';
  import { runCommit } from '$lib/services/backends/commit-prompt';
  import { getErrorMessage } from '$lib/services/backends/git/shared/errors';
  import { selectedCollection } from '$lib/services/contents/collection';
  import { contentUpdatesToast } from '$lib/services/contents/collection/data';
  import { selectedEntries } from '$lib/services/contents/collection/entries';
  import { listedEntries, listedUnpublishedEntries } from '$lib/services/contents/collection/view';
  import { getEntriesRelativeAssets } from '$lib/services/contents/entry/assets';
  import {
    EMPTY_CASCADE_DELETE_PLAN,
    planCascadeDelete,
  } from '$lib/services/contents/entry/relations/cascade/delete';
  import { isDiscardableDraft, isWorkflowEnabled } from '$lib/services/workflow';
  import { deleteOrDiscardEntries } from '$lib/services/workflow/delete';

  /**
   * @import { Entry, UnpublishedEntry } from '$lib/types/private';
   */

  /**
   * @typedef {object} Props
   * @property {boolean} [open] Whether the dialog is open.
   */

  /** @type {Props} */
  let { open = $bindable(false) } = $props();

  let showErrorToast = $state(false);
  let errorMessage = $state('');

  // Deleting an unpublished entry that has never been published discards the draft instead of
  // committing a deletion, so the two kinds of entries have to be handled separately. An entry with
  // pending changes to a published version, which the list shows in place of that version, is
  // deleted like a published one, as the entry editor does: discarding its pull request would leave
  // the published version on the site
  const { draftEntries, publishedEntries } = $derived.by(() => {
    /** @type {UnpublishedEntry[]} */
    const drafts = [];
    /** @type {Entry[]} */
    const published = [];

    selectedEntries.current.forEach((entry) => {
      if (isDiscardableDraft(entry)) {
        drafts.push(/** @type {UnpublishedEntry} */ (entry));
      } else {
        published.push(entry);
      }
    });

    return { draftEntries: drafts, publishedEntries: published };
  });

  // What the deletion means for the entries referencing the published ones through Relation fields.
  // Only worked out while the dialog is open: it scans every entry that could hold a reference,
  // which is too much to do on every change of the selection
  const cascadePlan = $derived.by(() => {
    const collection = selectedCollection.current;

    return open && collection && publishedEntries.length
      ? planCascadeDelete({ collection, entries: publishedEntries })
      : EMPTY_CASCADE_DELETE_PLAN;
  });

  // Assets committed alongside an unpublished entry don’t exist on the configured branch yet, so
  // only look at the published entries here
  const publishedEntryAssets = $derived.by(() => {
    // Looked up for all the entries at once, as finding the assets other entries use as well takes
    // a pass over the collection. Entries are only selected within a collection, and without one
    // the helper finds no assets anyway
    const assetLists = getEntriesRelativeAssets({
      entries: publishedEntries,
      collectionName: /** @type {string} */ (selectedCollection.current?.name),
    });

    return publishedEntries.map((entry, index) => ({ entry, assets: assetLists[index] }));
  });
  const associatedAssets = $derived(publishedEntryAssets.flatMap(({ assets }) => assets));

  /**
   * Delete the selected entries, discarding any unpublished draft rather than committing a deletion
   * for it.
   */
  const deleteSelectedEntries = async () => {
    const collection = selectedCollection.current;

    const { ok, cancelled, result, error } = await runCommit(() =>
      deleteOrDiscardEntries({
        drafts: draftEntries,
        items: publishedEntryAssets,
        collection,
        // An entry with a pull request stays in it until it’s published or discarded, even if the
        // collection has opted out of Editorial Workflow since, as in the entry editor
        useWorkflow:
          isWorkflowEnabled(collection) || publishedEntries.some((entry) => 'workflow' in entry),
      }),
    );

    if (!ok) {
      // The user has cancelled the commit at the commit message prompt, which isn’t a failure
      if (!cancelled) {
        errorMessage = getErrorMessage(error, 'deleting_entry_failed');
        showErrorToast = true;
      }

      return;
    }

    if (result) {
      contentUpdatesToast.current = createUpdateToast(result);
    }

    // Discarding a draft doesn’t change `listedEntries`, which is what normally resets the
    // selection, so clear it here to avoid a stale selection
    selectedEntries.current = [];
  };
</script>

<ConfirmationDialog
  bind:open
  title={_('delete_entries', { values: { count: selectedEntries.current.length } })}
  okLabel={_('delete')}
  okDisabled={!!cascadePlan.blockers.length}
  onOk={async () => {
    await deleteSelectedEntries();
  }}
>
  {const all = $derived(
    selectedEntries.current.length > 1 &&
      selectedEntries.current.length ===
        listedEntries.current.length + listedUnpublishedEntries.current.length,
  )}
  <!-- There’s nothing to confirm when the deletion is refused; the note explains why -->
  {#if !cascadePlan.blockers.length}
    {_(
      associatedAssets.length
        ? all
          ? 'confirm_deleting_all_entries_with_assets'
          : 'confirm_deleting_selected_entries_with_assets'
        : all
          ? 'confirm_deleting_all_entries'
          : 'confirm_deleting_selected_entries',
      { values: { count: selectedEntries.current.length } },
    )}
    {#if draftEntries.length}
      {_(
        publishedEntries.length
          ? 'workflow.deleting_unpublished_note_some'
          : 'workflow.deleting_unpublished_note_all',
        { values: { count: draftEntries.length } },
      )}
    {/if}
  {/if}
  <CascadeDeleteNote plan={cascadePlan} count={publishedEntries.length} />
</ConfirmationDialog>

<Toast bind:show={showErrorToast}>
  <Alert status="error">{errorMessage}</Alert>
</Toast>
