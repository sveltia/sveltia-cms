<!--
  @component
  A comment of the review being written: its text with Edit and Remove, or the text box to write it
  in.
  The parent only renders it while the comment exists.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Button, TextArea } from '@sveltia/ui';

  /**
   * @import { ReviewDraft } from '$lib/services/workflow/reviews/draft.svelte';
   */

  /**
   * @typedef {object} Props
   * @property {ReviewDraft} draft Review being written.
   * @property {string} commentKey Key of the comment in the draft, which must exist.
   * @property {string} label Accessible name of the text box.
   */

  /** @type {Props} */
  let { draft, commentKey, label } = $props();

  const comment = $derived(draft.comments[commentKey]);
  const editing = $derived(comment.text !== undefined);
  /** @type {HTMLTextAreaElement | undefined} */
  let element = $state();

  $effect(() => {
    element?.focus();
  });
</script>

<div role="group" class="pending-comment" aria-label={label}>
  {#if editing}
    <TextArea
      bind:element
      bind:value={
        () => /** @type {string} */ (comment.text),
        (value) => {
          comment.text = value;
        }
      }
      aria-label={label}
      flex
      autoResize
      readonly={draft.submitting}
    />
    <div role="none" class="buttons">
      <Button
        variant="primary"
        size="small"
        label={_('add')}
        disabled={!comment.text?.trim()}
        onclick={() => {
          draft.save(commentKey);
        }}
      />
      <Button
        variant="secondary"
        size="small"
        label={_('cancel')}
        onclick={() => {
          draft.cancel(commentKey);
        }}
      />
    </div>
  {:else}
    <div role="none" class="pending">{_('workflow.review.pending')}</div>
    <p class="text">{comment.body}</p>
    <div role="none" class="buttons">
      <Button
        variant="tertiary"
        size="small"
        label={_('edit')}
        disabled={draft.submitting || draft.submitted}
        onclick={() => {
          // Not `draft.edit()`, which would take a comment on a companion file for another one
          comment.text = comment.body;
        }}
      />
      <Button
        variant="tertiary"
        size="small"
        label={_('remove')}
        disabled={draft.submitting || draft.submitted}
        onclick={() => {
          draft.remove(commentKey);
        }}
      />
    </div>
  {/if}
</div>

<style>
  .pending-comment {
    display: flex;
    flex-direction: column;
    gap: 6px;
    margin-block-start: 8px;
    border-inline-start: 3px solid var(--sui-color-border-secondary);
    padding-inline-start: 12px;
  }

  .pending {
    color: var(--sui-color-text-tertiary);
    font-size: var(--sui-font-size-sm);
  }

  .text {
    margin: 0;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  .buttons {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
</style>
