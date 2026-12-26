<!--
  @component
  Opens the Revisions dialog, which lives in the `revisions` chunk, for the entry being edited, and
  tells the user once a revision has been restored. Whatever offers to open it, e.g. the History
  panel or the notice about someone else’s draft, calls `open()`.
-->
<script module>
  /**
   * Options to open the dialog with.
   * @typedef {object} RevisionsLauncherOptions
   * @property {FileCommit[]} commits Commits of the entry’s history, newest first.
   * @property {string} [sha] SHA of the commit to show first.
   * @property {boolean} [showDraft] Whether to show the saved draft of an unpublished entry first.
   */
</script>

<script>
  import { _ } from '@sveltia/i18n';
  import { Alert, Toast } from '@sveltia/ui';

  import { revisionsChunk } from '$lib/services/contents/entry/revisions-loader';

  /**
   * @import { FileCommit } from '$lib/types/private';
   */

  let showDialog = $state(false);
  let showRestoredToast = $state(false);
  /** @type {RevisionsLauncherOptions} */
  let options = $state.raw({ commits: [] });

  const RevisionsDialog = $derived(
    revisionsChunk.loaded.current ? revisionsChunk.get().RevisionsDialog : undefined,
  );

  /**
   * Open the dialog, loading it first.
   * @param {RevisionsLauncherOptions} newOptions Options.
   * @returns {Promise<boolean>} Whether the dialog has been opened. A failure to load it is logged.
   */
  export const open = async (newOptions) => {
    options = newOptions;

    try {
      await revisionsChunk.load();
      showDialog = true;

      return true;
    } catch (ex) {
      // eslint-disable-next-line no-console
      console.error(ex);

      return false;
    }
  };
</script>

{#if RevisionsDialog}
  <RevisionsDialog
    bind:open={showDialog}
    commits={options.commits}
    sha={options.sha}
    showDraft={options.showDraft}
    onRestored={() => {
      showRestoredToast = true;
    }}
  />
{/if}

<Toast bind:show={showRestoredToast}>
  <Alert status="success">{_('entry_sidebar.revisions.restored')}</Alert>
</Toast>
