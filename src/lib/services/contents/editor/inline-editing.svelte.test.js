// @vitest-environment happy-dom

import { flushSync } from 'svelte';
import { describe, expect, it } from 'vitest';

import { activeInlineEditors } from '$lib/services/contents/editor';
import { createRawState, createRootEffect } from '$lib/services/utils/state.svelte';

import { trackInlineEditing } from './inline-editing.svelte.js';

describe('trackInlineEditing()', () => {
  it('counts the editor as active only while it’s being used', () => {
    const editing = createRawState(false);

    const stop = createRootEffect(() => {
      trackInlineEditing(() => editing.current);
    });

    flushSync();
    expect(activeInlineEditors.current).toBe(0);
    editing.current = true;
    flushSync();
    expect(activeInlineEditors.current).toBe(1);
    editing.current = false;
    flushSync();
    expect(activeInlineEditors.current).toBe(0);

    // Removed while being used
    editing.current = true;
    flushSync();
    stop();
    expect(activeInlineEditors.current).toBe(0);
  });
});
