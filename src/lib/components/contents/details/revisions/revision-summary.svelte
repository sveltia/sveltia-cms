<!--
  @component
  The summary of a revision: who saved it and when, with the commit message, or a note for the
  unsaved changes, which have no commit.
-->
<script>
  import { _, locale as appLocale } from '@sveltia/i18n';
  import { Icon } from '@sveltia/ui';

  import Avatar from '$lib/components/common/avatar.svelte';
  import { formatRecentDateTime } from '$lib/services/utils/date';

  /**
   * @import { FileCommit } from '$lib/types/private';
   */

  /**
   * @typedef {object} Props
   * @property {FileCommit} [commit] Commit of the revision. Missing for the unsaved changes.
   * @property {boolean} [current] Whether the revision is the current one.
   * @property {string} [label] Label shown before it, e.g. “From”.
   */

  /** @type {Props} */
  let { commit, current = false, label = undefined } = $props();

  /* v8 ignore start -- only read for a commit */
  const absoluteDate = $derived(
    commit
      ? new Intl.DateTimeFormat(appLocale.current, {
          dateStyle: 'medium',
          timeStyle: 'short',
        }).format(commit.date)
      : '',
  );
  /* v8 ignore stop */
</script>

<div role="none" class="summary">
  {#if label}
    <span class="label">{label}</span>
  {/if}
  {#if commit}
    <Avatar name={commit.authorName} username={commit.authorLogin} src={commit.authorAvatarURL} />
    <div role="none" class="details selectable-text">
      <div role="none" class="meta">
        <span class="author"><bdi>{commit.authorName}</bdi></span>
        <time datetime={commit.date.toISOString()} title={absoluteDate}>
          {formatRecentDateTime({ timestamp: commit.date, locale: appLocale.current })}
        </time>
        {#if commit.unpublished}
          <span class="unpublished">{_('entry_sidebar.revisions.unpublished')}</span>
        {/if}
        {#if current}
          <span class="current">{_('entry_sidebar.revisions.current')}</span>
        {/if}
      </div>
      {#if commit.message}
        <div role="none" class="message"><bdi>{commit.message}</bdi></div>
      {/if}
      {#if commit.body}
        <div role="none" class="body"><bdi>{commit.body}</bdi></div>
      {/if}
    </div>
  {:else}
    <span role="none" class="unsaved-icon"><Icon name="edit_note" /></span>
    <div role="none" class="details">
      <div role="none" class="meta">
        <span class="author">{_('entry_sidebar.revisions.unsaved')}</span>
      </div>
      <div role="none" class="message">{_('entry_sidebar.revisions.unsaved_description')}</div>
    </div>
  {/if}
</div>

<style>
  .summary {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    min-width: 0;
  }

  .label {
    flex: none;
    width: 4em;
    color: var(--sui-color-text-tertiary);
    font-size: var(--sui-font-size-sm);
    line-height: 32px;
  }

  .unsaved-icon {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    width: 32px;
    height: 32px;
    color: var(--sui-color-text-secondary);
  }

  .details {
    flex: auto;
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
    font-size: var(--sui-font-size-sm);
  }

  .meta {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .author {
    font-weight: var(--sui-font-weight-bold);
  }

  time,
  .unpublished,
  .current {
    color: var(--sui-color-text-tertiary);
  }

  .message {
    overflow-wrap: anywhere;
  }

  .body {
    color: var(--sui-color-text-secondary);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
</style>
