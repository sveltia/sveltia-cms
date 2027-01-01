<!--
  @component
  The dialog to review an unpublished entry: the changes from the published version in every locale,
  with a comment on any changed field or the whole entry, a summary, and the buttons to comment,
  ask for changes or approve. The files and entries published along with the entry are listed first,
  and the changes to its companion files and those entries are shown after its own. A
  pending comment whose field is no longer shown is listed above the summary.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Alert, Button, ConfirmationDialog, Dialog, Spacer, Toast } from '@sveltia/ui';
  import { untrack } from 'svelte';

  import AttachedFiles from '$lib/components/workflow/attached-files.svelte';
  import ReviewActions from '$lib/components/workflow/reviews/review-actions.svelte';
  import ReviewFileChanges from '$lib/components/workflow/reviews/review-file-changes.svelte';
  import ReviewForm from '$lib/components/workflow/reviews/review-form.svelte';
  import ReviewPendingComment from '$lib/components/workflow/reviews/review-pending-comment.svelte';
  import ReviewVisibilityNote from '$lib/components/workflow/reviews/review-visibility-note.svelte';
  import UndescribedValues from '$lib/components/workflow/undescribed-values.svelte';
  import { getEntryDraftContext } from '$lib/services/contents/draft/state.svelte';
  import { revisionsChunk } from '$lib/services/contents/entry/revisions-loader';
  import { getPublishedVersion } from '$lib/services/workflow';
  import { ReviewDraft } from '$lib/services/workflow/reviews/draft.svelte';
  import { getReviewFiles } from '$lib/services/workflow/reviews/files';
  import { getReviewPermissions } from '$lib/services/workflow/reviews/permissions';
  import {
    getFieldName,
    getReviewErrorMessage,
    getWholePath,
    submitFromEditor,
  } from '$lib/services/workflow/reviews/view';

  /**
   * @import { EntryDraft, ReviewVerdict, UnpublishedEntry } from '$lib/types/private';
   */

  /**
   * @typedef {object} Props
   * @property {boolean} [open] Whether the dialog is open.
   * @property {UnpublishedEntry} entry Entry under review.
   * @property {boolean} [isBranchAuthor] See `getReviewPermissions()`.
   * @property {() => void} [onClose] Function called once the dialog is closed.
   */

  /** @type {Props} */
  let { open = $bindable(false), entry, isBranchAuthor = false, onClose = undefined } = $props();

  const entryDraft = getEntryDraftContext();

  let review = $state.raw(new ReviewDraft());
  /**
   * Entry as it was when the changes were last shown, whose head commit is the one reviewed.
   * @type {UnpublishedEntry | undefined}
   */
  let shown = $state.raw();
  let showDiscardDialog = $state(false);
  let showSubmittedToast = $state(false);
  let loadFailed = $state(false);

  const permissions = $derived(getReviewPermissions(entry, { isBranchAuthor }));
  const moved = $derived(
    !!shown && shown.workflow.pullRequest.headSHA !== entry.workflow.pullRequest.headSHA,
  );
  const RevisionDiff = $derived(
    revisionsChunk.loaded.current ? revisionsChunk.get().RevisionDiff : undefined,
  );
  const draft = $derived(/** @type {EntryDraft} */ (entryDraft.current));
  const files = $derived(
    shown
      ? getReviewFiles({ draft, entry: shown, publishedEntry: getPublishedVersion(shown) })
      : [],
  );

  /* v8 ignore start -- the content is only rendered once the entry to show is set */
  const wholePath = $derived(shown ? getWholePath(shown, draft.defaultLocale) : '');
  /* v8 ignore stop */

  /** Pending comments that would be sent without being seen under a field. */
  const hiddenComments = $derived(
    review.hiddenCommentKeys.map((key) => {
      const { label, locale, field } = review.comments[key];

      // A removed locale is named too, as the comment may be the only thing left of it
      const name = locale
        ? getFieldName(label, locale, [
            ...new Set([...Object.keys(/** @type {UnpublishedEntry} */ (shown).locales), locale]),
          ])
        : label;

      return {
        key,
        name,
        textLabel: field
          ? _('workflow.review.comment_on_field', { values: { label: name } })
          : name,
      };
    }),
  );

  /**
   * Load the chunk that shows the changes.
   */
  const loadDiff = async () => {
    loadFailed = false;

    try {
      await revisionsChunk.load();
    } catch (ex) {
      // eslint-disable-next-line no-console
      console.error(ex);
      loadFailed = true;
    }
  };

  $effect(() => {
    if (open) {
      untrack(() => {
        // Closing with unsent text asks first, so there’s nothing to keep
        review = new ReviewDraft();
        shown = entry;
        loadDiff();
      });
    }
  });

  /**
   * Close the dialog, unless there’s unsent text, in which case ask first.
   * @param {boolean} value Whether it’s open.
   */
  const setOpen = (value) => {
    if (!value && review.dirty) {
      showDiscardDialog = true;
    } else {
      open = value;
    }
  };

  /**
   * Send the review.
   * @param {ReviewVerdict} verdict Outcome.
   */
  const submit = async (verdict) => {
    const target = /** @type {UnpublishedEntry} */ (shown);

    const sent = await review.submit(
      verdict,
      (content) =>
        submitFromEditor({
          ...content,
          entry: target,
          draft,
          reviewedHeadSHA: target.workflow.pullRequest.headSHA,
          isBranchAuthor,
        }),
      (ex) => getReviewErrorMessage(ex, 'workflow.review.failed'),
    );

    if (sent) {
      showSubmittedToast = true;
      open = false;
    }
  };
</script>

<Dialog
  title={_('workflow.review.review')}
  size="x-large"
  bind:open={() => open, setOpen}
  showOk={false}
  showCancel={false}
  showClose
  {onClose}
>
  <div role="none" class="review-dialog">
    {#if moved}
      <Alert status="warning">
        {_('workflow.review.head_changed')}
        <Button
          variant="secondary"
          size="small"
          label={_('workflow.review.show_latest')}
          onclick={() => {
            shown = entry;
          }}
        />
      </Alert>
    {/if}
    {#if shown}
      <!-- Approving can mark the entry ready. The changes don’t tell that a file the entry uses has
      been replaced, as its path is the same -->
      <AttachedFiles entry={shown} />
      <UndescribedValues entry={shown} unseenOnly />
    {/if}
    <section aria-label={_('workflow.review.changes')}>
      {#if RevisionDiff && files.length}
        {#each files as file (file.name)}
          <ReviewFileChanges {file} {review} {RevisionDiff} showHeading={files.length > 1} />
        {/each}
      {:else if loadFailed}
        <p class="message" role="alert">
          {_('workflow.review.diff_failed')}
          <Button
            variant="secondary"
            size="small"
            label={_('try_again')}
            onclick={() => {
              loadDiff();
            }}
          />
        </p>
      {:else}
        <p class="message" role="status">{_('loading')}</p>
      {/if}
    </section>
    {#if hiddenComments.length}
      <div role="none">
        {#each hiddenComments as { key, name, textLabel } (key)}
          <div role="none" class="hidden-comment">
            <bdi>{name}</bdi>
            <ReviewPendingComment draft={review} commentKey={key} label={textLabel} />
          </div>
        {/each}
      </div>
    {/if}
    {#if wholePath}
      <ReviewForm draft={review} {wholePath} />
    {/if}
    <ReviewVisibilityNote pullRequest={entry.workflow.pullRequest} />
  </div>
  {#snippet footer()}
    <div role="none" class="footer">
      <Spacer flex />
      <!-- Nobody can judge changes that aren’t shown, e.g. if they couldn’t be loaded -->
      <ReviewActions
        draft={review}
        {permissions}
        disabled={moved || !RevisionDiff}
        onSubmit={(verdict) => {
          submit(verdict);
        }}
      />
    </div>
  {/snippet}
</Dialog>

<ConfirmationDialog
  bind:open={showDiscardDialog}
  title={_('workflow.review.discard_title')}
  okLabel={_('workflow.review.discard')}
  onOk={() => {
    open = false;
  }}
>
  {_('workflow.review.discard_message')}
</ConfirmationDialog>

<Toast bind:show={showSubmittedToast}>
  <Alert status="success">{_('workflow.review.submitted')}</Alert>
</Toast>

<style>
  .review-dialog {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .hidden-comment:not(:first-child) {
    margin-block-start: 12px;
  }

  .message {
    color: var(--sui-color-text-secondary);
  }

  .footer {
    display: flex;
    flex: auto;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 8px;
  }
</style>
