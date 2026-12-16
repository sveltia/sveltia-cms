import { untrack } from 'svelte';

import { activeInlineEditors } from '$lib/services/contents/editor';

/**
 * Count an inline editor as active for as long as it’s being used, so the Escape key cancels the
 * editing instead of closing the entry editor. Call it while initializing the component, as it
 * creates an effect.
 * @param {() => boolean} getEditing Function returning whether the inline editor is being used.
 */
export const trackInlineEditing = (getEditing) => {
  $effect(() => {
    if (!getEditing()) {
      return undefined;
    }

    // The count is read to be updated, which must not make it a dependency, or the effect would
    // loop
    untrack(() => {
      activeInlineEditors.current += 1;
    });

    return () => {
      activeInlineEditors.current -= 1;
    };
  });
};
