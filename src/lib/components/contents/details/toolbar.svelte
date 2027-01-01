<script>
  import { _, locale as appLocale } from '@sveltia/i18n';
  import {
    Alert,
    AlertDialog,
    Button,
    ConfirmationDialog,
    Divider,
    Menu,
    MenuButton,
    MenuItem,
    Toast,
    Toolbar,
    TruncatedText,
  } from '@sveltia/ui';
  import { onMount } from 'svelte';

  import BackButton from '$lib/components/common/page-toolbar/back-button.svelte';
  import SaveButton from '$lib/components/common/save-button.svelte';
  import ResetDialog from '$lib/components/contents/details/editor/reset-dialog.svelte';
  import ResetMenuItems from '$lib/components/contents/details/editor/reset-menu-items.svelte';
  import ValidationErrorsToast from '$lib/components/contents/details/editor/validation-errors-toast.svelte';
  import ViewMenuItems from '$lib/components/contents/details/editor/view-menu-items.svelte';
  import EntryRemoval from '$lib/components/contents/details/entry-removal.svelte';
  import PreviewLinkButton from '$lib/components/contents/details/preview-link-button.svelte';
  import ReviewButton from '$lib/components/contents/details/review-button.svelte';
  import SaveConflictDialog from '$lib/components/contents/details/save-conflict-dialog.svelte';
  import SaveTemplateDialog from '$lib/components/contents/details/save-template-dialog.svelte';
  import AttachedFiles from '$lib/components/workflow/attached-files.svelte';
  import EntryStatusMenu from '$lib/components/workflow/entry-status-menu.svelte';
  import PublishEntryButton from '$lib/components/workflow/publish-entry-button.svelte';
  import SaveAndPublishButton from '$lib/components/workflow/save-and-publish-button.svelte';
  import SaveAndPublishMenuItem from '$lib/components/workflow/save-and-publish-menu-item.svelte';
  import UndescribedValues from '$lib/components/workflow/undescribed-values.svelte';
  import { getAdditions } from '$lib/services/app/additions';
  import { goto, overlayTitle } from '$lib/services/app/navigation';
  import { preventBrowserSave, SAVE_SHORTCUT } from '$lib/services/app/shortcuts';
  import { backend } from '$lib/services/backends';
  import { saveProgress } from '$lib/services/backends/commit-progress';
  import { skipCIEnabled, skipCIOffered } from '$lib/services/backends/git/shared/integration';
  import { isDraftReadonly } from '$lib/services/config/readonly';
  import { getCollectionLabel } from '$lib/services/contents/collection';
  import { getCollectionFileLabel } from '$lib/services/contents/collection/files';
  import { collectionState } from '$lib/services/contents/collection/view';
  import { getFileDrafts } from '$lib/services/contents/draft/file-drafts';
  import { getReferencedPendingEntrySetOfFiles } from '$lib/services/contents/draft/pending-entries';
  import { getEntryDraftContext } from '$lib/services/contents/draft/state.svelte';
  import { canResetEntry } from '$lib/services/contents/draft/update/reset';
  import { copyFromLocaleToast, listItemClipboardToast } from '$lib/services/contents/editor';
  import { goBackFromEntryEditor } from '$lib/services/contents/editor/back';
  import { fieldUpdatePending } from '$lib/services/contents/editor/pending';
  import { createResetMenuState } from '$lib/services/contents/editor/reset-menu.svelte';
  import { duplicateEntryDraft } from '$lib/services/contents/editor/save';
  import { createSaveControl } from '$lib/services/contents/editor/save-control.svelte';
  import {
    getSidebarPanelLabel,
    getSidebarPanels,
    showSidebarPanel,
  } from '$lib/services/contents/editor/sidebar';
  import { canUpdateSlug } from '$lib/services/contents/editor/slug';
  import { getEntryToolbarState, getSaveControlState } from '$lib/services/contents/editor/toolbar';
  import { getEntryRelativeAssets } from '$lib/services/contents/entry/assets';
  import { getEntrySummary } from '$lib/services/contents/entry/summary';
  import { getLocaleName } from '$lib/services/contents/i18n';
  import { getDraftI18nConfig } from '$lib/services/contents/i18n/config';
  import { canManageEntryTemplates } from '$lib/services/contents/templates/save';
  import { deployPollTimedOut } from '$lib/services/deployments';
  import { recheckDeployments, retainDeployPolling } from '$lib/services/deployments/poll';
  import { env } from '$lib/services/user/env.svelte';
  import { prefs } from '$lib/services/user/prefs.svelte';
  import { openNewTab } from '$lib/services/utils/window';
  import {
    canSkipReviewAlong,
    checkPublishedVersion,
    getPublishAction,
    getUnpublishedEntryByDraft,
    isDirectPublishAllowed,
    isDiscardableDraft,
    isOrphanedForkDraft,
    isPendingDeletion,
    isWorkflowEnabled,
    publishingBranches,
    workflowEnabled,
  } from '$lib/services/workflow';
  import { getDiscardDialogStrings } from '$lib/services/workflow/dialogs';
  import { getPullRequestMenuURL } from '$lib/services/workflow/external-review';
  import { getForkHead } from '$lib/services/workflow/forks';
  import {
    getCollectionPublishModeOptions,
    getEntryStage,
    getNextStage,
    getStageActionLabelKey,
  } from '$lib/services/workflow/stages';
  import { isContributorRestricted } from '$lib/services/workflow/write-access';

  /**
   * @typedef {object} Props
   * @property {boolean} [disabled] Whether to disable controls other than the Back button.
   */

  const entryDraft = getEntryDraftContext();
  // Sveltia CMS Additions, which shows who else has the entry open
  const additions = $derived(getAdditions());

  /** @type {Props} */
  let { disabled = false } = $props();

  let deleting = $state(false);
  /** Whether the entry is being duplicated, which takes a moment when it has assets to copy. */
  let duplicating = $state(false);
  /** Aborted once the editor is closed, so a duplicate still being made doesn’t open. */
  const duplicateController = new AbortController();
  let showTemplateDialog = $state(false);
  /** Whether the entry is being saved as a template, which is committed like any other file. */
  let savingTemplate = $state(false);
  /** @type {MenuButton | undefined} */
  let menuButton = $state();
  /** @type {EntryRemoval | undefined} */
  let entryRemoval = $state();
  /** @type {ReviewButton | undefined} */
  let reviewButton = $state();
  /** @type {EntryStatusMenu | undefined} */
  let entryStatusMenu = $state();
  let changingStatus = $state(false);
  const resetMenu = createResetMenuState(() => {
    const draft = entryDraft.current;
    const drafts = draft ? getFileDrafts(draft).map((file) => file.draft) : [];

    return {
      restore: drafts.some((fileDraft) => canResetEntry({ draft: fileDraft, action: 'restore' })),
      clear: drafts.some((fileDraft) => canResetEntry({ draft: fileDraft })),
    };
  });

  const notFound = $derived(entryDraft.current === undefined);
  const isNew = $derived(entryDraft.current?.isNew ?? true);
  const isIndexFile = $derived(!!entryDraft.current?.isIndexFile);
  const collection = $derived(entryDraft.current?.collection);
  const collectionFile = $derived(entryDraft.current?.collectionFile);
  const originalEntry = $derived(entryDraft.current?.originalEntry);
  // An index file or a collection file can’t be started from a template
  const canSaveAsTemplate = $derived(
    canManageEntryTemplates(collection) && !isIndexFile && !collectionFile,
  );
  const { defaultLocale } = $derived(getDraftI18nConfig(entryDraft.current));
  const collectionName = $derived(collection?.name);
  const fileName = $derived(collectionFile?.name);
  /* v8 ignore start -- only read for an existing entry, which has a collection */
  // `appLocale.current` is a key, because `getCollectionLabel` can return a localized label
  const collectionLabel = $derived(
    appLocale.current && collection ? getCollectionLabel(collection) : '',
  );
  /* v8 ignore stop */
  const collectionLabelSingular = $derived(
    // `appLocale.current` is a key, because `getCollectionLabel` can return a localized label
    appLocale.current && collection ? getCollectionLabel(collection, { useSingular: true }) : '',
  );
  /* v8 ignore start -- only read for an existing entry, which has a collection */
  const entrySummary = $derived(
    collectionFile
      ? getCollectionFileLabel(collectionFile)
      : collection && originalEntry && appLocale.current
        ? getEntrySummary(collection, originalEntry)
        : '',
  );
  /* v8 ignore stop */
  // Heading of the toolbar, also used as the document title while the editor is open
  const title = $derived(
    notFound
      ? ''
      : isNew
        ? _('create_entry_title', { values: { name: collectionLabelSingular } })
        : `${collectionLabel} › ${entrySummary}`,
  );

  $effect(() => {
    overlayTitle.current = title;

    return () => {
      overlayTitle.current = '';
    };
  });
  // A change still on its way to the draft counts, so a save can be started right after it
  const modified = $derived(isNew || entryDraft.modified || fieldUpdatePending.current);
  /* v8 ignore start -- only read in the deletion dialog, which a new entry doesn’t offer */
  const associatedAssets = $derived(
    collectionName && originalEntry
      ? getEntryRelativeAssets({ entry: originalEntry, collectionName, fileName })
      : [],
  );
  /* v8 ignore stop */
  // Look the entry up in the store rather than using `originalEntry` directly, so the status button
  // stays in sync when the status is changed elsewhere, e.g. on the Editorial Workflow page
  const unpublishedEntry = $derived(
    workflowEnabled.current && collectionName
      ? getUnpublishedEntryByDraft({ collectionName, fileName, originalEntry })
      : undefined,
  );
  // The entry can be published from another view, so the check depends on `allEntries`
  const publishedVersionExists = $derived(checkPublishedVersion(unpublishedEntry));
  const pendingDeletion = $derived(isPendingDeletion(unpublishedEntry));
  const readonly = $derived(isDraftReadonly(entryDraft.current));
  const { useWorkflow, discardsDraft, locked, canDuplicate, removalMenuItems, showPublishControl } =
    $derived(
      getEntryToolbarState({
        collection,
        collectionFile,
        isIndexFile,
        hasPullRequest: !!unpublishedEntry,
        workflowEnabled: isWorkflowEnabled(collection),
        publishedVersionExists,
        // Deleting an entry that was never published just throws the draft away; anything else
        // takes an entry off the site
        discardsDraft: isDiscardableDraft(unpublishedEntry),
        pendingDeletion,
        readonly,
        contributorRestricted: isContributorRestricted(),
        fork: getForkHead(unpublishedEntry),
        creationDisabled: collectionState.current.creationDisabled,
      }),
    );
  /**
   * Check whether the entry is saved to a pull request. Read once the entry is saved, as saving it
   * may have opened a pull request.
   * @returns {boolean} Result.
   */
  const isWorkflowUsed = () => useWorkflow;

  const saveControl = createSaveControl({ entryDraft, useWorkflow: isWorkflowUsed });
  const { save } = saveControl;
  // Saving, deleting or duplicating takes a moment and navigates away when it’s done, so the whole
  // control group is locked meanwhile rather than just the button that started it. Saving a
  // template locks it too, as that commits a file
  const busy = $derived(saveControl.saving || deleting || duplicating || savingTemplate);
  const controlsDisabled = $derived(disabled || busy);
  // A workflow draft can also be saved and published in one go, if the publish mode allows it
  // An entry from a contributor’s pull request that has been merged or closed since has nothing
  // left to publish, nor to save, which the save refuses
  const directPublish = $derived(
    useWorkflow &&
      !isOrphanedForkDraft(entryDraft.current) &&
      isDirectPublishAllowed(collection, unpublishedEntry),
  );
  // The entries created or edited from the Relation fields would be published along with it, and
  // one in a collection whose review can’t be skipped would miss its review
  const directPublishBlocked = $derived(
    directPublish &&
      !canSkipReviewAlong([
        // A deselected entry isn’t saved at all
        ...(entryDraft.current?.pendingEntries.length
          ? getReferencedPendingEntrySetOfFiles(entryDraft.current)
          : []),
        ...(unpublishedEntry?.workflow.companions ?? []),
      ]),
  );
  const pullRequestURL = $derived(getPullRequestMenuURL(unpublishedEntry, !!prefs.devModeEnabled));
  /* v8 ignore start -- a pull request comes with a Git service, which has a label */
  const serviceLabel = $derived(backend.current?.repository?.label ?? '');
  /* v8 ignore stop */
  // Whether the entry can be published from here, in which case the Save button is part of the
  // control to publish it
  const publishable = $derived(
    !!unpublishedEntry &&
      showPublishControl &&
      getPublishAction(unpublishedEntry, collection) === 'publish',
  );
  // A merge already in flight, which can outlive the editor, can’t take any more changes
  const merging = $derived(
    !!unpublishedEntry &&
      publishingBranches.current.includes(unpublishedEntry.workflow.pullRequest.branch),
  );
  const { separatePublishButton, saveBeforePublish, saveLabelKey, nextStepStage } = $derived(
    getSaveControlState({
      stage: unpublishedEntry && getEntryStage(unpublishedEntry, collection),
      nextStage: unpublishedEntry && getNextStage(unpublishedEntry, collection),
      publishMode: getCollectionPublishModeOptions(collection).type,
      useWorkflow,
      directPublish,
      directPublishBlocked,
      locked,
      isSmallScreen: env.isSmallScreen,
      hasPullRequest: !!unpublishedEntry,
      modified,
      merging,
      saving: saveControl.saving,
      publishing: saveControl.publishing,
    }),
  );
  const saveLabel = $derived(_(saveLabelKey));
  // With automatic deployments turned off by default, the button publishes rather than saves
  const skipCILabelKey = $derived(
    skipCIEnabled.current
      ? saveControl.saving
        ? 'saving'
        : 'save'
      : saveControl.saving
        ? 'publishing'
        : 'publish',
  );
  // Props shared by the buttons that save the entry
  const saveButtonProps = $derived({
    disabled: controlsDisabled || !modified,
    keyShortcuts: SAVE_SHORTCUT,
    /**
     * Save the entry.
     */
    onclick: () => {
      save();
    },
  });
  // The review prompt hands the entry over for review, or marks it ready when there’s no review
  const reviewDialogLabel = $derived(
    _(
      saveControl.reviewStage === 'pending_publish'
        ? 'workflow.mark_as_ready'
        : 'workflow.send_for_review',
    ),
  );
  // The menu item either throws the pull request away or deletes the entry outright, depending on
  // whether it has been published
  const discardItemStrings = $derived(
    getDiscardDialogStrings({ pendingDeletion, publishedVersionExists }),
  );

  // Keep the deploy state fresh while the editor is open, so a build that finishes in the
  // background turns the preview link live without the user reloading. The release function is
  // returned synchronously; awaiting anything first would lose the handle and leak the hold
  $effect(() => retainDeployPolling());

  onMount(() => () => {
    duplicateController.abort();
  });
</script>

<!-- The button for the next step has taken the place of the Save button and its shortcut -->
<svelte:window onkeydown={nextStepStage ? preventBrowserSave : undefined} />

{#snippet overflowButtons()}
  {#if !disabled && collection && originalEntry}
    <PreviewLinkButton
      entry={originalEntry}
      locale={defaultLocale}
      {collection}
      {collectionFile}
      pullRequest={unpublishedEntry?.workflow?.pullRequest}
      iconic={!env.isLargeScreen}
      as={env.isSmallScreen ? 'menuitem' : 'button'}
    />
  {/if}
{/snippet}

<Toolbar variant="primary" class="app-frame" ariaLabel={_('primary')}>
  <BackButton
    aria-label={_('cancel_editing')}
    useShortcut={prefs.closeWithEscape}
    onclick={() => {
      goBackFromEntryEditor(collectionName);
    }}
  />
  <h2 role="none" class={['selectable-text', { compact: env.isSmallScreen }]}>
    {#if !notFound}
      {#if env.isSmallScreen && !isNew}
        <!-- A small screen has no room for both on one row -->
        <span role="none" class="collection">
          <TruncatedText><bdi>{collectionLabel}</bdi></TruncatedText>
        </span>
        <TruncatedText><bdi>{entrySummary}</bdi></TruncatedText>
      {:else}
        <TruncatedText>
          {#if isNew}
            {title}
          {:else}
            <bdi>{collectionLabel}</bdi> › <bdi>{entrySummary}</bdi>
          {/if}
        </TruncatedText>
      {/if}
    {/if}
  </h2>
  {#if additions}
    <additions.EntryViewers />
  {/if}
  {#if !env.isSmallScreen}
    {@render overflowButtons()}
  {/if}
  {#if unpublishedEntry && additions}
    <additions.ScheduleBadge entry={unpublishedEntry} />
  {/if}
  {#if unpublishedEntry && !locked}
    <EntryStatusMenu
      bind:this={entryStatusMenu}
      bind:updating={changingStatus}
      entry={unpublishedEntry}
      disabled={controlsDisabled}
    />
  {/if}
  {#if unpublishedEntry}
    <ReviewButton
      bind:this={reviewButton}
      entry={unpublishedEntry}
      disabled={controlsDisabled}
      {modified}
      onClose={() => {
        // On a large screen, the focus goes back to the button that opened the dialog
        if (env.isSmallScreen) {
          menuButton?.focus();
        }
      }}
    />
  {/if}
  <!-- Announced politely as the count changes, for a save that takes a while -->
  <span class="save-progress" aria-live="polite">
    {#if saveControl.saving && saveProgress.current}
      {const { phase, done, total, service } = $derived(saveProgress.current)}
      {_(`save_progress.${phase}`, { values: { done, total, service } })}
    {/if}
  </span>
  {#if separatePublishButton}
    <Button
      {...saveButtonProps}
      variant="secondary"
      label={saveLabel}
      disabled={saveButtonProps.disabled || merging}
    />
    {#if saveBeforePublish}
      <SaveAndPublishButton
        entry={unpublishedEntry}
        disabled={controlsDisabled || !modified}
        publishing={saveControl.publishing}
        {save}
      />
    {/if}
  {:else if locked || publishable}
    <!-- Nothing to save: the entry is read-only, or shown for reference until the deletion is
    carried out. Otherwise, the button to publish the entry comes with the one to save it -->
  {:else if nextStepStage}
    <Button
      variant="primary"
      label={_(getStageActionLabelKey('draft', nextStepStage))}
      disabled={controlsDisabled || changingStatus}
      onclick={(/** @type {MouseEvent} */ event) => {
        entryStatusMenu?.moveTo(nextStepStage, /** @type {HTMLElement} */ (event.currentTarget));
      }}
    />
  {:else if skipCIOffered.current && !useWorkflow}
    <SaveButton
      {...saveButtonProps}
      saving={saveControl.saving}
      keepLabel={!skipCIEnabled.current}
      label={_(skipCILabelKey)}
    >
      {#snippet popup()}
        <!-- Show the opposite option: if automatic deployments are enabled, allow to disable it -->
        <Menu>
          <MenuItem
            label={_(skipCIEnabled.current ? 'save_and_publish' : 'save_without_publishing')}
            onclick={() => {
              save({ skipCI: !skipCIEnabled.current });
            }}
          />
        </Menu>
      {/snippet}
    </SaveButton>
  {:else if directPublish}
    <!-- Saving keeps the entry as a draft for review, while the popup item publishes it now -->
    <SaveButton {...saveButtonProps} saving={saveControl.saving} label={saveLabel}>
      {#snippet popup()}
        <Menu>
          <SaveAndPublishMenuItem blocked={directPublishBlocked} {save} />
        </Menu>
      {/snippet}
    </SaveButton>
  {:else}
    <SaveButton {...saveButtonProps} saving={saveControl.saving} label={saveLabel} />
  {/if}
  {#if unpublishedEntry && showPublishControl}
    <!-- Kept while its button is hidden, so a dialog it has opened survives the draft changing, as
    the Schedule dialog does when it sets the entry’s date -->
    <PublishEntryButton
      entry={unpublishedEntry}
      disabled={controlsDisabled}
      {modified}
      {save}
      {saveLabel}
      saving={saveControl.saving}
      {directPublish}
      {directPublishBlocked}
      separateSave={separatePublishButton}
      hideButton={separatePublishButton && saveBeforePublish}
    />
  {/if}
  <MenuButton
    disabled={controlsDisabled}
    variant="ghost"
    iconic
    popupPosition="bottom-right"
    aria-label={_('show_editor_options')}
    onclick={resetMenu.update}
    onkeydown={resetMenu.update}
    bind:this={menuButton}
  >
    {#snippet popup()}
      <Menu ariaLabel={_('editor_options')}>
        {#if env.isSmallScreen}
          {@render overflowButtons()}
          <!-- The sidebar doesn’t fit on a small screen, so its panels open in a bottom sheet. The
            menu can’t be opened while the toolbar is disabled -->
          {#if !notFound}
            {#each getSidebarPanels(entryDraft.current) as panel (panel.key)}
              <!-- With the count shown on the sidebar button’s badge, e.g. of comments -->
              <MenuItem
                label={getSidebarPanelLabel(panel)}
                disabled={panel.disabled}
                onclick={() => {
                  showSidebarPanel(panel.key);
                }}
              />
            {/each}
            <Divider />
          {/if}
          <!-- Named apart from the Review panel above, which lists what has been said -->
          {#if unpublishedEntry && reviewButton?.isOffered()}
            <MenuItem
              label={_('workflow.review.review_changes')}
              title={modified ? _('workflow.review.unsaved') : undefined}
              disabled={controlsDisabled || modified}
              onclick={() => {
                reviewButton?.open();
              }}
            />
          {/if}
        {/if}
        {#if !disabled && !isNew}
          {#if canDuplicate}
            <MenuItem
              variant="ghost"
              disabled={controlsDisabled}
              label={_('duplicate')}
              aria-label={_('duplicate_entry')}
              onclick={async () => {
                duplicating = true;

                // The URL is updated only once the duplicate is in place
                const duplicate = await duplicateEntryDraft(entryDraft, {
                  signal: duplicateController.signal,
                });

                duplicating = false;

                if (duplicate) {
                  goto(duplicate.path, {
                    state: duplicate.state,
                    replaceState: true,
                    notifyChange: false,
                    transitionType: 'forwards',
                  });
                }
              }}
            />
          {/if}
        {/if}
        {#if canSaveAsTemplate}
          <MenuItem
            variant="ghost"
            disabled={controlsDisabled}
            label={_('save_as_template')}
            onclick={() => {
              showTemplateDialog = true;
            }}
          />
        {/if}
        {#if !disabled && !isNew}
          {#if removalMenuItems.discard}
            <MenuItem
              variant="ghost"
              disabled={controlsDisabled}
              label={discardItemStrings.label}
              aria-label={discardItemStrings.title}
              onclick={() => {
                if (publishedVersionExists) {
                  entryRemoval?.confirmDiscard();
                } else {
                  entryRemoval?.confirmDelete();
                }
              }}
            />
          {/if}
        {/if}
        {#if removalMenuItems.delete}
          <MenuItem
            label={_('delete')}
            onclick={() => {
              entryRemoval?.confirmDelete();
            }}
          />
        {/if}
        <!-- A shortcut to the Slug panel, which a small screen lists above along with the other
          sidebar panels -->
        {#if !env.isSmallScreen}
          <MenuItem
            label={_('edit_slug')}
            disabled={!canUpdateSlug(entryDraft.current)}
            onclick={() => {
              showSidebarPanel('slug');
            }}
          />
        {/if}
        {#if pullRequestURL}
          <MenuItem
            label={_('view_on_x', { values: { service: serviceLabel } })}
            onclick={() => {
              openNewTab(pullRequestURL);
            }}
          />
        {/if}
        <!-- A small screen lists the sidebar panels above, ending with a separator of their own -->
        <ResetMenuItems
          scope="entry"
          separator={!env.isSmallScreen || (!disabled && !isNew) || canSaveAsTemplate}
          available={{
            revert: modified && !locked,
            restore: resetMenu.availability.restore && !locked,
            clear: resetMenu.availability.clear && !locked,
          }}
          onSelect={resetMenu.select}
        />
        {#if deployPollTimedOut.current}
          <Divider />
          <MenuItem
            label={_('deploy_preview.check_again')}
            onclick={() => {
              recheckDeployments();
            }}
          />
        {/if}
        {#if env.isLargeScreen}
          <ViewMenuItems />
        {/if}
      </Menu>
    {/snippet}
  </MenuButton>
</Toolbar>

<ValidationErrorsToast
  bind:show={saveControl.showValidationToast}
  count={saveControl.errorCount}
  entryMessages={saveControl.entryErrorMessages}
  onShowErrors={() => {
    showSidebarPanel('validation');
  }}
/>

<Toast id={copyFromLocaleToast.current.id} bind:show={copyFromLocaleToast.current.show}>
  {const { status, message, count, sourceLanguage } = $derived(copyFromLocaleToast.current)}
  <Alert {status}>
    {_(`editor.${message}`, {
      values: {
        count,
        source: sourceLanguage ? getLocaleName(sourceLanguage) : '',
      },
    })}
  </Alert>
</Toast>

<Toast id={listItemClipboardToast.current.id} bind:show={listItemClipboardToast.current.show}>
  <Alert status={listItemClipboardToast.current.status}>
    {listItemClipboardToast.current.message}
  </Alert>
</Toast>

<SaveTemplateDialog
  bind:open={showTemplateDialog}
  bind:saving={savingTemplate}
  onClose={() => {
    menuButton?.focus();
  }}
/>

<ResetDialog
  bind:open={resetMenu.dialogOpen}
  action={resetMenu.action}
  onClose={() => {
    menuButton?.focus();
  }}
/>

<ConfirmationDialog
  bind:open={saveControl.showReviewDialog}
  title={reviewDialogLabel}
  okLabel={reviewDialogLabel}
  cancelLabel={_('later')}
  onOk={() => {
    saveControl.settleReview(true);
  }}
  onClose={() => {
    // Covers the Later button, the Escape key and any other way out. Sending has already settled
    // the prompt, so this leaves it alone
    saveControl.settleReview(false);
  }}
>
  {_(
    saveControl.reviewStage === 'pending_publish'
      ? 'workflow.confirm_marking_as_ready'
      : 'workflow.confirm_sending_for_review',
  )}
  <!-- Marking the entry ready approves its pull request, so what rides along is shown -->
  {#if saveControl.reviewStage === 'pending_publish' && saveControl.reviewEntry}
    <AttachedFiles entry={saveControl.reviewEntry} />
    <UndescribedValues entry={saveControl.reviewEntry} />
  {/if}
</ConfirmationDialog>

<EntryRemoval
  bind:this={entryRemoval}
  bind:deleting
  {collection}
  {collectionFile}
  {originalEntry}
  {unpublishedEntry}
  {associatedAssets}
  {discardsDraft}
  {useWorkflow}
  {pendingDeletion}
  onDone={() => {
    goBackFromEntryEditor(collectionName);
  }}
  onClose={() => {
    menuButton?.focus();
  }}
/>

<SaveConflictDialog
  bind:open={saveControl.showConflictDialog}
  conflict={saveControl.conflict}
  onOverwrite={async () => {
    await saveControl.overwrite();
  }}
  onClose={() => {
    menuButton?.focus();
  }}
/>

<!-- @todo make the error message more informative -->
<AlertDialog
  bind:open={saveControl.showErrorDialog}
  title={_('saving_entry.error.title')}
  onClose={() => {
    menuButton?.focus();
  }}
>
  {_('saving_entry.error.description')}
  {#if saveControl.errorMessage}
    <div role="none" class="error">
      {saveControl.errorMessage}
    </div>
  {/if}
</AlertDialog>

<style>
  h2.compact[role='none'] {
    /* Make the most of the little room there is for the title, which can shrink to nothing: cut it
      at any character, as cutting it at a word can leave most of the room empty. The role makes
      this more specific than the styles of the toolbar itself */
    flex-direction: column;
    align-items: stretch;
    gap: 0;
    padding-inline: 4px;
    font-size: var(--sui-font-size-md);
    line-height: var(--sui-line-height-tight);
    word-break: break-all;
  }

  .save-progress {
    color: var(--sui-color-text-secondary);
    font-size: var(--sui-font-size-sm);
    white-space: nowrap;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .error {
    margin-top: 8px;
    border-radius: var(--sui-control-md-border-radius);
    padding: 12px;
    background-color: var(--sui-color-background-secondary);
    font-size: var(--sui-font-size-md);
    line-height: 1.5;
  }
</style>
