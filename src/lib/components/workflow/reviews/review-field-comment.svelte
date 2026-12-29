<!--
  @component
  A comment on a field, with its replies. A resolved one is collapsed.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Button, Disclosure } from '@sveltia/ui';

  import ReviewComposer from '$lib/components/workflow/reviews/review-composer.svelte';
  import ReviewMessage from '$lib/components/workflow/reviews/review-message.svelte';
  import { replyToComment, resolveComment } from '$lib/services/workflow/operations';
  import { ReviewAction } from '$lib/services/workflow/reviews/action.svelte';
  import { getReviewErrorMessage } from '$lib/services/workflow/reviews/view';

  /**
   * @import { WorkflowPullRequest } from '$lib/types/private';
   * @import { TimelineFieldComment } from '$lib/services/workflow/reviews/timeline';
   */

  /**
   * @typedef {object} Props
   * @property {WorkflowPullRequest} pullRequest Pull request.
   * @property {TimelineFieldComment} comment Comment.
   * @property {boolean} canComment Whether the user can reply, resolve and reopen.
   * @property {() => void} [onSelect] Function that jumps to what is commented on. Without it, the
   * label isn’t a link.
   */

  /** @type {Props} */
  let { pullRequest, comment, canComment, onSelect = undefined } = $props();

  let replying = $state(false);
  const action = new ReviewAction();

  /**
   * Resolve or reopen the comment.
   */
  const toggleResolved = async () => {
    await action.run(
      () => resolveComment(pullRequest, comment, !comment.resolved),
      (ex) => getReviewErrorMessage(ex, 'workflow.review.comment_failed'),
    );
  };
</script>

{#snippet label()}
  {#if onSelect}
    <Button
      class="field-link"
      variant="link"
      aria-label={_('workflow.review.go_to_field', { values: { label: comment.label } })}
      onclick={onSelect}
    >
      <bdi>{comment.label}</bdi>
    </Button>
  {:else}
    <bdi class="field-label">{comment.label}</bdi>
  {/if}
{/snippet}

{#snippet thread()}
  <ReviewMessage author={comment.author} date={comment.date} text={comment.body} />
  {#if comment.replies.length}
    <ul class="replies">
      {#each comment.replies as reply (reply.id)}
        <li>
          <ReviewMessage
            author={reply.author}
            date={reply.date}
            text={reply.text}
            outsider={reply.outsider}
          />
        </li>
      {/each}
    </ul>
  {/if}
  {#if canComment}
    {#if replying}
      <ReviewComposer
        label={_('workflow.review.reply_label')}
        submitLabel={_('workflow.review.reply')}
        autoFocus
        onSubmit={async (text) => {
          await replyToComment(pullRequest, comment.id, text);
          replying = false;
        }}
        onCancel={() => {
          replying = false;
        }}
      />
    {:else}
      <div role="none" class="actions">
        <Button
          variant="tertiary"
          size="small"
          label={_('workflow.review.reply')}
          onclick={() => {
            replying = true;
          }}
        />
        <Button
          variant="tertiary"
          size="small"
          label={comment.resolved ? _('workflow.review.reopen') : _('workflow.review.resolve')}
          disabled={action.busy}
          onclick={() => {
            toggleResolved();
          }}
        />
      </div>
    {/if}
  {/if}
  <div role="alert" class="error">{action.error}</div>
{/snippet}

<div role="group" class={['field-comment', { resolved: comment.resolved }]}>
  {#if comment.resolved}
    <Disclosure label={_('workflow.review.resolved_label', { values: { label: comment.label } })}>
      <div role="none" class="content">
        {#if onSelect}
          {@render label()}
        {/if}
        {@render thread()}
      </div>
    </Disclosure>
  {:else}
    <div role="none" class="content">
      {@render label()}
      {@render thread()}
    </div>
  {/if}
</div>

<style>
  .field-comment {
    border: 1px solid var(--sui-color-border-secondary);
    border-radius: var(--sui-control-md-border-radius);
    padding: 8px;
  }

  .content {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding-block-start: 4px;

    .field-label {
      font-weight: var(--sui-font-weight-bold);
    }

    :global {
      .sui.button.field-link {
        justify-content: flex-start;
        margin: 0;
        padding: 0;
        height: auto;
        min-height: 24px;
        font-weight: var(--sui-font-weight-bold);
        text-align: start;
        white-space: normal;
        overflow-wrap: anywhere;
      }
    }
  }

  .replies {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin: 0;
    border-inline-start: 2px solid var(--sui-color-border-secondary);
    padding: 0;
    padding-inline-start: 12px;
    list-style: none;
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .error {
    color: var(--sui-color-error-text);
    font-size: var(--sui-font-size-sm);

    &:empty {
      display: none;
    }
  }
</style>
