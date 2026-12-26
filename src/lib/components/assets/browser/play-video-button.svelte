<!--
  @component
  Implement a button placed over the preview of a stock video, which shows the duration and plays or
  stops the video. It goes in the `overlay` snippet of `SimpleImageGridItem`.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Icon } from '@sveltia/ui';

  /**
   * @typedef {object} Props
   * @property {string} name Description of the video, used in the accessible name of the button.
   * @property {string} durationLabel Formatted duration. An empty string if it’s unknown.
   * @property {boolean} playing Whether the video is being played.
   * @property {() => void} onToggle Called when the button is clicked.
   */

  /** @type {Props} */
  let { name, durationLabel, playing, onToggle } = $props();
</script>

<button
  type="button"
  class="play-button"
  aria-label={_(playing ? 'stop_x' : 'play_x', { values: { name } })}
  onclick={() => {
    onToggle();
  }}
>
  <Icon name={playing ? 'stop' : 'play_arrow'} />
  {durationLabel}
</button>

<style>
  .play-button {
    position: absolute;
    inset-block-end: 4px;
    inset-inline-start: 4px;
    display: flex;
    align-items: center;
    gap: 2px;
    border-width: 0;
    min-width: 24px;
    min-height: 24px;
    border-radius: var(--sui-control-md-border-radius);
    padding-inline: 2px 6px;
    /* Readable on any poster image */
    background-color: rgb(0 0 0 / 70%);
    color: #fff;
    font-family: inherit;
    font-size: var(--sui-font-size-sm);
    pointer-events: auto;
    cursor: pointer;

    &:hover {
      background-color: rgb(0 0 0 / 90%);
    }

    :global(.icon) {
      font-size: 16px;
    }
  }

  :global(.listbox.list) .play-button {
    inset-block-end: 2px;
    inset-inline-start: 2px;
    padding-inline: 0 2px;
    font-size: 10px;
  }
</style>
