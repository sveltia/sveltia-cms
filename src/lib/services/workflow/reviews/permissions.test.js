import { beforeEach, describe, expect, test, vi } from 'vitest';

import { isReadonly } from '$lib/services/config/readonly';
import { getCollection } from '$lib/services/contents/collection';
import { getCollectionFile } from '$lib/services/contents/collection/files';
import { getAssetRequestStage, getAssetRequestStages } from '$lib/services/workflow/asset-stages';
import { getChangeSetStage, getChangeSetStages } from '$lib/services/workflow/change-set-stages';
import { openAuthoring } from '$lib/services/workflow/open-authoring';
import { isPullRequestAuthor } from '$lib/services/workflow/pull-request-author';
import {
  canGiveVerdict,
  getReviewPermissions,
  getReviewSubject,
} from '$lib/services/workflow/reviews/permissions';
import { isBotSession } from '$lib/services/workflow/reviews/session';
import {
  getStageOfEntry,
  getStagesOfEntry,
  getWorkflowStages,
} from '$lib/services/workflow/stages';

vi.mock('$lib/services/config/readonly', () => ({ isReadonly: vi.fn() }));
vi.mock('$lib/services/contents/collection', () => ({ getCollection: vi.fn() }));
vi.mock('$lib/services/contents/collection/files', () => ({ getCollectionFile: vi.fn() }));
vi.mock('$lib/services/workflow/asset-branch', () => ({
  /**
   * @param branch
   */
  /**
   * Check for an asset branch.
   * @param {string} branch Branch.
   * @returns {boolean} Result.
   */
  isAssetRequestBranch: (branch) => branch.includes('assets'),
}));
vi.mock('$lib/services/workflow/asset-stages', () => ({
  getAssetRequestStage: vi.fn(),
  getAssetRequestStages: vi.fn(),
}));
vi.mock('$lib/services/workflow/change-set-stages', () => ({
  getChangeSetStage: vi.fn(),
  getChangeSetStages: vi.fn(),
}));
vi.mock('$lib/services/workflow/open-authoring', () => ({ openAuthoring: { current: false } }));
vi.mock('$lib/services/workflow/pull-request-author', () => ({ isPullRequestAuthor: vi.fn() }));
vi.mock('$lib/services/workflow/reviews/session', () => ({ isBotSession: vi.fn() }));
vi.mock('$lib/services/workflow/stages', () => ({
  getStageOfEntry: vi.fn(),
  getStagesOfEntry: vi.fn(),
  getWorkflowStages: vi.fn(),
}));

/** @type {any} */
const pullRequest = { number: 1, branch: 'cms/posts/hello' };
/** @type {any} */
const stages = ['draft', 'pending_review', 'pending_publish'];
const subject = { pullRequest, status: /** @type {any} */ ('draft') };
const contributorState = /** @type {{ current: boolean }} */ (openAuthoring);

describe('workflow/reviews/permissions', () => {
  beforeEach(() => {
    contributorState.current = false;
    vi.mocked(isReadonly).mockReturnValue(false);
    vi.mocked(isPullRequestAuthor).mockReturnValue(false);
    vi.mocked(isBotSession).mockReturnValue(false);
    vi.mocked(getWorkflowStages).mockReturnValue(stages);
  });

  test('allows a reviewer everything', () => {
    expect(getReviewPermissions(subject)).toEqual({
      canComment: true,
      canRequestChanges: true,
      canApprove: true,
      canRequestReviewers: true,
      isAuthor: false,
    });
  });

  test('lets the author only comment and ask for reviews', () => {
    vi.mocked(isPullRequestAuthor).mockReturnValue(true);

    expect(getReviewPermissions(subject)).toEqual({
      canComment: true,
      canRequestChanges: false,
      canApprove: false,
      canRequestReviewers: true,
      isAuthor: true,
    });
  });

  test('goes by the branch commits with the bot account', () => {
    vi.mocked(isBotSession).mockReturnValue(true);
    vi.mocked(isPullRequestAuthor).mockReturnValue(true);

    expect(getReviewPermissions(subject).isAuthor).toBe(false);
    expect(getReviewPermissions(subject, { isBranchAuthor: true }).isAuthor).toBe(true);
  });

  test('doesn’t offer to approve a fork’s pull request', () => {
    const forked = { ...subject, pullRequest: { ...pullRequest, fork: { owner: 'a' } } };

    expect(getReviewPermissions(forked)).toMatchObject({
      canRequestChanges: true,
      canApprove: false,
    });
  });

  test('lets an Open Authoring contributor only discuss their own pull request', () => {
    contributorState.current = true;

    expect(getReviewPermissions(subject)).toMatchObject({
      canComment: false,
      canRequestChanges: false,
      canRequestReviewers: false,
    });

    vi.mocked(isPullRequestAuthor).mockReturnValue(true);

    expect(getReviewPermissions(subject)).toMatchObject({ canComment: true, canApprove: false });
  });

  test('is read-only without a number, a review stage, or with a deletion or lock', () => {
    const none = {
      canComment: false,
      canRequestChanges: false,
      canApprove: false,
      canRequestReviewers: false,
    };

    expect(
      getReviewPermissions({ ...subject, pullRequest: { ...pullRequest, number: undefined } }),
    ).toMatchObject(none);
    expect(getReviewPermissions({ ...subject, status: 'pending_deletion' })).toMatchObject(none);
    vi.mocked(getWorkflowStages).mockReturnValue(['draft']);
    expect(getReviewPermissions(subject)).toMatchObject(none);
    vi.mocked(getWorkflowStages).mockReturnValue(stages);
    vi.mocked(isReadonly).mockReturnValue(true);
    expect(getReviewPermissions(subject)).toMatchObject(none);
  });

  test('reads an unpublished entry, with its collection file', () => {
    const collection = /** @type {any} */ ({ name: 'pages' });
    const collectionFile = /** @type {any} */ ({ name: 'about' });

    const entry = /** @type {any} */ ({
      workflow: { pullRequest, collectionName: 'pages', fileName: 'about' },
    });

    vi.mocked(getCollection).mockReturnValue(collection);
    vi.mocked(getCollectionFile).mockReturnValue(collectionFile);
    vi.mocked(getStageOfEntry).mockReturnValue('draft');
    vi.mocked(getStagesOfEntry).mockReturnValue(stages);

    expect(getReviewSubject(entry)).toEqual({
      pullRequest,
      stage: 'draft',
      stages,
      readonly: false,
    });
    expect(isReadonly).toHaveBeenLastCalledWith({ collection, collectionFile });

    vi.mocked(getCollection).mockReturnValue(undefined);
    getReviewSubject(entry);
    expect(isReadonly).toHaveBeenLastCalledWith({
      collection: undefined,
      collectionFile: undefined,
    });
  });

  test('reads the pull request of asset files or of a change set', () => {
    const asset = /** @type {any} */ ({ number: 2, branch: 'cms/=assets/aaaa' });
    const set = /** @type {any} */ ({ number: 3, branch: 'cms/=changes/bbbb' });

    vi.mocked(getAssetRequestStage).mockReturnValue('pending_review');
    vi.mocked(getAssetRequestStages).mockReturnValue(stages);
    vi.mocked(getChangeSetStage).mockReturnValue('draft');
    vi.mocked(getChangeSetStages).mockReturnValue(['draft']);

    expect(getReviewSubject(asset)).toMatchObject({ stage: 'pending_review', stages });
    expect(getReviewSubject(set)).toMatchObject({ stage: 'draft', stages: ['draft'] });
  });
});

describe('canGiveVerdict()', () => {
  test.each([
    ['approved', 'canApprove'],
    ['changes_requested', 'canRequestChanges'],
    ['commented', 'canComment'],
  ])('allows %s with %s only', (verdict, key) => {
    const none = { canApprove: false, canRequestChanges: false, canComment: false };
    const only = /** @type {any} */ ({ ...none, [key]: true });

    expect(canGiveVerdict(/** @type {any} */ (verdict), only)).toBe(true);
    expect(canGiveVerdict(/** @type {any} */ (verdict), /** @type {any} */ (none))).toBe(false);
  });
});
