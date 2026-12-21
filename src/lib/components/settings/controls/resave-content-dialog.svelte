<!--
  @component
  Implement the dialog for re-saving all the content with the current configuration. It shows how
  many files would change in each collection before anything is committed.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Alert, Dialog } from '@sveltia/ui';
  import { untrack } from 'svelte';

  import { runCommit } from '$lib/services/backends/commit-prompt';
  import { previewResave, resaveContent } from '$lib/services/contents/resave';
  import { createLatestGuard } from '$lib/services/utils/scheduling';

  /**
   * @import { ResavePlan } from '$lib/services/contents/resave';
   */

  /**
   * @typedef {object} Props
   * @property {boolean} [open] Whether to open the dialog. Bindable.
   */

  /** @type {Props} */
  let { open = $bindable(false) } = $props();

  /** @type {ResavePlan | undefined} */
  let plan = $state.raw();
  let checkFailed = $state(false);
  let saveFailed = $state(false);
  let saving = $state(false);

  const nextCheck = createLatestGuard();

  /**
   * Work out what would change, discarding the result if the dialog has been reopened meanwhile.
   */
  const check = async () => {
    const isLatest = nextCheck.next();

    plan = undefined;
    checkFailed = false;
    saveFailed = false;

    try {
      const result = await previewResave();

      if (isLatest()) {
        plan = result;
      }
    } catch (ex) {
      // eslint-disable-next-line no-console
      console.error(ex);

      if (isLatest()) {
        checkFailed = true;
      }
    }
  };

  /**
   * Commit the changes, keeping the dialog open if it fails.
   * @returns {Promise<boolean>} Whether the dialog can be closed.
   */
  const save = async () => {
    saveFailed = false;
    saving = true;

    const { ok, cancelled, result } = await runCommit(resaveContent);

    saving = false;
    saveFailed = !ok && !cancelled;

    // Nothing was left to save, e.g. someone else has done it: say so rather than just closing
    if (ok && !result) {
      check();

      return false;
    }

    return ok;
  };

  $effect(() => {
    if (open) {
      untrack(check);
    }
  });
</script>

<Dialog
  bind:open
  title={_('prefs.developer.resave.button_label')}
  okLabel={_('prefs.developer.resave.confirm_button')}
  okDisabled={!plan?.fileCount}
  cancelDisabled={saving}
  escapeDismiss={!saving}
  onBeforeOk={save}
>
  {#if checkFailed}
    <Alert status="error">{_('prefs.developer.resave.check_failed')}</Alert>
  {:else if !plan}
    <p role="status">{_('prefs.developer.resave.checking')}</p>
  {:else}
    <p role="status">
      {plan.fileCount
        ? _('prefs.developer.resave.summary', { values: { count: plan.fileCount } })
        : _('prefs.developer.resave.nothing')}
    </p>
    {#if plan.collections.length}
      <ul>
        {#each plan.collections as { name, label, count } (name)}
          <li>{label}: {count}</li>
        {/each}
      </ul>
    {/if}
    {#if plan.failedPaths.length}
      <Alert status="warning">
        {_('prefs.developer.resave.failed', { values: { count: plan.failedPaths.length } })}
      </Alert>
    {/if}
    {#if saveFailed}
      <Alert status="error">{_('prefs.developer.resave.save_failed')}</Alert>
    {/if}
  {/if}
</Dialog>

<style>
  p {
    margin-top: 0;
  }
</style>
