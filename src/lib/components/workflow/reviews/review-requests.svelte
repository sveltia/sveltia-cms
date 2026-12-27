<!--
  @component
  Who has been asked to review a pull request, with a menu to ask others and buttons to withdraw a
  request. Who can be asked is read when the menu is opened.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Button, Icon, Menu, MenuButton, MenuItem } from '@sveltia/ui';

  import Avatar from '$lib/components/common/avatar.svelte';
  import { fetchReviewerCandidates, setReviewerRequest } from '$lib/services/workflow/operations';
  import { ReviewAction } from '$lib/services/workflow/reviews/action.svelte';
  import { getRequestedReviewers } from '$lib/services/workflow/reviews/summary';
  import { getHostMessage, getReviewErrorMessage } from '$lib/services/workflow/reviews/view';

  /**
   * @import { ReviewUser, WorkflowPullRequest } from '$lib/types/private';
   */

  /**
   * @typedef {object} Props
   * @property {WorkflowPullRequest} pullRequest Pull request with a number.
   * @property {boolean} canRequest Whether the user can ask for a review.
   */

  /** @type {Props} */
  let { pullRequest, canRequest } = $props();

  const id = $props.id();

  /** @type {ReviewUser[] | undefined} */
  let candidates = $state();
  const loading = new ReviewAction();
  const request = new ReviewAction();
  /** @type {MenuButton | undefined} */
  let menuButton = $state();

  const requested = $derived(getRequestedReviewers(pullRequest));
  const available = $derived(
    (candidates ?? []).filter((user) => !requested.some(({ login }) => login === user.login)),
  );

  /**
   * Get why something failed, with what the Git service said.
   * @param {unknown} ex Error.
   * @param {string} fallback I18n key of the message.
   * @returns {string} Message.
   */
  const getMessage = (ex, fallback) =>
    [getReviewErrorMessage(ex, fallback), getHostMessage(ex)].filter(Boolean).join(' ');

  /**
   * Read who can be asked, unless they’re being read.
   */
  const loadCandidates = async () => {
    if (loading.busy) {
      return;
    }

    // Only the last failure is shown
    request.error = '';

    const loaded = await loading.run(
      async () => {
        candidates = await fetchReviewerCandidates(pullRequest);
      },
      (ex) => getMessage(ex, 'workflow.review.candidates_failed'),
    );

    if (!loaded) {
      candidates = undefined;
    }
  };

  /**
   * Ask someone for a review, or withdraw the request.
   * @param {ReviewUser} reviewer User.
   * @param {boolean} asking Whether to ask.
   */
  const setRequest = async (reviewer, asking) => {
    loading.error = '';

    const done = await request.run(
      () => setReviewerRequest(pullRequest, reviewer, asking),
      (ex) => getMessage(ex, 'workflow.review.reviewer_failed'),
    );

    if (done) {
      menuButton?.focus();
    }
  };
</script>

<section aria-labelledby="{id}-label">
  <h4 id="{id}-label">{_('workflow.review.requested_reviewers')}</h4>
  {#if requested.length}
    <ul>
      {#each requested as reviewer (reviewer.login)}
        <li>
          <Avatar name={reviewer.name} username={reviewer.login} src={reviewer.avatarURL} />
          <span class="name"><bdi>{reviewer.name}</bdi></span>
          {#if canRequest}
            <Button
              variant="ghost"
              size="small"
              iconic
              aria-label={_('workflow.review.remove_reviewer', {
                values: { name: reviewer.name },
              })}
              disabled={request.busy}
              onclick={() => {
                setRequest(reviewer, false);
              }}
            >
              <Icon name="close" />
            </Button>
          {/if}
        </li>
      {/each}
    </ul>
  {:else}
    <p class="empty">{_('workflow.review.no_requested_reviewers')}</p>
  {/if}
  {#if canRequest}
    <MenuButton
      variant="secondary"
      size="small"
      label={_('workflow.review.request_review')}
      popupPosition="bottom-left"
      disabled={request.busy}
      onclick={() => {
        loadCandidates();
      }}
      // The menu handles these keys itself, and may stop them from reaching a delegated handler
      onkeydowncapture={(/** @type {KeyboardEvent} */ { key }) => {
        if (['Enter', ' ', 'ArrowDown', 'ArrowUp'].includes(key)) {
          loadCandidates();
        }
      }}
      bind:this={menuButton}
    >
      {#snippet popup()}
        <Menu ariaLabel={_('workflow.review.request_review')}>
          {#if loading.busy}
            <MenuItem label={_('loading')} disabled />
          {:else if candidates && !available.length}
            <MenuItem label={_('workflow.review.no_candidates')} disabled />
          {:else if !candidates}
            <MenuItem label={_('workflow.review.candidates_failed')} disabled />
          {/if}
          {#each available as user (user.login)}
            <MenuItem
              label={user.name === user.login ? user.name : `${user.name} (${user.login})`}
              onclick={() => {
                setRequest(user, true);
              }}
            />
          {/each}
        </Menu>
      {/snippet}
    </MenuButton>
  {/if}
  <div role="alert" class="error">{request.error || loading.error}</div>
</section>

<style>
  section {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 8px;
  }

  h4 {
    margin: 0 !important;
    padding: 0 !important;
    font-size: var(--sui-font-size-md) !important;
  }

  ul {
    align-self: stretch;
    display: flex;
    flex-direction: column;
    gap: 4px;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  li {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .name {
    flex: auto;
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .empty {
    margin: 0;
    color: var(--sui-color-text-secondary);
    font-size: var(--sui-font-size-sm);
  }

  .error {
    color: var(--sui-color-error-text);
    font-size: var(--sui-font-size-sm);

    &:empty {
      display: none;
    }
  }
</style>
