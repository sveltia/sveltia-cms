import path from 'path';

import { describe, expect, it } from 'vitest';

import { APP_CHUNKS, getAppChunkModules, getChunkEntry } from './app-chunks.js';
import { isBundledPackage, isCodeFile } from './chunk-modules.js';

/**
 * Get the path of a source module.
 * @param {string} file Path relative to `src/lib`.
 * @returns {string} Absolute path.
 */
const lib = (file) => path.resolve('src/lib', file);

/**
 * Get the modules bundled into a chunk.
 * @param {string} name Chunk name.
 * @returns {Set<string>} Absolute paths.
 */
const getChunkFiles = (name) =>
  /** @type {Set<string>} */ (
    getAppChunkModules().chunkFiles.get(path.resolve(getChunkEntry(name)))
  );

describe('isCodeFile()', () => {
  it('tells code from data and assets imported with a query', () => {
    expect(isCodeFile('/a/b.js')).toBe(true);
    expect(isCodeFile('/a/b.svelte')).toBe(true);
    expect(isCodeFile('/a/b.yaml?chunk=ai')).toBe(false);
    expect(isCodeFile('/a/b.svg?raw&inline')).toBe(false);
  });
});

describe('isBundledPackage()', () => {
  it('matches the package and the modules in it', () => {
    expect(isBundledPackage('diff/lib/x.js', ['diff'])).toBe(true);
    expect(isBundledPackage('different', ['diff'])).toBe(false);
  });
});

// It reads the whole source, which takes a while on a busy machine
describe('getAppChunkModules()', { timeout: 60000 }, () => {
  it('keeps out of the main bundle the modules only chunks import', () => {
    const { mainFiles, ownFiles } = getAppChunkModules();

    [
      'services/utils/safe-markdown.js',
      'services/integrations/media-libraries/youtube/search.js',
      'components/common/breadcrumb.svelte',
    ].forEach((file) => {
      expect(mainFiles.has(lib(file))).toBe(false);
      expect(ownFiles.has(lib(file))).toBe(true);
    });
  });

  it('never owns a module the main bundle reaches', () => {
    const { mainFiles, ownFiles } = getAppChunkModules();

    expect([...ownFiles].filter((file) => mainFiles.has(file))).toEqual([]);
  });

  it('shares a module several chunks own, rather than one of them', () => {
    const file = lib('services/utils/safe-markdown.js');
    const users = APP_CHUNKS.filter((name) => getChunkFiles(name).has(file));

    expect(users.length).toBeGreaterThan(1);
    expect(getAppChunkModules().sharedModules.some(({ id }) => id === file)).toBe(false);
  });
});
