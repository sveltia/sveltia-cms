<!--
  @component
  A thumbnail of the file a File, Image or Video field refers to in a revision, as it’s found in the
  repository now. Nothing is shown for a file that has been deleted or isn’t a media file; the diff
  still shows its path.
-->
<script>
  import AssetPreview from '$lib/components/assets/shared/asset-preview.svelte';
  import { getEntryDraftContext } from '$lib/services/contents/draft/state.svelte';
  import { getMediaFieldKind } from '$lib/services/contents/fields';
  import { watchMediaFieldPreview } from '$lib/services/contents/fields/file/preview-state.svelte';

  /**
   * @import { EntryDraft, InternalLocaleCode } from '$lib/types/private';
   * @import { MediaField } from '$lib/types/public';
   */

  /**
   * @typedef {object} Props
   * @property {string} value Field value, either a URL or a file path.
   * @property {MediaField} field Field configuration.
   * @property {string} typedKeyPath Field key path for field-level media folders.
   * @property {InternalLocaleCode} [locale] Locale of the value, which an entry-relative path is
   * relative to.
   * @property {EntryDraft} [draft] Draft of the entry holding the value, if it isn’t the one open
   * in the editor.
   */

  const entryDraft = getEntryDraftContext();

  /** @type {Props} */
  let { value, field, typedKeyPath, locale = undefined, draft = undefined } = $props();

  const preview = watchMediaFieldPreview(
    () => value,
    () => {
      const source = draft ?? entryDraft.current;
      /* v8 ignore next -- the dialog is only rendered while the draft is there */
      const { originalEntry, collectionName = '', fileName } = source ?? {};

      return {
        // The value of an Image or Video field is known to be one, even without an extension
        kind: getMediaFieldKind(field.widget),
        entry: originalEntry,
        collectionName,
        fileName,
        fieldConfig: field,
        typedKeyPath,
        locale,
        thumbnail: true,
      };
    },
  );

  const { kind, src } = $derived(preview);
</script>

{#if kind && src}
  <div role="none" class="thumbnail">
    <AssetPreview {kind} {src} variant="tile" checkerboard />
  </div>
{/if}

<style>
  .thumbnail {
    width: 160px;
    height: 120px;
    border-radius: var(--sui-border-radius-md);
    overflow: hidden;
  }
</style>
