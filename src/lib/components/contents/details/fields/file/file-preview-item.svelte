<script>
  import AssetPreview from '$lib/components/assets/shared/asset-preview.svelte';
  import { getEntryDraftContext } from '$lib/services/contents/draft/state.svelte';
  import { watchMediaFieldPreview } from '$lib/services/contents/fields/file/preview-state.svelte';

  /**
   * @import { InternalLocaleCode } from '$lib/types/private';
   * @import { MediaField } from '$lib/types/public';
   */

  /**
   * @typedef {object} Props
   * @property {string} value Field value, either a URL or a file path.
   * @property {MediaField} fieldConfig Field configuration.
   * @property {string} [typedKeyPath] Field key path for field-level media folders.
   * @property {InternalLocaleCode} [locale] Locale being previewed, which an entry-relative path is
   * relative to.
   */

  const entryDraft = getEntryDraftContext();

  /** @type {Props} */
  let { value, fieldConfig, typedKeyPath = undefined, locale = undefined } = $props();

  const { widget: fieldType } = $derived(fieldConfig);
  const isImageField = $derived(fieldType === 'image');
  const entry = $derived(entryDraft.current?.originalEntry);
  /* v8 ignore start -- the preview is only rendered while the draft is there */
  const collectionName = $derived(entryDraft.current?.collectionName ?? '');
  /* v8 ignore stop */
  const fileName = $derived(entryDraft.current?.fileName);

  const preview = watchMediaFieldPreview(
    () => value,
    () => ({
      // Skip the detection if it’s an Image field because we already know it’s an image
      kind: isImageField ? 'image' : undefined,
      entry,
      collectionName,
      fileName,
      fieldConfig,
      typedKeyPath,
      locale,
    }),
  );

  const { kind, src } = $derived(preview);
</script>

{#if kind && src}
  <p>
    <AssetPreview {kind} {src} controls={['audio', 'video'].includes(kind)} />
  </p>
{:else if typeof value === 'string' && value.trim() && !value.startsWith('blob:')}
  <p>{value}</p>
{/if}
