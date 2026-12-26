import { beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest';

import { getAssetFoldersByPath } from '$lib/services/assets/folders';
import { allAssets } from '$lib/services/assets/state';

import {
  canManageAssetRequest,
  canPublishAssetRequest,
  canReviewAssetRequestExternally,
  getAssetRequestCollections,
  getAssetRequestStage,
  getAssetRequestStages,
  getNextAssetRequestStage,
  isAssetRequestReviewedExternally,
} from './asset-stages.js';

const state = vi.hoisted(() => ({
  locked: false,
  readonly: false,
  mergeLocked: false,
  directPublish: false,
  stages: ['draft', 'pending_review', 'pending_publish'],
  /** @type {Record<string, string[]> | undefined} */
  stagesByCollection: undefined,
  /** @type {Record<string, boolean> | undefined} */
  directByCollection: undefined,
  /** @type {string[]} */
  external: [],
}));

vi.mock('$lib/services/assets/folders', () => ({
  getAssetFoldersByPath: vi.fn(() => []),
  assetsLocked: {
    /**
     * Get the stubbed locked flag.
     * @returns {boolean} Flag.
     */
    get current() {
      return state.locked;
    },
  },
}));
vi.mock('$lib/services/assets/metadata', () => ({
  isAssetMetadataPath: vi.fn((/** @type {string} */ path) => path.startsWith('.sveltia/media/')),
  getAssetPathFromMetadataPath: vi.fn((/** @type {string} */ path) =>
    path.slice('.sveltia/media/'.length, -'.json'.length),
  ),
}));
vi.mock('$lib/services/assets/state', () => ({ allAssets: { current: [] } }));
vi.mock('$lib/services/backends/branch-access', () => ({
  mergeLockedBranch: {
    /**
     * Get the stubbed mergeLocked flag.
     * @returns {boolean} Flag.
     */
    get current() {
      return state.mergeLocked;
    },
  },
}));
vi.mock('$lib/services/contents/folders', () => ({ getEntryFoldersByPath: vi.fn(() => []) }));
vi.mock('$lib/services/config/readonly', () => ({
  isReadonly: vi.fn(() => state.readonly),
}));
vi.mock('$lib/services/contents/collection', () => ({
  getCollection: vi.fn((name) => ({ name })),
}));
vi.mock('$lib/services/workflow/stages', async () => ({
  getWorkflowStages: vi.fn(
    (/** @type {any} */ collection) => state.stagesByCollection?.[collection?.name] ?? state.stages,
  ),
  getCollectionPublishModeOptions: vi.fn((/** @type {any} */ collection) => ({
    directPublish: state.directByCollection?.[collection?.name] ?? state.directPublish,
    externalReview: state.external.includes(collection?.name ?? 'site'),
  })),
  resolveStage: vi.fn((/** @type {string} */ status, /** @type {string[]} */ stages) =>
    stages.includes(status) ? status : 'draft',
  ),
}));

const request = /** @type {any} */ ({
  branch: 'cms/=assets/aaaa1111',
  status: 'draft',
  files: [],
});

describe('workflow/asset-stages', () => {
  beforeEach(() => {
    Object.assign(state, {
      locked: false,
      readonly: false,
      mergeLocked: false,
      directPublish: false,
      stages: ['draft', 'pending_review', 'pending_publish'],
      stagesByCollection: undefined,
      directByCollection: undefined,
      external: [],
    });
    allAssets.current = [];
  });

  test('follows the collections of the assets, or the site', () => {
    expect(getAssetRequestCollections(request)).toEqual([undefined]);

    allAssets.current = /** @type {any} */ ([
      { path: 'x', workflow: { branch: 'other' }, folder: { collectionName: 'x' } },
      { path: 'static/a.png', workflow: { branch: request.branch }, folder: {} },
      {
        path: 'static/p.png',
        workflow: { branch: request.branch },
        folder: { collectionName: 'posts' },
      },
    ]);

    expect(getAssetRequestCollections(request)).toEqual([undefined, { name: 'posts' }]);
    expect(getAssetRequestCollections(request, [])).toEqual([undefined]);

    // A published asset the pull request deletes, and one it edits the metadata of
    allAssets.current = /** @type {any} */ ([
      { path: 'static/b.png', folder: { collectionName: 'posts' } },
      { path: 'static/c.png', folder: { collectionName: 'pages' } },
    ]);

    expect(
      getAssetRequestCollections({
        ...request,
        files: [
          { path: 'static/b.png', deleted: true },
          { path: '.sveltia/media/static/c.png.json' },
        ],
      }),
    ).toEqual([{ name: 'posts' }, { name: 'pages' }]);
  });

  test('follows the collection with the most stages, and publishes early only if all agree', () => {
    allAssets.current = /** @type {any} */ ([
      {
        path: 'static/a.png',
        workflow: { branch: request.branch },
        folder: { collectionName: 'a' },
      },
      {
        path: 'static/b.png',
        workflow: { branch: request.branch },
        folder: { collectionName: 'b' },
      },
    ]);
    state.stagesByCollection = { a: ['draft'], b: ['draft', 'pending_review', 'pending_publish'] };
    state.directByCollection = { a: true, b: false };

    expect(getAssetRequestStages(request)).toEqual(['draft', 'pending_review', 'pending_publish']);
    expect(canPublishAssetRequest(request)).toBe(false);

    // Whichever comes first
    expect(getAssetRequestStages(request, [...allAssets.current].reverse())).toEqual([
      'draft',
      'pending_review',
      'pending_publish',
    ]);

    state.directByCollection = { a: true, b: true };

    expect(canPublishAssetRequest(request)).toBe(true);
  });

  test('gets the stages, the current one and the next one', () => {
    expect(getAssetRequestStages(request)).toEqual(state.stages);
    expect(getAssetRequestStage(request)).toBe('draft');
    expect(getNextAssetRequestStage(request)).toBe('pending_review');
    expect(getNextAssetRequestStage({ ...request, status: 'pending_publish' })).toBeUndefined();
  });

  test('can be published from the last stage only, unless direct publishing is on', () => {
    expect(canPublishAssetRequest(request)).toBe(false);
    expect(canPublishAssetRequest({ ...request, status: 'pending_publish' })).toBe(true);

    state.directPublish = true;

    expect(canPublishAssetRequest(request)).toBe(true);
  });

  test('is managed by a user who can merge, outside a locked library', () => {
    expect(canManageAssetRequest(request)).toBe(true);
    expect(canManageAssetRequest({ ...request, canMerge: false })).toBe(false);
    expect(canManageAssetRequest({ ...request, fork: { owner: 'o', repo: 'r' } })).toBe(false);

    state.locked = true;
    expect(canManageAssetRequest(request)).toBe(false);
    state.locked = false;
    state.readonly = true;
    expect(canManageAssetRequest(request)).toBe(false);
    state.readonly = false;
    state.mergeLocked = true;
    expect(canManageAssetRequest(request)).toBe(false);
  });

  test('matches the files by path where the asset list can’t tell', () => {
    vi.mocked(getAssetFoldersByPath).mockImplementation((path) =>
      (path.includes('shared') ? ['a', 'b'] : ['c']).map(
        (collectionName) => /** @type {any} */ ({ collectionName, internalPath: 'static' }),
      ),
    );
    onTestFinished(() => {
      vi.mocked(getAssetFoldersByPath).mockReset().mockReturnValue([]);
    });

    allAssets.current = /** @type {any} */ ([
      { path: 'static/shared.png', folder: { collectionName: 'a' } },
    ]);

    const shared = { ...request, files: [{ path: 'static/shared.png' }] };
    const mixed = { ...request, files: [...shared.files, { path: 'static/gone.png' }] };

    // Only a collection reviewed externally counts besides the one the asset is listed under
    expect(getAssetRequestCollections(shared)).toEqual([{ name: 'a' }]);
    expect(getAssetRequestCollections(mixed)).toEqual([{ name: 'a' }, { name: 'c' }]);
    state.external = ['b'];
    expect(getAssetRequestCollections(shared)).toEqual([{ name: 'a' }, { name: 'b' }]);
    expect(canPublishAssetRequest(shared)).toBe(false);
    state.external = ['c'];
    expect(isAssetRequestReviewedExternally(shared)).toBe(false);
    expect(isAssetRequestReviewedExternally(mixed)).toBe(true);
  });

  test('follows the site for an unlisted file outside the media folders', () => {
    allAssets.current = /** @type {any} */ ([
      { path: 'static/a.png', folder: { collectionName: 'a' } },
    ]);

    const mixed = { ...request, files: [{ path: 'static/a.png' }, { path: 'other/b.png' }] };

    expect(getAssetRequestCollections(mixed)).toEqual([{ name: 'a' }, undefined]);
    state.external = ['site'];
    expect(isAssetRequestReviewedExternally(mixed)).toBe(true);
  });

  test('leaves a pull request reviewed externally to the Git service', () => {
    const ready = { ...request, status: 'pending_publish', url: 'https://example.com/pull/1' };

    expect(isAssetRequestReviewedExternally(ready)).toBe(false);
    expect(canReviewAssetRequestExternally(ready)).toBe(false);
    expect(canPublishAssetRequest(ready)).toBe(true);

    // The global media folder follows the site-level option
    state.external = ['site'];
    state.directPublish = true;
    expect(isAssetRequestReviewedExternally(ready)).toBe(true);
    expect(canPublishAssetRequest(ready)).toBe(false);
    expect(canReviewAssetRequestExternally(ready)).toBe(true);
    expect(canReviewAssetRequestExternally({ ...ready, status: 'draft' })).toBe(false);
    expect(canReviewAssetRequestExternally({ ...ready, url: undefined })).toBe(false);

    // Any of the collections changed
    state.external = ['b'];
    allAssets.current = /** @type {any} */ (
      ['a', 'b'].map((name) => ({
        path: `static/${name}.png`,
        workflow: { branch: request.branch },
        folder: { collectionName: name },
      }))
    );
    expect(canPublishAssetRequest(ready)).toBe(false);
  });
});
