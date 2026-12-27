<script>
  import { _ } from '@sveltia/i18n';
  import { VisibilityObserver } from '@sveltia/ui';

  import EntryPreviewIframe from '$lib/components/contents/details/preview/entry-preview-iframe.svelte';
  import FieldPreview from '$lib/components/contents/details/preview/field-preview.svelte';
  import LivePreviewLoader from '$lib/components/contents/details/preview/live-preview-loader.svelte';
  import PreviewViewport from '$lib/components/contents/details/preview/preview-viewport.svelte';
  import { immutableLoaded, loadImmutable } from '$lib/services/api/immutable';
  import { getVisibleValueSnapshots } from '$lib/services/contents/draft/conditions';
  import { getEntryDraftContext } from '$lib/services/contents/draft/state.svelte';
  import { getSelectedGroupFields } from '$lib/services/contents/editor/field-groups.svelte';
  import { getPreviewTemplate } from '$lib/services/contents/editor/preview-frame';
  import { getPreviewStyleURLs } from '$lib/services/contents/editor/preview-styles';
  import { preparePreviewTemplateProps } from '$lib/services/contents/editor/preview-templates';

  /**
   * @import { EntryDraft, InternalLocaleCode } from '$lib/types/private';
   */

  /**
   * @typedef {object} Props
   * @property {InternalLocaleCode} locale Current pane’s locale.
   * @property {(iframe: HTMLIFrameElement) => void} [onFrameLoad] Function called with the preview
   * iframe once its content has been loaded, if a custom preview stylesheet or template, or a
   * renderer worker, is used.
   */

  const entryDraft = getEntryDraftContext();

  /** @type {Props} */
  let { locale, onFrameLoad } = $props();

  const { collectionName, fileName } = $derived(
    /** @type {EntryDraft} */ (entryDraft.current ?? {}),
  );
  // The preview follows the field group selected in the editor
  const shownFields = $derived(getSelectedGroupFields(entryDraft.current));
  const styleURLs = $derived(getPreviewStyleURLs({ collectionName, fileName }));
  const reactComponent = $derived(getPreviewTemplate({ collectionName, fileName }));
  // The template receives Immutable Maps, so the props can only be built once the library is loaded
  const reactProps = $derived(
    entryDraft.current && reactComponent && immutableLoaded.current
      ? preparePreviewTemplateProps({
          entryDraft,
          // Only the values have to be detached from the draft. Snapshotting the whole draft on
          // every keystroke would also copy the collection configuration, the original entry and
          // values and the validation state, and re-render the template whenever any of them
          // changed, e.g. when a list item is expanded. The shared snapshots are used, so a locale
          // that hasn’t changed isn’t copied again. The values of fields hidden by their condition
          // are left out, as they aren’t saved
          draft: {
            ...entryDraft.current,
            currentValues: getVisibleValueSnapshots(entryDraft.current),
          },
          locale,
        })
      : undefined,
  );

  $effect(() => {
    if (reactComponent) {
      // Normally already in flight, as `CMS.registerPreviewTemplate()` starts loading the library
      /* v8 ignore next 4 -- the library is bundled with the tests, so loading can’t fail */
      loadImmutable().catch((/** @type {Error} */ error) => {
        // eslint-disable-next-line no-console
        console.error(error);
      });
    }
  });
</script>

{#snippet children()}
  {#each shownFields as fieldConfig (fieldConfig.name)}
    <!-- Mark the field outside its observer, so that focusing it in the Edit Pane can scroll the
      preview to it even before it’s rendered -->
    <div role="none" data-lazy-key-path={fieldConfig.name}>
      <VisibilityObserver>
        <FieldPreview
          keyPath={fieldConfig.name}
          typedKeyPath={fieldConfig.name}
          {locale}
          {fieldConfig}
        />
      </VisibilityObserver>
    </div>
  {/each}
{/snippet}

{#snippet builtIn()}
  {#if (reactComponent && reactProps) || styleURLs.length}
    <PreviewViewport {locale}>
      {#if reactComponent && reactProps}
        <EntryPreviewIframe
          {locale}
          {styleURLs}
          {reactComponent}
          {reactProps}
          onLoad={onFrameLoad}
        />
      {:else}
        <EntryPreviewIframe {locale} {styleURLs} {children} onLoad={onFrameLoad} />
      {/if}
    </PreviewViewport>
  {:else}
    <!-- The whole preview can be selected to copy, unlike the rest of the app -->
    <!-- Focusable, as a whole, to be scrolled with the keyboard -->
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <div
      role="document"
      aria-label={_('content_preview')}
      class="entry-preview selectable-text"
      tabindex="0"
    >
      {@render children()}
    </div>
  {/if}
{/snippet}

<VisibilityObserver>
  {#if entryDraft.current?.canLivePreview}
    <!-- Start over for another entry or locale, so a page of the previous one is never shown -->
    {#key `${entryDraft.current.id} ${locale}`}
      <LivePreviewLoader {locale} fallback={builtIn} {onFrameLoad} />
    {/key}
  {:else}
    {@render builtIn()}
  {/if}
</VisibilityObserver>

<style>
  .entry-preview {
    --entry-preview-padding-block: 8px;
    --entry-preview-padding-inline: 16px;
    /* The inline padding is on each field, so the hover background covers the width */
    padding-block: var(--entry-preview-padding-block);
    /* Keep the content written by other users within the preview, even if it’s positioned */
    contain: paint;

    &:focus-visible {
      outline-offset: -2px; /* Keep the focus ring from being clipped by the pane */
    }
  }
</style>
