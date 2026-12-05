<!--
  @component
  The CMS configuration as loaded, shown when it can’t be edited.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { stringify } from 'yaml';

  import { rawCmsConfig } from '$lib/services/config';
</script>

<div role="blockquote" aria-label={_('cms_config')}>
  <pre>{stringify(rawCmsConfig)}</pre>
</div>

<style>
  div {
    flex: auto;
    overflow: auto;
    margin: 0 -16px -16px;
  }

  pre {
    margin: 0;
    padding: 16px;
    width: 100%;
    min-width: fit-content;
    min-height: -moz-available;
    min-height: -webkit-fill-available;
    min-height: stretch;
    background-color: var(--sui-primary-background-color);
  }
</style>
