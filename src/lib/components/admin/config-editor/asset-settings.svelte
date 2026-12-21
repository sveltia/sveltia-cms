<!--
  @component
  The asset options of the configuration: the folders, the Asset Library and the media libraries,
  including the image transformations. The media library options are too deep in the configuration
  for the form of the global settings, so each place they can be set in has a form of its own.
-->
<script>
  import { Disclosure } from '@sveltia/ui';
  import { untrack } from 'svelte';

  import SchemaForm from '$lib/components/admin/config-editor/schema-form.svelte';
  import {
    ASSET_OPTIONS,
    getMediaLibraryGroups,
    getReplacingOptions,
  } from '$lib/services/config/editor/assets';
  import { getRawConfigSchema } from '$lib/services/config/schema/loader';

  /**
   * @typedef {object} Props
   * @property {Record<string, any>} config Configuration being edited, a deep state.
   */

  /** @type {Props} */
  let { config } = $props();

  /**
   * Groups of media library options. They’re found once, so a form doesn’t start editing another
   * place while the user is typing. There are none to show without the schema.
   */
  const groups = untrack(() => (getRawConfigSchema() ? getMediaLibraryGroups(config) : []));
</script>

<div role="none" class="wrapper">
  <SchemaForm definitionName="CmsConfig" target={config} include={ASSET_OPTIONS} />
  {#each groups as group (group.path.join('.'))}
    {const { path, definitionName, exclude, expanded } = $derived(group)}
    <Disclosure label={path.join('.')} {expanded}>
      <SchemaForm
        {definitionName}
        target={config}
        {path}
        exclude={[...exclude, ...getReplacingOptions(config, group)]}
      />
    </Disclosure>
  {/each}
</div>

<style>
  .wrapper {
    display: flex;
    flex-direction: column;
    gap: 24px;
  }
</style>
