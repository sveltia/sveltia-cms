<!--
  @component
  Editor toolbar button that opens the Review dialog, for someone who can review the entry and isn’t
  its author. It’s also what reads the reviews once the editor is open, so the count on the sidebar
  and the notice about requested changes are right. The dialog is in the `workflow` chunk. A small
  screen has no room for the button, so the editor options menu offers to open the dialog instead.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Button } from '@sveltia/ui';
  import { untrack } from 'svelte';

  import { env } from '$lib/services/user/env.svelte';
  import { workflowServices } from '$lib/services/workflow/backend';
  import { loadReviewActivity } from '$lib/services/workflow/operations';
  import {
    isAssumedBranchAuthor,
    loadBranchAuthor,
  } from '$lib/services/workflow/reviews/branch-author';
  import { getReviewPermissions } from '$lib/services/workflow/reviews/permissions';

  /**
   * @import { UnpublishedEntry } from '$lib/types/private';
   */

  /**
   * @typedef {object} Props
   * @property {UnpublishedEntry} entry Entry being edited.
   * @property {boolean} [disabled] Whether to disable the button.
   * @property {boolean} [modified] Whether the draft has unsaved changes, which the dialog doesn’t
   * show.
   * @property {() => void} [onClose] Function called once the dialog is closed.
   */

  /** @type {Props} */
  let { entry, disabled = false, modified = false, onClose = undefined } = $props();

  let requested = $state(false);
  let showDialog = $state(false);

  const pullRequest = $derived(entry.workflow.pullRequest);
  const number = $derived(pullRequest.number);
  const isBranchAuthor = $derived(isAssumedBranchAuthor(entry));
  const permissions = $derived(getReviewPermissions(entry, { isBranchAuthor }));
  const offered = $derived(permissions.canComment && !permissions.isAuthor);
  const ReviewDialog = $derived(
    requested && workflowServices.loaded.current ? workflowServices.get().ReviewDialog : undefined,
  );

  $effect(() => {
    if (number !== undefined) {
      // Failures are recorded or logged, and the Review panel offers to try again
      untrack(() => loadReviewActivity(pullRequest)).catch((ex) => {
        // eslint-disable-next-line no-console
        console.error(ex);
      });
    }
  });

  $effect(() => {
    void pullRequest.headSHA;
    untrack(() => loadBranchAuthor(entry));
  });

  /**
   * Check whether the user is offered to review the entry.
   * @returns {boolean} Result.
   */
  export const isOffered = () => offered;

  /**
   * Open the dialog, loading it first.
   */
  export const open = async () => {
    requested = true;

    try {
      await workflowServices.load();
      showDialog = true;
    } catch (ex) {
      // eslint-disable-next-line no-console
      console.error(ex);
    }
  };
</script>

{#if offered && !env.isSmallScreen}
  <Button
    variant="ghost"
    label={_('workflow.review.review')}
    aria-label={_('workflow.review.review')}
    title={modified ? _('workflow.review.unsaved') : undefined}
    disabled={disabled || modified}
    onclick={() => {
      open();
    }}
  />
{/if}

{#if ReviewDialog}
  <ReviewDialog bind:open={showDialog} {entry} {isBranchAuthor} {onClose} />
{/if}
