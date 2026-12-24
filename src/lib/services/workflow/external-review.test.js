import { beforeEach, describe, expect, test, vi } from 'vitest';

import { getAssetFoldersByPath } from '$lib/services/assets/folders';
import { cmsConfig } from '$lib/services/config';
import { getCollection } from '$lib/services/contents/collection';
import { getEntryFoldersByPath } from '$lib/services/contents/folders';
import {
  getAssetCollectionNames,
  getExternallyReviewedChanges,
  getPullRequestMenuURL,
  isExternalReviewCollection,
  isReviewedExternally,
} from '$lib/services/workflow/external-review';

vi.mock('$lib/services/assets/folders', () => ({ getAssetFoldersByPath: vi.fn() }));
vi.mock('$lib/services/contents/collection', () => ({ getCollection: vi.fn() }));
vi.mock('$lib/services/contents/folders', () => ({ getEntryFoldersByPath: vi.fn() }));

const url = 'https://example.com/pull/1';

const external = /** @type {any} */ ({
  name: 'posts',
  publish_mode: { type: 'editorial_workflow', external_review: true },
});

/**
 * Create an unpublished entry.
 * @param {string} collectionName Collection name.
 * @param {object} [pullRequest] Pull request overrides.
 * @param {string[]} [companions] Collection names of the entries riding along.
 * @returns {any} Entry.
 */
const createEntry = (collectionName, pullRequest = {}, companions = undefined) => ({
  locales: {},
  workflow: {
    collectionName,
    pullRequest: { url, files: [], ...pullRequest },
    companions: companions?.map((name) => ({ collectionName: name })),
  },
});

beforeEach(() => {
  cmsConfig.current = undefined;
  vi.mocked(getEntryFoldersByPath).mockReset().mockReturnValue([]);
  vi.mocked(getAssetFoldersByPath).mockReset().mockReturnValue([]);
  vi.mocked(getCollection).mockImplementation((name) =>
    name === 'posts' ? external : /** @type {any} */ ({ name }),
  );
});

describe('isExternalReviewCollection()', () => {
  test('reads the option of the collection, or of the site', () => {
    expect(isExternalReviewCollection(external)).toBe(true);
    expect(isExternalReviewCollection(undefined)).toBe(false);
    cmsConfig.current = /** @type {any} */ ({ publish_mode: external.publish_mode });
    expect(isExternalReviewCollection(undefined)).toBe(true);
  });
});

describe('getAssetCollectionNames()', () => {
  /**
   * Mock the media folders holding an asset.
   * @param {[string | undefined, string][]} folders Collection names and internal paths.
   */
  const mockFolders = (folders) => {
    vi.mocked(getAssetFoldersByPath).mockReturnValue(
      /** @type {any} */ (
        folders.map(([collectionName, internalPath]) => ({ collectionName, internalPath }))
      ),
    );
  };

  test('includes every collection sharing the folder', () => {
    mockFolders([
      ['posts', 'static/images'],
      [undefined, 'static/images'],
    ]);
    expect(getAssetCollectionNames('static/images/a.png')).toEqual(['posts', undefined]);
  });

  test('leaves out the folders around the one holding the asset', () => {
    mockFolders([
      ['pages', 'static/images/pages'],
      ['posts', 'static/images'],
      [undefined, ''],
    ]);
    expect(getAssetCollectionNames('static/images/pages/a.png')).toEqual(['pages']);

    // Not a parent, though the path starts the same
    mockFolders([
      ['b', 'static/image-{{slug}}'],
      ['a', 'static/image'],
    ]);
    expect(getAssetCollectionNames('static/image-a/a.png')).toEqual(['b', 'a']);
  });

  test('looks up a metadata file by its asset, and ignores an entry file', () => {
    getAssetCollectionNames('.sveltia/media/static/a.png.json');
    expect(getAssetFoldersByPath).toHaveBeenLastCalledWith('static/a.png');

    mockFolders([['posts', 'content/posts']]);
    vi.mocked(getEntryFoldersByPath).mockReturnValue([
      /** @type {any} */ ({ collectionName: 'posts' }),
    ]);
    expect(getAssetCollectionNames('content/posts/a.md')).toEqual([]);
  });
});

describe('isReviewedExternally()', () => {
  test('looks at the collections whose media folders hold the assets saved with it', () => {
    vi.mocked(getAssetFoldersByPath).mockImplementation((path) => [
      /** @type {any} */ ({
        collectionName: { posts: 'posts', photos: 'assets:photos' }[path.split('/')[1]],
        internalPath: 'static',
      }),
    ]);

    /**
     * Check an entry whose pull request also changes a file.
     * @param {object} file File.
     * @returns {boolean} Result.
     */
    const check = (file) => isReviewedExternally(createEntry('pages', { files: [file] }));

    expect(check({ path: 'static/posts/a.png' })).toBe(true);
    expect(check({ path: 'static/a.png', previousPath: 'static/posts/a.png' })).toBe(true);
    expect(check({ path: 'static/a.png' })).toBe(false);

    // The entry’s own collection opts out of the site-level option, so its uploads do as well
    cmsConfig.current = /** @type {any} */ ({ publish_mode: external.publish_mode });
    vi.mocked(getCollection).mockImplementation((name) =>
      name && !name.startsWith('assets:')
        ? /** @type {any} */ ({
            name,
            publish_mode: { type: 'editorial_workflow', external_review: false },
          })
        : undefined,
    );
    expect(check({ path: 'static/a.png' })).toBe(false);
    // So do those to the folder of an asset collection
    expect(check({ path: 'static/photos/a.png' })).toBe(false);
  });

  test('ignores a collection sharing the folder the entry’s own assets are stored in', () => {
    /**
     * Mock a folder shared by two collections.
     * @param {boolean} entryRelative Whether the assets are stored alongside the entries.
     */
    const mockSharedFolder = (entryRelative) => {
      vi.mocked(getAssetFoldersByPath).mockReturnValue(
        /** @type {any} */ (
          ['posts', 'pages'].map((collectionName) => ({
            collectionName,
            internalPath: 'content',
            entryRelative,
          }))
        ),
      );
    };

    const files = [{ path: 'content/a.png' }];

    mockSharedFolder(true);
    expect(isReviewedExternally(createEntry('pages', { files }))).toBe(false);
    expect(isReviewedExternally(createEntry('tags', { files }))).toBe(true);
    // A folder of its own that both collections use isn’t the entry’s
    mockSharedFolder(false);
    expect(isReviewedExternally(createEntry('pages', { files }))).toBe(true);
  });

  test('looks at the collection of the entry and of its companions', () => {
    expect(isReviewedExternally(createEntry('posts'))).toBe(true);
    expect(isReviewedExternally(createEntry('pages'))).toBe(false);
    expect(isReviewedExternally(createEntry('pages', {}, ['tags']))).toBe(false);
    expect(isReviewedExternally(createEntry('pages', {}, ['tags', 'posts']))).toBe(true);
  });

  test('looks at the collections of the entries a rename or deletion rewrites', () => {
    /**
     * Create an unpublished entry whose pull request also changes another file.
     * @param {string} status Status.
     * @param {string} path Path of the other file.
     * @returns {any} Entry.
     */
    const createChange = (status, path) => ({
      locales: { _default: { path: 'tags/a.md' } },
      workflow: {
        status,
        collectionName: 'tags',
        previousPaths: ['posts/moved.md'],
        pullRequest: { files: [{ path: 'tags/a.md' }, { path }] },
      },
    });

    vi.mocked(getEntryFoldersByPath).mockImplementation((path) =>
      path.endsWith('.md') ? [/** @type {any} */ ({ collectionName: path.split('/')[0] })] : [],
    );

    expect(isReviewedExternally(createChange('pending_deletion', 'posts/b.md'))).toBe(true);
    expect(isReviewedExternally(createChange('pending_deletion', 'pages/b.md'))).toBe(false);
    expect(isReviewedExternally(createChange('pending_deletion', 'images/b.png'))).toBe(false);
    // A path of the entry itself
    expect(isReviewedExternally(createChange('pending_deletion', 'posts/moved.md'))).toBe(false);
    expect(isReviewedExternally(createChange('pending_publish', 'posts/b.md'))).toBe(true);
  });
});

describe('getPullRequestMenuURL()', () => {
  test('offers the pull request with external review or developer mode', () => {
    expect(getPullRequestMenuURL(undefined, true)).toBeUndefined();
    expect(getPullRequestMenuURL(createEntry('posts'), false)).toBe(url);
    expect(getPullRequestMenuURL(createEntry('pages'), false)).toBeUndefined();
    expect(getPullRequestMenuURL(createEntry('pages'), true)).toBe(url);
    expect(getPullRequestMenuURL(createEntry('posts', { url: undefined }), true)).toBeUndefined();
    expect(getPullRequestMenuURL(createEntry('posts', { closed: true }), true)).toBeUndefined();
  });
});

describe('getExternallyReviewedChanges()', () => {
  beforeEach(() => {
    vi.mocked(getEntryFoldersByPath).mockImplementation(
      (path) => /** @type {any} */ ([{ collectionName: path.split('/')[0] }]),
    );
  });

  /**
   * Check the given changes to an entry of the `pages` collection.
   * @param {any[]} changes Changes.
   * @returns {string[]} Collection names.
   */
  const check = (changes) =>
    getExternallyReviewedChanges({ changes, ownName: 'pages', ownPaths: ['posts/own.md'] });

  test('lists each externally reviewed collection once, leaving out the own files', () => {
    expect(
      check([
        { action: 'update', path: 'posts/own.md' },
        { action: 'update', path: 'posts/a.md' },
        { action: 'delete', path: 'posts/b.md' },
        { action: 'update', path: 'tags/c.md' },
      ]),
    ).toEqual(['posts']);
  });

  test('includes the path a file is moved from', () => {
    expect(check([{ action: 'move', path: 'tags/a.md', previousPath: 'posts/a.md' }])).toEqual([
      'posts',
    ]);
  });

  test('finds nothing in the own files or unreviewed collections', () => {
    expect(check([{ action: 'update', path: 'posts/own.md' }])).toEqual([]);
    expect(check([{ action: 'update', path: 'tags/a.md' }])).toEqual([]);
  });
});
