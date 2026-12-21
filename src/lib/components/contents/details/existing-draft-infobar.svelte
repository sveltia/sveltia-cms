<!--
  @component
  Notice shown at the top of the entry editor when the entry has unpublished changes that someone
  else saved with Editorial Workflow. The editor opens that draft rather than the published
  version, so the user’s own changes are added to it, and publishing the entry publishes them all.
  Nothing else tells them so. The author of the draft isn’t told, as they know.
-->
<script>
  import { _, locale as appLocale } from '@sveltia/i18n';

  import PaneInfobar from '$lib/components/common/pane-infobar.svelte';
  import CompareWithPublishedButton from '$lib/components/workflow/compare-with-published-button.svelte';
  import { getEntryDraftContext } from '$lib/services/contents/draft/state.svelte';
  import { user } from '$lib/services/user/account.svelte';
  import { formatRecentDateTime } from '$lib/services/utils/date';
  import { checkPublishedVersion, getUnpublishedEntryByDraft } from '$lib/services/workflow';
  import { getExistingDraftNotice } from '$lib/services/workflow/existing-draft';

  const entryDraft = getEntryDraftContext();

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
    <CompareWithPublishedButton />
  </PaneInfobar>
{/if}
