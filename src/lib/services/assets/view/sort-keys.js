import { _ } from '@sveltia/i18n';

import { allAssets } from '$lib/services/assets/state';
import { ASSET_SORT_KEYS } from '$lib/services/assets/view/sort';
import { createDerivedState } from '$lib/services/utils/state.svelte';

/**
 * @import { SortKey } from '$lib/types/private';
 */

/**
 * List of available sort keys for the selected asset collection. A key is left out unless every
 * asset has the value it sorts by. The labels are localized, and `_()` reads the current app
 * locale, so the list is recomputed when the locale changes.
 * @type {{ readonly current: SortKey[] }}
 */
export const sortKeys = createDerivedState(() => {
  const { current: _allAssets } = allAssets;

  return Object.entries(ASSET_SORT_KEYS)
    .filter(([, { prop }]) => _allAssets.every((asset) => !!asset[prop]))
    .map(([key, { type }]) => ({ key, label: _(`sort_keys.${key}`), type }));
});
