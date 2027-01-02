import { describe, expect, test } from 'vitest';

import { PUBLISH_REFUSED } from '$lib/services/backends/git/shared/publish-refusal';
import { assertListedFiles, assertMergeable } from '$lib/services/workflow/merge-rules';

describe('workflow/merge-rules', () => {
  describe('assertMergeable', () => {
    const pullRequest = { headSHA: 'abc' };

    const state = /** @type {any} */ ({
      headSHA: 'abc',
      onConfiguredBranches: true,
      complete: true,
      files: [],
    });

    test('lets the version shown through', () => {
      expect(() => assertMergeable(pullRequest, state)).not.toThrow();
    });

    test.each([
      ['it goes to another branch', { onConfiguredBranches: false }, 'other_changes'],
      ['it has too many files to tell', { complete: false }, 'other_changes'],
      ['the branch has moved on', { headSHA: 'def' }, 'entry_changed'],
    ])('refuses when %s', (_label, change, reason) => {
      expect(() => assertMergeable(pullRequest, { ...state, ...change })).toThrow(
        expect.objectContaining({ message: PUBLISH_REFUSED, cause: { reason, paths: [] } }),
      );
    });

    test('names the Git reference that keeps the files from being listed', () => {
      expect(() =>
        assertMergeable(pullRequest, {
          ...state,
          complete: false,
          conflictingRef: 'refs/tags/main',
        }),
      ).toThrow(
        expect.objectContaining({
          message: PUBLISH_REFUSED,
          cause: { reason: 'ref_conflict', paths: [], ref: 'refs/tags/main' },
        }),
      );
    });

    test('refuses files whose names can’t be read, even if one is the entry’s', () => {
      // One is named with the replacement character itself, and the other with an invalid byte the
      // API replaces with it, so they go by the same path
      const path = 'images/photo-\uFFFD.png';

      const files = /** @type {any[]} */ ([
        { path, status: 'added', mode: '100644' },
        { path, status: 'added', mode: '100644' },
        { path: 'images/new.png', previousPath: 'images/\uFFFD.png', status: 'renamed' },
      ]);

      expect(() => assertMergeable(pullRequest, { ...state, files })).toThrow(
        expect.objectContaining({
          message: PUBLISH_REFUSED,
          cause: { reason: 'other_changes', paths: [path, 'images/\uFFFD.png'] },
        }),
      );
    });

    test('refuses a pull request without a head on record', () => {
      expect(() => assertMergeable({}, { ...state, headSHA: undefined })).toThrow(
        expect.objectContaining({ cause: { reason: 'entry_changed', paths: [] } }),
      );
    });
  });

  describe('assertListedFiles', () => {
    const pullRequest = {
      files: /** @type {any[]} */ (['static/a.png', 'static/b.png'].map((path) => ({ path }))),
    };

    /**
     * Build a merge state with the given files.
     * @param {any[]} files Changed files.
     * @returns {any} Merge state.
     */
    const createState = (files) => ({ files });

    test('lets listed files through, including removals without a mode', () => {
      const state = createState([
        { path: 'static/a.png', status: 'added', mode: '100644' },
        { path: 'static/b.png', status: 'removed' },
      ]);

      expect(() => assertListedFiles(pullRequest, state, () => false)).not.toThrow();
    });

    test('refuses unlisted files, unsupported modes and what the caller refuses', () => {
      const state = createState([
        { path: 'static/c.png', status: 'removed' },
        { path: 'static/a.png', status: 'modified', mode: '120000' },
        { path: 'static/b.png', status: 'modified', mode: '100644' },
      ]);

      expect(() =>
        assertListedFiles(pullRequest, state, ({ path }) => path === 'static/b.png'),
      ).toThrow(
        expect.objectContaining({
          message: PUBLISH_REFUSED,
          cause: {
            reason: 'other_changes',
            paths: ['static/c.png', 'static/a.png', 'static/b.png'],
          },
        }),
      );
    });
  });
});
