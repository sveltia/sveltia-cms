<!--
  @component
  Notice shown at the top of the entry editor when someone has asked for changes to the entry,
  with a button that opens the Review panel.
-->
<script>
  import { _, locale as appLocale } from '@sveltia/i18n';
  import { Button } from '@sveltia/ui';

  import PaneInfobar from '$lib/components/common/pane-infobar.svelte';
  import { getEntryDraftContext } from '$lib/services/contents/draft/state.svelte';
  import { showSidebarPanel } from '$lib/services/contents/editor/sidebar';
  import { getUnpublishedEntryByDraft } from '$lib/services/workflow';
  import { getReviewSummary } from '$lib/services/workflow/reviews/summary';
  import { getChangesRequestedMessage } from '$lib/services/workflow/reviews/view';

  const entryDraft = getEntryDraftContext();

  const summary = $derived.by(() => {
    const draft = entryDraft.current;
    const entry = draft && !draft.isNew ? getUnpublishedEntryByDraft(draft) : undefined;

    return entry ? getReviewSummary(entry.workflow.pullRequest) : undefined;
  });
</script>

{#if summary?.verdict === 'changes_requested'}
  <PaneInfobar status="warning">
    {getChangesRequestedMessage({
      names: summary.changesRequestedBy,
      updatedSince: summary.updatedSince,
      locale: /** @type {string} */ (appLocale.current),
    })}
    <Button
      variant="tertiary"
      size="small"
      label={_('workflow.review.show')}
      onclick={() => {
        showSidebarPanel('review');
      }}
    />
  </PaneInfobar>
{/if}
