<!--
  @component
  Wrapper of the preview frame, which gives it the size of a device in the responsive design mode,
  scaled to fit the pane, with a bar of controls above and handles to resize it.

  The frame is always rendered within the same elements, and only their styles and siblings change
  with the mode, as moving or re-creating an `<iframe>` loads it again, losing the state of a
  preview template. The frame is scaled with `transform` rather than CSS `zoom`, which leaves the
  media queries and viewport units of the frame unscaled in WebKit.
-->
<script>
  import PreviewResizeHandles from '$lib/components/contents/details/preview/preview-resize-handles.svelte';
  import PreviewSizeBar from '$lib/components/contents/details/preview/preview-size-bar.svelte';
  import { getEntryDraftContext } from '$lib/services/contents/draft/state.svelte';
  import {
    getFrameSize,
    getScale,
    HIDDEN_SCROLLBAR_WIDTH,
  } from '$lib/services/contents/editor/preview-size';
  import {
    getPreviewViewportState,
    updatePreviewViewport,
  } from '$lib/services/contents/editor/preview-viewport';

  /**
   * @import { Snippet } from 'svelte';
   * @import { InternalLocaleCode, PreviewViewportSettings } from '$lib/types/private';
   */

  // cspell:words onloadcapture

  /**
   * @typedef {object} Props
   * @property {InternalLocaleCode} locale Current pane’s locale.
   * @property {Snippet} children Preview frame.
   */

  /**
   * @typedef {object} Resizing
   * @property {number} scale Scale, which is kept while resizing, as fitting the pane again would
   * change what the pointer distance means.
   * @property {{ width: number, height?: number }} size Current size, saved at the end.
   */

  /**
   * Thickness of the handles, which the frame leaves room for.
   */
  const HANDLE_SIZE = 12;

  const entryDraft = getEntryDraftContext();
  const id = $props.id();

  /** @type {Props} */
  const { locale, children } = $props();

  const {
    active,
    sizes,
    viewport: saved,
  } = $derived(getPreviewViewportState(entryDraft.current, { mode: 'preview', locale }));

  /** @type {Resizing | undefined} */
  let resizing = $state.raw();
  let stageWidth = $state(0);
  let stageHeight = $state(0);
  /** @type {HTMLElement | undefined} */
  let clip = $state();
  /** Number of times the frame has loaded a document. */
  let loads = $state(0);

  const viewport = $derived(
    /** @type {PreviewViewportSettings} */ ({ ...saved, ...resizing?.size }),
  );
  const availableWidth = $derived(stageWidth - HANDLE_SIZE * 2);
  const availableHeight = $derived(stageHeight - HANDLE_SIZE);
  const scale = $derived(
    resizing?.scale ?? getScale({ ...viewport, availableWidth, availableHeight }),
  );
  const frame = $derived(getFrameSize({ ...viewport, scale, availableHeight }));

  /**
   * Documents of the frame whose scrollbars have been hidden.
   * @type {WeakSet<HTMLElement>}
   */
  const hiddenScrollbars = new WeakSet();

  // Hide the scrollbars of a narrow frame, as those of a phone or tablet don’t take space. This
  // also runs once the frame has loaded, which may be after the mode has been turned on
  $effect(() => {
    void loads;

    const root = clip?.querySelector('iframe')?.contentDocument?.documentElement;
    const hide = active && viewport.width < HIDDEN_SCROLLBAR_WIDTH;

    /* v8 ignore next 3 -- the frame is in the DOM, with a document unless it’s cross-origin */
    if (!root) {
      return;
    }

    if (hide) {
      root.style.scrollbarWidth = 'none';
      hiddenScrollbars.add(root);
    } else if (hiddenScrollbars.has(root)) {
      root.style.removeProperty('scrollbar-width');
    }
  });

  /**
   * Resize the frame, without saving the size yet.
   * @param {{ width?: number, height?: number }} changes New dimensions of what has changed.
   */
  const resize = (changes) => {
    const { width, height } = viewport;

    resizing = { scale, size: { width, height, ...changes } };
  };

  /**
   * Save the size once it’s settled, if it has changed.
   */
  const endResize = () => {
    if (resizing) {
      const { size } = resizing;

      resizing = undefined;

      if (size.width !== saved.width || size.height !== saved.height) {
        updatePreviewViewport(sizes, size);
      }
    }
  };
</script>

<div role="none" class={['viewport', { active }]}>
  {#if active}
    <PreviewSizeBar
      {sizes}
      {viewport}
      onChange={(changes) => {
        updatePreviewViewport(sizes, changes);
      }}
    />
  {/if}
  <div role="none" class="stage" bind:clientWidth={stageWidth} bind:clientHeight={stageHeight}>
    <div role="none" class="area">
      <div
        role="none"
        id="{id}-frame"
        class="clip"
        style:width={active ? `${frame.scaledWidth}px` : undefined}
        style:height={active ? `${frame.scaledHeight}px` : undefined}
        style:--frame-width="{frame.width}px"
        style:--frame-height="{frame.height}px"
        style:--frame-scale={scale}
        bind:this={clip}
        onloadcapture={() => {
          loads += 1;
        }}
      >
        {@render children()}
      </div>
      {#if active}
        <PreviewResizeHandles
          controls="{id}-frame"
          width={frame.width}
          height={frame.height}
          {scale}
          {availableWidth}
          onResize={resize}
          onResizeEnd={endResize}
        />
      {/if}
    </div>
  </div>
</div>

<style>
  .viewport,
  .stage,
  .area,
  .clip {
    display: contents;
  }

  .active {
    display: flex;
    flex-direction: column;
    height: 100%;
    /* Keep the width of a large frame from stretching the pane, which scrolls instead */
    contain: inline-size;

    .stage {
      display: block;
      flex: auto;
      overflow: auto;
      min-height: 0;
      background-color: var(--sui-color-background-secondary);
    }

    .area {
      display: block;
      position: relative;
      /* Centered with auto margins, so no edge is out of reach when the frame is larger */
      width: max-content;
      margin-inline: auto;
      padding: 0 12px 12px;
    }

    .clip {
      display: block;
      overflow: clip;
      /* The frame is scaled from its top left corner, whatever the direction */
      direction: ltr;
      background-color: var(--sui-color-background);
      box-shadow: 0 0 0 1px var(--sui-control-border-color);

      > :global(:is(iframe, .frame-host)) {
        width: var(--frame-width);
        height: var(--frame-height);
        transform: scale(var(--frame-scale));
        transform-origin: top left;
      }
    }
  }
</style>
