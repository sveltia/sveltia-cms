import { beforeEach, describe, expect, test, vi } from 'vitest';

import { assetMetadataFiles } from '$lib/services/assets/metadata';
import { allAssets } from '$lib/services/assets/state';
import { getAttachedFiles } from '$lib/services/workflow/attached-files';

vi.mock('$lib/services/backends/process', () => ({
  /**
   * List the files in the `static` folder as assets.
   * @param {{ path: string }[]} files Files.
   * @returns {any} File list.
   */
  createFileList: (files) => ({
    assetFiles: files.filter(({ path }) => path.startsWith('static/')),
    assetMetadataFiles: files.filter(({ path }) => path.startsWith('.sveltia/media/')),
  }),
}));

/**
 * Create an unpublished entry.
 * @param {object[]} files Files in its pull request.
 * @returns {any} Entry.
 */
const createEntry = (files) => ({ workflow: { pullRequest: { files } } });

describe('getAttachedFiles', () => {
  beforeEach(() => {
    allAssets.current = [];
    assetMetadataFiles.current = [];
  });

  test('returns nothing for a pull request without assets', () => {
    expect(
      getAttachedFiles(
        createEntry([
          { path: 'content/posts/hello.md', deleted: false },
          { path: 'static/gone.png', deleted: true },
        ]),
      ),
    ).toEqual([]);
  });

  test('tells the files replacing a published one from the new ones', () => {
    const branch = 'cms/posts/hello';

    allAssets.current = /** @type {any[]} */ ([
      { path: 'static/logo.png', workflow: { branch, replacedAsset: { path: 'static/logo.png' } } },
      { path: 'static/new.png', workflow: { branch } },
      // Not merged into the list yet
      { path: 'static/photo.png' },
    ]);

    expect(
      getAttachedFiles(
        createEntry([
          { path: 'static/photo.png', deleted: false },
          { path: 'static/new.png', deleted: false },
          { path: 'static/logo.png', deleted: false },
          { path: 'static/unknown.png', deleted: false },
        ]),
      ),
    ).toEqual([
      { path: 'static/logo.png', replaced: true },
      { path: 'static/new.png', replaced: false },
      { path: 'static/photo.png', replaced: true },
      { path: 'static/unknown.png', replaced: false },
    ]);
  });

  test('lists the metadata files added, changed and removed, by their asset', () => {
    assetMetadataFiles.current = /** @type {any[]} */ ([
      { path: '.sveltia/media/static/b.png.json' },
      { path: '.sveltia/media/static/c.png.json' },
    ]);

    expect(
      getAttachedFiles(
        createEntry([
          { path: '.sveltia/media/static/c.png.json', deleted: true },
          { path: '.sveltia/media/static/b.png.json', deleted: false },
          { path: '.sveltia/media/static/a.png.json', deleted: false },
          { path: 'static/a.png', deleted: false },
        ]),
      ),
    ).toEqual([
      { path: 'static/a.png', replaced: false },
      { path: 'static/a.png', replaced: false, details: 'added' },
      { path: 'static/b.png', replaced: true, details: 'changed' },
      { path: 'static/c.png', replaced: true, details: 'removed' },
    ]);
  });
});
