<!--
  @component
  Warning shown in the dialogs to publish an unpublished entry when the entry has changes that
  someone else saved, which the user may not know about: publishing merges them all. It renders
  nothing otherwise.
-->
<script>
  import { _ } from '@sveltia/i18n';

  import { user } from '$lib/services/user/account.svelte';
  import { checkPublishedVersion } from '$lib/services/workflow';
  import { getExistingDraftNotice } from '$lib/services/workflow/existing-draft';

  /**
   * @import { UnpublishedEntry } from '$lib/types/private';
   */

  /**
   * @typedef {object} Props
   * @property {UnpublishedEntry} entry Unpublished entry.
   */

  /** @type {Props} */
  let { entry } = $props();

  const notice = $derived(
    getExistingDraftNotice({
      entry,
      publishedVersionExists: checkPublishedVersion(entry),
      account: user.account,
    }),
  );
</script>

{#if notice}
  <p class="existing-draft-note">
    {_('workflow.publishes_others_changes', { values: { name: notice.name } })}
  </p>
{/if}

<style>
  .existing-draft-note {
    margin: 12px 0 0;
    font-weight: var(--sui-font-weight-bold, bold);
  }
</style>
