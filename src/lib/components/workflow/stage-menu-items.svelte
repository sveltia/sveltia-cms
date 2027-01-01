<!--
  @component
  Items of the menu that moves an entry or a change set to another review stage, named by the
  action. The stage it’s in isn’t listed, as the menu button shows it.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { MenuItem } from '@sveltia/ui';

  import { getStageActionLabelKey } from '$lib/services/workflow/stages';

  /**
   * @import { WorkflowStatus } from '$lib/types/private';
   */

  /**
   * @typedef {object} Props
   * @property {WorkflowStatus[]} stages Stages to move through.
   * @property {WorkflowStatus} current Current stage.
   * @property {(stage: WorkflowStatus) => void} onSelect Function called with the stage picked.
   */

  /** @type {Props} */
  let { stages, current, onSelect } = $props();
</script>

{#each stages.filter((stage) => stage !== current) as stage (stage)}
  <MenuItem
    label={_(getStageActionLabelKey(current, stage))}
    onclick={() => {
      onSelect(stage);
    }}
  />
{/each}
