<!--
  @component
  The part of a review about the whole entry or file: a comment on it, the summary, and the message
  of a failure. Change sets and asset requests can use it too.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { TextArea } from '@sveltia/ui';

  import ReviewCommentField from '$lib/components/workflow/reviews/review-comment-field.svelte';

  /**
   * @import { ReviewDraft } from '$lib/services/workflow/reviews/draft.svelte';
   */

  /**
   * @typedef {object} Props
   * @property {ReviewDraft} draft Review being written.
   * @property {string} [wholePath] CMS path of the file a comment on the whole entry is kept with.
   * Without it, there’s no such comment.
   */

  /** @type {Props} */
  let { draft, wholePath = undefined } = $props();
</script>

<div role="none" class="review-form">
  {#if wholePath}
    <div role="none">
      <ReviewCommentField
        {draft}
        target={{ path: wholePath, label: _('workflow.review.whole_entry') }}
        buttonLabel={_('workflow.review.comment_on_entry')}
        textLabel={_('workflow.review.whole_entry')}
      />
    </div>
  {/if}
  <TextArea
    bind:value={draft.summary}
    label={_('workflow.review.summary_label')}
    showLabelAbove
    aria-label={_('workflow.review.summary_label')}
    flex
    autoResize
    readonly={draft.submitting || draft.submitted}
  />
  <div role="alert" class="error">{draft.error}</div>
</div>

<style>
  .review-form {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 12px;
  }

  .error {
    color: var(--sui-color-error-text);

    &:empty {
      display: none;
    }
  }
</style>
