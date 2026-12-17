<!--
  @component
  Badge shown for an entry with edits that are only kept in this browser. The tooltip tells when the
  last edit was made.
-->
<script>
  import { _, locale as appLocale } from '@sveltia/i18n';

  import StatusPill from '$lib/components/common/status-pill.svelte';
  import { formatRecentDateTime } from '$lib/services/utils/date';

  /**
   * @typedef {object} Props
   * @property {Date} timestamp Time of the last edit.
   */

  /** @type {Props} */
  let { timestamp } = $props();
</script>

<StatusPill
  tone="warning"
  label={_('local_draft.not_saved')}
  title={_('local_draft.last_edited', {
    values: { datetime: formatRecentDateTime({ timestamp, locale: appLocale.current }) },
  })}
  class="local-draft-badge"
/>
