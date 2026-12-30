// @vitest-environment happy-dom

import { flushSync } from 'svelte';
import { describe, expect, test, vi } from 'vitest';

import { createValueMap } from '$lib/services/contents/draft/create/versioned-map.svelte';
import { trackDraft } from '$lib/services/contents/editor/live-preview/track.svelte';
import { createState } from '$lib/services/utils/state.svelte';

describe('trackDraft()', () => {
  test('makes an effect run again when the draft changes', () => {
    const draft = /** @type {any} */ (
      createState({
        currentValues: { en: createValueMap({ title: 'a' }) },
        currentLocales: { en: true },
        currentSlugs: { _: 'a' },
        slugEditor: {},
        currentPath: '',
        pathPicked: false,
        files: {},
        pendingEntries: [],
      })
    );

    const run = vi.fn();

    const cleanUp = $effect.root(() => {
      $effect(() => {
        trackDraft(draft);
        run();
      });
    });

    flushSync();
    expect(run).toHaveBeenCalledTimes(1);

    draft.currentValues.en.title = 'b';
    flushSync();
    draft.currentSlugs._ = 'b';
    flushSync();
    draft.currentPath = 'x';
    flushSync();
    draft.files['blob:a'] = { file: new File([], 'a.png') };
    flushSync();
    draft.pendingEntries.push({ changes: [] });
    flushSync();
    expect(run).toHaveBeenCalledTimes(6);
    cleanUp();
  });

  test('tracks the companion file drafts as well', () => {
    /**
     * Create the draft of a file.
     * @returns {any} Draft.
     */
    const createFileDraft = () =>
      createState({
        currentValues: { en: createValueMap({ note: 'a' }) },
        currentLocales: { en: true },
        currentSlugs: {},
        slugEditor: {},
        files: {},
        interacted: false,
      });

    const fileDraft = createFileDraft();
    const draft = /** @type {any} */ (createFileDraft());

    draft.companionFiles = [{ name: 'meta', draft: fileDraft }];

    const run = vi.fn();

    const cleanUp = $effect.root(() => {
      $effect(() => {
        trackDraft(draft);
        run();
      });
    });

    flushSync();
    fileDraft.currentValues.en.note = 'b';
    flushSync();
    fileDraft.currentLocales.en = false;
    flushSync();
    fileDraft.interacted = true;
    flushSync();
    expect(run).toHaveBeenCalledTimes(4);
    cleanUp();
  });
});
