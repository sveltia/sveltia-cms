<script>
  import { locale as appLocale } from '@sveltia/i18n';
  import { GridCell, GridRow, TruncatedText } from '@sveltia/ui';
  import { sleep } from '@sveltia/utils/misc';

  import EntryThumbnail from '$lib/components/contents/shared/entry-thumbnail.svelte';
  import { goto } from '$lib/services/app/navigation';
  import { getCollectionLabel } from '$lib/services/contents/collection';
  import {
    getCollectionFileLabel,
    getCollectionFilesByEntry,
  } from '$lib/services/contents/collection/files';
  import { getEntryEditorPath } from '$lib/services/contents/editor/route';
  import { getEntrySummary } from '$lib/services/contents/entry/summary';
  import { getSearchedCollections } from '$lib/services/search/entries';

  /**
   * @import {
   * EntrySearchResult,
   * InternalCollection,
   * InternalCollectionFile,
   * } from '$lib/types/private';
   */

  /**
   * @typedef {object} RowArgs
   * @property {InternalCollection} collection Collection.
   * @property {InternalCollectionFile} [collectionFile] Collection file. File/singleton collection
   * only.
   */

  /**
   * @typedef {object} Props
   * @property {EntrySearchResult} result Single search result.
   * @property {string} [collectionName] Only collection being searched, if any.
   */

  /** @type {Props} */
  let { result, collectionName = undefined } = $props();

  const { entry, locale, keyPath } = $derived(result);
  const { subPath } = $derived(entry);
  const collections = $derived(getSearchedCollections(entry, collectionName));
</script>

{#snippet resultRow(/** @type {RowArgs} */ { collection, collectionFile })}
  <GridRow
    onclick={() => {
      goto(getEntryEditorPath(collection.name, collectionFile?.name || subPath), {
        state: { highlight: { locale, keyPath } },
        transitionType: 'forwards',
      });
    }}
  >
    <GridCell class="image">
      {#if collection._type === 'entry'}
        <EntryThumbnail {collection} {entry} variant="icon" />
      {/if}
    </GridCell>
    <GridCell class="collection">
      {#key appLocale.current}
        <bdi>{getCollectionLabel(collection)}</bdi>
      {/key}
    </GridCell>
    <GridCell class="title">
      <div role="none" class="label">
        <TruncatedText lines={2}>
          <bdi>
            {#if collectionFile}
              {getCollectionFileLabel(collectionFile)}
            {:else}
              {#key appLocale.current}
                {@html getEntrySummary(collection, entry, {
                  useTemplate: true,
                  allowMarkdown: true,
                })}
              {/key}
            {/if}
          </bdi>
        </TruncatedText>
      </div>
    </GridCell>
  </GridRow>
{/snippet}

{#each collections as collection (collection.name)}
  {#await sleep() then}
    {#each getCollectionFilesByEntry(collection, entry) as collectionFile (collectionFile.name)}
      {#await sleep() then}
        {@render resultRow({ collection, collectionFile })}
      {/await}
    {:else}
      {@render resultRow({ collection })}
    {/each}
  {/await}
{/each}
