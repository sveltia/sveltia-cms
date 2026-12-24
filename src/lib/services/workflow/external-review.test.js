import { beforeEach, describe, expect, test, vi } from 'vitest';

import { cmsConfig } from '$lib/services/config';
import { getCollection } from '$lib/services/contents/collection';
import { getEntryFoldersByPath } from '$lib/services/contents/folders';
import {
  getPullRequestMenuURL,
  isExternalReviewCollection,
  isReviewedExternally,
} from '$lib/services/workflow/external-review';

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

describe('isReviewedExternally()', () => {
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
