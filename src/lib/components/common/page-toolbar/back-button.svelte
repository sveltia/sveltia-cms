<script>
  import { _, isRTL } from '@sveltia/i18n';
  import { Button, Icon } from '@sveltia/ui';

  import { clickWithEscape } from '$lib/services/app/escape';

  /**
   * @typedef {object} Props
   * @property {string} [aria-label] `aria-label` property on the button.
   * @property {boolean} [useShortcut] Whether to enable the Escape keyboard shortcut, which
   * anything else with a use for the key gets first. Default: `false`.
   * @property {(event: MouseEvent) => void} [onclick] `click` event handler.
   */

  /** @type {Props} */
  let { 'aria-label': ariaLabel, useShortcut = false, onclick = undefined } = $props();
</script>

<Button
  variant="ghost"
  iconic
  aria-label={ariaLabel ?? _('back')}
  aria-keyshortcuts={useShortcut ? 'Escape' : undefined}
  {@attach useShortcut && clickWithEscape}
  class="back"
  {onclick}
>
  {#snippet startIcon()}
    <Icon name={isRTL() ? 'arrow_forward' : 'arrow_back'} />
  {/snippet}
</Button>
