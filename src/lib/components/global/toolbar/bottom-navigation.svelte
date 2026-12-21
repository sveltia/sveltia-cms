<script>
  import { _ } from '@sveltia/i18n';
  import { BottomNavigation, Toolbar } from '@sveltia/ui';

  import AppFrame from '$lib/components/common/app-frame.svelte';
  import PageSwitcher from '$lib/components/global/toolbar/items/page-switcher.svelte';
  import { hasOverlay } from '$lib/services/app/navigation';
</script>

<AppFrame>
  <BottomNavigation inert={hasOverlay.current}>
    <Toolbar variant="primary" ariaLabel={_('global')}>
      <div role="none" class="buttons">
        <PageSwitcher />
      </div>
    </Toolbar>
  </BottomNavigation>
</AppFrame>
