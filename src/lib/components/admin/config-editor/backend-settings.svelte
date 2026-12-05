<!--
  @component
  The backend options of the configuration, which tell the CMS which repository to use and how to
  sign in. A mistake there can lock everyone out, so they’re only shown once the user has confirmed
  a warning.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Alert, Button, ConfirmationDialog } from '@sveltia/ui';

  import SchemaForm from '$lib/components/admin/config-editor/schema-form.svelte';
  import {
    BACKEND_EXCLUDED_OPTIONS,
    getBackendDefinition,
  } from '$lib/services/config/editor/backend';

  /**
   * @typedef {object} Props
   * @property {Record<string, any>} config Configuration being edited, a deep state.
   */

  /** @type {Props} */
  let { config } = $props();

  let unlocked = $state(false);
  let showConfirmDialog = $state(false);

  const definitionName = $derived(getBackendDefinition(config));
</script>

<div role="none" class="wrapper">
  <Alert status="warning">{_('config_editor.backend_warning')}</Alert>
  {#if !definitionName}
    <p>{_('config_editor.no_options')}</p>
  {:else if unlocked}
    <SchemaForm
      {definitionName}
      target={config}
      path={['backend']}
      keepDepth={1}
      exclude={BACKEND_EXCLUDED_OPTIONS}
    />
  {:else}
    <div role="none">
      <Button
        variant="secondary"
        label={_('config_editor.edit_backend')}
        onclick={() => {
          showConfirmDialog = true;
        }}
      />
    </div>
  {/if}
</div>

<ConfirmationDialog
  bind:open={showConfirmDialog}
  title={_('config_editor.edit_backend')}
  okLabel={_('edit')}
  onOk={() => {
    unlocked = true;
  }}
>
  {_('config_editor.edit_backend_confirm')}
</ConfirmationDialog>

<style>
  .wrapper {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  p {
    margin: 0;
  }
</style>
