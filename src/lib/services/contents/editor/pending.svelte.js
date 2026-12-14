import { tick } from 'svelte';

import { trackPendingFieldUpdate } from '$lib/services/contents/editor/pending';

/**
 * Report a change as pending for as long as an editor holds a change made by the user that it
 * passes on with a short delay, e.g. a rich text editor converting the content to Markdown, so a
 * save right after a change doesn’t validate and write the previous value. By default, the change
 * is registered as a pending field editor update, which a save of the entry draft waits for. The
 * update settles a tick after the editor is no longer pending, once the value has gone through the
 * bindings and effects, or when the editor goes away. Call it while initializing the editor
 * component, as it creates an effect.
 * @param {() => boolean} getPending Function returning whether the editor holds such a change.
 * @param {(promise: Promise<void>) => void} [onPending] Function called with a promise that
 * resolves once the change has settled, every time the editor starts holding one. By default, the
 * promise is registered as a pending field update, which a save of the entry waits for.
 */
export const trackPendingWhile = (getPending, onPending = trackPendingFieldUpdate) => {
  $effect(() => {
    if (!getPending()) {
      return undefined;
    }

    /** @type {PromiseWithResolvers<void>} */
    const { promise, resolve } = Promise.withResolvers();

    onPending(promise);

    return async () => {
      await tick();
      resolve();
    };
  });
};
