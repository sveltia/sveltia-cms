<!--
  @component
  Camera and Screenshot panels, where an image is taken from the live video of a camera, or of a
  screen, window or tab. The image can then be edited or taken again before the user is done. The
  camera is started right away, while the screen has to be picked in a dialog of the browser, which
  only opens on a click. The video is stopped once the user is done or the panel is gone.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Alert, Button, EmptyState, Icon } from '@sveltia/ui';
  import { onMount } from 'svelte';

  import CreatedImage from '$lib/components/assets/shared/image-creation/created-image.svelte';
  import FormatSelector from '$lib/components/assets/shared/image-creation/format-selector.svelte';
  import PreviewLayout from '$lib/components/assets/shared/image-creation/preview-layout.svelte';
  import { keepFocusIn } from '$lib/services/app/focus';
  import { CAPTURE_FORMATS } from '$lib/services/assets/image-creation/capture';
  import { CaptureSession } from '$lib/services/assets/image-creation/capture-session.svelte';

  /**
   * @import { CaptureSource } from '$lib/services/assets/image-creation/capture';
   */

  /**
   * @typedef {object} Props
   * @property {CaptureSource} source Source.
   * @property {(file: File) => void} onCreate Called with the image once the user is done.
   */

  /** @type {Props} */
  let { source, onCreate } = $props();

  // svelte-ignore state_referenced_locally
  const session = new CaptureSession(source);

  /** @type {HTMLElement | undefined} */
  let container = $state();
  /** @type {HTMLVideoElement | undefined} */
  let video = $state();
  /** Whether the video has a frame to take, and none is being taken. */
  let ready = $state(false);

  const { stream, requesting, error, file, cameraIds, settings } = $derived(session);
  const switchLabel = $derived.by(() => {
    if (settings.facingMode === 'user') {
      return _('image_creation.camera.switch_to_back');
    }

    return settings.facingMode === 'environment'
      ? _('image_creation.camera.switch_to_front')
      : _('image_creation.camera.switch');
  });

  /**
   * Run an action that replaces the content along with the button clicked, keeping the focus within
   * the panel.
   * @param {() => Promise<void>} action Action.
   */
  const run = async (action) => {
    await action();

    // The panel may be gone
    if (container) {
      keepFocusIn(container);
    }
  };

  $effect(() => {
    if (video) {
      ready = false;
      // The element is only there along with a stream
      video.srcObject = /** @type {MediaStream} */ (stream);
    }
  });

  onMount(() => {
    if (source === 'camera') {
      session.start();
    }

    return () => {
      session.stop();
    };
  });
</script>

<div
  role="group"
  class="panel"
  aria-label={_(`image_creation.methods.${source === 'camera' ? 'camera' : 'screenshot'}`)}
  bind:this={container}
>
  {#if file}
    <CreatedImage
      {file}
      onEdit={(newFile) => {
        session.file = newFile;
      }}
      onDone={() => {
        session.stop();
        onCreate(file);
      }}
    >
      {#snippet actions()}
        <Button
          variant="secondary"
          label={_('image_creation.capture.retake')}
          onclick={() => {
            run(() => session.retake());
          }}
        />
      {/snippet}
    </CreatedImage>
  {:else if stream}
    <PreviewLayout>
      <!-- The video has to be inline and muted to play on its own on a phone -->
      <video
        aria-label={_(`image_creation.${source}.live`)}
        autoplay
        muted
        playsinline
        bind:this={video}
        onloadeddata={() => {
          ready = true;
        }}
      ></video>
      {#snippet buttons()}
        <FormatSelector
          formats={CAPTURE_FORMATS[source]}
          value={session.format}
          onChange={(format) => {
            session.format = format;
          }}
        />
        {#if cameraIds.length > 1}
          <Button
            variant="secondary"
            label={switchLabel}
            onclick={() => {
              run(() => session.switchCamera());
            }}
          >
            {#snippet startIcon()}
              <Icon name="switch_camera" />
            {/snippet}
          </Button>
        {/if}
        <Button
          variant="primary"
          label={_(`image_creation.${source}.take`)}
          disabled={!ready}
          onclick={() => {
            run(() => {
              const element = /** @type {HTMLVideoElement} */ (video);

              // Freeze the video right away, as it takes a moment to encode a large image
              element.pause();
              // Don’t take another one in the meantime, e.g. on a double click
              ready = false;

              return session.take(element);
            });
          }}
        />
      {/snippet}
    </PreviewLayout>
  {:else}
    <EmptyState>
      {#if error}
        <Alert status="error">{_(`image_creation.${source}.error.${error}`)}</Alert>
      {/if}
      <div role="status">
        {#if requesting}
          {_(`image_creation.${source}.requesting`)}
        {:else if source === 'screen' && !error}
          {_('image_creation.screen.instruction')}
        {/if}
      </div>
      {#if !requesting && (source === 'screen' || error)}
        <Button
          variant="primary"
          label={source === 'screen' ? _('select') : _('try_again')}
          onclick={() => {
            run(() => session.start());
          }}
        />
      {/if}
    </EmptyState>
  {/if}
</div>

<style>
  .panel {
    height: 100%;

    &:focus {
      outline: none;
    }
  }
</style>
