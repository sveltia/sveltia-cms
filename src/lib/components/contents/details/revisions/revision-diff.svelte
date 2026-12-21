<!--
  @component
  The differences between two revisions in the Revisions dialog, field by field for each locale, or
  those between the files if either can’t be parsed.
-->
<script>
  import { _ } from '@sveltia/i18n';

  import ValueDiff from '$lib/components/contents/details/revisions/value-diff.svelte';
  import {
    getFilePaths,
    getLocaleDiffs,
    getRawDiffRows,
    hasChanges as hasValueChanges,
  } from '$lib/services/contents/entry/revisions/view';
  import { getLocaleLabel } from '$lib/services/contents/i18n';

  /**
   * @import { EntryDraft } from '$lib/types/private';
   * @import { Revision } from '$lib/services/contents/entry/revisions/fetch';
   */

  /**
   * @typedef {object} Props
   * @property {EntryDraft} draft Entry draft, which gives the fields.
   * @property {Revision} [from] Older revision. Missing if the newer one is the first.
   * @property {Revision} to Newer revision.
   * @property {boolean} [showUnchanged] Whether to show the fields that haven’t changed.
   */

  /** @type {Props} */
  let { draft, from = undefined, to, showUnchanged = false } = $props();

  const localeDiffs = $derived(getLocaleDiffs({ draft, from, to, showUnchanged }));
  const rawRows = $derived(getRawDiffRows(from, to));
  const hasChanges = $derived(hasValueChanges(localeDiffs));
  const multipleLocales = $derived(localeDiffs.length > 1);
</script>

{#if !from}
  <p class="message">{_('entry_sidebar.revisions.first_revision')}</p>
{/if}
{#if to.deleted}
  <p class="message">{_('entry_sidebar.revisions.deleted')}</p>
{/if}
{#if rawRows.length}
  <p class="message">{_('entry_sidebar.revisions.unparsable')}</p>
  <ValueDiff label={getFilePaths(from, to)} rows={rawRows} />
{:else if !hasChanges && !showUnchanged && from}
  <p class="message">{_('entry_sidebar.revisions.no_changes')}</p>
{/if}
{#each localeDiffs as { locale, values, others } (locale)}
  {const lang = $derived(locale === '_default' ? undefined : locale)}
  {#if multipleLocales && (values.length || others.length)}
    <h3 class="locale">{getLocaleLabel(locale) ?? locale}</h3>
  {/if}
  {#each values as { keyPath, labels, rows, media } (keyPath)}
    <ValueDiff label={labels.join(' › ')} {rows} {media} {lang} />
  {/each}
  {#if others.length}
    <h3 class="others">{_('entry_sidebar.revisions.other_fields')}</h3>
    {#each others as { keyPath, labels, rows } (keyPath)}
      <ValueDiff label={labels.join('.')} {rows} {lang} />
    {/each}
  {/if}
{/each}

<style>
  .message {
    color: var(--sui-color-text-secondary);
  }

  .locale,
  .others {
    margin: 24px 0 12px;
    font-size: var(--sui-font-size-lg);
  }
</style>
