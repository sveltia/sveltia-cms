<!--
  @component
  Layout of a panel to create an image: an image or video, scaled to fit the height left, with a row
  of buttons below it.
-->
<script>
  /**
   * @import { Snippet } from 'svelte';
   */

  /**
   * @typedef {object} Props
   * @property {Snippet} children Image or video.
   * @property {Snippet} buttons Buttons.
   */

  /** @type {Props} */
  let { children, buttons } = $props();
</script>

<div role="none" class="wrapper">
  <div role="none" class="stage">
    {@render children()}
  </div>
  <div role="none" class="buttons">
    {@render buttons()}
  </div>
</div>

<style>
  .wrapper {
    display: flex;
    flex-direction: column;
    gap: 16px;
    height: 100%;
  }

  .stage {
    position: relative;
    flex: auto;
    min-height: 120px;

    > :global(:is(img, video)) {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      object-fit: contain;
    }
  }

  .buttons {
    flex: none;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: 8px;
  }
</style>
