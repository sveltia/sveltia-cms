<!--
  @component
  Tells the user that the CMS works on a change set, whose changes are reviewed and published
  together, with links to review it and to leave it. It’s left out on the Workflow page, which shows
  the review of the set with a button to leave it.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Button, Infobar, Spacer } from '@sveltia/ui';

  import { goto, selectedPageName } from '$lib/services/app/navigation';
  import { changeSet, switchChangeSet } from '$lib/services/backends/branch-selection';
  import { workflowDataReady } from '$lib/services/workflow';
  import { getChangeSetName } from '$lib/services/workflow/change-set-state';
</script>

<!-- Until the review is shown, the notice is the only way out of the set -->
{#if changeSet.current && !(selectedPageName.current === 'workflow' && workflowDataReady.current)}
  <Infobar status="info">
    <span role="none" class="message">
      {_('change_set.working_notice', {
        values: { name: getChangeSetName(changeSet.current.branch) },
      })}
    </span>
    <Spacer flex />
    <Button
      variant="secondary"
      size="small"
      label={_('change_set.review')}
      onclick={() => {
        goto('/workflow');
      }}
    />
    <Button
      variant="tertiary"
      size="small"
      label={_('change_set.leave')}
      onclick={() => {
        switchChangeSet();
      }}
    />
  </Infobar>
{/if}
