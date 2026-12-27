<!--
  @component
  The Review panel of the entry editor: the reviews and comments on an unpublished entry. Its
  content is in the `workflow` chunk.
-->
<script>
  import { _ } from '@sveltia/i18n';

  import ChunkComponent from '$lib/components/common/chunk-component.svelte';
  import PanelContainer from '$lib/components/contents/details/sidebar/panels/panel-container.svelte';
  import { workflowServices } from '$lib/services/workflow/backend';

  /**
   * @import { highlightEditorField } from '$lib/services/contents/editor/fields';
   */

  /**
   * @typedef {object} Props
   * @property {typeof highlightEditorField} [onSelectField] Called when the field a comment is on
   * is selected.
   */

  /** @type {Props} */
  let { onSelectField = undefined } = $props();
</script>

<PanelContainer title={_('entry_sidebar.review.title')}>
  <ChunkComponent chunk={workflowServices} exportName="ReviewPanelBody" {onSelectField}>
    {#snippet placeholder()}
      <div class="empty">{_('loading')}</div>
    {/snippet}
  </ChunkComponent>
</PanelContainer>
