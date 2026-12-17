<!--
  @component
  Implement the preview for an SEO field, which shows what a search result for the entry would look
  like. The text is cut off with CSS, as search engines go by the width rather than a number of
  characters.
  @see https://sveltiacms.app/docs/fields/seo
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Alert } from '@sveltia/ui';

  import { getEntryDraftContext } from '$lib/services/contents/draft/state.svelte';
  import { getSearchResult } from '$lib/services/contents/fields/seo/preview';
  import { getCanonicalLocale, getDirection } from '$lib/services/contents/i18n';

  /**
   * @import { ExpandedSeoField, FieldPreviewProps } from '$lib/types/private';
   */

  /**
   * @typedef {object} Props
   * @property {ExpandedSeoField} fieldConfig Field configuration.
   */

  const entryDraft = getEntryDraftContext();

  /** @type {FieldPreviewProps & Props} */
  let { locale, keyPath, fieldConfig } = $props();

  const draft = $derived(entryDraft.current);
  // Only for the text of the entry, as the other strings are in the UI language
  const lang = $derived(getCanonicalLocale(locale));
  const result = $derived(
    draft ? getSearchResult({ draft, locale, keyPath, fieldConfig }) : undefined,
  );
</script>

{#if result?.noindex}
  <Alert status="info">{_('seo_preview.noindex')}</Alert>
{:else if result}
  {@const { siteName, breadcrumbs, title, description } = result}
  <div role="group" aria-label={_('seo_preview.label')} class="card" dir={getDirection(locale)}>
    {#if breadcrumbs.length}
      <div role="none" class="site">
        <div role="none" class="icon"></div>
        <div role="none" class="origin">
          <div role="none" class="name">{siteName}</div>
          <!-- A URL is always written from left to right -->
          <div role="none" class="url" dir="ltr">{breadcrumbs.join(' › ')}</div>
        </div>
      </div>
    {/if}
    <div role="none" class="title" class:empty={!title} lang={title ? lang : undefined}>
      {title || _('seo_preview.no_title')}
    </div>
    <div
      role="none"
      class="description"
      class:empty={!description}
      lang={description ? lang : undefined}
    >
      {description || _('seo_preview.no_description')}
    </div>
  </div>
{/if}

<style>
  .card {
    border: 1px solid var(--sui-secondary-border-color);
    border-radius: var(--sui-control-medium-border-radius);
    padding: 16px;
  }

  .site {
    display: flex;
    align-items: center;
    gap: 12px;
    margin-block-end: 12px;
  }

  .icon {
    flex: none;
    border-radius: 50%;
    width: 28px;
    height: 28px;
    background-color: var(--sui-tertiary-background-color);
  }

  .origin {
    /* Let the text be cut off */
    min-width: 0;
    font-size: var(--sui-font-size-small);
    line-height: var(--sui-line-height-compact);
  }

  .name,
  .url,
  .title {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .url,
  .description {
    color: var(--sui-secondary-foreground-color);
  }

  .title {
    /* About as wide as in Google Search, where the text is of the same size */
    max-width: 600px;
    font-size: 20px;
    line-height: 1.3;
  }

  .description {
    display: -webkit-box;
    overflow: hidden;
    margin-block-start: 4px;
    max-width: 600px;
    font-size: 14px;
    line-height: 1.6;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
  }

  .empty {
    color: var(--sui-tertiary-foreground-color);
    font-style: italic;
  }
</style>
