<!--
  @component
  Editor toolbar button that opens the Review dialog, for someone who can review the entry and isn’t
  its author. It’s also what reads the reviews once the editor is open, so the count on the sidebar
  and the notice about requested changes are right. The dialog is in the `workflow` chunk.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Button, Icon } from '@sveltia/ui';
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
   */

  /** @type {Props} */
  let { entry, disabled = false, modified = false } = $props();

  let requested = $state(false);
  let showDialog = $state(false);

  const pullRequest = $derived(entry.workflow.pullRequest);
  const number = $derived(pullRequest.number);
  const isBranchAuthor = $derived(isAssumedBranchAuthor(entry));
  const permissions = $derived(getReviewPermissions(entry, { isBranchAuthor }));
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
   * Open the dialog, loading it first.
   */
  const open = async () => {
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

{#if permissions.canComment && !permissions.isAuthor}
  <Button
    variant="ghost"
    iconic={env.isSmallScreen}
    label={env.isSmallScreen ? undefined : _('workflow.review.review')}
    aria-label={_('workflow.review.review')}
    title={modified ? _('workflow.review.unsaved') : undefined}
    disabled={disabled || modified}
    onclick={() => {
      open();
    }}
  >
    {#if env.isSmallScreen}
      <Icon name="rate_review" />
    {/if}
  </Button>
{/if}

{#if ReviewDialog}
  <ReviewDialog bind:open={showDialog} {entry} {isBranchAuthor} />
{/if}
