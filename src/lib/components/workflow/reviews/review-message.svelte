<!--
  @component
  Something said in a review: who, when and what, with the outcome of a review and any notes about
  it.
-->
<script>
  import { _, locale as appLocale } from '@sveltia/i18n';
  import { Icon } from '@sveltia/ui';

  import Avatar from '$lib/components/common/avatar.svelte';
  import { formatRecentDateTime } from '$lib/services/utils/date';
  import { renderSafeMarkdown } from '$lib/services/utils/safe-markdown';
  import { getAuthorLabel, VERDICTS } from '$lib/services/workflow/reviews/view';

  /**
   * @import { Snippet } from 'svelte';
   * @import { ReviewVerdict } from '$lib/types/private';
   * @import { ReviewAuthor } from '$lib/services/workflow/reviews/trust';
   */

  /**
   * @typedef {object} Props
   * @property {ReviewAuthor} [author] Author.
   * @property {Date} [date] Date, if known.
   * @property {string} [text] Markdown.
   * @property {ReviewVerdict} [verdict] Outcome, for a review.
   * @property {boolean} [outsider] Whether the author isn’t known to be able to write to the
   * repository.
   * @property {string[]} [notes] Short notes shown by the date, e.g. “Outdated”.
   * @property {Snippet} [children] Content below the text.
   */

  /** @type {Props} */
  let {
    author = undefined,
    date = undefined,
    text = '',
    verdict = undefined,
    outsider = false,
    notes = [],
    children = undefined,
  } = $props();

  const id = $props.id();

  // Anyone can take someone else’s display name, but not their username
  const username = $derived(
    author && !author.via && author.login !== author.name ? author.login : undefined,
  );
</script>

<article aria-labelledby="{id}-header">
  <header id="{id}-header">
    <Avatar name={author?.name} username={author?.login} src={author?.avatarURL} />
    <div role="none" class="byline">
      <span class="author">
        <bdi>{getAuthorLabel(author)}</bdi>
        {#if username}
          <bdi class="username">@{username}</bdi>
        {/if}
      </span>
      <span class="meta">
        {#if date}
          <time datetime={date.toISOString()}>
            {formatRecentDateTime({ timestamp: date, locale: appLocale.current })}
          </time>
        {/if}
        {#if outsider}
          <span class="note">{_('workflow.review.outsider')}</span>
        {/if}
        {#each notes as note (note)}
          <span class="note">{note}</span>
        {/each}
      </span>
    </div>
  </header>
  {#if verdict}
    <p class={['verdict', verdict]}>
      <Icon name={VERDICTS[verdict].icon} />
      {_(VERDICTS[verdict].labelKey)}
    </p>
  {/if}
  {#if text}
    <div role="none" class="body">
      {@html renderSafeMarkdown(text)}
    </div>
  {/if}
  {@render children?.()}
</article>

<style>
  article {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
  }

  header {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .byline {
    display: flex;
    flex: auto;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
    font-size: var(--sui-font-size-sm);
    overflow-wrap: anywhere;
  }

  .meta {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    color: var(--sui-color-text-tertiary);
  }

  .username {
    color: var(--sui-color-text-tertiary);
  }

  .note {
    border: 1px solid var(--sui-color-border-secondary);
    border-radius: var(--sui-border-radius-md);
    padding: 0 6px;
  }

  .verdict {
    display: flex;
    align-items: center;
    gap: 6px;
    margin: 0;
    font-size: var(--sui-font-size-sm);
    font-weight: var(--sui-font-weight-bold);

    :global(.icon) {
      font-size: var(--sui-font-size-xl);
    }

    &.approved :global(.icon) {
      color: var(--sui-color-success-text);
    }

    &.changes_requested :global(.icon) {
      color: var(--sui-color-error-text);
    }
  }

  .body {
    border-radius: var(--sui-control-md-border-radius);
    padding: 8px 12px;
    background-color: var(--sui-color-background-secondary);
    overflow-wrap: anywhere;

    :global {
      p,
      ul,
      ol,
      pre,
      blockquote {
        margin: 0 0 8px;
      }

      :last-child {
        margin-bottom: 0;
      }

      img {
        max-width: 100%;
      }

      pre {
        overflow: auto;
      }
    }
  }
</style>
