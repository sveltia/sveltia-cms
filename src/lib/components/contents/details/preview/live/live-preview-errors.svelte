<!--
  @component
  Tell what keeps the preview from being up to date, listing the invalid fields if any.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Alert, Button } from '@sveltia/ui';

  import { highlightEditorField } from '$lib/services/contents/editor/fields';
  import { exitPreviewFullscreen } from '$lib/services/contents/editor/preview-fullscreen.svelte';

  /**
   * @import { InternalLocaleCode } from '$lib/types/private';
   * @import { PreviewError } from '$lib/services/contents/editor/live-preview/worker-client';
   */

  /**
   * @typedef {object} Props
   * @property {InternalLocaleCode} locale Current pane’s locale.
   * @property {PreviewError} error Error.
   */

  /** @type {Props} */
  let { locale, error } = $props();

  const titles = {
    'invalid-entry': 'live_preview.invalid_entry',
    'not-found': 'live_preview.not_found',
    'render-failed': 'live_preview.render_failed',
    'no-url': 'live_preview.no_url',
  };
  const title = $derived(
    _(titles[/** @type {keyof typeof titles} */ (error.code)] ?? titles['render-failed']),
  );
  // Only a field of the entry being edited can be shown
  const issues = $derived(
    (error.issues ?? []).map(({ path, keyPath, message }) => ({
      keyPath,
      editable: path === error.path,
      label: path === error.path ? `${keyPath}: ${message}` : `${path} ${keyPath}: ${message}`,
    })),
  );
</script>

<div role="none" class="errors">
  <Alert status={error.code === 'no-url' ? 'warning' : 'error'}>
    {title}
    {#if error.message}
      <span class="message">{error.message}</span>
    {/if}
  </Alert>
  {#if issues.length}
    <ul>
      <!-- The renderer can report the same issue twice, so the items are keyed by position -->
      {#each issues as { keyPath, editable, label }, index (index)}
        <li>
          {#if editable}
            <Button
              variant="link"
              {label}
              onclick={() => {
                // The field is in the Edit Pane, which is behind the preview in fullscreen mode
                exitPreviewFullscreen();
                highlightEditorField({ locale, keyPath });
              }}
            />
          {:else}
            {label}
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  .errors {
    flex: none;
    overflow-y: auto;
    max-height: 40%;
    padding: 8px 16px;

    ul {
      margin: 8px 0 0;
      padding-inline-start: 24px;
    }
  }

  .message {
    display: block;
    overflow-wrap: anywhere;
  }
</style>
