<script>
  import { _ } from '@sveltia/i18n';
  import { Button, Divider, Icon, Menu, MenuButton, MenuItem, Spacer, Toolbar } from '@sveltia/ui';

  import ViewInRepositoryItem from '$lib/components/common/view-in-repository-item.svelte';
  import CopyMenuItems from '$lib/components/contents/details/editor/copy-menu-items.svelte';
  import ResetDialog from '$lib/components/contents/details/editor/reset-dialog.svelte';
  import ResetMenuItems from '$lib/components/contents/details/editor/reset-menu-items.svelte';
  import TranslateButton from '$lib/components/contents/details/editor/translate-button.svelte';
  import LocaleSwitcher from '$lib/components/contents/details/locale-switcher.svelte';
  import PreviewButton from '$lib/components/contents/details/preview-button.svelte';
  import PreviewLinkButton from '$lib/components/contents/details/preview-link-button.svelte';
  import { backend } from '$lib/services/backends';
  import { isDraftReadonly } from '$lib/services/config/readonly';
  import { isValueMapModified } from '$lib/services/contents/draft';
  import { getHeldKeyPaths } from '$lib/services/contents/draft/held-values';
  import { getEntryDraftContext } from '$lib/services/contents/draft/state.svelte';
  import { toggleLocale } from '$lib/services/contents/draft/update/locale';
  import { canResetEntry } from '$lib/services/contents/draft/update/reset';
  import { getValueMapSnapshot } from '$lib/services/contents/draft/value-map.svelte';
  import { getLocaleContentLabel } from '$lib/services/contents/editor/panes';
  import {
    fullscreenPaneId,
    isPreviewFullscreenAvailable,
    togglePreviewFullscreen,
  } from '$lib/services/contents/editor/preview-fullscreen.svelte';
  import {
    getPreviewViewportState,
    updatePreviewViewport,
  } from '$lib/services/contents/editor/preview-viewport';
  import { createResetMenuState } from '$lib/services/contents/editor/reset-menu.svelte';
  import { entryEditorSettings } from '$lib/services/contents/editor/settings';
  import { getEntryRepoBlobURL } from '$lib/services/contents/entry';
  import { getLocaleName } from '$lib/services/contents/i18n';
  import { getDraftI18nConfig } from '$lib/services/contents/i18n/config';
  import { deployPollTimedOut } from '$lib/services/deployments';
  import { resolveEntryPreviewLink } from '$lib/services/deployments/control';
  import { recheckDeployments } from '$lib/services/deployments/poll';
  import { env } from '$lib/services/user/env.svelte';
  import { prefs } from '$lib/services/user/prefs.svelte';
  import { createRawState } from '$lib/services/utils/state.svelte';
  import { openNewTab } from '$lib/services/utils/window';
  import {
    getUnpublishedEntryByDraft,
    isPendingDeletion,
    workflowEnabled,
  } from '$lib/services/workflow';

  /**
   * @import { EntryEditorPane } from '$lib/types/private';
   */

  /**
   * @typedef {object} Props
   * @property {string} id The wrapper element’s `id` attribute.
   * @property {{ current: ?EntryEditorPane }} thisPane This pane’s mode and locale.
   * @property {{ current: ?EntryEditorPane }} [thatPane] Another pane’s mode and locale.
   */

  const entryDraft = getEntryDraftContext();

  /** @type {Props} */
  let { id, thisPane, thatPane = createRawState(null) } = $props();

  const collection = $derived(entryDraft.current?.collection);
  const collectionFile = $derived(entryDraft.current?.collectionFile);
  const originalEntry = $derived(entryDraft.current?.originalEntry);
  /* v8 ignore start -- the header is only rendered for a pane while the draft is there */
  const originalValues = $derived(entryDraft.current?.originalValues ?? {});
  const { i18nEnabled, canToggleLocales, allLocales, defaultLocale } = $derived(
    getDraftI18nConfig(entryDraft.current),
  );
  const isLocaleEnabled = $derived(
    entryDraft.current?.currentLocales[thisPane.current?.locale ?? ''],
  );
  const isOnlyLocale = $derived(
    Object.values(entryDraft.current?.currentLocales ?? {}).filter((enabled) => enabled).length ===
      1,
  );
  /* v8 ignore stop */
  const otherLocales = $derived(
    i18nEnabled ? allLocales.filter((l) => l !== thisPane.current?.locale) : [],
  );
  const canCopy = $derived(!!otherLocales.length);
  // Every option in the menu edits the content, which an entry awaiting deletion doesn’t allow
  const pendingDeletion = $derived(isPendingDeletion(entryDraft.current?.originalEntry));
  // Nor does a read-only entry, but it can still be viewed on the site or in the repository, so the
  // menu keeps the links to it
  const readonly = $derived(isDraftReadonly(entryDraft.current));
  // This is recomputed on every change, so the values are compared in place rather than by
  // deep-comparing a filtered copy of the whole locale
  const canRevert = $derived(
    !!thisPane.current?.locale &&
      (isValueMapModified(
        originalValues[thisPane.current.locale] ?? {},
        getValueMapSnapshot(entryDraft.current, thisPane.current.locale),
      ) ||
        getHeldKeyPaths(entryDraft.current, thisPane.current.locale).length > 0),
  );
  const resetMenu = createResetMenuState(() => {
    const draft = entryDraft.current;
    const locale = thisPane.current?.locale;

    /* v8 ignore next 3 -- the menu is only offered for an edit pane while the draft is there */
    if (!draft || !locale) {
      return undefined;
    }

    return {
      restore: canResetEntry({ draft, locale, action: 'restore' }),
      clear: canResetEntry({ draft, locale }),
    };
  });
  /** @type {MenuButton | undefined} */
  let menuButton = $state();

  /* v8 ignore next -- the header is only rendered for a pane while the draft is there */
  const canPreview = $derived(entryDraft.current?.canPreview ?? true);
  const previewViewport = $derived(getPreviewViewportState(entryDraft.current, thisPane.current));
  const canFullscreen = $derived(
    isPreviewFullscreenAvailable(entryDraft.current, thisPane.current),
  );
  // Without another pane on a large screen, the switcher offers the preview in this pane, even when
  // there’s only one locale to switch between
  const previewInThisPane = $derived(
    !(env.isSmallScreen || env.isMediumScreen) &&
      !thatPane.current &&
      canPreview &&
      !!entryEditorSettings.current?.showPreview,
  );
  // Look the entry up in the store rather than reading the draft, so the preview link follows the
  // head commit as it moves with each save, the same way the entry toolbar does
  const pullRequest = $derived(
    workflowEnabled.current && entryDraft.current
      ? getUnpublishedEntryByDraft(entryDraft.current)?.workflow.pullRequest
      : undefined,
  );
  // `PreviewLinkButton` renders nothing when there’s no link to offer, so the link is resolved
  // here as well — the divider above the button has to know whether anything will follow it
  /* v8 ignore start -- only read for an existing entry, once the pane is set up */
  const previewLink = $derived(
    originalEntry && collection && thisPane.current
      ? resolveEntryPreviewLink({
          entry: originalEntry,
          locale: thisPane.current.locale,
          collection,
          collectionFile,
          pullRequest,
        })
      : undefined,
  );
  /* v8 ignore stop */
  // Whether the menu has anything that doesn’t edit the content, all a read-only entry gets
  const hasLinkItems = $derived(
    !!originalEntry &&
      !!collection &&
      !!(previewLink || deployPollTimedOut.current || prefs.devModeEnabled),
  );
</script>

<div role="none" {id} class="header">
  <Toolbar variant="secondary" ariaLabel={_('secondary')}>
    {#if (i18nEnabled && allLocales.length > 1) || previewInThisPane}
      <LocaleSwitcher {id} {thisPane} {thatPane} {previewInThisPane} />
      {#if (env.isSmallScreen || env.isMediumScreen) && canPreview}
        <PreviewButton {thisPane} />
      {/if}
    {:else if !(env.isSmallScreen || env.isMediumScreen)}
      <h3 role="none">{thisPane.current?.mode === 'preview' ? _('preview') : _('edit')}</h3>
    {:else if canPreview}
      <PreviewButton {thisPane} />
    {/if}
    <Spacer flex />
    {#if previewViewport.available}
      <Button
        variant="ghost"
        iconic
        pressed={previewViewport.active}
        aria-label={_('responsive_design_mode')}
        tooltip={_('responsive_design_mode')}
        onclick={() => {
          updatePreviewViewport(previewViewport.sizes, { enabled: !previewViewport.active });
        }}
      >
        {#snippet startIcon()}
          <Icon name="devices" />
        {/snippet}
      </Button>
    {/if}
    {#if canFullscreen}
      {const fullscreen = $derived(fullscreenPaneId.current === id)}
      {const fullscreenLabel = $derived(
        _(fullscreen ? 'exit_preview_fullscreen' : 'enter_preview_fullscreen'),
      )}
      <Button
        variant="ghost"
        iconic
        class="preview-fullscreen-toggle"
        aria-label={fullscreenLabel}
        tooltip={fullscreenLabel}
        onclick={() => {
          togglePreviewFullscreen(id);
        }}
      >
        {#snippet startIcon()}
          <Icon name={fullscreen ? 'fullscreen_exit' : 'fullscreen'} />
        {/snippet}
      </Button>
    {/if}
    {#if thisPane.current?.mode === 'edit'}
      {const paneLocale = $derived(thisPane.current.locale)}
      {const localeLabel = $derived(getLocaleName(paneLocale))}
      {#if canCopy && !readonly}
        <TranslateButton locale={thisPane.current.locale} {otherLocales} />
      {/if}
      {#if !readonly || hasLinkItems}
        <MenuButton
          variant="ghost"
          iconic
          disabled={pendingDeletion}
          popupPosition="bottom-right"
          aria-label={getLocaleContentLabel('show_content_options_x_locale', paneLocale)}
          onclick={resetMenu.update}
          onkeydown={resetMenu.update}
          bind:this={menuButton}
        >
          {#snippet popup()}
            <Menu ariaLabel={getLocaleContentLabel('content_options_x_locale', paneLocale)}>
              {#if !readonly}
                {#if canCopy && thisPane.current?.locale}
                  <CopyMenuItems locale={thisPane.current.locale} {otherLocales} submenu />
                {/if}
                <ResetMenuItems
                  scope="locale"
                  separator={canCopy}
                  available={{ revert: !!canRevert, ...resetMenu.availability }}
                  onSelect={resetMenu.select}
                />
                {#if canToggleLocales && thisPane.current?.locale}
                  <Divider />
                  <MenuItem
                    label={_(
                      isLocaleEnabled
                        ? 'disable_x_locale'
                        : entryDraft.current?.currentValues[thisPane.current.locale]
                          ? 'reenable_x_locale'
                          : 'enable_x_locale',
                      { values: { locale: localeLabel } },
                    )}
                    disabled={thisPane.current.locale === defaultLocale ||
                      (isLocaleEnabled && isOnlyLocale)}
                    onclick={() => {
                      /* v8 ignore next 6 -- the menu is only offered for a pane with a locale */
                      if (entryDraft.current) {
                        toggleLocale({
                          draft: entryDraft.current,
                          locale: thisPane.current?.locale ?? '',
                        });
                      }
                    }}
                  />
                {/if}
              {/if}
              {#if originalEntry && collection && thisPane.current}
                {#if !readonly && hasLinkItems}
                  <Divider />
                {/if}
                <PreviewLinkButton
                  as="menuitem"
                  entry={originalEntry}
                  locale={thisPane.current.locale}
                  {collection}
                  {collectionFile}
                  {pullRequest}
                />
                {#if deployPollTimedOut.current}
                  <MenuItem
                    label={_('deploy_preview.check_again')}
                    onclick={() => {
                      recheckDeployments();
                    }}
                  />
                {/if}
                <ViewInRepositoryItem
                  disabled={!backend.current?.repository?.blobBaseURL}
                  onclick={() => {
                    /* v8 ignore next 3 -- the item is only offered for an existing entry */
                    if (originalEntry && thisPane.current) {
                      openNewTab(getEntryRepoBlobURL(originalEntry, thisPane.current.locale));
                    }
                  }}
                />
              {/if}
            </Menu>
          {/snippet}
        </MenuButton>
      {/if}
    {/if}
  </Toolbar>
</div>

<ResetDialog
  bind:open={resetMenu.dialogOpen}
  action={resetMenu.action}
  locale={thisPane.current?.locale}
  onClose={() => {
    menuButton?.focus();
  }}
/>

<style>
  .header {
    flex: none !important;

    :global {
      & > .sui.toolbar {
        margin-inline: auto;
        max-width: 800px;

        @media (width < 768px) {
          padding: 0;
        }

        h3 {
          margin: 0 8px;
          font-size: var(--sui-font-size-md);
        }
      }
    }
  }
</style>
