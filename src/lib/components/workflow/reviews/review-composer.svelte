<!--
  @component
  A text box to send a comment or reply with. A failure is shown below it, and the text stays.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Button, TextArea } from '@sveltia/ui';

  import ErrorMessage from '$lib/components/common/error-message.svelte';
  import { ReviewAction } from '$lib/services/workflow/reviews/action.svelte';
  import { getReviewErrorMessage } from '$lib/services/workflow/reviews/view';

  /**
   * @typedef {object} Props
   * @property {string} label Label of the text box.
   * @property {string} submitLabel Label of the button.
   * @property {(text: string) => Promise<unknown>} onSubmit Function that sends the text.
   * @property {() => void} [onCancel] Function to close the text box. Without it, there’s no Cancel
   * button.
   * @property {boolean} [autoFocus] Whether to focus the text box when it’s shown.
   */

  /** @type {Props} */
  let { label, submitLabel, onSubmit, onCancel = undefined, autoFocus = false } = $props();

  let text = $state('');
  const action = new ReviewAction();
  /** @type {HTMLTextAreaElement | undefined} */
  let element = $state();

  $effect(() => {
    if (autoFocus) {
      element?.focus();
    }
  });

  /**
   * Send the text, clearing it once sent.
   */
  const submit = async () => {
    const sent = await action.run(
      () => onSubmit(text),
      (ex) => getReviewErrorMessage(ex, 'workflow.review.comment_failed'),
    );

    if (sent) {
      text = '';
    }
  };
</script>

<div role="none" class="composer">
  <TextArea
    bind:element
    bind:value={text}
    {label}
    showLabelAbove
    aria-label={label}
    flex
    autoResize
    readonly={action.busy}
  />
  <div role="none" class="buttons">
    <Button
      variant="primary"
      size="small"
      label={submitLabel}
      disabled={!text.trim() || action.busy}
      onclick={() => {
        submit();
      }}
    />
    {#if onCancel}
      <Button variant="secondary" size="small" label={_('cancel')} onclick={onCancel} />
    {/if}
  </div>
  <ErrorMessage message={action.error} />
</div>

<style>
  .composer {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .buttons {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .composer > :global(.error) {
    font-size: var(--sui-font-size-sm);
  }
</style>
