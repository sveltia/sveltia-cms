<!--
  @component
  Thumbnail of a file in a File/Image field of the entry editor, or an icon if the file has no
  thumbnail. It’s a button opening the file in a viewer dialog if the file can be previewed.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Icon } from '@sveltia/ui';

  import AssetPreview from '$lib/components/assets/shared/asset-preview.svelte';
  import FileViewerDialog from '$lib/components/assets/shared/file-viewer-dialog.svelte';
  import { isPDF } from '$lib/services/assets/kinds';
  import { getMediaFieldKind } from '$lib/services/contents/fields';
  import { getThumbnailSource } from '$lib/services/contents/fields/file/source';
  import { getViewableFile } from '$lib/services/contents/fields/file/viewer';
  import { watch } from '$lib/services/utils/state.svelte';

  /**
   * @import { getMediaFieldPreview } from '$lib/services/contents/fields/file/preview';
   * @import {
   * FileSource,
   * ThumbnailSource,
   * } from '$lib/services/contents/fields/file/source';
   * @import { ViewableFile } from '$lib/services/contents/fields/file/viewer';
   */

  /**
   * @typedef {object} Props
   * @property {Omit<Parameters<typeof getMediaFieldPreview>[0], 'thumbnail' | 'kind'>} urlArgs
   * Field value and what’s needed to locate the file it refers to.
   * @property {FileSource | undefined} source File the value refers to.
   * @property {boolean} [isFolder] Whether the value is a folder path.
   * @property {string} [unsavedFileName] Name the unsaved file will be saved with.
   */

  /** @type {Props} */
  let { urlArgs, source, isFolder = false, unsavedFileName = undefined } = $props();

  /**
   * What the thumbnail is drawn from, apart from a saved asset, which is there right away.
   * @type {ThumbnailSource}
   */
  let loaded = $state.raw({});
  let viewerOpen = $state(false);
  /**
   * File shown in the viewer, taken when it’s opened so it stays the same while it’s shown.
   * @type {ViewableFile | undefined}
   */
  let viewedFile = $state.raw();

  const value = $derived(urlArgs.value);
  const fieldKind = $derived(getMediaFieldKind(urlArgs.fieldConfig?.widget));
  const asset = $derived(source?.asset);
  const file = $derived(source?.file);
  /** Whether the file is an unsaved PDF, which renaming it can change. */
  const isUnsavedPDF = $derived(!!file && isPDF(file.name));
  /** Asset to make the thumbnail from, if there is one. */
  const previewAsset = $derived(asset ?? loaded.asset);
  const viewableFile = $derived(getViewableFile(source, fieldKind));
  /** File name shown in the viewer: the one the unsaved file will be saved with, if any. */
  const viewerTitle = $derived(unsavedFileName ?? (viewedFile?.name || _('preview')));
  /** Label of the thumbnail button, which a data URL has no file name for. */
  const buttonLabel = $derived.by(() => {
    const name = unsavedFileName ?? viewableFile?.name;

    return name ? _('preview_file', { values: { name } }) : _('preview');
  });

  /**
   * Look up what the thumbnail is drawn from.
   * @param {() => boolean} isStale Function telling whether the value has changed since, so the
   * result of a slow lookup for an earlier value doesn’t replace the preview of the current one.
   */
  const updatePreview = async (isStale) => {
    // Remove the preview of the previous value, so it’s not shown for another one, e.g. a saved
    // asset or an unsaved file replaced with another unsaved file
    loaded = {};

    // Take the arguments before waiting, as the value may have changed by then
    const result = await getThumbnailSource({ source, isFolder, urlArgs });

    if (!isStale()) {
      loaded = result;
    }
  };

  watch(
    () => [value, asset, isUnsavedPDF],
    () => {
      let stale = false;

      updatePreview(() => stale);

      return () => {
        stale = true;
      };
    },
  );
</script>

{#snippet thumbnail()}
  {#if previewAsset}
    <AssetPreview
      kind={previewAsset.kind}
      asset={previewAsset}
      variant="tile"
      checkerboard={true}
    />
  {:else if loaded.kind && loaded.src}
    <AssetPreview kind={loaded.kind} src={loaded.src} variant="tile" checkerboard={true} />
  {:else}
    <span role="none" class="preview no-thumbnail">
      <Icon name={isFolder ? 'folder' : 'draft'} />
    </span>
  {/if}
{/snippet}

<span role="none" class="file-thumbnail">
  {#if viewableFile}
    <button
      type="button"
      class="thumbnail"
      aria-label={buttonLabel}
      onclick={() => {
        viewedFile = viewableFile;
        viewerOpen = true;
      }}
    >
      {@render thumbnail()}
    </button>
  {:else}
    {@render thumbnail()}
  {/if}
</span>

{#if viewedFile}
  <FileViewerDialog bind:open={viewerOpen} file={viewedFile} title={viewerTitle} />
{/if}

<style>
  .file-thumbnail {
    display: flex;
    flex: none;

    :global(.preview) {
      display: flex;
      flex: none;
      width: 120px !important;
      height: 120px !important;
      border-color: var(--sui-control-border-color) !important;
      border-radius: var(--sui-control-md-border-radius);
      padding: 8px !important;
    }

    :global(.preview.no-thumbnail) {
      align-items: center;
      justify-content: center;
      background-color: var(--sui-color-background-secondary);
    }

    :global(.preview.no-thumbnail .icon) {
      font-size: 64px;
    }
  }

  .thumbnail {
    margin: 0;
    border: 0;
    border-radius: var(--sui-control-md-border-radius);
    padding: 0;
    background: transparent;
    color: inherit;
    cursor: zoom-in;

    &:hover {
      opacity: 0.8;
    }
  }
</style>
