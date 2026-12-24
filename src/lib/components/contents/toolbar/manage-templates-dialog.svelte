<!--
  @component
  List the entry templates of a collection, so they can be renamed or deleted.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Alert, Button, ConfirmationDialog, Dialog, TruncatedText } from '@sveltia/ui';
  import { tick } from 'svelte';

  import NameInputDialog from '$lib/components/common/name-input-dialog.svelte';
  import { runCommit } from '$lib/services/backends/commit-prompt';
  import { getErrorMessage } from '$lib/services/backends/git/shared/errors';
  import { getEntryTemplates } from '$lib/services/contents/templates';
  import {
    deleteEntryTemplate,
    findEntryTemplateByLabel,
    renameEntryTemplate,
  } from '$lib/services/contents/templates/save';

  /**
   * @import { EntryTemplate } from '$lib/types/private';
   */

  /**
   * @typedef {object} Props
   * @property {boolean} [open] Whether the dialog is open.
   * @property {string} collectionName Collection name.
   * @property {string} [defaultTemplate] ID of the collection’s default template.
   * @property {() => void} onClose Function called once the dialog is closed.
   */

  /** @type {Props} */
  let { open = $bindable(false), collectionName, defaultTemplate = undefined, onClose } = $props();

  const templates = $derived(getEntryTemplates(collectionName));

  /** Whether a template is being renamed or deleted. */
  let busy = $state(false);
  let errorMessage = $state('');
  let showRenameDialog = $state(false);
  let showDeleteDialog = $state(false);
  /**
   * The template being renamed or deleted. It’s kept once done, so the dialog text doesn’t change
   * while it’s closing.
   * @type {EntryTemplate | undefined}
   */
  let target = $state.raw();
  let newName = $state('');
  /** Whether the name has been typed in, before which an empty name isn’t reported. */
  let nameEdited = $state(false);
  /** @type {HTMLElement | undefined} */
  let content = $state();

  const trimmedName = $derived(newName.trim());
  const nameError = $derived.by(() => {
    if (!target) {
      return undefined;
    }

    if (!trimmedName) {
      return 'empty';
    }

    const other = findEntryTemplateByLabel(collectionName, trimmedName);

    return other && other.id !== target.id ? 'duplicate' : undefined;
  });
  const showNameError = $derived(!!nameError && (nameEdited || nameError === 'duplicate'));

  /**
   * Move the focus to a button of the given template, or to the empty state if there is none left.
   * @param {string | undefined} id Template ID.
   * @param {'rename' | 'delete'} action Button to focus.
   */
  const focusTemplate = async (id, action) => {
    await tick();

    const selector = id
      ? `[data-id="${CSS.escape(id)}"] [data-action="${action}"]`
      : '[data-empty]';

    /** @type {HTMLElement | null | undefined} */ (content?.querySelector(selector))?.focus();
  };

  /**
   * Run a change to the templates, showing any error.
   * @param {() => Promise<void>} action Change.
   * @param {string} errorKey I18n key of the message for a failure.
   * @returns {Promise<boolean>} Whether it has succeeded.
   */
  const run = async (action, errorKey) => {
    busy = true;
    errorMessage = '';

    const { ok, cancelled, error } = await runCommit(action);

    busy = false;

    // A cancellation at the commit message prompt isn’t a failure
    if (!ok && !cancelled) {
      errorMessage = getErrorMessage(error, errorKey);
    }

    return ok;
  };

  /**
   * Rename the template.
   */
  const rename = async () => {
    const template = /** @type {EntryTemplate} */ (target);
    const label = trimmedName;

    await run(() => renameEntryTemplate({ template, label }), 'renaming_template_failed');
    // The ID stays the same, though the template may have moved in the list, sorted by name
    await focusTemplate(template.id, 'rename');
  };

  /**
   * Delete the template.
   */
  const remove = async () => {
    const template = /** @type {EntryTemplate} */ (target);
    const index = templates.findIndex(({ id }) => id === template.id);
    const ok = await run(() => deleteEntryTemplate(template), 'deleting_template_failed');

    if (ok) {
      // Move on to the next template, or the previous one if the last one was deleted
      await focusTemplate(templates[Math.min(index, templates.length - 1)]?.id, 'rename');
    } else {
      await focusTemplate(template.id, 'delete');
    }
  };

  // Forget the last error whenever the dialog is opened
  $effect(() => {
    if (open) {
      errorMessage = '';
    }
  });
</script>

<Dialog
  title={_('manage_templates_title')}
  bind:open
  size="small"
  showOk={false}
  cancelLabel={_('close')}
  cancelDisabled={busy}
  {onClose}
>
  <div role="none" bind:this={content}>
    {#if errorMessage}
      <Alert status="error">{errorMessage}</Alert>
    {/if}
    {#if templates.length}
      <ul aria-label={_('manage_templates_title')}>
        {#each templates as template (template.id)}
          <li data-id={template.id}>
            <span role="none" class="label" dir="auto">
              <TruncatedText>{template.label}</TruncatedText>
            </span>
            <Button
              variant="ghost"
              size="small"
              label={_('rename')}
              aria-label={_('rename_x', { values: { name: template.label } })}
              data-action="rename"
              disabled={busy}
              onclick={() => {
                target = template;
                newName = template.label;
                nameEdited = false;
                showRenameDialog = true;
              }}
            />
            <Button
              variant="ghost"
              size="small"
              label={_('delete')}
              aria-label={_('delete_template_x', { values: { name: template.label } })}
              data-action="delete"
              disabled={busy}
              onclick={() => {
                target = template;
                showDeleteDialog = true;
              }}
            />
          </li>
        {/each}
      </ul>
    {:else}
      <p data-empty tabindex="-1">{_('no_templates')}</p>
    {/if}
  </div>
</Dialog>

<NameInputDialog
  title={_('rename_x', { values: { name: target?.label ?? '' } })}
  bind:open={showRenameDialog}
  okLabel={_('rename')}
  okDisabled={!!nameError || trimmedName === target?.label}
  onOk={() => {
    rename();
  }}
  description={_('enter_template_name')}
  bind:value={newName}
  ariaLabel={_('template_name')}
  oninput={() => {
    nameEdited = true;
  }}
  error={showNameError ? _(`template_name_error.${nameError}`) : undefined}
/>

<ConfirmationDialog
  bind:open={showDeleteDialog}
  title={_('delete_template')}
  okLabel={_('delete')}
  onOk={() => {
    remove();
  }}
>
  {_('confirm_deleting_template', { values: { name: target?.label ?? '' } })}
  {#if target && target.id === defaultTemplate}
    {_('confirm_deleting_default_template')}
  {/if}
</ConfirmationDialog>

<style>
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  li {
    display: flex;
    align-items: center;
    gap: 4px;
  }

  .label {
    flex: auto;
    min-width: 0;
  }

  p {
    margin: 0;
  }
</style>
