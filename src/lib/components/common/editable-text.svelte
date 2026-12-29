<!--
  @component
  Show a text value as read-only, with a pencil button to edit it inline. While it’s being edited,
  the value is in a text field with the Done and Cancel buttons: Enter applies the change, and
  Escape cancels it without closing the entry editor.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Button, Icon, TextInput } from '@sveltia/ui';
  import { matchesShortcuts } from '@sveltia/utils/events';
  import { tick } from 'svelte';

  /**
   * @typedef {object} Props
   * @property {string} id ID of the value, which the buttons control.
   * @property {string} value Value to show.
   * @property {string} [initialText] Text to start editing with. Default: the value.
   * @property {boolean} [editing] Whether the value is being edited.
   * @property {string} [text] Text being edited.
   * @property {HTMLInputElement} [inputElement] Text field shown while editing.
   * @property {boolean} [canEdit] Whether the value can be edited, which shows the pencil button.
   * @property {string} [editLabel] Accessible label of the pencil button. Required when the value
   * can be edited.
   * @property {string} [placeholder] Placeholder of the text field.
   * @property {boolean} [readonly] Whether the field is read-only.
   * @property {boolean} [invalid] Whether the value is invalid.
   * @property {boolean} [required] Whether the value is required.
   * @property {boolean} [applyDisabled] Whether to disable the Done button. The Enter key still
   * calls `onApply`, which decides what to do with the text.
   * @property {'ltr' | 'rtl' | 'auto'} [dir] Text direction of the value.
   * @property {string} [ariaLabelledby] ID of the element labelling the value.
   * @property {string} [ariaErrormessage] ID of the element describing an error.
   * @property {(text: string) => number | undefined} [getSelectionEnd] Where the initial
   * selection ends in the text field, e.g. before a file extension. The whole text is selected by
   * default.
   * @property {(text: string) => boolean | void} [onApply] Called with the edited text. Editing
   * ends unless it returns `false`, e.g. when a confirmation is needed first. Required when the
   * value can be edited.
   */

  /** @type {Props} */
  let {
    id,
    value,
    initialText = undefined,
    // No fallback values, so they can be bound to properties that are yet to be set, e.g. in a
    // list of values
    editing = $bindable(),
    text = $bindable(),
    inputElement = $bindable(),
    canEdit = true,
    editLabel = undefined,
    placeholder = undefined,
    readonly = true,
    invalid = false,
    required = false,
    applyDisabled = false,
    dir = 'auto',
    ariaLabelledby = undefined,
    ariaErrormessage = undefined,
    getSelectionEnd = undefined,
    onApply = undefined,
  } = $props();

  /** @type {HTMLElement | undefined} */
  let wrapper = $state();

  /** @type {HTMLButtonElement | undefined} */
  let editButton = $state();
  /** @type {HTMLElement | undefined} */
  let valueElement = $state();

  /**
   * Start editing the value. The text field is focused, with the text selected.
   */
  const startEditing = async () => {
    const initial = initialText ?? value;

    text = initial;
    editing = true;
    await tick();
    inputElement?.focus();
    inputElement?.setSelectionRange(0, getSelectionEnd?.(initial) ?? initial.length);
  };

  /**
   * End editing the value. The text field is gone then, so the focus moves to the pencil button,
   * or to the value when it can no longer be edited, rather than being lost. Nothing is focused
   * when the component is gone, e.g. after the applied change removed it.
   */
  const stopEditing = async () => {
    editing = false;
    await tick();
    (editButton ?? valueElement)?.focus();
  };

  /**
   * Apply the edited text.
   */
  const apply = () => {
    // The text is set as soon as the editing starts
    // `onApply` is given whenever the value can be edited
    const handler = /** @type {(text: string) => boolean | void} */ (onApply);

    if (handler(/** @type {string} */ (text)) !== false) {
      stopEditing();
    }
  };

  /**
   * Get the dialog an element is in. An editor pane is a `<dialog>` as well, which is just a box on
   * the page unless it’s shown as a modal in the preview fullscreen mode.
   * @param {Element | undefined} element Element.
   * @returns {Element | null | undefined} Dialog, if any.
   */
  const getDialog = (element) => element?.closest('dialog:not(.pane-wrapper), dialog:modal');

  /**
   * Cancel the editing with the Escape key, wherever the focus is, as it may have left the text
   * field, e.g. with a click on a blank area. The key is used up, so it doesn’t also close the
   * entry editor.
   * @param {KeyboardEvent} event `keydown` event.
   */
  const onKeyDown = (event) => {
    if (
      editing &&
      !event.defaultPrevented &&
      matchesShortcuts(event, 'Escape') &&
      // A dialog opened meanwhile, such as a confirmation, takes the key itself
      getDialog(/** @type {Element} */ (event.target)) === getDialog(wrapper)
    ) {
      event.preventDefault();
      event.stopPropagation();
      stopEditing();
    }
  };
</script>

<svelte:document onkeydown={onKeyDown} />

<div role="none" class="editable-text" bind:this={wrapper} onkeydown={onKeyDown}>
  {#if editing}
    <TextInput
      {id}
      dir="auto"
      flex
      bind:value={text}
      bind:element={inputElement}
      {placeholder}
      {invalid}
      {required}
      aria-labelledby={ariaLabelledby}
      aria-errormessage={ariaErrormessage}
      onkeydown={(/** @type {KeyboardEvent} */ event) => {
        // Ignore the key while the user is typing with an IME
        if (matchesShortcuts(event, 'Enter')) {
          event.preventDefault();
          event.stopPropagation();
          apply();
        }
      }}
    />
    <Button
      size="small"
      iconic
      disabled={applyDisabled}
      aria-label={_('done')}
      aria-controls={id}
      onclick={() => {
        apply();
      }}
    >
      {#snippet startIcon()}
        <Icon name="check" />
      {/snippet}
    </Button>
    <Button
      size="small"
      iconic
      aria-label={_('cancel')}
      aria-controls={id}
      onclick={() => {
        stopEditing();
      }}
    >
      {#snippet startIcon()}
        <Icon name="close" />
      {/snippet}
    </Button>
  {:else}
    <div
      role="textbox"
      {id}
      tabindex="0"
      class="value selectable-text"
      bind:this={valueElement}
      {dir}
      aria-readonly={readonly}
      aria-invalid={invalid}
      aria-required={required}
      aria-labelledby={ariaLabelledby}
      aria-errormessage={ariaErrormessage}
    >
      {value}
    </div>
    {#if canEdit}
      <Button
        size="small"
        iconic
        aria-label={editLabel}
        aria-controls={id}
        bind:element={editButton}
        onclick={() => {
          startEditing();
        }}
      >
        {#snippet startIcon()}
          <Icon name="edit" />
        {/snippet}
      </Button>
    {/if}
  {/if}
</div>

<style>
  .editable-text {
    display: flex;
    align-items: center;
    gap: 4px;
  }

  .value {
    flex: auto;
    margin: var(--sui-focus-ring-width);
    padding: 4px;
    word-break: break-all;

    &:empty {
      margin: 0;
      padding: 0;
    }
  }
</style>
