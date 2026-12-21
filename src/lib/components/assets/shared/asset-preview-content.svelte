<!--
  @component
  Preview of a file, shared by the asset details overlays for repository folders and external
  locations, and by the file viewer dialog of the entry editor: a media player or image for a media
  file, a frame for a PDF, the content of a text file, or a notice that the file can’t be previewed.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { EmptyState } from '@sveltia/ui';
  import { isTextFileType } from '@sveltia/utils/file';

  import AssetPreview from '$lib/components/assets/shared/asset-preview.svelte';
  import TextPreview from '$lib/components/assets/shared/text-preview.svelte';
  import { isMediaKind } from '$lib/services/assets/kinds';

  /**
   * @import { Asset, AssetKind } from '$lib/types/private';
   */

  /**
   * @typedef {object} Props
   * @property {AssetKind | undefined} kind Asset kind.
   * @property {string} name File name.
   * @property {string | null | undefined} type MIME type of the file, if known.
   * @property {Asset} [asset] Repository asset to preview. If given, a media file is previewed from
   * it rather than from `src`.
   * @property {string | undefined} src URL of the file.
   * @property {boolean} [pending] Whether the file’s type is still being looked up, in which case
   * a file other than a media file is shown as loading rather than unavailable.
   * @property {() => Promise<string> | string} getText Function to get the content of a text file.
   */

  /** @type {Props} */
  let { kind, name, type, asset = undefined, src, pending = false, getText } = $props();

  /** A media file is previewed from the asset if there is one, as the URL may not be ready yet. */
  const mediaSrc = $derived(asset ? undefined : src);
</script>

{#if kind && isMediaKind(kind)}
  <AssetPreview
    {kind}
    {asset}
    src={mediaSrc}
    blurBackground={['image', 'video'].includes(kind)}
    checkerboard={kind === 'image'}
    alt={kind === 'image' ? name : undefined}
    controls={['audio', 'video'].includes(kind)}
    loading="eager"
    dissolve={false}
    holdTransition={true}
  />
{:else if pending}
  <EmptyState>
    <span role="alert">{_('loading')}</span>
  </EmptyState>
{:else if type === 'application/pdf' && src?.startsWith('blob:')}
  <!--
    Chrome doesn’t show a PDF in a sandboxed frame. A blob URL is one the app has made with the
    type of the file, so the frame holds a PDF, which can’t reach the app
  -->
  <iframe {src} title={name}></iframe>
{:else if type === 'application/pdf'}
  <!-- An external URL can lead to anything, so it stays sandboxed, which has to be set first -->
  <iframe sandbox="allow-scripts" {src} title={name}></iframe>
{:else if type && isTextFileType(type)}
  {#await getText()}
    <EmptyState>
      <span role="alert">{_('loading')}</span>
    </EmptyState>
  {:then text}
    <TextPreview {text} {name} />
  {:catch}
    <EmptyState>
      <span role="alert">{_('preview_unavailable')}</span>
    </EmptyState>
  {/await}
{:else}
  <EmptyState>
    <span role="alert">{_('preview_unavailable')}</span>
  </EmptyState>
{/if}
