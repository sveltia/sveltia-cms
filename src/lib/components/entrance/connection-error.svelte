<!--
  @component
  Message shown on the entrance page when the app can’t start because the server couldn’t be
  reached. The user can try again, which is also done automatically once the browser is back online,
  unless turned off.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Button } from '@sveltia/ui';
  import { onMount } from 'svelte';

  import { onReconnect } from '$lib/services/app/connectivity';

  /**
   * @import { Snippet } from 'svelte';
   */

  /**
   * @typedef {object} Props
   * @property {string} message Error message.
   * @property {Snippet} [children] Extra buttons.
   * @property {boolean} [autoRetry] Whether to try again once the browser is back online.
   * @property {() => void} onRetry Called when the user clicks the button, or is back online.
   */

  /** @type {Props} */
  let { message, children = undefined, autoRetry = true, onRetry } = $props();

  onMount(() =>
    onReconnect(() => {
      if (autoRetry) {
        onRetry();
      }
    }),
  );
</script>

<!-- No icon here: the icon font comes from the CDN, and may not have been loaded -->
<div role="alert" class="message">{message}</div>
<Button variant="primary" label={_('try_again')} onclick={() => onRetry()} />
{@render children?.()}
