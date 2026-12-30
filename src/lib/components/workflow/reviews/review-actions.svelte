<!--
  @component
  The buttons that send a review, with the outcomes the user can’t give left out. Comment and
  Request Changes need something to say.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Button } from '@sveltia/ui';

  import { canGiveVerdict } from '$lib/services/workflow/reviews/permissions';

  /**
   * @import { ReviewVerdict } from '$lib/types/private';
   * @import { ReviewDraft } from '$lib/services/workflow/reviews/draft.svelte';
   * @import { ReviewPermissions } from '$lib/services/workflow/reviews/permissions';
   */

  /**
   * @typedef {object} Props
   * @property {ReviewDraft} draft Review being written.
   * @property {ReviewPermissions} permissions Permissions.
   * @property {boolean} [disabled] Whether to disable all of them.
   * @property {(verdict: ReviewVerdict) => void} onSubmit Function that sends the review.
   */

  /** @type {Props} */
  let { draft, permissions, disabled = false, onSubmit } = $props();

  const BUTTONS = /** @type {const} */ ([
    { verdict: 'commented', labelKey: 'workflow.review.comment', variant: 'secondary' },
    {
      verdict: 'changes_requested',
      labelKey: 'workflow.review.request_changes',
      variant: 'secondary',
    },
    { verdict: 'approved', labelKey: 'workflow.review.approve', variant: 'primary' },
  ]);

  const buttons = $derived(BUTTONS.filter(({ verdict }) => canGiveVerdict(verdict, permissions)));
</script>

{#each buttons as { verdict, labelKey, variant } (verdict)}
  <Button
    {variant}
    label={_(labelKey)}
    disabled={disabled || !draft.canSubmit(verdict, permissions)}
    onclick={() => {
      onSubmit(verdict);
    }}
  />
{/each}
