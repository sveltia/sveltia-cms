<!--
  @component
  A discussion started on the Git service, on a line or file. What the CMS can’t reply to links to
  the service.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Button, Disclosure } from '@sveltia/ui';

  import ReviewComposer from '$lib/components/workflow/reviews/review-composer.svelte';
  import ReviewMessage from '$lib/components/workflow/reviews/review-message.svelte';
  import { backend } from '$lib/services/backends';
  import { openNewTab } from '$lib/services/utils/window';
  import { replyToThread, resolveThread } from '$lib/services/workflow/operations';
  import { ReviewAction } from '$lib/services/workflow/reviews/action.svelte';
  import { getReviewErrorMessage } from '$lib/services/workflow/reviews/view';

  /**
   * @import { WorkflowPullRequest } from '$lib/types/private';
   * @import { TimelineThread } from '$lib/services/workflow/reviews/timeline';
   */

  /**
   * @typedef {object} Props
   * @property {WorkflowPullRequest} pullRequest Pull request.
   * @property {TimelineThread} thread Thread.
   * @property {boolean} canComment Whether the user can reply, resolve and reopen.
   */

  /** @type {Props} */
  let { pullRequest, thread, canComment } = $props();

  const action = new ReviewAction();

  const location = $derived(
    thread.path && thread.line
      ? _('workflow.review.thread_line', { values: { path: thread.path, line: thread.line } })
      : (thread.path ?? ''),
  );
  const url = $derived(thread.comments.find((item) => item.url)?.url);
  const canReply = $derived(canComment && thread.canReply);

  /**
   * Resolve or reopen the thread.
   */
  const toggleResolved = async () => {
    await action.run(
      () => resolveThread(pullRequest, thread.id, !thread.resolved),
      (ex) => getReviewErrorMessage(ex, 'workflow.review.comment_failed'),
    );
  };
</script>

{#snippet content()}
  <div role="none" class="content">
    {#if location}
      <div role="none" class="location"><bdi>{location}</bdi></div>
    {/if}
    {#each thread.comments as comment (comment.id)}
      <ReviewMessage
        author={comment.author}
        date={comment.date}
        text={comment.text}
        outsider={comment.outsider}
      />
    {/each}
    {#if canReply}
      <ReviewComposer
        label={_('workflow.review.reply_label')}
        submitLabel={_('workflow.review.reply')}
        onSubmit={(text) => replyToThread(pullRequest, thread.id, text)}
      />
    {/if}
    <div role="none" class="actions">
      {#if canComment && thread.canResolve}
        <Button
          variant="tertiary"
          size="small"
          label={thread.resolved ? _('workflow.review.reopen') : _('workflow.review.resolve')}
          disabled={action.busy}
          onclick={() => {
            toggleResolved();
          }}
        />
      {/if}
      {#if !thread.canReply && url}
        <Button
          variant="tertiary"
          size="small"
          role="link"
          label={_('workflow.review.reply_on', {
            values: { service: backend.current?.repository?.label ?? '' },
          })}
          onclick={() => {
            openNewTab(url);
          }}
        />
      {/if}
    </div>
    <div role="alert" class="error">{action.error}</div>
  </div>
{/snippet}

<div role="group" class="thread">
  {#if thread.resolved}
    <Disclosure label={_('workflow.review.resolved_thread')}>
      {@render content()}
    </Disclosure>
  {:else}
    {@render content()}
  {/if}
</div>

<style>
  .thread {
    border: 1px solid var(--sui-color-border-secondary);
    border-radius: var(--sui-control-md-border-radius);
    padding: 8px;
  }

  .content {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .location {
    font-family: var(--sui-font-family-monospace);
    font-size: var(--sui-font-size-sm);
    overflow-wrap: anywhere;
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;

    &:empty {
      display: none;
    }
  }

  .error {
    color: var(--sui-color-error-text);
    font-size: var(--sui-font-size-sm);

    &:empty {
      display: none;
    }
  }
</style>
