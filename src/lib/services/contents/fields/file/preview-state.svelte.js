import { untrack } from 'svelte';

import { getMediaFieldPreview } from '$lib/services/contents/fields/file/preview';
import { watchAsync } from '$lib/services/utils/state.svelte';

/**
 * @import { AssetKind } from '$lib/types/private';
 */

/**
 * @typedef {Parameters<typeof getMediaFieldPreview>[0]} MediaFieldPreviewArgs
 */

/**
 * @typedef {object} MediaFieldPreview
 * @property {AssetKind | undefined} kind Media kind, or `undefined` if the value is not a media
 * file.
 * @property {string | undefined} src Source URL, or `undefined` if the file could not be found.
 */

/**
 * Look up the media kind and source URL to preview a File/Image field value with, again whenever
 * the value changes. Use it in a component.
 * @param {() => string} getValue Function to get the field value, which is tracked. An empty value
 * has no preview.
 * @param {() => Omit<MediaFieldPreviewArgs, 'value'>} getArgs Function to get the other arguments
 * for {@link getMediaFieldPreview}. It’s called untracked, so a change to them alone doesn’t start
 * another lookup.
 * @returns {MediaFieldPreview} Preview, updated as the lookups finish.
 */
export const watchMediaFieldPreview = (getValue, getArgs) => {
  /** @type {MediaFieldPreview} */
  const preview = $state({ kind: undefined, src: undefined });

  // The lookup for an earlier value can be answered after the one for a later value, which
  // `watchAsync` takes care of
  watchAsync(
    () => {
      const value = getValue();

      return untrack(async () =>
        value ? getMediaFieldPreview({ ...getArgs(), value }) : { kind: undefined, src: undefined },
      );
    },
    ({ kind, src }) => {
      preview.kind = kind;
      preview.src = src;
    },
  );

  return preview;
};
