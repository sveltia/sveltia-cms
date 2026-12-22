// @vitest-environment happy-dom

import { afterEach, describe, expect, test, vi } from 'vitest';

import {
  clearChangeSetCommit,
  getChangeSetName,
  hasChangeSetCommit,
  hasUnseenChanges,
  markHeadSeen,
  resetSeenHeads,
  saveChangeSetCommit,
  saveChangeSetName,
} from '$lib/services/workflow/change-set-state';

describe('change set names', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  test('falls back to the ID in the branch name when storage is blocked', () => {
    vi.stubGlobal('localStorage', {
      /**
       * Fail like blocked storage.
       * @throws {Error} Always.
       * @throws {Error} Always.
       */
      getItem: () => {
        throw new Error('blocked');
      },
      /**
       * Fail like blocked storage.
       * @throws {Error} Always.
       * @throws {Error} Always.
       */
      setItem: () => {
        throw new Error('blocked');
      },
    });

    expect(() => saveChangeSetName('cms/@changes/a', 'Name')).not.toThrow();
    expect(getChangeSetName('cms/@changes/a')).toBe('a');
  });
});

describe('commits made here', () => {
  test('are on record only when storage works', () => {
    saveChangeSetCommit('cms/@changes/a');
    expect(hasChangeSetCommit('cms/@changes/a')).toBe(true);

    vi.stubGlobal('localStorage', {
      /**
       * Fail like blocked storage.
       * @throws {Error} Always.
       */
      getItem: () => {
        throw new Error('Blocked');
      },
      /**
       * Fail like blocked storage.
       * @throws {Error} Always.
       */
      setItem: () => {
        throw new Error('Blocked');
      },
    });
    expect(() => saveChangeSetCommit('cms/@changes/a')).not.toThrow();
    expect(hasChangeSetCommit('cms/@changes/a')).toBe(false);
    vi.unstubAllGlobals();
  });
});

describe('heads seen', () => {
  test('don’t count an earlier one as a change', () => {
    markHeadSeen('a');
    markHeadSeen('b');
    expect(hasUnseenChanges(/** @type {any} */ ({ headSHA: 'a' }))).toBe(false);
    expect(hasUnseenChanges(/** @type {any} */ ({ headSHA: 'c' }))).toBe(true);

    resetSeenHeads();
    markHeadSeen('c');
    expect(hasUnseenChanges(/** @type {any} */ ({ headSHA: 'a' }))).toBe(true);
    resetSeenHeads();
  });
});

describe('the commit marker', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  test('is forgotten once the request is known', () => {
    saveChangeSetCommit('cms/@changes/b');
    clearChangeSetCommit('cms/@changes/b');
    expect(hasChangeSetCommit('cms/@changes/b')).toBe(false);
  });

  test('can be cleared when storage is blocked', () => {
    vi.stubGlobal('localStorage', {
      /**
       * Fail like blocked storage.
       * @throws {Error} Always.
       */
      removeItem: () => {
        throw new Error('Blocked');
      },
    });

    expect(() => clearChangeSetCommit('cms/@changes/b')).not.toThrow();
  });
});
