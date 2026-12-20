<!--
  @component
  The built-in More Tag component in the rich text editor, a divider like that of WordPress, showing
  where the excerpt of the entry ends. It can be focused and removed with the Backspace or Delete
  key.
  @see https://wordpress.com/support/wordpress-editor/blocks/more-block/
-->
<script>
  import { onMount } from 'svelte';
  import { on } from 'svelte/events';

  import { handleComponentBlockKeyDown } from '$lib/services/contents/fields/rich-text/components/keyboard';
  import { followReadonly } from '$lib/services/contents/fields/rich-text/components/utils';

  /**
   * @typedef {object} Props
   * @property {string} componentName Rich text editor component name.
   * @property {string} label Component label.
   * @property {(event: CustomEvent) => void} [onChange] Custom `change` event handler.
   */

  /** @type {Props} */
  let { componentName, label, onChange = () => undefined } = $props();

  /** @type {HTMLElement | undefined} */
  let wrapper = $state();
  /**
   * Whether the rich text field this component is in can’t be edited. It’s looked up through the
   * DOM.
   */
  let readonly = $state(false);

  /**
   * Get the wrapper element.
   * @returns {HTMLElement | undefined} Wrapper.
   */
  export const getElement = () => wrapper;

  onMount(() => {
    const stopFollowingReadonly = followReadonly(wrapper, (value) => {
      readonly = value;
    });

    // Added with `on()` in the bubble phase so it runs after the delegated listeners, like the
    // block component’s one
    const removeListener = on(/** @type {HTMLElement} */ (wrapper), 'keydown', (event) => {
      handleComponentBlockKeyDown(event, {
        wrapper,
        readonly,
        removeKeys: ['Backspace', 'Delete'],
        /**
         * Remove the divider.
         * @returns {void}
         */
        onRemove: () => onChange(new CustomEvent('remove')),
      });
    });

    return () => {
      removeListener();
      stopFollowingReadonly();
    };
  });
</script>

<!-- A focusable island rather than `role="separator"`, which would take a value once focusable -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<div
  bind:this={wrapper}
  role="group"
  class="component more-tag"
  contenteditable="false"
  tabindex="0"
  aria-label={label}
  title={label}
  data-component-name={componentName}
>
  <span class="line" aria-hidden="true">more</span>
</div>

<style>
  .more-tag {
    margin: var(--sui-paragraph-margin) 0;
    border: 1px dashed var(--sui-control-border-color);
    padding: 2px 8px;
    cursor: default;
    -webkit-user-select: none;
    user-select: none;
  }

  /* The editor keeps its selection once it has lost the focus, when there’s nothing to highlight */
  .more-tag:focus,
  :global([data-lexical-editor]:focus) .more-tag:global(.selected) {
    outline: 2px solid var(--sui-focus-ring-color);
    outline-offset: 2px;
  }

  .line {
    display: flex;
    align-items: center;
    gap: 8px;
    color: var(--sui-color-text-secondary);
    font-size: var(--sui-font-size-sm);
    text-transform: uppercase;

    &::before,
    &::after {
      flex: auto;
      border-top: 1px dashed var(--sui-control-border-color);
      content: '';
    }
  }
</style>
