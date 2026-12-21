<!--
  @component
  The audit log of Sveltia CMS Additions: who did what, newest first, read-only. Older events are
  loaded as the list is scrolled to its end.
-->
<script>
  import { _, locale as appLocale } from '@sveltia/i18n';
  import { onMount } from 'svelte';

  import ErrorMessage from '$lib/components/additions/common/error-message.svelte';
  import MainArea from '$lib/components/admin/main-area.svelte';
  import {
    fetchAuditEvents,
    getAuditActorLabel,
    getAuditDetails,
    getAuditTargetLabel,
  } from '$lib/services/additions/audit';
  import { TaskRunner } from '$lib/services/additions/task.svelte';
  import { formatDate } from '$lib/services/utils/date';

  /**
   * @import { AuditEvent } from '$lib/services/additions/audit';
   */

  /**
   * @typedef {object} Props
   * @property {string} title Title of the section.
   */

  /** @type {Props} */
  let { title } = $props();

  const runner = new TaskRunner();

  /** @type {AuditEvent[]} */
  let events = $state([]);
  let hasMore = $state(false);
  let loaded = $state(false);
  /** @type {HTMLElement | undefined} */
  let sentinel = $state();

  /**
   * Load the next page: the newest events the first time, then those older than the last one shown.
   * @returns {Promise<void>}
   */
  const loadMore = () =>
    runner.run(async () => {
      const page = await fetchAuditEvents({ before: events.at(-1)?.id });

      events = [...events, ...page.events];
      hasMore = page.hasMore;
      loaded = true;
    });

  onMount(() => {
    loadMore();
  });

  // Load the next page whenever the end of the list is in view. The observer is created again
  // after each load, as a new one reports where the end is right away, while an old one reports
  // only changes, and the end may stay in view on a tall screen. Not while a request is running,
  // nor after an error, so a failing request isn’t retried in a loop
  $effect(() => {
    if (!sentinel || !hasMore || runner.busy || runner.error) {
      return undefined;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some(({ isIntersecting }) => isIntersecting)) {
          loadMore();
        }
      },
      { rootMargin: '200px 0px' },
    );

    observer.observe(sentinel);

    return () => {
      observer.disconnect();
    };
  });
</script>

<MainArea {title}>
  <ErrorMessage message={runner.error} />
  <table aria-label={title}>
    <thead>
      <tr>
        <th scope="col">{_('additions.audit.date')}</th>
        <th scope="col">{_('additions.audit.user')}</th>
        <th scope="col">{_('additions.audit.action')}</th>
        <th scope="col">{_('additions.audit.target')}</th>
        <th scope="col">{_('additions.audit.details')}</th>
      </tr>
    </thead>
    <tbody>
      {#each events as event (event.id)}
        <tr>
          <td class="date">
            <time datetime={event.at}>
              {formatDate(new Date(event.at), appLocale.current)}
            </time>
          </td>
          <td>{getAuditActorLabel(event)}</td>
          <td class="code">{event.action}</td>
          <td class="code">{getAuditTargetLabel(event)}</td>
          <td class="code details">{getAuditDetails(event)}</td>
        </tr>
      {/each}
    </tbody>
  </table>
  {#if loaded && !events.length}
    <p class="empty">{_('additions.audit.empty')}</p>
  {/if}
  {#if hasMore}
    <div role="none" bind:this={sentinel} class="sentinel"></div>
  {/if}
</MainArea>

<style>
  table {
    border-collapse: collapse;
    width: 100%;
  }

  th,
  td {
    border-bottom: 1px solid var(--sui-color-border-secondary);
    padding: 8px;
    text-align: start;
    vertical-align: top;
  }

  .date {
    white-space: nowrap;
  }

  .code {
    font-family: var(--sui-font-family-monospace);
    overflow-wrap: anywhere;
  }

  .details {
    color: var(--sui-color-text-secondary);
  }

  .empty {
    color: var(--sui-color-text-secondary);
  }

  .sentinel {
    flex: none;
    height: 1px;
  }
</style>
