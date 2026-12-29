import { describe, expect, test } from 'vitest';

import {
  addCompanionFile,
  canHaveCompanionFiles,
  checkNewCompanionFileName,
  createCompanionFile,
  hasSlugInPath,
  removeCompanionFile,
} from './companion-files';

describe('canHaveCompanionFiles()', () => {
  test('tells whether a collection supports companion files', () => {
    expect(canHaveCompanionFiles({ folder: 'content' })).toBe(true);
    expect(canHaveCompanionFiles({ folder: 'content', meta: {}, nested: null })).toBe(true);
    expect(canHaveCompanionFiles({ file: 'content.json' })).toBe(false);
    expect(canHaveCompanionFiles({ folder: 'content', file: 'content.json' })).toBe(false);
    expect(canHaveCompanionFiles({ folder: 'content', nested: { depth: 2 } })).toBe(false);
    expect(canHaveCompanionFiles({ folder: 'content', meta: { path: {} } })).toBe(false);
  });
});

describe('checkNewCompanionFileName()', () => {
  test('checks the name', () => {
    const collection = { companion_files: [{ name: 'validity' }] };

    expect(checkNewCompanionFileName('', collection)).toBe('empty');
    expect(checkNewCompanionFileName('a>b', collection)).toBe('invalid');
    expect(checkNewCompanionFileName('validity', collection)).toBe('taken');
    expect(checkNewCompanionFileName('details', collection)).toBeUndefined();
    expect(checkNewCompanionFileName('details', {})).toBeUndefined();
  });
});

describe('hasSlugInPath()', () => {
  test('tells whether the path has the slug tag', () => {
    expect(hasSlugInPath('{{slug}}/a')).toBe(true);
    expect(hasSlugInPath('a')).toBe(false);
  });
});

describe('createCompanionFile()', () => {
  test('creates a file with a field', () => {
    expect(createCompanionFile({ name: 'a', label: 'A', path: '{{slug}}/a' })).toEqual({
      name: 'a',
      label: 'A',
      path: '{{slug}}/a',
      fields: [{ name: 'title', label: 'Title', widget: 'string' }],
    });
    expect(createCompanionFile({ name: 'a', path: '{{slug}}/a' })).not.toHaveProperty('label');
  });
});

describe('addCompanionFile() and removeCompanionFile()', () => {
  test('adds and removes files, along with the option', () => {
    /** @type {Record<string, any>} */
    const collection = { name: 'posts' };

    expect(addCompanionFile(collection, { name: 'a' })).toBe(collection.companion_files[0]);
    addCompanionFile(collection, { name: 'b' });
    removeCompanionFile(collection, 0);
    expect(collection.companion_files).toEqual([{ name: 'b' }]);
    removeCompanionFile(collection, 0);
    expect(collection).toEqual({ name: 'posts' });
    removeCompanionFile(collection, 0);
    expect(collection).toEqual({ name: 'posts' });
  });
});
