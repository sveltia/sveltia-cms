<!--
  @component
  Ask for a name and save the entry open in the editor as an entry template, replacing the template
  with the same name if there is one. The entry itself isn’t saved or changed. The progress and any
  error are reported with a toast.
-->
<script>
  // cspell:words Unsavable

  import { _ } from '@sveltia/i18n';
  import { Alert, Toast } from '@sveltia/ui';
  import { tick } from 'svelte';

  import NameInputDialog from '$lib/components/common/name-input-dialog.svelte';
  import { runCommit } from '$lib/services/backends/commit-prompt';
  import { getErrorMessage } from '$lib/services/backends/git/shared/errors';
  import { getFileDrafts } from '$lib/services/contents/draft/file-drafts';
  import { hasHeldValues } from '$lib/services/contents/draft/held-values';
  import { getEntryDraftContext } from '$lib/services/contents/draft/state.svelte';
  import {
    findEntryTemplateByLabel,
    hasUnsavableTemplateReferences,
    saveEntryTemplate,
  } from '$lib/services/contents/templates/save';

  /**
   * @import { EntryDraft } from '$lib/types/private';
   */

  /**
   * @typedef {object} Props
   * @property {boolean} [open] Whether the dialog is open.
   * @property {boolean} [saving] Whether the template is being saved.
   * @property {() => void} onClose Function called once the dialog is closed, and again once the
   * template is saved if the focus has been lost meanwhile, to move it back to the menu button.
   */

  const entryDraft = getEntryDraftContext();

  /** @type {Props} */
  let { open = $bindable(false), saving = $bindable(false), onClose } = $props();

  let name = $state('');
  let showSavedToast = $state(false);
  let showErrorToast = $state(false);
  let errorMessage = $state('');

  const trimmedName = $derived(name.trim());
  const collectionName = $derived(entryDraft.current?.collectionName);
  const existingTemplate = $derived(
    collectionName && trimmedName
      ? findEntryTemplateByLabel(collectionName, trimmedName)
      : undefined,
  );
  // A template only takes the values, which a change held back by the rich text editor isn’t in
  const hasHeldChange = $derived(
    !!entryDraft.current &&
      getFileDrafts(entryDraft.current).some(({ draft }) => hasHeldValues(draft)),
  );
  const notes = $derived([
    ...(existingTemplate ? [_('template_replace_note')] : []),
    // Looking for the files takes a moment, so it’s only done while the dialog is open
    ...(open && entryDraft.current && hasUnsavableTemplateReferences(entryDraft.current)
      ? [_('template_assets_note')]
      : []),
    ...(open && hasHeldChange ? [_('template_held_note')] : []),
  ]);

  /**
   * Save the entry as a template.
   */
  const save = async () => {
    // The dialog is only offered while an entry is open
    const draft = /** @type {EntryDraft} */ (entryDraft.current);
    const label = trimmedName;

    saving = true;

    const { ok, cancelled, error } = await runCommit(() => saveEntryTemplate({ draft, label }));

    saving = false;

    if (ok) {
      showSavedToast = true;
    } else if (!cancelled) {
      // A cancellation at the commit message prompt is neither a success nor a failure
      errorMessage = getErrorMessage(error, 'saving_template_failed');
      showErrorToast = true;
    }

    // The menu button was disabled while saving, so it may not have taken the focus back
    await tick();

    if (document.activeElement === document.body) {
      onClose();
    }
  };

  // Reset the input whenever the dialog is opened
  $effect(() => {
    if (open) {
      name = '';
    }
  });
</script>

<NameInputDialog
  title={_('save_entry_as_template')}
  bind:open
  okLabel={_(existingTemplate ? 'replace' : 'save')}
  okDisabled={!trimmedName}
  onOk={() => {
    save();
  }}
  {onClose}
  description={_('enter_template_name')}
  bind:value={name}
  ariaLabel={_('template_name')}
  note={notes.length ? notes : undefined}
/>

<Toast show={saving} duration={0}>
  <Alert status="info">{_('saving')}</Alert>
</Toast>

<Toast bind:show={showSavedToast}>
  <Alert status="success">{_('template_saved')}</Alert>
</Toast>

<Toast bind:show={showErrorToast}>
  <Alert status="error">{errorMessage}</Alert>
</Toast>
