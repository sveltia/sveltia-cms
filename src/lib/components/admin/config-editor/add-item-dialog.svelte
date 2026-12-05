<!--
  @component
  A dialog adding an item to the configuration, e.g. a collection or a field: its name and label,
  followed by any input of its own the item needs. What’s wrong with the entered values is shown
  once Add is clicked, which keeps the dialog open until it’s fixed.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Dialog, TextInput } from '@sveltia/ui';

  /**
   * @import { Snippet } from 'svelte';
   */

  /**
   * @typedef {object} Props
   * @property {boolean} open Whether the dialog is open.
   * @property {string} title Title of the dialog.
   * @property {(name: string) => 'empty' | 'invalid' | 'taken' | undefined} checkName Function
   * telling what’s wrong with the name entered, if anything.
   * @property {string} [invalidNameKey] Key of the message telling the name has an invalid form,
   * under `config_editor.name_error`.
   * @property {boolean} [valid] Whether the item’s own inputs have valid values.
   * @property {(item: { name: string, label: string }) => void} onAdd Function called with the
   * name and label entered, once Add is clicked and everything is valid.
   * @property {() => void} [onReset] Function called once the dialog has closed, to empty the
   * item’s own inputs.
   * @property {Snippet<[{ submitted: boolean }]>} [children] The item’s own inputs, each in a
   * `.field` element, which show what’s wrong once Add has been clicked.
   */

  /** @type {Props} */
  let {
    open = $bindable(),
    title,
    checkName,
    invalidNameKey = 'invalid',
    valid = true,
    onAdd,
    onReset,
    children,
  } = $props();

  let name = $state('');
  let label = $state('');
  let submitted = $state(false);

  const nameError = $derived(checkName(name.trim()));
  const formId = $props.id();

  /**
   * Empty the fields once the dialog has closed, so it starts afresh next time. It’s called after
   * `onOk`, which reads them.
   */
  const reset = () => {
    name = '';
    label = '';
    submitted = false;
    onReset?.();
  };
</script>

<Dialog
  bind:open
  {title}
  okLabel={_('add')}
  okDisabled={submitted && (!!nameError || !valid)}
  onBeforeOk={() => {
    submitted = true;

    // Keep the dialog open to show what’s wrong
    return !nameError && valid;
  }}
  onOk={() => {
    onAdd({ name: name.trim(), label: label.trim() });
  }}
  onClose={reset}
>
  <div role="none" class="fields">
    <div role="none" class="field">
      <label for="{formId}-name">{_('config_editor.name')}</label>
      <TextInput
        id="{formId}-name"
        bind:value={name}
        flex
        spellcheck="false"
        invalid={submitted && !!nameError}
        aria-errormessage={submitted && nameError ? `${formId}-name-error` : undefined}
      />
      {#if submitted && nameError}
        <div role="alert" id="{formId}-name-error" class="error">
          {_(`config_editor.name_error.${nameError === 'invalid' ? invalidNameKey : nameError}`)}
        </div>
      {/if}
    </div>
    <div role="none" class="field">
      <label for="{formId}-label">{_('config_editor.label')}</label>
      <TextInput id="{formId}-label" bind:value={label} flex />
    </div>
    {@render children?.({ submitted })}
  </div>
</Dialog>

<style>
  .fields {
    display: flex;
    flex-direction: column;
    gap: 16px;

    /* The item’s own inputs are rendered by the component using the dialog */
    :global(.field) {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }

    :global(.error) {
      color: var(--sui-error-foreground-color);
      font-size: var(--sui-font-size-small);
    }
  }
</style>
