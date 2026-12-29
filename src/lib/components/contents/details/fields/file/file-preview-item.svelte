<script>
  import AssetPreview from '$lib/components/assets/shared/asset-preview.svelte';
  import YouTubeEmbed from '$lib/components/contents/details/fields/string/youtube-embed.svelte';
  import { getMediaFieldSource } from '$lib/services/assets/media-field';
  import { getEntryDraftContext } from '$lib/services/contents/draft/state.svelte';
  import { getMediaFieldKind } from '$lib/services/contents/fields';
  import { watchMediaFieldPreview } from '$lib/services/contents/fields/file/preview-state.svelte';
  import { formatYouTubeVideo } from '$lib/services/utils/media/video/youtube';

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
  const fieldKind = $derived(getMediaFieldKind(fieldType));
  const entry = $derived(entryDraft.current?.originalEntry);
  /* v8 ignore start -- the preview is only rendered while the draft is there */
  const collectionName = $derived(entryDraft.current?.collectionName ?? '');
  /* v8 ignore stop */
  const fileName = $derived(entryDraft.current?.fileName);

  const preview = watchMediaFieldPreview(
    () => value,
    () => ({
      // Skip the detection for an Image or Video field, as we already know the kind
      kind: fieldKind,
      entry,
      collectionName,
      fileName,
      fieldConfig,
      typedKeyPath,
      locale,
    }),
  );

  const { kind, src } = $derived(preview);

  /** YouTube video of a Video field, which is shown in the player of its own. */
  const youtube = $derived(
    fieldKind === 'video' && typeof value === 'string'
      ? getMediaFieldSource({
          value,
          entry,
          collectionName,
          fileName,
          fieldConfig,
          typedKeyPath,
          locale,
        })?.youtube
      : undefined,
  );
</script>

{#if youtube}
  <p>
    <YouTubeEmbed url={formatYouTubeVideo(youtube, 'embed_url')} />
  </p>
{:else if kind && src}
  <p>
    <AssetPreview {kind} {src} controls={['audio', 'video'].includes(kind)} />
  </p>
{:else if typeof value === 'string' && value.trim() && !value.startsWith('blob:')}
  <p>{value}</p>
{/if}
