<!--
  @component
  Control that opens a pull request on the Git service, shown in place of the Publish control for a
  pull request that is reviewed and merged there: one a contributor has opened from their fork,
  where everything on the contributor’s branch can be seen, or any with the `external_review`
  publish mode option. An Open Authoring contributor also gets it for their own.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Button, Icon } from '@sveltia/ui';

  import { backend } from '$lib/services/backends';
  import { openNewTab } from '$lib/services/utils/window';
  import { openAuthoring } from '$lib/services/workflow/open-authoring';
  import { isPullRequestAuthor } from '$lib/services/workflow/pull-request-author';

  /**
   * @import { WorkflowPullRequest } from '$lib/types/private';
   */

  /**
   * @typedef {object} Props
   * @property {WorkflowPullRequest} pullRequest Pull request.
   * @property {'small' | 'medium'} [size] Button size.
   * @property {boolean} [iconic] Whether to show the icon only, with the label as the accessible
   * name.
   * @property {boolean} [disabled] Whether to disable the control.
   */

  /** @type {Props} */
  let { pullRequest, size = 'medium', iconic = false, disabled = false } = $props();

  // The author, which a contributor always is, has nothing to review
  const label = $derived(
    _(
      openAuthoring.current || isPullRequestAuthor(pullRequest)
        ? 'view_on_x'
        : 'workflow.review_on_x',
      { values: { service: backend.current?.repository?.label ?? '' } },
    ),
  );
</script>

<Button
  variant={iconic ? 'ghost' : 'primary'}
  {size}
  {iconic}
  {disabled}
  label={iconic ? undefined : label}
  aria-label={iconic ? label : undefined}
  onclick={() => {
    openNewTab(pullRequest.url);
  }}
>
  {#snippet endIcon()}
    <!-- The card’s preview link already has the new tab icon, so the iconic control has its own -->
    <Icon name={iconic ? 'rate_review' : 'open_in_new'} />
  {/snippet}
</Button>
