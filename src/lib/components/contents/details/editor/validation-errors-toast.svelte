<!--
  @component
  Toast telling the user how many fields have errors after a save or an addition failed validation,
  along with the errors about the whole entry.
  The entry editor toolbar and the Relation field’s quick add dialog both show it.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Alert, Button, Toast } from '@sveltia/ui';

  import EntryErrorMessages from '$lib/components/contents/details/editor/entry-error-messages.svelte';

  /**
   * @typedef {object} Props
   * @property {boolean} [show] Whether the toast is shown.
   * @property {number} count Number of invalid fields. It’s 0 if all the errors are about the whole
   * entry.
   * @property {string[]} [entryMessages] Messages of the errors about the whole entry.
   * @property {() => void} [onShowErrors] Function called when the Show Errors button is clicked,
   * once the toast has been hidden. The button is only shown if this is given.
   */

  /** @type {Props} */
  let { show = $bindable(false), count, entryMessages = [], onShowErrors = undefined } = $props();
</script>

<Toast bind:show>
  <Alert status="error">
    {#if count}
      {_('entry_validation_errors', { values: { count } })}
    {/if}
    <EntryErrorMessages messages={entryMessages} />
    {#if onShowErrors}
      <Button
        variant="secondary"
        size="small"
        label={_('show_errors')}
        onclick={() => {
          show = false;
          onShowErrors();
        }}
      />
    {/if}
  </Alert>
</Toast>
