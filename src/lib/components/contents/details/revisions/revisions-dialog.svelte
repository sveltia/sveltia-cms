<!--
  @component
  The Revisions dialog, opened from the History panel of the entry editor, where the revisions of
  an entry are compared side by side, one with the one before it or any two, and one is restored to
  the editor as unsaved changes. Kept in the `revisions` chunk with the diff library.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Alert, Button, ConfirmationDialog, Dialog } from '@sveltia/ui';
  import { untrack } from 'svelte';

  import RevisionDiff from '$lib/components/contents/details/revisions/revision-diff.svelte';
  import RevisionNavigation from '$lib/components/contents/details/revisions/revision-navigation.svelte';
  import RevisionSummary from '$lib/components/contents/details/revisions/revision-summary.svelte';
  import { backend } from '$lib/services/backends';
  import { isDraftModified } from '$lib/services/contents/draft';
  import { getEntryDraftContext } from '$lib/services/contents/draft/state.svelte';
  import { RevisionList } from '$lib/services/contents/entry/revisions/list.svelte';
  import {
    getRevisionAdaptation,
    restoreRevision,
  } from '$lib/services/contents/entry/revisions/restore';
  import { getAdaptationNotices } from '$lib/services/contents/entry/revisions/view';
  import { getEntrySummary } from '$lib/services/contents/entry/summary';
  import { prefs } from '$lib/services/user/prefs.svelte';
  import { openNewTab } from '$lib/services/utils/window';
  import { isDraftLocked } from '$lib/services/workflow';

  /**
   * @import { EntryDraft, FileCommit } from '$lib/types/private';
   */

  /**
   * @typedef {object} Props
   * @property {boolean} [open] Whether the dialog is open.
   * @property {FileCommit[]} commits Commits of the entry’s history, newest first.
   * @property {string} [sha] SHA of the commit to show first.
   * @property {boolean} [showDraft] Whether to show the saved draft of an unpublished entry first,
   * next to the published version it changes, rather than the commit of `sha`.
   * @property {() => void} [onRestored] Function called once a revision has been restored.
   */

  /** @type {Props} */
  let {
    open = $bindable(false),
    commits,
    sha = undefined,
    showDraft = false,
    onRestored = undefined,
  } = $props();

  const entryDraft = getEntryDraftContext();

  const draft = $derived(/** @type {EntryDraft} */ (entryDraft.current));

  const revisions = new RevisionList({
    /**
     * Get the entry draft.
     * @returns {EntryDraft} Draft.
     */
    getDraft: () => draft,
    /**
     * Get the entry’s history.
     * @returns {FileCommit[]} Commits, newest first.
     */
    getCommits: () => commits,
  });
  const lastIndex = $derived(revisions.lastIndex);

  /** Whether the user has chosen to compare any two revisions. */
  let chosenCompareTwo = $state(false);
  /**
   * Whether comparing two is needed to show a draft next to the published version, until the switch
   * is used.
   */
  let neededCompareTwo = $state(false);
  const compareTwo = $derived(neededCompareTwo || chosenCompareTwo);
  let index = $state(0);
  /** @type {[number, number]} */
  let values = $state([0, 0]);
  let showUnchanged = $state(false);
  let showConfirmDialog = $state(false);

  const fromIndex = $derived(compareTwo ? values[0] : revisions.getPreviousIndex(index));
  const toIndex = $derived(compareTwo ? values[1] : index);
  /** The revision restored with the button: the older one when comparing any two. */
  const targetIndex = $derived(compareTwo ? fromIndex : toIndex);

  $effect(() => {
    if (open) {
      const selection = revisions.getInitialSelection({ sha, showDraft });

      neededCompareTwo = selection.skipsSaves;
      ({ index, values } = selection);
      // Try again to load what failed last time
      untrack(() => revisions.forgetFailures());
    }
  });

  $effect(() => {
    if (!open) {
      return;
    }

    const indexes = [fromIndex, toIndex, toIndex - 1, toIndex + 1];

    // Also the ones next to them, so Previous and Next show them at once. The states the fetch
    // reads and writes aren’t dependencies of the effect
    untrack(() => {
      indexes.forEach((_index) => {
        revisions.load(_index);
      });
    });
  });

  const fromRevision = $derived(revisions.getRevision(fromIndex));
  const toRevision = $derived(revisions.getRevision(toIndex));

  const failed = $derived(
    [fromIndex, toIndex].some((_index) => revisions.getState(_index)?.status === 'error'),
  );

  const targetEntry = $derived(revisions.getRevision(targetIndex)?.entry);

  /**
   * What the Restore button does, or `undefined` if there is nothing to restore, or if the entry is
   * shown for reference only, e.g. while someone else is editing it.
   */
  const adaptation = $derived(
    targetEntry &&
      !isDraftLocked(draft) &&
      targetIndex !== revisions.draftIndex &&
      !revisions.isCurrent(targetIndex)
      ? getRevisionAdaptation({ draft, revisionEntry: targetEntry })
      : undefined,
  );

  const notices = $derived(getAdaptationNotices(adaptation, draft.fields));

  /**
   * URL of the commit the Restore button applies to on the Git hosting service, which is only
   * offered to developers. The unsaved changes have no commit.
   */
  const commitURL = $derived.by(() => {
    const { commitBaseURL } = backend.current?.repository ?? {};
    const commit = revisions.getCommit(targetIndex);

    return prefs.devModeEnabled && commitBaseURL && commit
      ? `${commitBaseURL}/${commit.sha}`
      : undefined;
  });

  const title = $derived.by(() => {
    const { collection, originalEntry } = draft;
    const summary = originalEntry ? getEntrySummary(collection, originalEntry) : '';

    return summary
      ? _('entry_sidebar.revisions.title', { values: { title: summary } })
      : _('entry_sidebar.revisions.title_untitled');
  });

  /**
   * Keep the user’s choice of whether to compare any two revisions.
   * @param {boolean} checked Whether to compare any two.
   */
  const chooseCompareTwo = (checked) => {
    chosenCompareTwo = checked;
    neededCompareTwo = false;
  };

  /**
   * Restore the target revision to the draft and close the dialog.
   */
  const restore = () => {
    /* v8 ignore next 3 -- the button is disabled without it, and the confirmation is modal */
    if (!adaptation) {
      return;
    }

    restoreRevision({ draft, adaptation });
    open = false;
    onRestored?.();
  };
</script>

<Dialog {title} size="x-large" bind:open showOk={false} showCancel={false} showClose={true}>
  <RevisionNavigation
    {lastIndex}
    bind:index
    previousIndex={revisions.getPreviousIndex(index)}
    bind:values
    bind:compareTwo={() => compareTwo, chooseCompareTwo}
    bind:showUnchanged
  />
  <div role="none" class="summaries">
    <div role="none" class="commits">
      {#if compareTwo}
        <RevisionSummary
          label={_('entry_sidebar.revisions.from')}
          commit={revisions.getSummaryCommit(fromIndex)}
          current={revisions.isCurrent(fromIndex)}
        />
        <RevisionSummary
          label={_('entry_sidebar.revisions.to')}
          commit={revisions.getSummaryCommit(toIndex)}
          current={revisions.isCurrent(toIndex)}
        />
      {:else if toIndex === revisions.draftIndex || revisions.getCommit(toIndex)}
        <RevisionSummary
          commit={revisions.getSummaryCommit(toIndex)}
          current={revisions.isCurrent(toIndex)}
        />
      {/if}
    </div>
    <div role="none" class="actions">
      {#if commitURL}
        <Button
          variant="tertiary"
          role="link"
          label={_('view_on_x', { values: { service: backend.current?.repository?.label } })}
          onclick={() => {
            openNewTab(commitURL);
          }}
        />
      {/if}
      <Button
        variant="primary"
        label={compareTwo
          ? _('entry_sidebar.revisions.restore_from')
          : _('entry_sidebar.revisions.restore')}
        disabled={!adaptation}
        onclick={() => {
          if (isDraftModified(draft)) {
            showConfirmDialog = true;
          } else {
            restore();
          }
        }}
      />
    </div>
  </div>
  {#each notices as { key, fields } (key)}
    <Alert status="info">{_(`entry_sidebar.revisions.${key}`, { values: { fields } })}</Alert>
  {/each}
  <div role="none" class="diff">
    {#if toRevision && (fromIndex < 0 || fromRevision)}
      <RevisionDiff {draft} from={fromRevision} to={toRevision} {showUnchanged} />
    {:else}
      <p class="message">
        {failed ? _('entry_sidebar.revisions.fetch_failed') : _('entry_sidebar.revisions.loading')}
      </p>
    {/if}
  </div>
</Dialog>

<ConfirmationDialog
  bind:open={showConfirmDialog}
  title={_('entry_sidebar.revisions.confirm_title')}
  okLabel={_('entry_sidebar.revisions.restore')}
  onOk={restore}
>
  {_('entry_sidebar.revisions.confirm_message')}
</ConfirmationDialog>

<style>
  .summaries {
    display: flex;
    align-items: flex-start;
    gap: 16px;
    margin-bottom: 16px;
    padding: 12px;
    border-radius: var(--sui-border-radius-md);
    background-color: var(--sui-color-background-secondary);
  }

  @media (width < 768px) {
    .summaries {
      flex-direction: column;
    }
  }

  .actions {
    flex: none;
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 8px;
  }

  .commits {
    flex: auto;
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
  }

  .diff {
    margin-top: 16px;
  }

  .message {
    color: var(--sui-color-text-secondary);
  }
</style>
