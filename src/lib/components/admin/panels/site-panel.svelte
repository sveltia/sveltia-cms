<!--
  @component
  The singletons with the `admin` option, listed here instead of the collection list. Each opens in
  the content editor.
-->
<script>
  import { _ } from '@sveltia/i18n';

  import MainArea from '$lib/components/admin/main-area.svelte';
  import ListContainer from '$lib/components/common/list-container.svelte';
  import FileGrid from '$lib/components/contents/list/file-grid.svelte';
  import { cmsConfig } from '$lib/services/config';
  import { getCollection } from '$lib/services/contents/collection';
  import { getAdminSingletonFiles } from '$lib/services/contents/collection/admin-singletons';
  import { SINGLETONS_COLLECTION_NAME } from '$lib/services/contents/collection/constants';

  /**
   * @import { InternalFileCollection } from '$lib/types/private';
   */

  /**
   * @typedef {object} Props
   * @property {string} title Title of the section.
   */

  /** @type {Props} */
  let { title } = $props();

  // The section is only offered with at least one file, so the collection exists
  const collection = $derived(
    /** @type {InternalFileCollection} */ (getCollection(SINGLETONS_COLLECTION_NAME)),
  );
  const files = $derived(getAdminSingletonFiles(cmsConfig.current?.singletons));
</script>

<MainArea {title} flush>
  <ListContainer aria-label={_('file_list')}>
    <FileGrid {collection} {files} />
  </ListContainer>
</MainArea>
