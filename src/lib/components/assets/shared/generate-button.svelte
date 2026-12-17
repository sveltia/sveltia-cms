<!--
  @component
  Button that has an AI model describe an image, or find its subject. Nothing is sent until it’s
  clicked.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { AlertDialog, Button, Icon } from '@sveltia/ui';
  import { onDestroy } from 'svelte';

  import { analyzeImage } from '$lib/services/integrations/ai/image-analysis';

  /**
   * @import { ImageAnalysisRequest } from '$lib/services/integrations/ai/image-analysis';
   */

  /**
   * @typedef {object} Props
   * @property {string} [label] Label of the property to generate, e.g. `Alternative Text`. Without
   * it, the button is for everything at once, and shows its name.
   * @property {boolean} [disabled] Whether there’s nothing to generate.
   * @property {ImageAnalysisRequest} request What to get from the image.
   * @property {() => Promise<Blob>} getImage Function to get the image.
   * @property {unknown} [context] What the result is for, such as the current value, which can be
   * edited in the meantime. The result is dropped if it has changed, rather than undo the user’s
   * work or go to another image.
   * @property {(result: any) => void} onGenerate Function called with the result of
   * `analyzeImage()`, unless the button is gone by then.
   */

  /** @type {Props} */
  const {
    label = undefined,
    disabled = false,
    request,
    getImage,
    context = undefined,
    onGenerate,
  } = $props();

  const name = $derived(
    label === undefined
      ? _('image_analysis.generate_all')
      : _('image_analysis.generate', { values: { property: label } }),
  );

  let generating = $state(false);
  let showError = $state(false);
  let errorMessage = $state('');
  let destroyed = false;

  onDestroy(() => {
    destroyed = true;
  });

  /**
   * Analyze the image and hand over the result.
   */
  const generate = async () => {
    const originalContext = JSON.stringify(context);

    generating = true;

    try {
      const result = await analyzeImage(getImage, request);

      if (result !== undefined && !destroyed && JSON.stringify(context) === originalContext) {
        onGenerate(result);
      }
    } catch (/** @type {any} */ ex) {
      // eslint-disable-next-line no-console
      console.error(ex);
      errorMessage = ex.message;
      showError = true;
    } finally {
      generating = false;
    }
  };
</script>

<Button
  {...label === undefined
    ? { variant: 'secondary', label: name }
    : { variant: 'ghost', size: 'small', iconic: true, tooltip: name, 'aria-label': name }}
  aria-busy={generating}
  disabled={disabled || generating}
  onclick={() => {
    generate();
  }}
>
  {#snippet startIcon()}
    <span role="none" class:generating>
      <Icon name="auto_awesome" />
    </span>
  {/snippet}
</Button>

<AlertDialog bind:open={showError} title={_('image_analysis.title')}>
  <p>{_('image_analysis.failed')}</p>
  <p>{errorMessage}</p>
</AlertDialog>

<style>
  span {
    display: contents;

    &.generating {
      display: inline-flex;
      animation: pulse 1s ease-in-out infinite alternate;
    }
  }

  @keyframes pulse {
    to {
      opacity: 0.25;
    }
  }
</style>
