import { beforeEach, describe, expect, test } from 'vitest';

import {
  applyLoadedFileChanges,
  clearLoadedFiles,
  getLoadedSha,
  setLoadedFiles,
} from './loaded-files.js';

beforeEach(() => {
  clearLoadedFiles();
});

describe('setLoadedFiles()', () => {
  test('records the SHA of each file', () => {
    setLoadedFiles([
      { path: 'a.md', sha: 'a1' },
      { path: 'b.md', sha: 'b1' },
    ]);

    expect(getLoadedSha('a.md')).toBe('a1');
    expect(getLoadedSha('b.md')).toBe('b1');
    expect(getLoadedSha('c.md')).toBeUndefined();
  });

  test('replaces the files recorded before', () => {
    setLoadedFiles([{ path: 'a.md', sha: 'a1' }]);
    setLoadedFiles([{ path: 'b.md', sha: 'b1' }]);

    expect(getLoadedSha('a.md')).toBeUndefined();
    expect(getLoadedSha('b.md')).toBe('b1');
  });
});

describe('clearLoadedFiles()', () => {
  test('forgets all the files', () => {
    setLoadedFiles([{ path: 'a.md', sha: 'a1' }]);
    clearLoadedFiles();

    expect(getLoadedSha('a.md')).toBeUndefined();
  });
});

describe('applyLoadedFileChanges()', () => {
  beforeEach(() => {
    setLoadedFiles([
      { path: 'a.md', sha: 'a1' },
      { path: 'b.md', sha: 'b1' },
      { path: 'c.md', sha: 'c1' },
    ]);
  });

  test('applies a creation, an update, a move and a deletion', () => {
    applyLoadedFileChanges(
      [
        { action: 'create', path: 'd.md' },
        { action: 'update', path: 'a.md' },
        { action: 'move', path: 'e.md', previousPath: 'b.md' },
        { action: 'delete', path: 'c.md' },
      ],
      { 'd.md': { sha: 'd1' }, 'a.md': { sha: 'a2' }, 'e.md': { sha: 'e1' } },
    );

    expect(getLoadedSha('d.md')).toBe('d1');
    expect(getLoadedSha('a.md')).toBe('a2');
    expect(getLoadedSha('e.md')).toBe('e1');
    expect(getLoadedSha('b.md')).toBeUndefined();
    expect(getLoadedSha('c.md')).toBeUndefined();
  });

  test('forgets a file whose new SHA isn’t known', () => {
    applyLoadedFileChanges(
      [
        { action: 'update', path: 'a.md' },
        { action: 'update', path: 'b.md' },
      ],
      { 'b.md': { sha: '' } },
    );

    expect(getLoadedSha('a.md')).toBeUndefined();
    expect(getLoadedSha('b.md')).toBeUndefined();
  });

  test('keeps a path filled by one change and vacated by another', () => {
    applyLoadedFileChanges(
      [
        { action: 'create', path: 'a.md' },
        { action: 'move', path: 'd.md', previousPath: 'a.md' },
        { action: 'create', path: 'b.md' },
        { action: 'delete', path: 'b.md' },
      ],
      { 'a.md': { sha: 'a2' }, 'd.md': { sha: 'a1' }, 'b.md': { sha: 'b2' } },
    );

    expect(getLoadedSha('a.md')).toBe('a2');
    expect(getLoadedSha('d.md')).toBe('a1');
    expect(getLoadedSha('b.md')).toBe('b2');
  });

  test('ignores a move without a previous path', () => {
    applyLoadedFileChanges([{ action: 'move', path: 'a.md' }], { 'a.md': { sha: 'a2' } });

    expect(getLoadedSha('a.md')).toBe('a2');
  });
});
