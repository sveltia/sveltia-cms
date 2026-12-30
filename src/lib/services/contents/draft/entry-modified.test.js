// @vitest-environment happy-dom

import { flushSync } from 'svelte';
import { describe, expect, it, vi } from 'vitest';

import { createValueMap } from '$lib/services/contents/draft/create/versioned-map.svelte';
import { isEntryModified } from '$lib/services/contents/draft/entry-modified';
import { getValueMapSnapshot } from '$lib/services/contents/draft/value-map.svelte';
import { getSubtree } from '$lib/services/contents/entry/subtree';
import { createRootEffect, createState } from '$lib/services/utils/state.svelte';

/**
 * Build a minimal reactive draft.
 * @param {(values: Record<string, any>) => any} createMap Function to make the current value map.
 * @param {Record<string, any>} [values] Values.
 * @returns {any} Draft.
 */
const createDraft = (createMap, values = { title: 'Original' }) =>
  createState(
    /** @type {any} */ ({
      originalLocales: { en: true },
      currentLocales: { en: true },
      originalSlugs: {},
      currentSlugs: {},
      originalValues: { en: structuredClone(values) },
      currentValues: { en: createMap(structuredClone(values)) },
    }),
  );

describe.each([
  ['value maps with a version', createValueMap],
  ['plain value maps', (/** @type {Record<string, any>} */ values) => values],
])('isEntryModified() with %s', (_label, createMap) => {
  it('should see a value written, added or deleted right before the check', () => {
    const draft = createDraft(createMap);
    const values = draft.currentValues.en;

    expect(isEntryModified(draft)).toBe(false);

    values.title = 'Changed';
    expect(isEntryModified(draft)).toBe(true);

    values.title = 'Original';
    expect(isEntryModified(draft)).toBe(false);

    values.body = 'Body';
    expect(isEntryModified(draft)).toBe(true);

    delete values.body;
    expect(isEntryModified(draft)).toBe(false);

    delete values.title;
    expect(isEntryModified(draft)).toBe(true);
  });

  it('should not be misled by the reading of a list or an object', () => {
    const draft = createDraft(createMap, { tags: [], 'tags.0': 'a', meta: {}, 'meta.x': 1 });

    // Done by the editor and the preview of the fields
    expect(getSubtree(getValueMapSnapshot(draft, 'en'), 'tags')).toEqual(['a']);
    expect(getSubtree(getValueMapSnapshot(draft, 'en'), 'meta')).toEqual({ x: 1 });
    expect(isEntryModified(draft)).toBe(false);
  });

  it('should run an effect again when a value changes', () => {
    const draft = createDraft(createMap);
    const check = vi.fn();

    const stop = createRootEffect(() => {
      check(isEntryModified(draft));
    });

    flushSync();
    expect(check).toHaveBeenLastCalledWith(false);

    draft.currentValues.en.title = 'Changed';
    flushSync();
    expect(check).toHaveBeenLastCalledWith(true);

    stop();
  });
});
