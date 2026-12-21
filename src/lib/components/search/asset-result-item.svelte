<script>
  import { locale as appLocale } from '@sveltia/i18n';
  import { GridCell, GridRow, TruncatedText } from '@sveltia/ui';

  import AssetPreview from '$lib/components/assets/shared/asset-preview.svelte';
  import MatchText from '$lib/components/assets/shared/match-text.svelte';
  import { goto } from '$lib/services/app/navigation';
  import { getAssetLibraryPath } from '$lib/services/assets/route';
  import { getAssetMatchText, getAssetSearchContext } from '$lib/services/assets/search-text';
  import { getFolderLabelByCollection } from '$lib/services/assets/view';
  import { searchTerms } from '$lib/services/search';
  import { tokenize } from '$lib/services/search/util';

  /**
   * @import { Asset } from '$lib/types/private';
   */

  /**
   * @typedef {object} Props
   * @property {Asset} asset Single asset.
   */

  /** @type {Props} */
  let { asset } = $props();

  const { path, name, folder, kind } = $derived(asset);
  /** Text explaining the hit, such as a caption, when the name doesn’t. */
  const matchText = $derived(
    getAssetMatchText(asset, name, tokenize(searchTerms.current), getAssetSearchContext()),
  );
</script>

<GridRow
  onclick={() => {
    goto(getAssetLibraryPath(path), { transitionType: 'forwards' });
  }}
>
  <GridCell class="image">
    <AssetPreview {kind} {asset} variant="icon" cover />
  </GridCell>
  <GridCell class="collection">
    {#key appLocale.current}
      <bdi>{getFolderLabelByCollection(folder)}</bdi>
    {/key}
  </GridCell>
  <GridCell class="title">
    <div role="none" class="label">
      <TruncatedText lines={2}>
        <bdi>{name}</bdi>
      </TruncatedText>
      <MatchText text={matchText} />
    </div>
  </GridCell>
</GridRow>
