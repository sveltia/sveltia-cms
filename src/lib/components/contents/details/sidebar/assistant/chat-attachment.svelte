<!--
  @component
  A file attached to a message for the AI Assistant, with a thumbnail if it’s an image.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Button, Icon } from '@sveltia/ui';

  import { getDataURL } from '$lib/services/integrations/ai/api';

  /**
   * @import { Attachment } from '$lib/services/contents/editor/assistant/attachments';
   */

  /**
   * @typedef {object} Props
   * @property {Attachment} attachment Attachment.
   * @property {() => void} [onRemove] Function to take the file away, if it hasn’t been sent yet.
   */

  /** @type {Props} */
  let { attachment, onRemove = undefined } = $props();

  const { name, image } = $derived(attachment);
</script>

<li>
  {#if image}
    <img src={getDataURL(image)} alt="" />
  {:else}
    <Icon name="draft" />
  {/if}
  <span class="name" title={name}>{name}</span>
  {#if onRemove}
    <Button
      variant="ghost"
      size="small"
      iconic
      aria-label={_('entry_sidebar.assistant.attachments.remove', { values: { name } })}
      tooltip={_('remove')}
      onclick={onRemove}
    >
      <Icon name="close" />
    </Button>
  {/if}
</li>

<style>
  li {
    display: flex;
    align-items: center;
    gap: 4px;
    border: 1px solid var(--sui-color-border-secondary);
    border-radius: var(--sui-control-md-border-radius);
    padding: 4px 8px;
    max-width: 100%;
    font-size: var(--sui-font-size-sm);
  }

  img {
    flex: none;
    border-radius: 2px;
    width: 24px;
    height: 24px;
    object-fit: cover;
  }

  .name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
</style>
