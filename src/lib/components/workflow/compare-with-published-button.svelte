<!--
  @component
  Button to open the Revisions dialog on the saved draft of an unpublished entry, next to the
  published version it changes, so a reviewer sees which fields differ, as the editor labels them,
  rather than a line diff of the file. It loads the history of the entry and the dialog first, and
  reports a failure with a toast.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Alert, Button, Toast } from '@sveltia/ui';

  import RevisionsLauncher from '$lib/components/contents/details/revisions/revisions-launcher.svelte';
  import { getEntryDraftContext } from '$lib/services/contents/draft/state.svelte';
  import { fetchEntryHistory } from '$lib/services/contents/entry/history';

  /**
   * @import { Entry, EntryDraft } from '$lib/types/private';
   */

  /**
   * @typedef {object} Props
   * @property {'link' | 'tertiary'} [variant] Button variant.
   */

  /** @type {Props} */
  let { variant = 'link' } = $props();

  const entryDraft = getEntryDraftContext();

  /** @type {RevisionsLauncher | undefined} */
  let revisionsLauncher = $state();
  let loading = $state(false);
  let showErrorToast = $state(false);

  /**
   * Open the Revisions dialog on the saved draft next to the published version, loading the history
   * of the entry and the dialog first.
   */
  const compare = async () => {
    const { collection, fields, originalEntry } = /** @type {EntryDraft} */ (entryDraft.current);

    loading = true;

    try {
      const result = await fetchEntryHistory(/** @type {Entry} */ (originalEntry), {
        collection,
        fields,
      });

      // Without a history, e.g. with a backend that can’t list commits, there’s no published
      // version to compare with, and the dialog would have nothing to show
      if (result.error || !result.commits.some((commit) => !commit.unpublished)) {
        throw new Error('Failed to fetch the history');
      }

      if (
        !(await /** @type {RevisionsLauncher} */ (revisionsLauncher).open({
          commits: result.commits,
          showDraft: true,
        }))
      ) {
        throw new Error('Failed to open the Revisions dialog');
      }
    } catch (ex) {
      // eslint-disable-next-line no-console
      console.error(ex);
      showErrorToast = true;
    } finally {
      loading = false;
    }
  };
</script>

<Button
  {variant}
  label={_('workflow.compare_with_published')}
  disabled={loading}
  aria-haspopup="dialog"
  onclick={compare}
/>

<RevisionsLauncher bind:this={revisionsLauncher} />

<Toast bind:show={showErrorToast}>
  <Alert status="error">{_('entry_sidebar.history.fetch_failed')}</Alert>
</Toast>
