<!--
  @component
  The split diff of a value between two revisions: the older side on the left, the newer one on the
  right, with the removed and added words highlighted.
-->
<script>
  import MediaThumbnail from '$lib/components/contents/details/revisions/media-thumbnail.svelte';
  import { getCanonicalLocale } from '$lib/services/contents/i18n';

  /**
   * @import { Snippet } from 'svelte';
   * @import { DiffLine, DiffRow, MediaDiff } from '$lib/services/contents/entry/revisions/diff';
   * @import { EntryDraft, InternalLocaleCode } from '$lib/types/private';
   */

  /**
   * @typedef {object} Props
   * @property {string} label Label of the value, e.g. the field label.
   * @property {DiffRow[]} rows Rows of the diff.
   * @property {InternalLocaleCode} [locale] Locale of the content. Missing for a raw file diff.
   * @property {MediaDiff} [media] Files a File or Image field refers to, shown as thumbnails.
   * @property {Snippet} [actions] Content below the diff, e.g. a button to comment on the field.
   * @property {EntryDraft} [draft] Draft of the entry, which the thumbnails are found with.
   */

  /** @type {Props} */
  let {
    label,
    rows,
    locale = undefined,
    media = undefined,
    actions = undefined,
    draft = undefined,
  } = $props();

  /** Language of the content, unless the locale isn’t a valid language tag. */
  const lang = $derived(locale ? getCanonicalLocale(locale) : undefined);

  /**
   * Check if a line has been removed or added as a whole, or rewritten with no word in common with
   * the line it replaces. Its background tells that, so highlighting every word would only make it
   * harder to read.
   * @param {DiffLine} line Line.
   * @returns {boolean} Result.
   */
  const isWholeLine = ({ segments }) =>
    segments.every(({ text, changed }) => changed || !/[\p{L}\p{N}]/u.test(text));
</script>

<section class="value-diff" aria-label={label}>
  <h4 class="label"><bdi>{label}</bdi></h4>
  {#if media}
    <div role="none" class="row media">
      {#each [media.from, media.to] as value, index (index)}
        <div role="none">
          {#if value}
            <MediaThumbnail
              {value}
              field={media.field}
              typedKeyPath={media.typedKeyPath}
              {locale}
              {draft}
            />
          {/if}
        </div>
      {/each}
    </div>
  {/if}
  <div role="none" class="rows" {lang}>
    {#each rows as { left, right }, index (index)}
      <div role="none" class="row">
        {#each [{ line: left, side: 'left' }, { line: right, side: 'right' }] as { line, side } (side)}
          <div role="none" class={['line', line.type, { whole: isWholeLine(line) }]}>
            {#each line.segments as { text, changed }, segmentIndex (segmentIndex)}
              {#if changed && side === 'left'}
                <del>{text}</del>
              {:else if changed}
                <ins>{text}</ins>
              {:else}
                <span>{text}</span>
              {/if}
            {/each}
          </div>
        {/each}
      </div>
    {/each}
  </div>
  {@render actions?.()}
</section>

<style>
  /* The colors GitHub shows a diff in, subtle enough for the text to stay easy to read */
  .value-diff {
    --removed-line-background: light-dark(#ffebe9, rgb(248 81 73 / 10%));
    --removed-word-background: light-dark(#ffcecb, rgb(248 81 73 / 40%));
    --added-line-background: light-dark(#dafbe1, rgb(46 160 67 / 15%));
    --added-word-background: light-dark(#aceebb, rgb(46 160 67 / 40%));

    margin: 0 0 24px;
  }

  .label {
    margin: 0 0 8px;
    font-size: var(--sui-font-size-md);
    font-weight: var(--sui-font-weight-bold);
  }

  .row {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 16px;
  }

  .media {
    margin-bottom: 4px;
  }

  .line {
    padding: 4px 8px;
    min-height: 1.5em;
    font-family: var(--sui-font-family-monospace);
    font-size: var(--sui-font-size-sm);
    white-space: pre-wrap;
    overflow-wrap: anywhere;

    &.removed {
      background-color: var(--removed-line-background);
    }

    &.added {
      background-color: var(--added-line-background);
    }
  }

  del,
  ins {
    border-radius: 2px;
    text-decoration: none;
  }

  .line:not(.whole) {
    del {
      background-color: var(--removed-word-background);
    }

    ins {
      background-color: var(--added-word-background);
    }
  }

  @media (width < 768px) {
    .row {
      grid-template-columns: 1fr;
      gap: 0;
    }

    .line.empty,
    .line.unchanged + .line.unchanged {
      display: none;
    }
  }
</style>
