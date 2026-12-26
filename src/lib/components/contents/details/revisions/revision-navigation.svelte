<!--
  @component
  The controls at the top of the Revisions dialog: the buttons and slider that choose the revisions
  to compare, and the view options.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Button, Icon, Slider, Switch } from '@sveltia/ui';

  /**
   * @typedef {object} Props
   * @property {number} lastIndex Index of the newest revision.
   * @property {number} index Index of the revision shown, compared with the previous one.
   * @property {number} previousIndex Index of the one it’s compared with, which isn’t always the
   * one before it, or `-1` if there is none.
   * @property {[number, number]} values Indexes of the revisions shown when comparing any two.
   * @property {boolean} compareTwo Whether to compare any two revisions.
   * @property {boolean} showUnchanged Whether to show the fields that haven’t changed.
   */

  /** @type {Props} */
  let {
    lastIndex,
    index = $bindable(),
    previousIndex,
    values = $bindable(),
    compareTwo = $bindable(),
    showUnchanged = $bindable(),
  } = $props();

  /**
   * Switch between comparing a revision with the one before it and comparing any two, keeping the
   * revisions shown.
   * @param {boolean} checked Whether to compare any two.
   */
  const setCompareTwo = (checked) => {
    if (checked) {
      values = [Math.max(0, previousIndex), Math.max(index, Math.min(1, lastIndex))];
    } else {
      [, index] = values;
    }

    compareTwo = checked;
  };
</script>

<div role="none" class="header">
  {#if lastIndex > 0}
    <div role="none" class="navigation">
      {#if !compareTwo}
        <Button
          variant="tertiary"
          label={_('entry_sidebar.revisions.previous')}
          disabled={index <= 0}
          onclick={() => {
            index -= 1;
          }}
        >
          {#snippet startIcon()}
            <Icon name="chevron_left" />
          {/snippet}
        </Button>
      {/if}
      <div role="none" class="slider">
        {#if compareTwo}
          <Slider
            min={0}
            max={lastIndex}
            step={1}
            bind:values
            sliderLabels={[_('entry_sidebar.revisions.from'), _('entry_sidebar.revisions.to')]}
          />
        {:else}
          <Slider
            min={0}
            max={lastIndex}
            step={1}
            bind:value={index}
            sliderLabel={_('entry_sidebar.revisions.slider_label')}
          />
        {/if}
      </div>
      {#if !compareTwo}
        <Button
          variant="tertiary"
          label={_('entry_sidebar.revisions.next')}
          disabled={index >= lastIndex}
          onclick={() => {
            index += 1;
          }}
        >
          {#snippet endIcon()}
            <Icon name="chevron_right" />
          {/snippet}
        </Button>
      {/if}
    </div>
  {/if}
  <div role="none" class="options">
    {#if lastIndex > 0}
      <Switch
        label={_('entry_sidebar.revisions.compare_two')}
        bind:checked={() => compareTwo, setCompareTwo}
      />
    {/if}
    <Switch label={_('entry_sidebar.revisions.show_unchanged')} bind:checked={showUnchanged} />
  </div>
</div>

<style>
  .header {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin-bottom: 16px;
  }

  .navigation {
    display: flex;
    align-items: center;
    gap: 16px;
  }

  .slider {
    flex: auto;
    min-width: 0;
    /* Fill the row rather than take the fixed default width, which would overlap the Next button
    on a narrow screen */
    --sui-slider-base-width: 100%;

    :global(.sui.slider) {
      display: block;
    }
  }

  .options {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 16px;
  }
</style>
