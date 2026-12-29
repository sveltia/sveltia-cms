import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { getAssetFoldersByPath } from '$lib/services/assets/folders';
import { cmsConfig } from '$lib/services/config';
import { allEntries } from '$lib/services/contents';
import { getCollection } from '$lib/services/contents/collection';
import { matchesCollectionFilter } from '$lib/services/contents/collection/entries';
import { getEntryFoldersByPath } from '$lib/services/contents/folders';
import {
  getChangedCollections,
  getChangeSetStage,
  getChangeSetStages,
  getExternalAssetCollections,
  getFileCollections,
} from '$lib/services/workflow/change-set-stages';
import { forkedRepository } from '$lib/services/workflow/open-authoring';

vi.mock('$lib/services/assets/folders', async (importOriginal) => ({
  .../** @type {object} */ (await importOriginal()),
  getAssetFoldersByPath: vi.fn(() => []),
}));
vi.mock('$lib/services/config', () => ({ cmsConfig: { current: undefined } }));
vi.mock('$lib/services/contents', () => ({
  allEntries: { current: [] },
  allEntryFolders: { current: [] },
}));
vi.mock('$lib/services/contents/collection', () => ({ getCollection: vi.fn() }));
vi.mock('$lib/services/contents/collection/entries', () => ({ matchesCollectionFilter: vi.fn() }));
vi.mock('$lib/services/contents/entry/paths', () => ({
  getEntryPaths: vi.fn((entry) => entry.paths),
}));
vi.mock('$lib/services/contents/folders', () => ({ getEntryFoldersByPath: vi.fn(() => []) }));

/**
 * Build a pull request.
 * @param {Record<string, any>} [props] Properties.
 * @returns {any} Pull request.
 */
const createRequest = (props) => ({
  status: 'pending_review',
  files: [{ path: 'content/a.md' }],
  ...props,
});

/** @type {any} */
const external = {
  name: 'legal',
  publish_mode: { type: 'editorial_workflow', external_review: true },
};

beforeEach(() => {
  cmsConfig.current = /** @type {any} */ ({ publish_mode: 'editorial_workflow' });
  allEntries.current = [];
});

afterEach(() => {
  forkedRepository.current = undefined;
  vi.mocked(getCollection).mockReset();
  vi.mocked(getEntryFoldersByPath).mockReset().mockReturnValue([]);
  vi.mocked(getAssetFoldersByPath).mockReset().mockReturnValue([]);
});

describe('getFileCollections()', () => {
  test('lists every collection sharing the folder unless the entry tells them apart', () => {
    vi.mocked(getEntryFoldersByPath).mockReturnValue(
      /** @type {any} */ ([{ collectionName: 'news' }, { collectionName: 'legal' }]),
    );
    vi.mocked(getCollection).mockImplementation((name) => /** @type {any} */ ({ name }));
    vi.mocked(matchesCollectionFilter).mockImplementation(
      (collection) => /** @type {any} */ (collection).name === 'legal',
    );

    const all = getFileCollections('content/a.md');

    expect(all.map(({ collection }) => collection.name)).toEqual(['news', 'legal']);
    expect(
      getFileCollections('content/a.md', /** @type {any} */ ({})).map(
        ({ collection }) => collection.name,
      ),
    ).toEqual(['legal']);
  });

  test('leaves out a collection no longer configured', () => {
    vi.mocked(getEntryFoldersByPath).mockReturnValue(
      /** @type {any} */ ([{ collectionName: 'gone' }]),
    );

    expect(getFileCollections('content/a.md')).toEqual([]);
  });
});

describe('getChangedCollections()', () => {
  test('lists the collections once until the entries or the files are replaced', () => {
    vi.mocked(getCollection).mockReturnValue(external);

    const request = createRequest({
      files: [{ path: 'content/a.md', previousPath: 'content/b.md' }],
    });

    expect(getChangedCollections(request)).toEqual([]);

    vi.mocked(getEntryFoldersByPath).mockReturnValue(
      /** @type {any} */ ([{ collectionName: 'legal' }]),
    );
    expect(getChangedCollections(request)).toEqual([]);
    expect(getChangedCollections({ ...request, files: [...request.files] })).toEqual([external]);

    allEntries.current = /** @type {any} */ ([{ paths: ['content/a.md'] }]);
    expect(getChangedCollections(request)).toEqual([external]);
  });
});

describe('getExternalAssetCollections()', () => {
  test('lists the externally reviewed collections whose media files change', () => {
    vi.mocked(getAssetFoldersByPath).mockImplementation((path) =>
      path.startsWith('static/legal/')
        ? /** @type {any} */ ([{ collectionName: 'legal' }, { collectionName: undefined }])
        : [],
    );
    vi.mocked(getCollection).mockReturnValue(external);

    expect(
      getExternalAssetCollections(createRequest({ files: [{ path: 'static/legal/a.pdf' }] })),
    ).toEqual([external]);
    expect(getExternalAssetCollections(createRequest({ files: [{ path: 'a.pdf' }] }))).toEqual([]);
  });
});

describe('getChangeSetStages()', () => {
  test('follows the site-level stages', () => {
    expect(getChangeSetStages()).toEqual(['draft', 'pending_review', 'pending_publish']);
    expect(getChangeSetStages(createRequest())).toHaveLength(3);
  });

  test('adds the stages of a collection under review', () => {
    cmsConfig.current = /** @type {any} */ ({ publish_mode: 'preview' });
    expect(getChangeSetStages(createRequest())).toEqual(['draft']);

    vi.mocked(getEntryFoldersByPath).mockReturnValue(
      /** @type {any} */ ([{ collectionName: 'posts' }]),
    );
    vi.mocked(getCollection).mockReturnValue(
      /** @type {any} */ ({ publish_mode: 'editorial_workflow' }),
    );

    expect(getChangeSetStages(createRequest({ files: [{ path: 'content/a.md' }] }))).toEqual([
      'draft',
      'pending_review',
      'pending_publish',
    ]);
  });

  test('adds no stages for a collection without review', () => {
    cmsConfig.current = /** @type {any} */ ({ publish_mode: 'preview' });
    vi.mocked(getEntryFoldersByPath).mockReturnValue(
      /** @type {any} */ ([{ collectionName: 'posts' }]),
    );
    vi.mocked(getCollection).mockReturnValue(/** @type {any} */ ({ publish_mode: 'simple' }));

    expect(getChangeSetStages(createRequest())).toEqual(['draft']);
  });

  test('only has the stages open to an Open Authoring contributor', () => {
    forkedRepository.current = { owner: 'contributor', repo: 'site' };

    expect(getChangeSetStages(createRequest())).toEqual(['draft', 'pending_review']);
  });
});

describe('getChangeSetStage()', () => {
  test('resolves the status against the stages', () => {
    expect(getChangeSetStage(createRequest({ status: 'pending_publish' }))).toBe('pending_publish');

    cmsConfig.current = /** @type {any} */ ({ publish_mode: 'preview' });
    expect(getChangeSetStage(createRequest({ status: 'pending_publish' }))).toBe('draft');
  });
});
