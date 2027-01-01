<!--
  @component
  Review the change set being worked on: its changed files, review stage and preview, with buttons
  to publish or discard it, and the reviews and comments on it. It takes the place of the board on
  the Editorial Workflow page.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import {
    Alert,
    Button,
    ConfirmationDialog,
    EmptyState,
    Menu,
    MenuButton,
    MenuItemRadio,
    Toast,
  } from '@sveltia/ui';
  import { onMount, untrack } from 'svelte';

  import ActiveFilesWarning from '$lib/components/assets/shared/active-files-warning.svelte';
  import SpinnerIcon from '$lib/components/common/spinner-icon.svelte';
  import ExternalReviewButton from '$lib/components/workflow/external-review-button.svelte';
  import ReviewWarning from '$lib/components/workflow/review-warning.svelte';
  import RequestReview from '$lib/components/workflow/reviews/request-review.svelte';
  import ReviewCommentField from '$lib/components/workflow/reviews/review-comment-field.svelte';
  import StatusBadge from '$lib/components/workflow/status-badge.svelte';
  import UndescribedValues from '$lib/components/workflow/undescribed-values.svelte';
  import { goto } from '$lib/services/app/navigation';
  import { changeSet, switchChangeSet } from '$lib/services/backends/branch-selection';
  import { isReadonly } from '$lib/services/config/readonly';
  import { allEntries } from '$lib/services/contents';
  import { getAllLocalDrafts, watchStoredBackups } from '$lib/services/contents/draft/local-drafts';
  import { getBranchPreviewControl } from '$lib/services/deployments/control';
  import { recheckDeployments, retainDeployPolling } from '$lib/services/deployments/poll';
  import { openNewTab } from '$lib/services/utils/window';
  import { getChangeSetStage, getChangeSetStages } from '$lib/services/workflow/change-set-stages';
  import {
    findChangeSetRequest,
    getChangeSetName,
    hasUnseenChanges,
  } from '$lib/services/workflow/change-set-state';
  import { getChangeSetValues } from '$lib/services/workflow/change-set-values';
  import {
    canDiscardChangeSet,
    canPublishChangeSet,
    canReviewChangeSetExternally,
    discardChangeSet,
    getChangeSetContents,
    isChangeSetReviewedExternally,
    moveChangeSet,
    publishChangeSet,
    recoverChangeSetRequest,
  } from '$lib/services/workflow/change-sets';
  import { WORKFLOW_STATUS_LABELS } from '$lib/services/workflow/constants';
  import { getChangeSetErrorMessage } from '$lib/services/workflow/errors';
  import { openAuthoring } from '$lib/services/workflow/open-authoring';

  /**
   * @import { Entry, WorkflowPullRequest, WorkflowStatus } from '$lib/types/private';
   * @import { ReviewDraft } from '$lib/services/workflow/reviews/draft.svelte';
   * @import { FieldComment } from '$lib/services/workflow/reviews/records';
   */

  let showPublishDialog = $state(false);
  let showReadyDialog = $state(false);
  let showDiscardDialog = $state(false);
  let busy = $state(false);
  let errorMessage = $state('');
  let showError = $state(false);
  /**
   * Incremented after a status change, to render the menu items again: a menu item checks itself
   * once clicked, and would stay checked when the change has failed, so the stage couldn’t be
   * picked again.
   */
  let itemsVersion = $state(0);
  /** Whether a manual re-check of the deployment is in flight. */
  let rechecking = $state(false);
  /** Whether a review is being sent, which other actions wait for. */
  let reviewing = $state(false);
  let showSubmittedToast = $state(false);
  /** @type {HTMLElement | undefined} */
  let fileList = $state();

  const branch = $derived(changeSet.current?.branch ?? '');
  const request = $derived(findChangeSetRequest(branch));
  // Only read with a pull request
  const stage = $derived(getChangeSetStage(/** @type {WorkflowPullRequest} */ (request)));
  const stages = $derived(getChangeSetStages(request));
  const statusName = $derived(
    _('workflow.entry_status_value', { values: { status: _(WORKFLOW_STATUS_LABELS[stage]) } }),
  );
  // Published on the Git service, which the pull request is linked to instead
  const external = $derived(isChangeSetReviewedExternally(request));
  const reviewable = $derived(canReviewChangeSetExternally(request));
  // Committed to elsewhere since the user has seen it
  const unseen = $derived(!!request && hasUnseenChanges(request));
  // A viewer, or anyone while the CMS is read-only, can only look
  const readonly = $derived(isReadonly());
  const preview = $derived(getBranchPreviewControl({ hasChanges: !!request?.files.length }));
  const previewMessage = $derived(preview?.messageKey ? _(preview.messageKey) : '');
  const previewBusy = $derived(rechecking || !!preview?.busy);
  // Drafts of the set kept only in this browser, which publishing the set leaves behind
  const unsavedDrafts = $derived(getAllLocalDrafts());

  /**
   * Changes of the values the editor doesn’t show, along with the head commit and entries they’re
   * those of.
   * @type {{
   * headSHA: string | undefined,
   * entries: Entry[],
   * values: Awaited<ReturnType<typeof getChangeSetValues>>,
   * } | undefined}
   */
  let checked = $state.raw();

  const headSHA = $derived(request?.headSHA);
  // A contributor can neither approve nor publish their set
  const hasValues = $derived(!!request?.files.length && !openAuthoring.current);
  const values = $derived(
    hasValues && checked && checked.headSHA === headSHA && checked.entries === allEntries.current
      ? checked.values
      : undefined,
  );
  // Nothing is approved or published before the values have been listed
  const checking = $derived(hasValues && !values);

  $effect(watchStoredBackups);

  // Check the values again once the set or the loaded entries have changed
  $effect(() => {
    const entries = allEntries.current;

    // The entries loaded aren’t those of a commit not seen yet
    if (!hasValues || unseen) {
      return undefined;
    }

    const head = headSHA;
    let stale = false;

    (async () => {
      const result = await getChangeSetValues(
        /** @type {WorkflowPullRequest} */ (untrack(() => request)),
      );

      if (!stale) {
        checked = { headSHA: head, entries, values: result };
      }
    })();

    return () => {
      stale = true;
    };
  });

  // What the pull request changes
  // Only read while there’s a pull request with files
  const changes = $derived(
    getChangeSetContents(/** @type {WorkflowPullRequest} */ (request).files, allEntries.current),
  );

  // Only read while there’s a pull request with files
  const entryFilePaths = $derived(new Set(changes.entries.flatMap(({ filePaths }) => filePaths)));
  const commentPaths = $derived([
    ...changes.entries.map(({ filePaths }) => filePaths[0]),
    ...changes.others.map(({ path }) => path),
  ]);

  /**
   * Get how to show what a comment is on: open the entry, or go to the file in the list.
   * @param {FieldComment} comment Comment.
   * @returns {(() => void) | undefined} Function, or `undefined` if it’s no longer changed.
   */
  const getItemHandler = ({ path }) => {
    const entry = changes.entries.find(({ filePaths }) => filePaths.includes(path));

    if (entry) {
      return () => {
        goto(entry.path, { transitionType: 'forwards' });
      };
    }

    if (!changes.others.some((file) => file.path === path)) {
      return undefined;
    }

    return () => {
      const item = /** @type {HTMLElement} */ (
        fileList?.querySelector(`[data-path="${CSS.escape(path)}"]`)
      );

      item.scrollIntoView({ block: 'nearest' });
      item.focus();
    };
  };

  /* v8 ignore start -- reloading the page would tear the test down */
  /**
   * Reload the CMS to load what has been added to the change set.
   */
  const reload = () => {
    globalThis.location.reload();
  };
  /* v8 ignore stop */

  onMount(() => {
    recoverChangeSetRequest().catch((ex) => {
      // eslint-disable-next-line no-console
      console.warn('Failed to open the pull request of the change set.', ex);

      // Opening it fails when it’s open already, which reading the list again then finds
      if (!request) {
        errorMessage = getChangeSetErrorMessage(ex, 'change_set.open_request_failed');
        showError = true;
      }
    });
  });

  // Keep the preview link fresh while the screen is open
  $effect(() => retainDeployPolling());

  /**
   * Open the deploy preview, or look for it again.
   */
  const onPreviewClick = async () => {
    if (preview?.action === 'open') {
      openNewTab(preview.url);

      return;
    }

    // The state stays as it is until the first answer arrives, so block a second click meanwhile
    rechecking = true;

    try {
      await recheckDeployments();
    } finally {
      rechecking = false;
    }
  };

  /**
   * Run an action on the change set, and report a failure with a toast notification.
   * @param {() => Promise<unknown>} action Action.
   * @param {string} failureKey I18n key of the failure message.
   */
  const run = async (action, failureKey) => {
    busy = true;

    try {
      await action();
    } catch (/** @type {any} */ ex) {
      errorMessage = getChangeSetErrorMessage(ex, failureKey);
      showError = true;
      // eslint-disable-next-line no-console
      console.error(ex);
    } finally {
      busy = false;
    }
  };

  /**
   * Move the change set to another stage.
   * @param {WorkflowStatus} status New stage.
   */
  const moveToStage = async (status) => {
    await run(
      () => moveChangeSet(/** @type {WorkflowPullRequest} */ (request), status),
      'change_set.status_failed',
    );
    // The item picked has checked itself, whether or not the move has gone through
    itemsVersion += 1;
  };

  /**
   * Move the change set to the stage picked in the menu. Marking it ready approves it, so the
   * values the editor doesn’t show are listed first.
   * @param {WorkflowStatus} status New stage.
   */
  const changeStage = async (status) => {
    if (status === stage) {
      return;
    }

    if (status === 'pending_publish' && checking) {
      // The menu is disabled until the values are known, but it was open already. The item picked
      // has checked itself
      itemsVersion += 1;
    } else if (status === 'pending_publish' && (values?.failed || values?.changes.length)) {
      showReadyDialog = true;
    } else {
      await moveToStage(status);
    }
  };
</script>

{#snippet valueList()}
  {#if values}
    <UndescribedValues {values} failedMessage="change_set.values_check_failed" />
  {/if}
{/snippet}

{#snippet commentField(
  /** @type {ReviewDraft} */ draft,
  /** @type {string} */ path,
  /** @type {string} */ label,
)}
  {const name = $derived(_('workflow.review.comment_on_field', { values: { label } }))}
  <div role="none" class="comment">
    <ReviewCommentField
      {draft}
      target={{ path, label }}
      buttonLabel={_('workflow.review.comment')}
      buttonName={name}
      textLabel={name}
    />
  </div>
{/snippet}

{#snippet changeList(/** @type {ReviewDraft | undefined} */ draft = undefined)}
  {#if changes.entries.length}
    <div role="none">
      <h4 role="none" id="change-set-entries">{_('entries')}</h4>
      <ul aria-labelledby="change-set-entries">
        {#each changes.entries as { key, label, path, filePaths } (key)}
          <li>
            <Button
              variant="link"
              {label}
              onclick={() => {
                goto(path, { transitionType: 'forwards' });
              }}
            />
            {#if draft}
              {@render commentField(draft, filePaths[0], label)}
            {/if}
          </li>
        {/each}
      </ul>
    </div>
  {/if}
  {#if changes.others.length}
    <div role="none">
      <h4 role="none" id="change-set-files">{_('change_set.other_files')}</h4>
      <ul aria-labelledby="change-set-files" bind:this={fileList}>
        {#each changes.others as { path, previousPath, deleted } (path)}
          <li tabindex="-1" data-path={path}>
            <span role="none">
              {#if previousPath}
                <bdi>{previousPath}</bdi>
                <span aria-hidden="true">→</span>
              {/if}
              <bdi>{path}</bdi>
              {#if deleted}
                <span role="none" class="deleted">{_('change_set.deleted')}</span>
              {/if}
            </span>
            <!-- A renamed file of an entry is commented on with the entry -->
            {#if draft && !entryFilePaths.has(path)}
              {@render commentField(draft, path, path)}
            {/if}
          </li>
        {/each}
      </ul>
    </div>
  {/if}
  {@render valueList()}
{/snippet}

<div role="none" class="review">
  <h3 role="none"><bdi>{getChangeSetName(branch)}</bdi></h3>
  <div role="none" class="actions">
    {#if request && stages.length > 1 && !request.fork && !readonly}
      <MenuButton
        variant="tertiary"
        label={statusName}
        aria-label={statusName}
        disabled={busy || reviewing || unseen || checking}
        popupPosition="bottom-left"
      >
        {#snippet popup()}
          <Menu ariaLabel={_('change_set.change_status')}>
            {#key itemsVersion}
              {#each stages as status (status)}
                <MenuItemRadio
                  label={_(WORKFLOW_STATUS_LABELS[status])}
                  checked={status === stage}
                  onChange={() => {
                    changeStage(status);
                  }}
                />
              {/each}
            {/key}
          </Menu>
        {/snippet}
      </MenuButton>
    {:else if request}
      <StatusBadge status={stage} />
    {/if}
    {#if preview}
      <Button
        variant="secondary"
        label={_(preview.labelKey)}
        disabled={preview.disabled || rechecking}
        onclick={onPreviewClick}
      >
        {#snippet endIcon()}
          {#if previewBusy}
            <SpinnerIcon />
          {/if}
        {/snippet}
      </Button>
    {/if}
    <!-- An Open Authoring contributor hands the set over for review instead -->
    {#if request && reviewable}
      <ExternalReviewButton pullRequest={request} disabled={busy} />
    {:else if !openAuthoring.current && !external}
      <Button
        variant="primary"
        label={_('change_set.publish')}
        disabled={busy ||
          reviewing ||
          unseen ||
          checking ||
          readonly ||
          !request?.files.length ||
          !canPublishChangeSet(request)}
        onclick={() => {
          showPublishDialog = true;
        }}
      />
    {/if}
    <Button
      variant="secondary"
      label={_('discard')}
      disabled={busy || reviewing || unseen || readonly || !canDiscardChangeSet(request)}
      onclick={() => {
        showDiscardDialog = true;
      }}
    />
    <Button
      variant="tertiary"
      label={_('change_set.leave')}
      onclick={() => {
        switchChangeSet();
      }}
    />
  </div>

  <!-- Kept in place, so a message is announced when it appears -->
  <div role="status">
    {#if previewMessage}
      <p class="preview-message">{previewMessage}</p>
    {/if}
  </div>

  {#if unseen}
    <Alert status="warning">
      {_('change_set.changed_elsewhere')}
      <Button variant="secondary" size="small" label={_('change_set.reload')} onclick={reload} />
    </Alert>
  {/if}

  {#if !request?.files.length}
    <EmptyState>
      <span role="none">{_('change_set.empty')}</span>
    </EmptyState>
  {:else if request.number !== undefined && stages.length > 1}
    {#key branch}
      <RequestReview
        pullRequest={request}
        move={(status, options) => moveChangeSet(request, status, options)}
        paths={commentPaths}
        getFieldHandler={getItemHandler}
        disabled={busy || unseen || checking}
        bind:submitting={reviewing}
        onSubmitted={() => {
          showSubmittedToast = true;
        }}
      >
        {#snippet children(/** @type {ReviewDraft} */ draft)}
          {@render changeList(draft)}
        {/snippet}
      </RequestReview>
    {/key}
  {:else}
    {@render changeList()}
  {/if}
</div>

<ConfirmationDialog
  bind:open={showPublishDialog}
  title={_('change_set.publish_title')}
  okLabel={_('change_set.publish')}
  okDisabled={checking || unseen || !request}
  onOk={async () => {
    // The button opening the dialog is disabled without a pull request
    await run(
      () => publishChangeSet(/** @type {WorkflowPullRequest} */ (request)),
      'change_set.publish_failed',
    );
  }}
>
  {_('change_set.publish_message')}
  <ReviewWarning pullRequest={request} />
  <ActiveFilesWarning files={request?.files} />
  {@render valueList()}
  {#if unsavedDrafts.length}
    <Alert status="warning">{_('change_set.unsaved_drafts')}</Alert>
  {/if}
</ConfirmationDialog>

<ConfirmationDialog
  bind:open={showReadyDialog}
  title={_('workflow.mark_as_ready')}
  okLabel={_('workflow.mark_as_ready')}
  okDisabled={checking || unseen || !request}
  onOk={async () => {
    await moveToStage('pending_publish');
  }}
  onClose={() => {
    // The menu item picked has checked itself, whether or not the user has agreed
    itemsVersion += 1;
  }}
>
  {_('change_set.confirm_marking_as_ready')}
  {@render valueList()}
</ConfirmationDialog>

<ConfirmationDialog
  bind:open={showDiscardDialog}
  title={_('change_set.discard_title')}
  okLabel={_('discard')}
  onOk={async () => {
    await run(discardChangeSet, 'change_set.discard_failed');
  }}
>
  {_('change_set.discard_message')}
</ConfirmationDialog>

<Toast bind:show={showSubmittedToast}>
  <Alert status="success">{_('workflow.review.submitted')}</Alert>
</Toast>

<Toast bind:show={showError}>
  <Alert status="error">{errorMessage}</Alert>
</Toast>

<style>
  .review {
    flex: auto;
    padding: 16px;
    overflow-y: auto;
  }

  h3 {
    font-size: var(--sui-font-size-xl);
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    margin-block: 12px 24px;
  }

  .preview-message {
    /* Sits closer to the buttons than the content below them */
    margin-block: -16px 24px;
    color: var(--sui-color-text-secondary);
  }

  h4 {
    margin-block: 16px 8px;
    font-size: var(--sui-font-size-lg);
  }

  ul {
    margin: 0;
    padding: 0;
    list-style: none;

    li {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      column-gap: 8px;
      padding-block: 4px;
      overflow-wrap: anywhere;
    }
  }

  .comment:has(:global(.pending-comment)) {
    flex-basis: 100%;
  }

  .deleted {
    margin-inline-start: 8px;
    color: var(--sui-color-text-secondary);
  }
</style>
