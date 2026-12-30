import { beforeEach, describe, expect, test, vi } from 'vitest';

import { changeSet, isChangeSetsEnabled } from '$lib/services/backends/branch-selection';
import { isReadonly } from '$lib/services/config/readonly';
import { allUnpublishedEntries, workflowDataReady, workflowEnabled } from '$lib/services/workflow';
import { assetRequests } from '$lib/services/workflow/asset-branch';
import { changeSetRequests } from '$lib/services/workflow/change-set-state';
import { openAuthoring } from '$lib/services/workflow/open-authoring';
import { reviewCount } from '$lib/services/workflow/review-count';
import { boardStages } from '$lib/services/workflow/stages';

const { flags, createBox } = vi.hoisted(() => ({
  flags: {
    /** @type {{ current: boolean }} */
    changeSets: /** @type {any} */ (undefined),
    /** @type {{ current: boolean }} */
    readonly: /** @type {any} */ (undefined),
  },
  /**
   * Create a reactive box for a module mock, so the derived count follows the values set by a test.
   * @param {any} value Initial value.
   * @returns {Promise<{ current: any }>} Box.
   */
  createBox: async (value) =>
    (await import('$lib/services/utils/state.svelte')).createRawState(value),
}));

vi.mock('$lib/services/backends/branch-selection', async () => {
  flags.changeSets = await createBox(true);

  return {
    changeSet: await createBox(undefined),
    isChangeSetsEnabled: vi.fn(() => flags.changeSets.current),
  };
});
vi.mock('$lib/services/contents/collection/admin-singletons', () => ({
  isHiddenSingleton: vi.fn((collectionName) => collectionName === '_singletons'),
}));
vi.mock('$lib/services/contents/collection/files', () => ({ getCollectionFile: vi.fn() }));
vi.mock('$lib/services/config/readonly', async () => {
  flags.readonly = await createBox(false);

  return { isReadonly: vi.fn(() => flags.readonly.current) };
});
vi.mock('$lib/services/workflow', async () => ({
  allUnpublishedEntries: await createBox([]),
  workflowDataReady: await createBox(true),
  workflowEnabled: await createBox(true),
}));
vi.mock('$lib/services/workflow/asset-branch', async () => ({
  assetRequests: await createBox([]),
}));
vi.mock('$lib/services/workflow/asset-stages', () => ({
  getAssetRequestStage: vi.fn((request) => request.status),
}));
vi.mock('$lib/services/workflow/change-set-state', async () => ({
  changeSetRequests: await createBox([]),
}));
vi.mock('$lib/services/workflow/change-set-stages', () => ({
  getChangeSetStage: vi.fn((request) => request.status),
}));
vi.mock('$lib/services/workflow/open-authoring', async () => ({
  openAuthoring: await createBox(false),
}));
vi.mock('$lib/services/workflow/stages', async () => ({
  boardStages: await createBox([]),
  getStageOfEntry: vi.fn((entry) => entry.stage),
}));

/**
 * Set the value of a mocked box, which is read-only in the real module.
 * @param {{ current: any }} box Box.
 * @param {any} value Value.
 */
const set = (box, value) => {
  box.current = value;
};

/**
 * Build a list of entries in the given stages.
 * @param {string[]} stages Stages.
 * @returns {any[]} Entries.
 */
const entries = (...stages) =>
  stages.map((stage) => ({ stage, workflow: { collectionName: 'posts' } }));

/**
 * Build a list of requests with the given statuses.
 * @param {string[]} statuses Statuses.
 * @returns {any[]} Requests.
 */
const requests = (...statuses) => statuses.map((status) => ({ status }));

beforeEach(() => {
  set(workflowEnabled, true);
  set(workflowDataReady, true);
  set(openAuthoring, false);
  set(changeSet, undefined);
  set(flags.readonly, false);
  set(flags.changeSets, true);
  set(boardStages, ['draft', 'pending_review', 'pending_publish']);
  allUnpublishedEntries.current = entries(
    'draft',
    'pending_review',
    'pending_publish',
    'pending_deletion',
  );
  assetRequests.current = requests('pending_review', 'pending_publish');
  changeSetRequests.current = requests('draft', 'pending_review', 'pending_publish');
});

describe('reviewCount', () => {
  test('counts the entries, asset requests and change sets in review', () => {
    expect(reviewCount.current).toEqual({ stage: 'pending_review', count: 3 });
    expect(isChangeSetsEnabled).toHaveBeenCalled();
    expect(isReadonly).toHaveBeenCalled();
  });

  test('leaves the change sets out unless they’re enabled', () => {
    set(flags.changeSets, false);

    expect(reviewCount.current.count).toBe(2);
  });

  test('follows the items', () => {
    allUnpublishedEntries.current = entries('pending_review', 'pending_review');

    expect(reviewCount.current.count).toBe(4);
  });

  test('counts In Review on a board without the Ready stage', () => {
    set(boardStages, ['draft', 'pending_review']);

    expect(reviewCount.current).toEqual({ stage: 'pending_review', count: 3 });
  });

  test('counts Ready on a board without the In Review stage', () => {
    set(boardStages, ['draft', 'pending_publish']);

    expect(reviewCount.current).toEqual({ stage: 'pending_publish', count: 3 });
  });

  test.each([
    ['the board only has drafts', () => set(boardStages, ['draft'])],
    ['the workflow is off', () => set(workflowEnabled, false)],
    ['the data is loading', () => set(workflowDataReady, false)],
    ['the user is an Open Authoring contributor', () => set(openAuthoring, true)],
    ['the user can’t change anything', () => set(flags.readonly, true)],
    ['a change set is open', () => set(changeSet, { id: 'a' })],
  ])('counts nothing when %s', (_name, setUp) => {
    setUp();

    expect(reviewCount.current).toEqual({ stage: undefined, count: 0 });
  });

  test('counts nothing without any item in the stage', () => {
    allUnpublishedEntries.current = entries('draft');
    assetRequests.current = [];
    changeSetRequests.current = [];

    expect(reviewCount.current).toEqual({ stage: 'pending_review', count: 0 });
  });
});

describe('entries of hidden singletons', () => {
  test('aren’t counted, as the board doesn’t list them', () => {
    set(boardStages, ['draft', 'pending_review', 'pending_publish']);
    set(assetRequests, []);
    set(changeSetRequests, []);
    set(allUnpublishedEntries, [
      ...entries('pending_review'),
      { stage: 'pending_review', workflow: { collectionName: '_singletons', fileName: 'site' } },
    ]);

    expect(reviewCount.current).toEqual({ stage: 'pending_review', count: 1 });
  });
});
