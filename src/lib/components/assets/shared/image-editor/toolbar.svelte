<!--
  @component
  Floating toolbar of the image editor, with the aspect ratio and size of the image.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Button, Divider, Icon, NumberInput, Option, Select } from '@sveltia/ui';

  import { ASPECT_RATIOS, FREEFORM } from '$lib/services/assets/image-editor/editor.svelte';

  /**
   * @import { MediaDimensions } from '$lib/types/private';
   * @import { ImageEditor } from '$lib/services/assets/image-editor/editor.svelte';
   */

  /**
   * @typedef {object} Props
   * @property {ImageEditor} editor Image editor.
   * @property {number} [height] Height of the toolbar, to be bound.
   */

  /** @type {Props} */
  let { editor, height = $bindable(0) } = $props();

  // The text boxes have values of their own, as the size only changes once the user has finished
  // typing: it would otherwise go through 8 and 80 on the way to 800
  /** @type {{ width: number | undefined, height: number | undefined }} */
  const size = $derived.by(() => {
    const values = $state({ width: editor.width, height: editor.height });

    return values;
  });
</script>

{#snippet sizeInput(/** @type {keyof MediaDimensions} */ key)}
  <NumberInput
    bind:value={size[key]}
    min={1}
    step={-1}
    fractional={false}
    aria-label={_(`image_editor.${key}`)}
    onchange={() => {
      editor.setSize({ [key]: size[key] });
      // Show the size actually given, as the number may be too large or empty
      size[key] = editor[key];
    }}
  />
{/snippet}

<div
  role="group"
  class="toolbar"
  aria-label={_('image_editor.tools')}
  bind:offsetHeight={
    null,
    (value) => {
      height = /** @type {number} */ (value);
    }
  }
>
  <Select
    aria-label={_('image_editor.aspect_ratio')}
    filterThreshold={-1}
    position="top-left"
    bind:value={() => editor.aspectRatio, (value) => editor.setAspectRatio(value)}
  >
    <Option value={FREEFORM} label={_('image_editor.freeform')} />
    {#each ASPECT_RATIOS as ratio (ratio)}
      <Option value={ratio} label={ratio} />
    {/each}
  </Select>
  <div role="none" class="size">
    {@render sizeInput('width')}
    <Button
      variant="ghost"
      iconic
      aria-label={_('image_editor.swap')}
      tooltip={_('image_editor.swap')}
      onclick={() => {
        editor.swap();
      }}
    >
      {#snippet startIcon()}
        <Icon name="swap_horiz" />
      {/snippet}
    </Button>
    {@render sizeInput('height')}
    <Button
      variant="ghost"
      iconic
      aria-label={_('image_editor.lock_ratio')}
      tooltip={_('image_editor.lock_ratio')}
      pressed={editor.locked}
      onclick={() => {
        editor.toggleLock();
      }}
    >
      {#snippet startIcon()}
        <Icon name={editor.locked ? 'lock' : 'lock_open'} />
      {/snippet}
    </Button>
  </div>
  <Divider orientation="vertical" />
  <Button
    variant="ghost"
    iconic
    aria-label={_('image_editor.reset')}
    tooltip={_('image_editor.reset')}
    disabled={!editor.modified}
    onclick={() => {
      editor.reset();
    }}
  >
    {#snippet startIcon()}
      <Icon name="restart_alt" />
    {/snippet}
  </Button>
  <Button
    variant="secondary"
    label={_('image_editor.crop')}
    disabled={!editor.adjusted}
    onclick={() => {
      editor.applyCrop();
    }}
  >
    {#snippet startIcon()}
      <Icon name="crop" />
    {/snippet}
  </Button>
</div>

<style>
  .toolbar {
    position: absolute;
    inset-block-end: 12px;
    inset-inline-start: 50%;
    translate: -50%;
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    align-items: center;
    gap: 4px;
    border-radius: 8px;
    padding: 4px 8px;
    width: max-content;
    max-width: calc(100% - 16px);
    background-color: var(--sui-color-background-secondary);
    box-shadow: 0 4px 12px var(--sui-popup-shadow-color);
    --sui-textbox-singleline-min-width: 0;
    --sui-number-input-min-width: 0;

    &:dir(rtl) {
      translate: 50%;
    }

    :global(.number-input) {
      width: 72px;
    }

    :global(.divider) {
      align-self: stretch;
      height: auto;
    }

    :global(.select) {
      width: 112px;
      min-width: 0;
    }
  }

  .size {
    display: flex;
    align-items: center;
    gap: 4px;
  }

  /* Two lines rather than three: the size goes below the rest */
  @media (width < 768px) {
    .toolbar :global(.divider) {
      display: none;
    }

    .toolbar :global(.select) {
      width: 128px;
    }

    .size {
      order: 1;
    }
  }
</style>
