<!--
  @component
  Sections of the asset info panel showing the metadata of a repository asset, kept in a file of its
  own in the `.sveltia/media` folder: the alternative text and description, the tags, the focal
  point of an image, the credit and source of a stock photo, the license and the custom properties,
  in the order of the Edit Metadata dialog. They can be edited with
  `EditMetadataButton`, which the panel shows at the bottom.
-->
<script>
  import { _ } from '@sveltia/i18n';

  import { getAssetMetadata, getCreditDisplayHTML } from '$lib/services/assets/metadata';
  import {
    getAssetMetadataFields,
    getFieldValue,
    getFieldValueLabel,
  } from '$lib/services/assets/metadata-fields';
  import { getAssetTagLabels } from '$lib/services/assets/tags';
  import { getLocaleLabel as getLanguageName } from '$lib/services/contents/i18n';
  import { DEFAULT_LOCALE_KEY } from '$lib/services/contents/i18n/config/constants';
  import { getStockServiceLabel } from '$lib/services/integrations/media-libraries/stock';

  /**
   * @import { Asset } from '$lib/types/private';
   */

  /**
   * @typedef {object} Props
   * @property {Asset} asset Asset.
   */

  /** @type {Props} */
  let { asset } = $props();

  const metadata = $derived(getAssetMetadata(asset));
  const credit = $derived(metadata?.credit ?? '');
  const source = $derived(metadata?.source);
  const altEntries = $derived(Object.entries(metadata?.alt ?? {}));
  const descriptionEntries = $derived(Object.entries(metadata?.description ?? {}));
  const license = $derived(metadata?.license);
  const customFields = $derived(getAssetMetadataFields());
  const tags = $derived(metadata?.tags ?? []);
  const focus = $derived(metadata?.focus);
</script>

{#snippet localizedText(/** @type {string} */ heading, /** @type {[string, string][]} */ entries)}
  <section>
    <h4>{heading}</h4>
    {#each entries as [locale, text] (locale)}
      <p>
        {#if locale !== DEFAULT_LOCALE_KEY}
          <!-- The language name, in the UI language, as a user may not know the locale code -->
          <bdi class="locale">{getLanguageName(locale) ?? locale}</bdi>
        {/if}
        <bdi class="text" lang={locale === DEFAULT_LOCALE_KEY ? undefined : locale} dir="auto">
          {text}
        </bdi>
      </p>
    {/each}
  </section>
{/snippet}

{#if altEntries.length}
  {@render localizedText(_('asset_metadata.alt'), altEntries)}
{/if}
{#if descriptionEntries.length}
  {@render localizedText(_('asset_metadata.description'), descriptionEntries)}
{/if}
{#if tags.length}
  <section>
    <h4>{_('asset_metadata.tags')}</h4>
    <p><span class="text">{getAssetTagLabels(tags).join(', ')}</span></p>
  </section>
{/if}
{#if focus}
  <section>
    <h4>{_('asset_metadata.focal_point')}</h4>
    <p>{_('asset_metadata.focal_point_value', { values: focus })}</p>
  </section>
{/if}
{#if credit}
  <section>
    <h4>{_('asset_metadata.credit')}</h4>
    <!-- Sanitized to text and links -->
    <p><span class="text">{@html getCreditDisplayHTML(credit)}</span></p>
  </section>
{/if}
{#if source}
  <section>
    <h4>{_('asset_metadata.source')}</h4>
    <p>
      {#if source.url}
        <a href={source.url} target="_blank" rel="noopener noreferrer">
          {getStockServiceLabel(source.service)}
        </a>
      {:else}
        {getStockServiceLabel(source.service)}
      {/if}
    </p>
  </section>
{/if}
{#if license}
  <section>
    <h4>{_('asset_metadata.license')}</h4>
    <p>
      <span class="text">
        {#if license.url}
          <a href={license.url} target="_blank" rel="noopener noreferrer">{license.name}</a>
        {:else}
          {license.name}
        {/if}
      </span>
    </p>
  </section>
{/if}
{#each customFields as field (field.name)}
  {@const value = getFieldValue(metadata?.fields, field.name)}
  {#if typeof value === 'object'}
    {@render localizedText(field.label, Object.entries(value))}
  {:else if value !== undefined}
    <section>
      <h4>{field.label}</h4>
      <p><bdi class="text" dir="auto">{getFieldValueLabel(field, value)}</bdi></p>
    </section>
  {/if}
{/each}

<style>
  .locale {
    margin-inline-end: 4px;
    border: 1px solid var(--sui-secondary-border-color);
    border-radius: 8px;
    padding-inline: 6px;
    color: var(--sui-secondary-foreground-color);
    font-size: var(--sui-font-size-small);
    white-space: nowrap;
    vertical-align: 0;
  }

  .text {
    /* The info panel breaks its text anywhere, which suits a file path or URL, but not prose: words
       are kept whole, unless one is too long for the panel, like a URL */
    word-break: normal;
    overflow-wrap: anywhere;
  }
</style>
