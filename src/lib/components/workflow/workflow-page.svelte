<script>
  import { _ } from '@sveltia/i18n';
  import {
    Alert,
    Button,
    ConfirmationDialog,
    EmptyState,
    Group,
    Icon,
    PromptDialog,
    Spacer,
    Toast,
    Toolbar,
  } from '@sveltia/ui';

  import AssetRequestDialogs from '$lib/components/assets/shared/asset-request-dialogs.svelte';
  import PageContainerMainArea from '$lib/components/common/page-container-main-area.svelte';
  import PageContainer from '$lib/components/common/page-container.svelte';
  import DiscardDraftDialog from '$lib/components/contents/shared/discard-draft-dialog.svelte';
  import AssetRequestCard from '$lib/components/workflow/asset-request-card.svelte';
  import AttachedFiles from '$lib/components/workflow/attached-files.svelte';
  import ChangeSetCard from '$lib/components/workflow/change-set-card.svelte';
  import ChangeSetReview from '$lib/components/workflow/change-set-review.svelte';
  import LocalDraftCard from '$lib/components/workflow/local-draft-card.svelte';
  import ReadyDialog from '$lib/components/workflow/ready-dialog.svelte';
  import ReviewWarning from '$lib/components/workflow/review-warning.svelte';
  import AssetReviewDialog from '$lib/components/workflow/reviews/asset-review-dialog.svelte';
  import UndescribedValues from '$lib/components/workflow/undescribed-values.svelte';
  import UnscheduleDialog from '$lib/components/workflow/unschedule-dialog.svelte';
  import WorkflowEntryCard from '$lib/components/workflow/workflow-entry-card.svelte';
  import WorkflowTray from '$lib/components/workflow/workflow-tray.svelte';
  import { announcedPageStatus } from '$lib/services/app/navigation';
  import { allAssets } from '$lib/services/assets/state';
  import { changeSet, isChangeSetsEnabled } from '$lib/services/backends/branch-selection';
  import { isReadonly } from '$lib/services/config/readonly';
  import { backupToastState } from '$lib/services/contents/draft/backup';
  import { getAllLocalDrafts, watchStoredBackups } from '$lib/services/contents/draft/local-drafts';
  import { retainDeployPolling } from '$lib/services/deployments/poll';
  import {
    allUnpublishedEntries,
    checkPublishedVersion,
    getUnpublishedEntryById,
    isPendingDeletion,
    publishingBranches,
    workflowDataReady,
  } from '$lib/services/workflow';
  import { assetRequests } from '$lib/services/workflow/asset-branch';
  import {
    discardAssetRequest,
    moveAssetRequest,
    publishAssetRequest,
  } from '$lib/services/workflow/asset-requests';
  import {
    getAssetRequestStage,
    getAssetRequestStages,
    getNextAssetRequestStage,
  } from '$lib/services/workflow/asset-stages';
  import { createBoardActions } from '$lib/services/workflow/board-actions.svelte';
  import { getBoardEntries } from '$lib/services/workflow/board-entries';
  import {
    ASSET_REQUEST_MESSAGES,
    COLUMN_LABELS,
    getBoardAnnouncement,
    getDiscardMessages,
    getPublishMessages,
    groupEntriesByStatus,
    REFRESH_MESSAGES,
    STATUS_UPDATE_MESSAGES,
  } from '$lib/services/workflow/board-page';
  import { changeSetRequests } from '$lib/services/workflow/change-set-state';
  import { createChangeSet } from '$lib/services/workflow/change-sets';
  import { deployingEntries } from '$lib/services/workflow/deploy';
  import { getDiscardDialogStrings, getPublishDialogStrings } from '$lib/services/workflow/dialogs';
  import {
    getAssetRequestErrorMessage,
    getWorkflowErrorMessage,
  } from '$lib/services/workflow/errors';
  import { reloadUnpublishedEntries } from '$lib/services/workflow/load';
  import { publishReviewedEntry } from '$lib/services/workflow/publish';
  import { needsReadyConfirmation } from '$lib/services/workflow/ready-confirmation';
  import { getUnmovedEntry } from '$lib/services/workflow/recheck';
  import { discardWorkflowEntry } from '$lib/services/workflow/removal';
  import { isUnscheduledByMove } from '$lib/services/workflow/schedule';
  import {
    boardStages,
    getStageOfEntry,
    isStageAvailable,
    workflowPageLabelKey,
  } from '$lib/services/workflow/stages';
  import { updateWorkflowStatus } from '$lib/services/workflow/status';
  import { canMoveToStatus, canPublish } from '$lib/services/workflow/validate';

  /**
   * @import { UnpublishedEntry, WorkflowPullRequest, WorkflowStatus } from '$lib/types/private';
   * @import { LocalDraft } from '$lib/services/contents/draft/local-drafts';
   */

  /**
   * Messages shown while a change set is being created, which reloads the page once done.
   */
  const CHANGE_SET_MESSAGES = {
    info: 'change_set.creating',
    success: 'change_set.created',
    error: 'change_set.create_failed',
  };

  // `$state.raw` rather than `$state`, because the latter deeply proxies the entry, and the proxy
  // would end up back in the store when the status is saved. `structuredClone()` throws on a proxy,
  // so the entry editor would then fail to open the entry
  /** @type {UnpublishedEntry | undefined} */
  let draggedEntry = $state.raw();
  /**
   * Column an entry scheduled to be published was dropped on, which moving it to cancels the
   * schedule, while the user is asked whether to go ahead.
   * @type {WorkflowStatus | undefined}
   */
  let unscheduleStatus = $state();
  let showUnscheduleDialog = $state(false);
  /**
   * Entry the schedule of which the move would cancel. Kept apart from {@link targetEntry}, as the
   * question comes up once the entry has been validated, by when another dialog may be open.
   * Raw for the same reason as {@link draggedEntry}.
   * @type {UnpublishedEntry | undefined}
   */
  let unscheduledEntry = $state.raw();
  /**
   * Entry dropped on the ready column while the user is asked whether to mark it ready, as it was
   * when dropped, which is what’s listed and what’s approved. Raw for the same reason as
   * {@link draggedEntry}.
   * @type {UnpublishedEntry | undefined}
   */
  let readyEntry = $state.raw();
  let showReadyDialog = $state(false);

  /**
   * Pull request of the files uploaded from the Asset Library being dragged to another column.
   * @type {WorkflowPullRequest | undefined}
   */
  let draggedRequest = $state.raw();
  /**
   * Pull request targeted by the Publish or Discard confirmation dialog.
   * @type {WorkflowPullRequest | undefined}
   */
  let targetRequest = $state.raw();
  let showDiscardRequestDialog = $state(false);
  let showPublishRequestDialog = $state(false);
  /**
   * Branch of the asset pull request under review, rather than the request, which is replaced as it
   * changes.
   * @type {string | undefined}
   */
  let reviewedBranch = $state();
  let showReviewRequestDialog = $state(false);
  const reviewedRequest = $derived(
    assetRequests.current.find(({ branch }) => branch === reviewedBranch),
  );

  /** @type {WorkflowStatus | undefined} */
  let dropTarget = $state();
  /**
   * Entry targeted by the Delete or Publish confirmation dialog. Kept raw for the same reason as
   * {@link draggedEntry}.
   * @type {UnpublishedEntry | undefined}
   */
  let targetEntry = $state.raw();
  let showDeleteDialog = $state(false);
  let showPublishDialog = $state(false);
  let showDiscardDraftDialog = $state(false);
  /** @type {LocalDraft | undefined} */
  let discardingDraft = $state.raw();
  // The toast notification, and the branches with an action in flight
  const actions = createBoardActions();
  let showNewChangeSetDialog = $state(false);
  let changeSetName = $state('');
  /** Whether the pull requests are being read again at the user’s request. */
  let refreshing = $state(false);

  /**
   * Whether an action is in flight for the given entry. A publish is recorded by the service as
   * well, because the merge can take minutes and outlive this page: a card for an entry whose
   * merge was started before the page was opened is busy all the same.
   * @param {UnpublishedEntry} entry Entry.
   * @returns {boolean} Result.
   */
  const isBusy = ({
    workflow: {
      pullRequest: { branch },
    },
  }) => actions.busyBranches.includes(branch) || publishingBranches.current.includes(branch);

  // The entry can be published from another view, so the check depends on `allEntries`
  const publishedVersionExists = $derived(checkPublishedVersion(targetEntry));
  // For an entry awaiting deletion the two actions are reversed: the first one calls the removal
  // off, and the second one carries it out
  const targetIsDeletion = $derived(targetEntry?.workflow.status === 'pending_deletion');
  const discardDialogStrings = $derived(
    getDiscardDialogStrings({ pendingDeletion: targetIsDeletion, publishedVersionExists }),
  );
  const publishDialogStrings = $derived(getPublishDialogStrings({ deletion: targetIsDeletion }));
  // The content of the Publish dialog is only rendered while it’s open, which takes an entry
  const publishedEntry = $derived(/** @type {UnpublishedEntry} */ (targetEntry));

  // A pending deletion has a status of its own, so it never lands in a stage column. It’s listed
  // below the board instead, and its cards don’t drag: there are no stages to move it through
  const { columns, pendingDeletions } = $derived(
    groupEntriesByStatus(
      boardStages.current,
      getBoardEntries(allUnpublishedEntries.current),
      getStageOfEntry,
    ),
  );
  // The files uploaded from the Asset Library wait in a pull request of their own, in the column of
  // its status like an entry
  const requestsByStage = $derived(
    Map.groupBy(assetRequests.current, (request) =>
      getAssetRequestStage(request, allAssets.current),
    ),
  );
  // With a single column, as with Preview Workflow, the page title names it already
  const singleColumn = $derived(columns.length === 1);
  const deploying = $derived(deployingEntries.current);
  // Drafts that only exist in this browser, so they have no pull request and no stage
  const localDrafts = $derived(getAllLocalDrafts());

  $effect(watchStoredBackups);

  // Keep the deploy state fresh while the board is open, so a preview link turns live as soon as
  // its build finishes. One hold covers every card, because the lookup batches across all the open
  // pull requests. The release function is returned synchronously; awaiting anything first would
  // lose the handle and leak the hold
  $effect(() => retainDeployPolling());

  /** Whether the page has already been announced, so a later status change doesn’t repeat it. */
  let announced = false;

  /**
   * Read the pull requests again, to pick up what anyone else has changed since the board was
   * loaded, without waiting for the next scheduled check, and report the result with a toast
   * notification. A reload already in flight, such as a scheduled check, may have listed the pull
   * requests before the button was clicked, so the board is reloaded again after it rather than
   * joining it.
   */
  const refresh = async () => {
    refreshing = true;

    await actions.reportRequest(
      reloadUnpublishedEntries({ fresh: true, rereadReviews: true }),
      REFRESH_MESSAGES,
      () => {
        refreshing = false;
      },
    );
  };

  /**
   * Ask for confirmation before deleting the given entry, or calling its pending deletion off.
   * @param {UnpublishedEntry} entry Entry.
   */
  const confirmDelete = (entry) => {
    targetEntry = entry;
    showDeleteDialog = true;
  };

  /**
   * Ask for confirmation before publishing the given entry, or carrying out its pending deletion.
   * @param {UnpublishedEntry} entry Entry.
   */
  const confirmPublish = (entry) => {
    targetEntry = entry;
    showPublishDialog = true;
  };

  /**
   * Move an entry that has passed the checks to the given stage.
   * @param {UnpublishedEntry} entry Entry as it is in the store.
   * @param {WorkflowStatus} status New status.
   * @param {string | undefined} reviewedHeadSHA Head commit of the version the user has seen.
   * @returns {Promise<void>}
   */
  const runMove = (entry, status, reviewedHeadSHA) =>
    actions.runAction(
      entry.workflow.pullRequest.branch,
      updateWorkflowStatus(entry, status, { reviewedHeadSHA }),
      STATUS_UPDATE_MESSAGES,
      getWorkflowErrorMessage,
    );

  /**
   * Move the dragged entry to the given column, which changes the label on the pull request.
   * @param {WorkflowStatus} status New status.
   */
  const moveEntry = async (status) => {
    const entry = getUnpublishedEntryById(draggedEntry?.id);

    draggedEntry = undefined;
    dropTarget = undefined;

    if (
      !entry ||
      isBusy(entry) ||
      getStageOfEntry(entry) === status ||
      !isStageAvailable(entry, status)
    ) {
      return;
    }

    const currentEntry = await actions.checkEntry({
      entry,
      /**
       * Check that the entry can be moved.
       * @returns {Promise<boolean>} Result.
       */
      validate: () => canMoveToStatus({ entry, status }),
      blockedKey: 'workflow.status_change_blocked',
      failureKey: 'workflow.status_change_failed',
    });

    if (!currentEntry) {
      return;
    }

    // Taking an entry scheduled to be published back for more work cancels the schedule
    if (isUnscheduledByMove(currentEntry, status)) {
      // Another entry being asked about keeps the dialog
      if (!showUnscheduleDialog) {
        unscheduledEntry = currentEntry;
        unscheduleStatus = status;
        showUnscheduleDialog = true;
      }

      return;
    }

    // Marking an entry ready approves the pull request, so what rides along is shown first
    if (needsReadyConfirmation(entry, status)) {
      // Another entry being asked about keeps the dialog
      if (!showReadyDialog) {
        readyEntry = entry;
        showReadyDialog = true;
      }

      return;
    }

    // A commit may have been pushed while the entry was being validated, so pin the approval to the
    // version that was moved
    await runMove(currentEntry, status, entry.workflow.pullRequest.headSHA);
  };

  /**
   * Move the given asset pull request to the given column.
   * @param {WorkflowPullRequest} request Pull request.
   * @param {WorkflowStatus} status New status.
   */
  const moveRequest = async (request, status) => {
    draggedRequest = undefined;
    dropTarget = undefined;

    if (
      getAssetRequestStage(request, allAssets.current) === status ||
      !getAssetRequestStages(request, allAssets.current).includes(status)
    ) {
      return;
    }

    await actions.runAction(
      request.branch,
      moveAssetRequest(request, status),
      STATUS_UPDATE_MESSAGES,
      getAssetRequestErrorMessage,
    );
  };

  // Announce the page once the pull requests have been fetched, so the counts are accurate. It’s a
  // one-shot announcement like the other pages; a status change is reported with a toast instead.
  $effect(() => {
    if (announced || !workflowDataReady.current) {
      return;
    }

    announced = true;

    const { key, values } = getBoardAnnouncement(columns, pendingDeletions);

    announcedPageStatus.current = _(key, { values });
  });
</script>

{#snippet localDraftTray()}
  {#if localDrafts.length}
    <WorkflowTray
      title={_('local_draft.unsaved_drafts')}
      id="unsaved-drafts-title"
      top={singleColumn}
      single={singleColumn}
    >
      {#each localDrafts as draft (`${draft.collectionName}/${draft.key}`)}
        <LocalDraftCard
          {draft}
          onDiscard={() => {
            discardingDraft = draft;
            showDiscardDraftDialog = true;
          }}
        />
      {/each}
    </WorkflowTray>
  {/if}
{/snippet}

<PageContainer aria-label={_(workflowPageLabelKey.current)}>
  {#snippet main()}
    <PageContainerMainArea aria-label={_(workflowPageLabelKey.current)}>
      {#snippet primaryToolbar()}
        <Toolbar variant="primary">
          <h2 role="none">{_(workflowPageLabelKey.current)}</h2>
          <Spacer flex />
          {#if isChangeSetsEnabled() && !changeSet.current && !isReadonly()}
            <Button
              variant="secondary"
              label={_('change_set.new')}
              onclick={() => {
                changeSetName = '';
                showNewChangeSetDialog = true;
              }}
            />
          {/if}
          <Button
            variant="ghost"
            iconic
            aria-label={_('workflow.refresh')}
            disabled={!workflowDataReady.current || refreshing}
            onclick={refresh}
          >
            {#snippet startIcon()}
              <Icon name="refresh" />
            {/snippet}
          </Button>
        </Toolbar>
      {/snippet}
      {#snippet mainContent()}
        {#if !workflowDataReady.current}
          <EmptyState>
            <span role="none">{_('loading_entries', { values: { count: 2 } })}</span>
          </EmptyState>
        {:else if changeSet.current}
          <ChangeSetReview />
        {:else}
          <!-- The board and the trays below it share a wrapper carrying the column count, which
          varies: an Open Authoring contributor can’t publish, so the board leaves out the stage
          that says an entry is ready to go live -->
          <div
            role="none"
            class={['board', { single: singleColumn }]}
            style:--column-count={columns.length}
          >
            <!-- On the Drafts page, the unsaved drafts come first; below a board, they join the
            other trays, so the columns stay at the top -->
            {#if singleColumn}
              {@render localDraftTray()}
            {/if}
            {#if isChangeSetsEnabled() && changeSetRequests.current.length}
              <WorkflowTray
                title={_('change_set.change_sets')}
                id="change-sets-title"
                top
                single={singleColumn}
                changeSets
              >
                {#each changeSetRequests.current as request (request.branch)}
                  <ChangeSetCard {request} />
                {/each}
              </WorkflowTray>
            {/if}
            <div role="none" class="columns">
              {#each columns as { status, entries } (status)}
                <!-- A single column is named by the page title already, so its own heading would
                only repeat it, unless the unsaved drafts are listed above it -->
                {const headed = $derived(!singleColumn || !!localDrafts.length)}
                <Group
                  class="column"
                  aria-label={headed ? undefined : _(COLUMN_LABELS[status])}
                  aria-labelledby={headed ? `${status}-column-title` : undefined}
                >
                  {#if headed}
                    <header role="none">
                      <h3 role="none" id="{status}-column-title">{_(COLUMN_LABELS[status])}</h3>
                    </header>
                  {/if}
                  <div
                    role="list"
                    class={['entries', { 'drop-target': dropTarget === status }]}
                    aria-label={_(COLUMN_LABELS[status])}
                    ondragover={(/** @type {DragEvent} */ event) => {
                      const allowedHere = draggedRequest
                        ? getAssetRequestStages(draggedRequest, allAssets.current).includes(status)
                        : !!draggedEntry && isStageAvailable(draggedEntry, status);

                      if (!allowedHere) {
                        return;
                      }

                      event.preventDefault();

                      if (event.dataTransfer) {
                        event.dataTransfer.dropEffect = 'move';
                      }

                      dropTarget = status;
                    }}
                    ondragleave={() => {
                      if (dropTarget === status) {
                        dropTarget = undefined;
                      }
                    }}
                    ondrop={(/** @type {DragEvent} */ event) => {
                      event.preventDefault();

                      if (draggedRequest) {
                        moveRequest(draggedRequest, status);
                      } else {
                        moveEntry(status);
                      }
                    }}
                  >
                    {#each entries as entry (entry.id)}
                      <WorkflowEntryCard
                        {entry}
                        busy={isBusy(entry)}
                        dragging={draggedEntry?.id === entry.id}
                        onDragStart={() => {
                          draggedEntry = entry;
                        }}
                        onDragEnd={() => {
                          draggedEntry = undefined;
                          dropTarget = undefined;
                        }}
                        onDelete={() => confirmDelete(entry)}
                        onPublish={() => confirmPublish(entry)}
                      />
                    {/each}
                    {#each requestsByStage.get(status) ?? [] as request (request.branch)}
                      <AssetRequestCard
                        {request}
                        busy={actions.busyBranches.includes(request.branch)}
                        dragging={draggedRequest?.branch === request.branch}
                        onDragStart={() => {
                          draggedRequest = request;
                        }}
                        onDragEnd={() => {
                          draggedRequest = undefined;
                          dropTarget = undefined;
                        }}
                        onMove={() => {
                          // The button is only there when there is a next stage
                          moveRequest(
                            request,
                            /** @type {WorkflowStatus} */ (
                              getNextAssetRequestStage(request, allAssets.current)
                            ),
                          );
                        }}
                        onDiscard={() => {
                          targetRequest = request;
                          showDiscardRequestDialog = true;
                        }}
                        onPublish={() => {
                          targetRequest = request;
                          showPublishRequestDialog = true;
                        }}
                        onReview={() => {
                          reviewedBranch = request.branch;
                          showReviewRequestDialog = true;
                        }}
                      />
                    {/each}
                    {#if !entries.length && !requestsByStage.get(status)?.length}
                      <EmptyState>
                        <span role="none">{_('workflow.no_entries')}</span>
                      </EmptyState>
                    {/if}
                  </div>
                </Group>
              {/each}
            </div>
            {#if !singleColumn}
              {@render localDraftTray()}
            {/if}
            <!-- Only rendered when something is pending, so the board keeps the height
            otherwise -->
            {#if pendingDeletions.length}
              <WorkflowTray
                title={_('status.pending_deletion')}
                id="deletions-title"
                single={singleColumn}
              >
                {#each pendingDeletions as entry (entry.id)}
                  <WorkflowEntryCard
                    {entry}
                    busy={isBusy(entry)}
                    onDelete={() => confirmDelete(entry)}
                    onPublish={() => confirmPublish(entry)}
                  />
                {/each}
              </WorkflowTray>
            {/if}
            <!-- Merged changes the site hasn’t caught up with yet. A deletion is gone from the
            entry list once merged, so this is the only place left to say the site still has it -->
            {#if deploying.length}
              <WorkflowTray
                title={_('status.deploying')}
                id="deploying-title"
                single={singleColumn}
              >
                {#each deploying as { entry } (entry.workflow.pullRequest.branch)}
                  <WorkflowEntryCard {entry} deploying />
                {/each}
              </WorkflowTray>
            {/if}
          </div>
        {/if}
      {/snippet}
    </PageContainerMainArea>
  {/snippet}
</PageContainer>

<ConfirmationDialog
  bind:open={showDeleteDialog}
  title={discardDialogStrings.title}
  okLabel={discardDialogStrings.label}
  onOk={async () => {
    const entry = getUnpublishedEntryById(targetEntry?.id);

    if (entry) {
      await actions.runAction(
        entry.workflow.pullRequest.branch,
        discardWorkflowEntry(entry),
        getDiscardMessages(isPendingDeletion(entry)),
        getWorkflowErrorMessage,
      );
    }
  }}
>
  {discardDialogStrings.message}
</ConfirmationDialog>

<ConfirmationDialog
  bind:open={showPublishDialog}
  title={publishDialogStrings.title}
  okLabel={publishDialogStrings.label}
  onOk={async () => {
    // The version the dialog was opened for, which another dialog may replace while validating
    const reviewed = targetEntry;
    const entry = getUnpublishedEntryById(reviewed?.id);

    if (!entry || isBusy(entry)) {
      return;
    }

    const currentEntry = await actions.checkEntry({
      entry,
      /**
       * Check that the entry can be published.
       * @returns {Promise<boolean>} Result.
       */
      validate: () => canPublish({ entry }),
      blockedKey: 'workflow.publish_blocked',
      failureKey: 'workflow.publishing_entry_failed',
    });

    if (!currentEntry) {
      return;
    }

    await actions.runAction(
      currentEntry.workflow.pullRequest.branch,
      // Pinned to the version the dialog was opened for
      publishReviewedEntry(currentEntry, reviewed),
      getPublishMessages(isPendingDeletion(currentEntry)),
      getWorkflowErrorMessage,
    );
  }}
>
  {publishDialogStrings.message}
  <ReviewWarning pullRequest={publishedEntry.workflow.pullRequest} />
  <AttachedFiles entry={publishedEntry} />
  <UndescribedValues entry={publishedEntry} />
</ConfirmationDialog>

<PromptDialog
  bind:open={showNewChangeSetDialog}
  bind:value={changeSetName}
  title={_('change_set.new')}
  textboxAttrs={{ 'aria-label': _('change_set.name') }}
  okLabel={_('change_set.create')}
  okDisabled={!changeSetName.trim()}
  onOk={async () => {
    await actions.reportRequest(
      createChangeSet(changeSetName),
      CHANGE_SET_MESSAGES,
      () => {},
      (ex) => getWorkflowErrorMessage(ex, 'change_set.create_failed'),
    );
  }}
/>

<AssetRequestDialogs
  request={targetRequest}
  bind:showPublish={showPublishRequestDialog}
  bind:showDiscard={showDiscardRequestDialog}
  onPublish={() =>
    targetRequest &&
    actions.runAction(
      targetRequest.branch,
      publishAssetRequest(targetRequest),
      ASSET_REQUEST_MESSAGES.publish,
      getAssetRequestErrorMessage,
    )}
  onDiscard={() =>
    targetRequest &&
    actions.runAction(
      targetRequest.branch,
      discardAssetRequest(targetRequest),
      ASSET_REQUEST_MESSAGES.discard,
      getAssetRequestErrorMessage,
    )}
/>

<AssetReviewDialog bind:open={showReviewRequestDialog} request={reviewedRequest} />

<DiscardDraftDialog bind:open={showDiscardDraftDialog} draft={discardingDraft} />

<Toast bind:show={backupToastState.current.deleted}>
  <Alert status="info">{_('draft_backup_deleted')}</Alert>
</Toast>

<UnscheduleDialog
  bind:open={showUnscheduleDialog}
  status={unscheduleStatus}
  onOk={async () => {
    const entry = getUnpublishedEntryById(unscheduledEntry?.id);

    if (entry && !isBusy(entry)) {
      await actions.runAction(
        entry.workflow.pullRequest.branch,
        updateWorkflowStatus(entry, /** @type {WorkflowStatus} */ (unscheduleStatus)),
        STATUS_UPDATE_MESSAGES,
        getWorkflowErrorMessage,
      );
    }
  }}
/>

<ReadyDialog
  bind:open={showReadyDialog}
  entry={readyEntry}
  onOk={async () => {
    const shown = /** @type {UnpublishedEntry} */ (readyEntry);
    const entry = getUnmovedEntry(shown);

    if (entry && !isBusy(entry)) {
      await runMove(entry, 'pending_publish', shown.workflow.pullRequest.headSHA);
    }
  }}
/>

<!-- The `id` makes the auto-hide timer restart when the message changes -->
{#if actions.toastMessage}
  <Toast id={actions.toastMessage} bind:show={actions.showToast}>
    <Alert status={actions.toastStatus}>{actions.toastMessage}</Alert>
  </Toast>
{/if}

<style>
  .board {
    flex: auto;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }

  /*
   * With a single column, as with Preview Workflow, the cards would be stretched across the page,
   * so they’re laid out in a grid instead, both in the column and in the trays below it, which do
   * the same in `workflow-tray.svelte`
   */

  .board.single .entries {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(320px, 1fr));
    align-content: start;
  }

  .columns {
    flex: auto;
    display: flex;
    gap: 4px;
    background-color: var(--sui-color-background-secondary); /* same as toolbar */

    @media (width < 768px) {
      flex-direction: column;
      gap: 0;
    }

    :global {
      .column {
        flex: auto;
        display: flex;
        flex-direction: column;
        width: calc(100% / var(--column-count));
        background-color: var(--sui-color-background);

        @media (width < 768px) {
          width: 100%;
          height: calc(100% / var(--column-count));
        }
      }
    }

    header {
      flex: none;
      display: flex;
      align-items: center;
      padding: 0 16px;
      height: 40px;
      background-color: var(--sui-color-background-tertiary);

      h3 {
        font-size: var(--sui-font-size-xl);
      }
    }

    .entries {
      flex: auto;
      display: flex;
      flex-direction: column;
      gap: 8px;
      padding: 8px;
      overflow-y: auto;

      &.drop-target {
        background-color: var(--sui-color-background-selected);
      }
    }
  }
</style>
