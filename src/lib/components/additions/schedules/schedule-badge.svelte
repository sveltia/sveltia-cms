<!--
  @component
  Pill showing that an unpublished entry is scheduled to be published with Sveltia CMS Additions,
  or that its schedule needs attention, used in the entry lists, on the Editorial Workflow board and
  in the entry editor.
-->
<script>
  import { _ } from '@sveltia/i18n';

  import StatusPill from '$lib/components/common/status-pill.svelte';
  import { getScheduleBadge } from '$lib/services/additions/schedules.svelte';

  /**
   * @import { UnpublishedEntry } from '$lib/types/private';
   */

  /**
   * @typedef {object} Props
   * @property {UnpublishedEntry} entry Unpublished entry.
   */

  /** @type {Props} */
  let { entry } = $props();

  const badge = $derived(getScheduleBadge(entry));
</script>

{#if badge}
  <StatusPill
    tone={badge.tone}
    label={_(badge.labelKey)}
    title={badge.title}
    class="schedule-badge"
  />
{/if}
