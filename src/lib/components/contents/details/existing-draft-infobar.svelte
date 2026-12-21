<!--
  @component
  Notice shown at the top of the entry editor when the entry has unpublished changes that someone
  else saved with Editorial Workflow. The editor opens that draft rather than the published
  version, so the user’s own changes are added to it, and publishing the entry publishes them all.
  Nothing else tells them so. The author of the draft isn’t told, as they know.
-->
<script>
  import { _, locale as appLocale } from '@sveltia/i18n';
  import { Alert, Button, Toast } from '@sveltia/ui';

  import PaneInfobar from '$lib/components/common/pane-infobar.svelte';
  import RevisionsLauncher from '$lib/components/contents/details/revisions/revisions-launcher.svelte';
  import { getEntryDraftContext } from '$lib/services/contents/draft/state.svelte';
  import { fetchEntryHistory } from '$lib/services/contents/entry/history';
  import { user } from '$lib/services/user/account.svelte';
  import { formatRecentDateTime } from '$lib/services/utils/date';
  import { checkPublishedVersion, getUnpublishedEntryByDraft } from '$lib/services/workflow';
  import { getExistingDraftNotice } from '$lib/services/workflow/existing-draft';

  /**
   * @import { Entry, EntryDraft } from '$lib/types/private';
   */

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
      if (result.error || !result.commits.length) {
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

  const notice = $derived.by(() => {
    const draft = entryDraft.current;
    const entry = draft && !draft.isNew ? getUnpublishedEntryByDraft(draft) : undefined;

    return getExistingDraftNotice({
      entry,
      publishedVersionExists: checkPublishedVersion(entry),
      account: user.account,
    });
  });
</script>

{#if notice}
  <PaneInfobar status="warning">
    {_('workflow.existing_draft', {
      values: {
        name: notice.name,
        time: formatRecentDateTime({ timestamp: notice.date, locale: appLocale.current }),
      },
    })}
    <Button
      variant="link"
      label={_('workflow.compare_with_published')}
      disabled={loading}
      aria-haspopup="dialog"
      onclick={compare}
    />
  </PaneInfobar>
{/if}

<RevisionsLauncher bind:this={revisionsLauncher} />

<Toast bind:show={showErrorToast}>
  <Alert status="error">{_('entry_sidebar.history.fetch_failed')}</Alert>
</Toast>
