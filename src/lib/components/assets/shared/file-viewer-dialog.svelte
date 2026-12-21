<!--
  @component
  Dialog showing the content of a file over the current page, e.g. a file in a File/Image field of
  the entry editor. It leaves a small gap around itself, so it’s clear that the page is still there.
  The file is only loaded while the dialog is open.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Button, EmptyState, Icon, Modal, TruncatedText } from '@sveltia/ui';

  import AssetPreviewContent from '$lib/components/assets/shared/asset-preview-content.svelte';

  /**
   * @import { ViewableFile } from '$lib/services/contents/fields/file/viewer';
   */

  /**
   * @typedef {object} Props
   * @property {boolean} [open] Whether the dialog is open.
   * @property {ViewableFile} file File to be shown.
   * @property {string} title File name to be displayed.
   */

  /** @type {Props} */
  let { open = $bindable(false), file, title } = $props();
</script>

<Modal bind:open showBackdrop lightDismiss class="file-viewer" aria-label={title}>
  <div role="none" class="content">
    <div role="none" class="header">
      <h2>
        <TruncatedText>
          <bdi>{title}</bdi>
        </TruncatedText>
      </h2>
      <Button
        variant="ghost"
        iconic
        aria-label={_('close')}
        onclick={() => {
          open = false;
        }}
      >
        {#snippet startIcon()}
          <Icon name="close" />
        {/snippet}
      </Button>
    </div>
    <div role="none" class="body">
      {#await file.getURL()}
        <EmptyState>
          <span role="alert">{_('loading')}</span>
        </EmptyState>
      {:then url}
        <AssetPreviewContent
          kind={file.kind}
          name={title}
          type={file.type}
          asset={file.asset}
          src={url}
          getText={file.getText}
        />
      {:catch}
        <EmptyState>
          <span role="alert">{_('preview_unavailable')}</span>
        </EmptyState>
      {/await}
    </div>
  </div>
</Modal>

<style>
  :global(dialog.file-viewer) {
    /* The modal disables them, which would prevent the content from being scrolled or selected */
    touch-action: auto;
    -webkit-user-select: text;
    user-select: text;
  }

  .content {
    display: flex;
    flex-direction: column;
    overflow: hidden;
    width: calc(100% - 32px);
    height: calc(100% - 32px);
    border-radius: var(--sui-control-lg-border-radius, 8px);
    background-color: var(--sui-color-background-secondary);
    box-shadow: 0 8px 16px var(--sui-popup-shadow-color);

    .header {
      flex: none;
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 8px;
      padding-inline-start: 16px;
      background-color: var(--sui-color-background);

      h2 {
        flex: auto;
        overflow: hidden;
        margin: 0;
        font-size: var(--sui-font-size-lg);
      }
    }

    .body {
      flex: auto;
      position: relative;
      isolation: isolate; /* keep the blurred backdrop of the preview over the background */
      display: flex;
      flex-direction: column;
      overflow: hidden;
      min-height: 0;

      :global {
        iframe {
          display: block;
          width: 100%;
          height: 100%;
          border: 0;
          background-color: #fff;
        }
      }
    }
  }
</style>
