<!--
  @component
  A dialog adding an entry collection, a file collection, a file of a file collection, a companion
  file of an entry collection or a singleton to the configuration: its name, label, and the folder
  or file its content is stored in.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { TextInput } from '@sveltia/ui';

  import AddItemDialog from '$lib/components/admin/config-editor/add-item-dialog.svelte';
  import { hasSlugInPath } from '$lib/services/config/editor/companion-files';
  import { normalizeEnteredPath } from '$lib/services/utils/file';

  /**
   * @import { CollectionItemKind } from '$lib/services/config/editor/collections';
   */

  /**
   * @typedef {object} Props
   * @property {boolean} open Whether the dialog is open.
   * @property {Exclude<CollectionItemKind, 'divider'> | 'collection_file' | 'companion_file'} kind
   * Kind of the item to add.
   * @property {(name: string) => 'empty' | 'invalid' | 'taken' | undefined} checkName Function
   * telling what’s wrong with the name entered, if anything.
   * @property {(item: { name: string, label: string, path: string }) => void} onAdd Function
   * called with what the user has entered.
   */

  /** @type {Props} */
  let { open = $bindable(), kind, checkName, onAdd } = $props();

  let path = $state('');

  const companion = $derived(kind === 'companion_file');
  const normalizedPath = $derived.by(() => {
    const normalized = normalizeEnteredPath(path);

    // A companion file’s path is a template with the slug of the entry
    return companion && normalized && !hasSlugInPath(normalized) ? undefined : normalized;
  });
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
        {#if companion}
          {_('config_editor.file_path')}
        {:else}
          {_(kind === 'entry' ? 'config_editor.folder' : 'config_editor.file')}
        {/if}
      </label>
      <TextInput
        id="{formId}-path"
        bind:value={path}
        flex
        spellcheck="false"
        invalid={submitted && !normalizedPath}
        aria-describedby={companion ? `${formId}-path-description` : undefined}
        aria-errormessage={submitted && !normalizedPath ? `${formId}-path-error` : undefined}
      />
      {#if companion}
        <div role="none" id="{formId}-path-description" class="description">
          {_('config_editor.companion_path_description')}
        </div>
      {/if}
      {#if submitted && !normalizedPath}
        <div role="alert" id="{formId}-path-error" class="error">
          {_(companion ? 'config_editor.companion_path_error' : 'config_editor.path_error')}
        </div>
      {/if}
    </div>
  {/snippet}
</AddItemDialog>

<style>
  .description {
    color: var(--sui-color-text-secondary);
    font-size: var(--sui-font-size-sm);
  }
</style>
