// @vitest-environment happy-dom

import { flushSync } from 'svelte';
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { createBlobURL } from './blob-url.svelte';

describe('createBlobURL()', () => {
  beforeEach(() => {
    let count = 0;

    vi.spyOn(URL, 'createObjectURL').mockImplementation(() => {
      count += 1;

      return `blob:${count}`;
    });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  });

  test('follows the file, and revokes the URLs no longer used', () => {
    /** @type {Blob | undefined} */
    let blob = $state.raw();
    /** @type {{ readonly current: string | undefined }} */
    let url = { current: undefined };

    const destroy = $effect.root(() => {
      url = createBlobURL(() => blob);
    });

    flushSync();
    expect(url.current).toBeUndefined();

    blob = new Blob(['a']);
    flushSync();
    expect(url.current).toBe('blob:1');

    blob = new Blob(['b']);
    flushSync();
    expect(url.current).toBe('blob:2');
    expect(URL.revokeObjectURL).toHaveBeenLastCalledWith('blob:1');

    blob = undefined;
    flushSync();
    expect(url.current).toBeUndefined();
    expect(URL.revokeObjectURL).toHaveBeenLastCalledWith('blob:2');

    blob = new Blob(['c']);
    flushSync();
    destroy();
    expect(URL.revokeObjectURL).toHaveBeenLastCalledWith('blob:3');
  });
});
