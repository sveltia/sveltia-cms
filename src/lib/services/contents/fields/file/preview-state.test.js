// @vitest-environment happy-dom

import { flushSync } from 'svelte';
import { describe, expect, test, vi } from 'vitest';

import { getMediaFieldPreview } from '$lib/services/contents/fields/file/preview';
import { createRawState, createRootEffect } from '$lib/services/utils/state.svelte';

import { watchMediaFieldPreview } from './preview-state.svelte';

vi.mock('$lib/services/contents/fields/file/preview', () => ({
  getMediaFieldPreview: vi.fn(async ({ value, kind }) => ({
    kind: kind ?? 'image',
    src: `https://example.com${value}`,
  })),
}));

/**
 * Wait for the pending effects and promises.
 * @returns {Promise<void>}
 */
const wait = () =>
  new Promise((resolve) => {
    setTimeout(resolve, 0);
  });

describe('watchMediaFieldPreview()', () => {
  test('looks up the preview of the value, again when it changes', async () => {
    const value = /** @type {{ current: string }} */ (createRawState('/images/a.png'));
    const other = /** @type {{ current: string }} */ (createRawState('posts'));
    /** @type {any} */
    let preview;

    const stop = createRootEffect(() => {
      preview = watchMediaFieldPreview(
        () => value.current,
        () => ({ kind: 'image', collectionName: other.current }),
      );
    });

    // Nothing until the lookup is answered
    flushSync();
    expect(preview).toEqual({ kind: undefined, src: undefined });
    await wait();
    expect(preview).toEqual({ kind: 'image', src: 'https://example.com/images/a.png' });
    expect(getMediaFieldPreview).toHaveBeenLastCalledWith({
      value: '/images/a.png',
      kind: 'image',
      collectionName: 'posts',
    });

    // A change to the other arguments alone doesn’t start another lookup
    other.current = 'pages';
    await wait();
    expect(getMediaFieldPreview).toHaveBeenCalledOnce();

    value.current = '/images/b.png';
    await wait();
    expect(preview.src).toBe('https://example.com/images/b.png');
    // With the arguments as they are now
    expect(getMediaFieldPreview).toHaveBeenLastCalledWith(
      expect.objectContaining({ value: '/images/b.png', collectionName: 'pages' }),
    );

    // An empty value has no preview
    value.current = '';
    await wait();
    expect(preview).toEqual({ kind: undefined, src: undefined });
    expect(getMediaFieldPreview).toHaveBeenCalledTimes(2);

    stop();
  });
});
