<!--
  @component
  Notice shown across the top of a pane or list, with a bottom border and the message centred. It
  can’t be dismissed.
-->
<script>
  import { Infobar } from '@sveltia/ui';

  /**
   * @import { Snippet } from 'svelte';
   */

  /**
   * @typedef {object} Props
   * @property {'error' | 'warning' | 'info' | 'success'} [status] Information status.
   * @property {Snippet} children Notice content.
   */

  /** @type {Props} */
  let { status = 'info', children } = $props();
</script>

<Infobar
  {status}
  dismissible={false}
  --sui-infobar-border-width="0 0 1px"
  --sui-infobar-message-justify-content="center"
>
  {@render children()}
</Infobar>
