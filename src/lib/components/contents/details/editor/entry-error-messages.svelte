<!--
  @component
  Messages of the errors about the whole entry, reported by validators registered with
  `CMS.registerValidator()`. They belong to no field, so a toast saying that the entry has errors
  lists them.
-->
<script>
  /**
   * @typedef {object} Props
   * @property {string[]} messages Messages.
   */

  /** @type {Props} */
  let { messages } = $props();
</script>

{#each messages as message, index (index)}
  <div role="none">{message}</div>
{/each}
