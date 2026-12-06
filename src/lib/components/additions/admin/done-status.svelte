<!--
  @component
  The message saying what the last request of a section of the Administration page did, e.g. that
  the settings were saved, shown until something is edited again.
-->
<script>
  import { _ } from '@sveltia/i18n';

  /**
   * @import { TaskRunner } from '$lib/services/additions/task.svelte';
   */

  /**
   * @typedef {object} Props
   * @property {TaskRunner} runner Runner of the section’s requests.
   * @property {string} [messageKey] Key of the only message to show here, when the section shows
   * those of its other requests elsewhere. Any message by default.
   * @property {Record<string, any>} [values] Values of the message’s placeholders.
   */

  /** @type {Props} */
  let { runner, messageKey, values } = $props();
</script>

{#if runner.doneMessageKey && (!messageKey || runner.doneMessageKey === messageKey)}
  <div role="status">{_(runner.doneMessageKey, { values })}</div>
{/if}
