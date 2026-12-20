<script>
  import { _, locale as appLocale } from '@sveltia/i18n';
  import { Alert, Button, Toast } from '@sveltia/ui';
  import { untrack } from 'svelte';

  import Avatar from '$lib/components/common/avatar.svelte';
  import PanelContainer from '$lib/components/contents/details/sidebar/panels/panel-container.svelte';
  import { getCommitMessagePromptMode } from '$lib/services/backends/commit-prompt';
  import { getEntryDraftContext } from '$lib/services/contents/draft/state.svelte';
  import { fetchEntryHistory } from '$lib/services/contents/entry/history';
  import { revisionsChunk } from '$lib/services/contents/entry/revisions-loader';
  import { formatRecentDateTime } from '$lib/services/utils/date';

  /**
   * @import { Entry, EntryDraft, FileCommit } from '$lib/types/private';
   */

  const entryDraft = getEntryDraftContext();

  /** @type {FileCommit[]} */
  let commits = $state([]);
  let loading = $state(false);
  let error = $state(false);

  let showRevisionsDialog = $state(false);
  let showRestoredToast = $state(false);
  /** @type {string | undefined} */
  let selectedSha = $state();

  const RevisionsDialog = $derived(
    revisionsChunk.loaded.current ? revisionsChunk.get().RevisionsDialog : undefined,
  );

  /**
   * Open the Revisions dialog on the given commit, loading the dialog first.
   * @param {string} sha Commit SHA.
   */
  const openRevisionsDialog = async (sha) => {
    selectedSha = sha;

    try {
      await revisionsChunk.load();
      showRevisionsDialog = true;
    } catch (ex) {
      // eslint-disable-next-line no-console
      console.error(ex);
    }
  };

  /**
   * Whether to show the commit messages. Without the commit message prompt, the CMS’s own commit
   * messages for an entry are all the same generated text, so they add nothing.
   */
  const showMessages = $derived(!!getCommitMessagePromptMode());

  /**
   * The entry whose history is shown. Saving without closing the editor replaces the draft with one
   * for the saved entry while the panel stays mounted, so the history is reloaded then.
   */
  const entry = $derived(entryDraft.current?.originalEntry);

  /**
   * Load the commit history for the given entry, using the external cache. A result that arrives
   * after the entry has been replaced again is discarded.
   * @param {Entry} target Entry.
   */
  const load = async (target) => {
    loading = true;

    // Including the files it had before it was renamed outside the CMS
    const { collection, fields } = /** @type {EntryDraft} */ (entryDraft.current);
    const result = await fetchEntryHistory(target, { collection, fields });

    if (target === entry) {
      ({ commits, error } = result);
      loading = false;
    }
  };

  $effect(() => {
    /* v8 ignore next 3 -- the panel is only offered for an existing entry */
    if (!entry) {
      return;
    }

    const target = entry;

    // Don’t let anything the fetch reads become a dependency of the effect
    untrack(() => load(target));
  });
</script>

<PanelContainer title={_('entry_sidebar.history.title')}>
  {#if loading}
    <div class="empty">{_('loading')}</div>
  {:else if error}
    <div class="empty">{_('entry_sidebar.history.fetch_failed')}</div>
  {:else if commits.length > 0}
    <div role="list" class="commits">
      {#each commits as commit (commit.sha)}
        {const message = $derived(showMessages ? commit.message : '')}
        <div role="listitem">
          <Button
            class="ref"
            variant="ghost"
            aria-haspopup="dialog"
            onclick={() => {
              openRevisionsDialog(commit.sha);
            }}
          >
            <!-- Initials for someone GitHub doesn’t know, e.g. whom an app committed for -->
            <Avatar
              name={commit.authorName}
              username={commit.authorLogin}
              src={commit.authorAvatarURL}
            />
            <span class="details">
              {#if message}
                <span class="message"><bdi>{message}</bdi></span>
              {/if}
              <span class={['meta', { secondary: !!message }]}>
                <span class="author"><bdi>{commit.authorName}</bdi></span>
                <span class="date">
                  {formatRecentDateTime({ timestamp: commit.date, locale: appLocale.current })}
                </span>
              </span>
            </span>
          </Button>
        </div>
      {/each}
    </div>
  {:else}
    <div class="empty">{_('entry_sidebar.history.no_history')}</div>
  {/if}
</PanelContainer>

{#if RevisionsDialog}
  <RevisionsDialog
    bind:open={showRevisionsDialog}
    {commits}
    sha={selectedSha}
    onRestored={() => {
      showRestoredToast = true;
    }}
  />
{/if}

<Toast bind:show={showRestoredToast}>
  <Alert status="success">{_('entry_sidebar.revisions.restored')}</Alert>
</Toast>

<style>
  .commits {
    padding: 4px;
  }

  .commits :global(.sui.button.ref) {
    align-items: flex-start;
    text-align: start;
    white-space: normal;
  }

  .details {
    flex: auto;
    display: flex;
    flex-direction: column;
    gap: 2px;
    overflow: hidden;
    font-size: var(--sui-font-size-sm);
  }

  .message {
    overflow-wrap: anywhere;
  }

  .author {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .meta {
    display: flex;
    flex-direction: column;
    gap: 2px;
    overflow: hidden;

    &.secondary {
      flex-direction: row;
      gap: 8px;
      color: var(--sui-color-text-tertiary);
      font-size: var(--sui-font-size-xs);
    }
  }

  .date {
    flex: none;
    color: var(--sui-color-text-tertiary);
  }
</style>
