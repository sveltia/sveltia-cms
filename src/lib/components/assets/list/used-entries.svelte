<!--
  @component
  “Used in” section of the asset info panel, listing the entries that reference the asset with
  links to the entry editor, and the entry templates that do. Shared by repository assets and assets
  on external locations, though only the former list templates.
-->
<script>
  import { _, locale as appLocale } from '@sveltia/i18n';
  import { Button } from '@sveltia/ui';

  import { goto } from '$lib/services/app/navigation';
  import { getCollectionLabel } from '$lib/services/contents/collection';
  import { resolveMainEntries } from '$lib/services/contents/collection/companions';
  import { getListedCollections } from '$lib/services/contents/collection/entries';
  import { canCreateEntry } from '$lib/services/contents/collection/entries/creation';
  import {
    getCollectionFileLabel,
    getCollectionFilesByEntry,
  } from '$lib/services/contents/collection/files';
  import { getEntryEditorPath, getNewEntryPath } from '$lib/services/contents/editor/route';
  import { getEntrySummary } from '$lib/services/contents/entry/summary';

  /**
   * @import { Entry } from '$lib/types/private';
   * @import { TemplateUsage } from '$lib/services/assets/template-usage';
   */

  /**
   * @typedef {object} Props
   * @property {Entry[] | undefined} entries Entries using the asset. `undefined` while the
   * information is being fetched.
   * @property {TemplateUsage[]} [templates] Entry templates using the asset.
   */

  /** @type {Props} */
  let { entries, templates = [] } = $props();

  /**
   * Entries using the asset, each with the collections it’s listed in. A collection that filters
   * the entry out or is hidden can’t open it, so the entry isn’t linked from there, and an entry
   * no collection lists isn’t shown at all.
   */
  const usages = $derived(
    entries &&
      // A companion file that uses the asset is listed as its main entry
      resolveMainEntries(entries)
        .map((entry) => ({ entry, collections: getListedCollections(entry) }))
        .filter(({ collections }) => collections.length),
  );
</script>

{#snippet usedEntryLink(
  /** @type {Record<string, string>} */ { link, collectionLabel, entryLabel },
)}
  <p>
    <Button role="link" variant="link" onclick={() => goto(link, { transitionType: 'forwards' })}>
      <span role="none">{collectionLabel} › {entryLabel}</span>
    </Button>
  </p>
{/snippet}

<section>
  <h4>{_('used_in')}</h4>
  {#if !usages}
    <p>{_('loading')}</p>
  {:else}
    {#each usages as { entry, collections } (entry.id)}
      {#each collections as collection (collection.name)}
        {#key appLocale.current}
          {const collectionLabel = $derived(getCollectionLabel(collection))}
          {#each getCollectionFilesByEntry(collection, entry) as file (file.name)}
            {@render usedEntryLink({
              link: getEntryEditorPath(collection.name, file.name),
              collectionLabel,
              entryLabel: getCollectionFileLabel(file),
            })}
          {:else}
            {@render usedEntryLink({
              link: getEntryEditorPath(collection.name, entry.subPath),
              collectionLabel,
              entryLabel: getEntrySummary(collection, entry, { useTemplate: true }),
            })}
          {/each}
        {/key}
      {/each}
    {/each}
    {#each templates as { template, collection } (`${collection.name}/${template.id}`)}
      {#key appLocale.current}
        {const text = $derived(
          _('used_in_entry_template', {
            values: { collection: getCollectionLabel(collection), template: template.label },
          }),
        )}
        <p>
          {#if canCreateEntry(collection)}
            <Button
              role="link"
              variant="link"
              onclick={() =>
                goto(getNewEntryPath(collection.name, { template: template.id }), {
                  transitionType: 'forwards',
                })}
            >
              <span role="none">{text}</span>
            </Button>
          {:else}
            {text}
          {/if}
        </p>
      {/key}
    {/each}
    {#if !usages.length && !templates.length}
      <p>{_('sort_keys.none')}</p>
    {/if}
  {/if}
</section>
