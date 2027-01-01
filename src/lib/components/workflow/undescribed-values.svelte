<!--
  @component
  Lists of the changes to values the editor doesn’t show, and to those it may not show in full, in
  the dialogs to approve or publish an entry. It renders nothing if there’s none. The keys and
  values come from a file that anyone who can push to the branch has written. Those of a change set
  are worked out beforehand, as its entries have to be read first.
-->
<script>
  import { _ } from '@sveltia/i18n';

  import { getUndescribedChanges } from '$lib/services/workflow/undescribed-values';

  /**
   * @import { UnpublishedEntry } from '$lib/types/private';
   */

  /**
   * @typedef {object} Props
   * @property {UnpublishedEntry} [entry] Unpublished entry. Required without `values`.
   * @property {ReturnType<typeof getUndescribedChanges>} [values] Changes, if already known.
   * @property {string} [failedMessage] I18n key of the message if the values couldn’t be checked.
   * @property {boolean} [unseenOnly] Whether to list only the changes a diff doesn’t show, for the
   * Review dialog, which shows the others.
   */

  /** @type {Props} */
  let {
    entry = undefined,
    values = undefined,
    failedMessage = 'workflow.values_check_failed',
    unseenOnly = false,
  } = $props();

  const id = $props.id();
  const result = $derived(values ?? getUndescribedChanges(/** @type {UnpublishedEntry} */ (entry)));
  const changes = $derived(
    unseenOnly ? result.changes.filter(({ unseen }) => unseen) : result.changes,
  );
  const groups = $derived(
    [
      {
        labelId: `${id}-unshown`,
        message: 'workflow.values_not_shown',
        items: changes.filter(({ partial }) => !partial),
      },
      {
        labelId: `${id}-partial`,
        message: 'workflow.values_partly_shown',
        items: changes.filter(({ partial }) => partial),
      },
    ].filter(({ items }) => items.length),
  );
</script>

{#if result.failed}
  <p class="undescribed-values">{_(failedMessage)}</p>
{:else}
  {#each groups as { labelId, message, items } (labelId)}
    <div role="none" class="undescribed-values">
      <!-- The count, as the list can hold more than fits -->
      <p id={labelId}>{_(message, { values: { count: items.length } })}</p>
      <!-- The list can scroll, so it has to be reachable with the keyboard -->
      <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
      <ul aria-labelledby={labelId} tabindex="0">
        <!-- Keys can repeat across files and languages, so there’s only the position -->
        {#each items as { source, locale, key, value }, index (index)}
          <li>
            {#if source}<bdi>{source}</bdi> ›{/if}
            <bdi class="key">{key}</bdi><!--
            -->{#if locale}
              <span class="note">(<bdi>{locale}</bdi>)</span>{/if}:
            {#if value === undefined}
              <span class="note">{_('workflow.value_removed')}</span>
            {:else}
              <bdi class="value">{value}</bdi>
            {/if}
          </li>
        {/each}
      </ul>
    </div>
  {/each}
{/if}

<style>
  .undescribed-values {
    margin: 12px 0 0;
  }

  p {
    margin: 0;
  }

  ul {
    overflow-y: auto;
    margin: 4px 0 0;
    padding-inline-start: 20px;
    max-height: 160px;
  }

  li {
    overflow-y: auto;
    max-height: 5lh;
    overflow-wrap: anywhere;
  }

  .key {
    font-weight: var(--sui-font-weight-bold);
  }

  .value {
    white-space: pre-wrap;
  }

  .note {
    color: var(--sui-color-text-secondary);
    font-size: var(--sui-font-size-sm);
  }
</style>
