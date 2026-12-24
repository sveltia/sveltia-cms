<!--
  @component
  A toolbar button that tells the user whether the change they saved is live on the site: it’s being
  updated, it’s been updated, or it couldn’t be. Clicking it explains the state.
-->
<script module>
  import { createRawState } from '$lib/services/utils/state.svelte';

  /**
   * Text to be announced to screen readers when the state changes. The live region showing it is in
   * the app component, because the toolbar is `inert`, and therefore silent, while the content
   * editor is open, which is where changes are usually saved.
   */
  export const announcedSiteStatus = createRawState('');
</script>

<script>
  import { _ } from '@sveltia/i18n';
  import { Button, Icon } from '@sveltia/ui';

  import SpinnerIcon from '$lib/components/common/spinner-icon.svelte';
  import { hasOverlay, openProductionSite } from '$lib/services/app/navigation';
  import { dismissSiteBuild } from '$lib/services/deployments';
  import { recheckDeployments, retainDeployPolling } from '$lib/services/deployments/poll';
  import { siteBuildStatus, siteBuildUnsettled } from '$lib/services/deployments/site';
  import { env } from '$lib/services/user/env.svelte';

  /** How long the success state is shown before it’s dismissed, in milliseconds. */
  const DISMISS_DELAY = 10000;

  /** Whether the popup is open, or closing. */
  let popupOpen = $state(false);

  const status = $derived(siteBuildStatus.current);
  const label = $derived(status ? _(`site_status.${status}`) : '');

  // Keep checking the state while a build is on the way, even if nothing is shown yet
  $effect(() => (siteBuildUnsettled.current ? retainDeployPolling() : undefined));

  // Writing the same text again, e.g. when the button is mounted again, announces nothing
  $effect(() => {
    announcedSiteStatus.current = label;
  });

  // The success state goes away by itself, but not while the user is reading about it, or can’t see
  // it because the content editor covers the toolbar
  $effect(() => {
    if (status !== 'updated' || popupOpen || hasOverlay.current) {
      return undefined;
    }

    const timer = window.setTimeout(() => {
      dismissSiteBuild();
    }, DISMISS_DELAY);

    return () => {
      window.clearTimeout(timer);
    };
  });
</script>

{#snippet statusIcon()}
  {#if status === 'building'}
    <SpinnerIcon />
  {:else}
    <Icon name={status === 'updated' ? 'check_circle' : 'error'} />
  {/if}
{/snippet}

{#if status}
  <div role="none" class="wrapper">
    <Button
      variant="ghost"
      size={env.isSmallScreen ? 'small' : 'medium'}
      iconic={env.isSmallScreen}
      class={`site-status ${status}`}
      label={env.isSmallScreen ? '' : label}
      aria-label={env.isSmallScreen ? label : undefined}
      aria-haspopup="dialog"
      popupPosition="bottom-right"
      startIcon={statusIcon}
    >
      {#snippet popup()}
        <div
          role="dialog"
          aria-label={_('site_status.label')}
          class="site-status-popup"
          {@attach () => {
            popupOpen = true;

            return () => {
              popupOpen = false;
            };
          }}
        >
          <p>{_(`site_status.${status}_description`)}</p>
          <div role="none" class="actions">
            {#if status === 'failed'}
              <Button
                variant="primary"
                label={_('site_status.check_again')}
                onclick={() => recheckDeployments()}
              />
              <Button
                variant="secondary"
                label={_('site_status.dismiss')}
                onclick={() => dismissSiteBuild()}
              />
            {/if}
            <Button
              variant="tertiary"
              label={_('view_on_live_site')}
              onclick={() => openProductionSite()}
            />
          </div>
        </div>
      {/snippet}
    </Button>
  </div>
{/if}

<style>
  .wrapper {
    display: contents;

    /* The same color recipe as the status pill, so it adapts to both the light and dark themes */
    :global {
      .sui.button.site-status {
        border-width: 1px;
        border-style: solid;
        white-space: nowrap;
      }

      .sui.button.site-status.building {
        border-color: var(--sui-color-warning-border);
        background-color: var(--sui-color-warning-background);
        color: var(--sui-color-warning-text);
      }

      .sui.button.site-status.updated {
        border-color: var(--sui-color-success-border);
        background-color: var(--sui-color-success-background);
        color: var(--sui-color-success-text);
      }

      .sui.button.site-status.failed {
        border-color: var(--sui-color-error-border);
        background-color: var(--sui-color-error-background);
        color: var(--sui-color-error-text);
      }
    }
  }

  .site-status-popup {
    padding: 12px;
    width: 320px;
    max-width: 100%;

    p {
      margin: 0 0 12px;
    }

    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: 4px;
    }
  }
</style>
