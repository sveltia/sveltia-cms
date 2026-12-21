<!--
  @component
  New button of the Asset Library, shared by repository folders and external locations, which opens
  the Create Image dialog. It’s not rendered if the site turns off creating images.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Button, Icon } from '@sveltia/ui';

  import { getImageCreationMethods } from '$lib/services/assets/image-creation/methods';
  import { showCreateImageDialog } from '$lib/services/assets/view';
  import { env } from '$lib/services/user/env.svelte';

  /**
   * @typedef {object} Props
   * @property {boolean} [disabled] Whether files can’t be added to the location.
   */

  /** @type {Props} */
  let { disabled = false } = $props();
</script>

{#if getImageCreationMethods().length}
  <!-- The button becomes a floating one with no label on a small screen -->
  <Button
    variant="secondary"
    iconic={env.isSmallScreen}
    {disabled}
    label={env.isSmallScreen ? undefined : _('create')}
    aria-label={_('image_creation.button')}
    onclick={() => {
      showCreateImageDialog.current = true;
    }}
  >
    {#snippet startIcon()}
      <Icon name="add_photo_alternate" />
    {/snippet}
  </Button>
{/if}
