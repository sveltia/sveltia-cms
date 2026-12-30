<!--
  @component
  The comment on one target of the review being written, e.g. a field: a button to write it, or the
  comment itself once started.
-->
<script>
  import { Button } from '@sveltia/ui';
  import { tick } from 'svelte';

  import ReviewPendingComment from '$lib/components/workflow/reviews/review-pending-comment.svelte';
  import { getCommentKey } from '$lib/services/workflow/reviews/draft.svelte';

  /**
   * @import { ReviewDraft } from '$lib/services/workflow/reviews/draft.svelte';
   * @import { FieldComment } from '$lib/services/workflow/reviews/records';
   */

  /**
   * @typedef {object} Props
   * @property {ReviewDraft} draft Review being written.
   * @property {Pick<FieldComment, 'path' | 'locale' | 'field' | 'label'> & { file?: string }}
   * target What the comment is on. See `ReviewDraft.edit()`.
   * @property {string} buttonLabel Label of the button.
   * @property {string} [buttonName] Accessible name of the button, if it differs.
   * @property {string} textLabel Accessible name of the text box and the comment.
   */

  /** @type {Props} */
  let { draft, target, buttonLabel, buttonName = undefined, textLabel } = $props();

  const commentKey = $derived(getCommentKey(target));
  const started = $derived(!!draft.comments[commentKey]);
  /** @type {HTMLButtonElement | undefined} */
  let button = $state();

  /** Whether the button had the focus moved away for a comment, so it gets it back once removed. */
  let wasStarted = false;

  // Tells the draft which comments can be seen here
  $effect(() => draft.addField(commentKey));

  $effect(() => {
    if (started) {
      wasStarted = true;
    } else if (wasStarted) {
      wasStarted = false;
      tick().then(() => button?.focus());
    }
  });
</script>

{#if started}
  <ReviewPendingComment {draft} {commentKey} label={textLabel} />
{:else}
  <Button
    bind:element={button}
    variant="tertiary"
    size="small"
    label={buttonLabel}
    aria-label={buttonName}
    disabled={draft.submitting || draft.submitted}
    onclick={() => {
      draft.edit(target);
    }}
  />
{/if}
