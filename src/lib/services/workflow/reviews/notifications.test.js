import { beforeEach, describe, expect, test, vi } from 'vitest';

import { goto } from '$lib/services/app/navigation';
import {
  changeSet,
  isChangeSetsEnabled,
  switchChangeSet,
} from '$lib/services/backends/branch-selection';
import { showSidebarPanel } from '$lib/services/contents/editor/sidebar';
import { env } from '$lib/services/user/env.svelte';
import { allUnpublishedEntries, workflowDataReady, workflowEnabled } from '$lib/services/workflow';
import { assetRequests } from '$lib/services/workflow/asset-branch';
import { changeSetRequests } from '$lib/services/workflow/change-set-state';
import { openAuthoring } from '$lib/services/workflow/open-authoring';
import {
  getBranchAuthorship,
  loadBranchAuthor,
} from '$lib/services/workflow/reviews/branch-author';
import {
  loadNotificationAuthors,
  openReviewNotification,
  reviewNotifications,
  reviewNotificationsEnabled,
} from '$lib/services/workflow/reviews/notifications';
import { isBotSession } from '$lib/services/workflow/reviews/session';
import { boardStages } from '$lib/services/workflow/stages';

const { createBox } = vi.hoisted(() => ({
  /**
   * Create a reactive box for a module mock, so the derived values follow the ones set by a test.
   * @param {any} value Initial value.
   * @returns {Promise<{ current: any }>} Box.
   */
  createBox: async (value) =>
    (await import('$lib/services/utils/state.svelte')).createRawState(value),
}));

vi.mock('$lib/services/app/navigation', () => ({ goto: vi.fn() }));
vi.mock('$lib/services/backends/branch-selection', () => ({
  changeSet: { current: undefined },
  isChangeSetsEnabled: vi.fn(),
  switchChangeSet: vi.fn(),
}));
vi.mock('$lib/services/contents/collection/admin-singletons', () => ({
  isHiddenSingleton: vi.fn((collectionName) => collectionName === '_singletons'),
}));
vi.mock('$lib/services/contents/collection/files', () => ({ getCollectionFile: vi.fn() }));
vi.mock('$lib/services/contents/editor/route', () => ({
  getUnpublishedEntryEditorPath: vi.fn(({ slug }) => `/collections/posts/entries/${slug}`),
}));
vi.mock('$lib/services/contents/editor/sidebar', () => ({ showSidebarPanel: vi.fn() }));
vi.mock('$lib/services/user/env.svelte', () => ({ env: { isSmallScreen: false } }));
vi.mock('$lib/services/workflow', async () => ({
  allUnpublishedEntries: await createBox([]),
  workflowDataReady: await createBox(true),
  workflowEnabled: await createBox(true),
}));
vi.mock('$lib/services/workflow/asset-branch', async () => ({
  assetRequests: await createBox([]),
}));
vi.mock('$lib/services/workflow/branch', () => ({
  getChangeSetId: vi.fn((branch) => branch.split('/').pop()),
}));
vi.mock('$lib/services/workflow/change-set-state', async () => ({
  changeSetRequests: await createBox([]),
}));
vi.mock('$lib/services/workflow/open-authoring', async () => ({
  openAuthoring: await createBox(false),
}));
vi.mock('$lib/services/workflow/pull-request-author', () => ({
  isPullRequestAuthor: vi.fn(({ own }) => own),
}));
vi.mock('$lib/services/workflow/reviews/branch-author', () => ({
  getBranchAuthorship: vi.fn(),
  loadBranchAuthor: vi.fn(),
}));
vi.mock('$lib/services/workflow/reviews/session', () => ({ isBotSession: vi.fn() }));
vi.mock('$lib/services/workflow/reviews/summary', () => ({
  getReviewSummary: vi.fn(({ summary }) => summary),
}));
vi.mock('$lib/services/workflow/stages', async () => ({ boardStages: await createBox([]) }));

/**
 * Set the value of a mocked box, which can be read-only in the real module. The value is always a
 * new one, so that what is derived from it is worked out again.
 * @param {{ current: any }} box Box.
 * @param {any} value Value.
 */
const set = (box, value) => {
  box.current = value;
};

const nothing = { changesRequestedBy: [], reviewRequested: false, updatedSince: false };
const asked = { ...nothing, reviewRequested: true };
const revise = { ...nothing, verdict: 'changes_requested', changesRequestedBy: ['Jane'] };

/**
 * Create a pull request.
 * @param {number | undefined} number Number.
 * @param {any} [summary] Summary of its reviews.
 * @param {boolean} [own] Whether the signed-in user is the author.
 * @returns {any} Pull request.
 */
const request = (number, summary = nothing, own = false) => ({
  number,
  branch: `cms/=changes/${number}`,
  summary,
  own,
});

/**
 * Create an unpublished entry.
 * @param {string} slug Slug.
 * @param {any} pullRequest Pull request.
 * @param {string} [status] Status.
 * @returns {any} Entry.
 */
const entry = (slug, pullRequest, status = 'pending_review') => ({
  slug,
  workflow: { pullRequest, status, collectionName: 'posts' },
});

/**
 * Get the IDs of the notifications.
 * @returns {string[]} IDs.
 */
const getIds = () => reviewNotifications.current.map(({ id }) => id);

describe('workflow/reviews/notifications', () => {
  beforeEach(() => {
    vi.mocked(isChangeSetsEnabled).mockReturnValue(true);
    vi.mocked(isBotSession).mockReturnValue(false);
    vi.mocked(getBranchAuthorship).mockReturnValue(undefined);
    set(changeSet, undefined);
    /** @type {any} */ (env).isSmallScreen = false;
    set(workflowEnabled, true);
    set(workflowDataReady, true);
    set(openAuthoring, false);
    set(boardStages, ['draft', 'pending_review', 'pending_publish']);
    set(allUnpublishedEntries, []);
    set(assetRequests, []);
    set(changeSetRequests, []);
  });

  test('is available with a review stage or Open Authoring', () => {
    expect(reviewNotificationsEnabled.current).toBe(true);

    set(boardStages, ['draft']);
    expect(reviewNotificationsEnabled.current).toBe(false);

    set(openAuthoring, true);
    expect(reviewNotificationsEnabled.current).toBe(true);

    set(workflowEnabled, false);
    expect(reviewNotificationsEnabled.current).toBe(false);
  });

  test('lists nothing until the pull requests are loaded, or without a review stage', () => {
    set(allUnpublishedEntries, [entry('a', request(1, asked))]);
    expect(getIds()).toEqual(['review_requested-1']);

    set(workflowDataReady, false);
    expect(getIds()).toEqual([]);

    set(workflowDataReady, true);
    set(boardStages, ['draft']);
    expect(getIds()).toEqual([]);
  });

  test('lists the reviews requested and the changes requested to the user’s own work', () => {
    const [asked1, revise2, others3] = [
      entry('a', request(1, asked)),
      entry('b', request(2, revise, true)),
      entry('c', request(3, revise)),
    ];

    set(allUnpublishedEntries, [
      asked1,
      revise2,
      others3,
      entry('d', request(4, { ...revise, updatedSince: true }, true)),
      entry('e', request(5, { ...nothing, verdict: 'approved' }, true)),
      entry('f', request(undefined, asked)),
    ]);
    set(assetRequests, [request(6, asked)]);
    set(changeSetRequests, [request(7, revise, true)]);

    expect(reviewNotifications.current).toEqual([
      {
        id: 'changes_requested-2',
        type: 'changes_requested',
        names: ['Jane'],
        entry: revise2,
        pullRequest: revise2.workflow.pullRequest,
      },
      {
        id: 'changes_requested-7',
        type: 'changes_requested',
        names: ['Jane'],
        changeSet: true,
        pullRequest: changeSetRequests.current[0],
      },
      {
        id: 'review_requested-1',
        type: 'review_requested',
        names: [],
        entry: asked1,
        pullRequest: asked1.workflow.pullRequest,
      },
      {
        id: 'review_requested-6',
        type: 'review_requested',
        names: [],
        files: true,
        pullRequest: assetRequests.current[0],
      },
    ]);
  });

  test('lists a pull request with several entries once, and no change sets if they’re off', () => {
    const pullRequest = request(1, asked);

    vi.mocked(isChangeSetsEnabled).mockReturnValue(false);
    set(allUnpublishedEntries, [entry('a', pullRequest), entry('b', pullRequest)]);
    set(changeSetRequests, [request(2, asked)]);

    expect(reviewNotifications.current).toMatchObject([
      { id: 'review_requested-1', entry: { slug: 'a' } },
    ]);
  });

  test('goes by the commits when posting through the bot account', () => {
    const revised = entry('a', request(1, revise, true));
    const files = request(2, revise, true);

    set(allUnpublishedEntries, [revised, entry('b', request(3, asked))]);
    set(assetRequests, [files]);

    loadNotificationAuthors();
    expect(loadBranchAuthor).not.toHaveBeenCalled();

    vi.mocked(isBotSession).mockReturnValue(true);
    loadNotificationAuthors();
    expect(vi.mocked(loadBranchAuthor).mock.calls).toEqual([[revised], [files]]);

    // Not known yet
    set(allUnpublishedEntries, [revised]);
    expect(getIds()).toEqual([]);

    vi.mocked(getBranchAuthorship).mockImplementation((subject) => subject === files);
    set(allUnpublishedEntries, [revised]);
    expect(getIds()).toEqual(['changes_requested-2']);
  });

  test('opens what a notification is about', () => {
    /**
     * Open a notification.
     * @param {any} subject Subject.
     */
    const open = (subject) => {
      vi.clearAllMocks();
      openReviewNotification(subject);
    };

    const pullRequest = request(1);

    open({ pullRequest, entry: entry('a', pullRequest) });
    expect(showSidebarPanel).toHaveBeenCalledWith('review');
    expect(goto).toHaveBeenCalledWith('/collections/posts/entries/a');

    /** @type {any} */ (env).isSmallScreen = true;
    open({ pullRequest, entry: entry('a', pullRequest) });
    expect(showSidebarPanel).not.toHaveBeenCalled();
    expect(goto).toHaveBeenCalledWith('/collections/posts/entries/a');

    open({ pullRequest, entry: entry('a', pullRequest, 'pending_deletion') });
    expect(goto).toHaveBeenCalledWith('/workflow');

    open({ pullRequest, files: true });
    expect(goto).toHaveBeenCalledWith('/workflow');

    open({ pullRequest, changeSet: true });
    expect(switchChangeSet).toHaveBeenCalledWith('1');
    expect(goto).not.toHaveBeenCalled();

    // It’s the one being worked on
    set(changeSet, { branch: pullRequest.branch });
    open({ pullRequest, changeSet: true });
    expect(switchChangeSet).not.toHaveBeenCalled();
    expect(goto).toHaveBeenCalledWith('/workflow');
  });
});

describe('entries of hidden singletons', () => {
  /**
   * Create an entry of a singleton the user can’t see.
   * @param {any} pullRequest Pull request.
   * @returns {any} Entry.
   */
  const hidden = (pullRequest) => ({
    slug: 'site',
    workflow: { pullRequest, status: 'pending_review', collectionName: '_singletons' },
  });

  test('notify nobody, unless the pull request has a visible entry too', () => {
    const shared = request(2, asked);

    set(boardStages, ['draft', 'pending_review', 'pending_publish']);
    set(allUnpublishedEntries, [hidden(request(1, asked)), hidden(shared), entry('post', shared)]);

    expect(reviewNotifications.current.map(({ id, entry: e }) => [id, e?.slug])).toEqual([
      ['review_requested-2', 'post'],
    ]);
  });
});
