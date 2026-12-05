<!--
  @component
  A dialog adding an entry collection, a file collection, a file of a file collection or a singleton
  to the configuration: its name, label, and the folder or file its content is stored in.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { TextInput } from '@sveltia/ui';

  import AddItemDialog from '$lib/components/admin/config-editor/add-item-dialog.svelte';
  import { normalizeEnteredPath } from '$lib/services/config/editor/locator';

  /**
   * @import { CollectionItemKind } from '$lib/services/config/editor/collections';
   */

  /**
   * @typedef {object} Props
   * @property {boolean} open Whether the dialog is open.
   * @property {Exclude<CollectionItemKind, 'divider'> | 'collection_file'} kind Kind of the item
   * to add.
   * @property {(name: string) => 'empty' | 'invalid' | 'taken' | undefined} checkName Function
   * telling what’s wrong with the name entered, if anything.
   * @property {(item: { name: string, label: string, path: string }) => void} onAdd Function
   * called with what the user has entered.
   */

  /** @type {Props} */
  let { open = $bindable(), kind, checkName, onAdd } = $props();

  let path = $state('');

  const normalizedPath = $derived(normalizeEnteredPath(path));
  const formId = $props.id();
</script>

<AddItemDialog
  bind:open
  title={_(`config_editor.add_dialog_title.${kind}`)}
  {checkName}
  valid={!!normalizedPath}
  onAdd={({ name, label }) => {
    onAdd({ name, label, path: /** @type {string} */ (normalizedPath) });
  }}
  onReset={() => {
    path = '';
  }}
>
  {#snippet children({ submitted })}
    <div role="none" class="field">
      <label for="{formId}-path">
        {_(kind === 'entry' ? 'config_editor.folder' : 'config_editor.file')}
      </label>
      <TextInput
        id="{formId}-path"
        bind:value={path}
        flex
        spellcheck="false"
        invalid={submitted && !normalizedPath}
        aria-errormessage={submitted && !normalizedPath ? `${formId}-path-error` : undefined}
      />
      {#if submitted && !normalizedPath}
        <div role="alert" id="{formId}-path-error" class="error">
          {_('config_editor.path_error')}
        </div>
      {/if}
    </div>
  {/snippet}
</AddItemDialog>
