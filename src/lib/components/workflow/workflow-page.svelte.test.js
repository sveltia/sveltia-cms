import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { announcedPageStatus } from '$lib/services/app/navigation';
import { allAssets } from '$lib/services/assets/state';
import { backendName } from '$lib/services/backends';
import { changeSet } from '$lib/services/backends/branch-selection';
import { createLocalizedError } from '$lib/services/backends/git/shared/errors';
import { backupToastState } from '$lib/services/contents/draft/backup';
import { deleteBackup, getBackups } from '$lib/services/contents/draft/backup/storage';
import { deployments, productionSHA } from '$lib/services/deployments';
import { user } from '$lib/services/user/account.svelte';
import {
  allUnpublishedEntries,
  publishingBranches,
  unpublishedEntriesLoaded,
} from '$lib/services/workflow';
import { assetRequests } from '$lib/services/workflow/asset-branch';
import {
  discardAssetRequest,
  moveAssetRequest,
  publishAssetRequest,
} from '$lib/services/workflow/asset-requests';
import { changeSetRequests } from '$lib/services/workflow/change-set-state';
import { createChangeSet } from '$lib/services/workflow/change-sets';
import { resetDeployingEntries, trackDeployingEntry } from '$lib/services/workflow/deploy';
import { reloadUnpublishedEntries } from '$lib/services/workflow/load';
import { forkedRepository } from '$lib/services/workflow/open-authoring';
import { publishReviewedEntry } from '$lib/services/workflow/publish';
import { discardWorkflowEntry } from '$lib/services/workflow/removal';
import { resetReviews } from '$lib/services/workflow/reviews/state';
import { isUnscheduledByMove } from '$lib/services/workflow/schedule';
import { updateWorkflowStatus } from '$lib/services/workflow/status';
import { canMoveToStatus, canPublish } from '$lib/services/workflow/validate';
import {
  createMockEntry,
  createMockWorkflowEntry,
  initTestConfig,
  setEntries,
} from '$lib/test/config';
import { createReview, setReviews } from '$lib/test/reviews';
import { waitForToastsToHide } from '$lib/test/toast';
import { createCompanion } from '$lib/test/workflow';

import WorkflowPage from './workflow-page.svelte';

vi.mock('$lib/services/contents/draft/backup/storage', () => ({
  backupRevision: { current: 0 },
  backupStoreId: { current: 'test' },
  deleteBackup: vi.fn(),
  getBackups: vi.fn(async () => []),
}));
vi.mock('$lib/services/deployments/poll', () => ({
  retainDeployPolling: vi.fn(() => () => {}),
  recheckDeployments: vi.fn(),
}));
vi.mock('$lib/services/deployments/resolve', () => ({
  canResolveDeployments: vi.fn(() => true),
}));
vi.mock('$lib/services/workflow/change-set-stages', () => ({
  getChangeSetStage: vi.fn(() => 'draft'),
  getChangeSetStages: vi.fn(() => []),
}));
vi.mock('$lib/services/workflow/change-sets', () => ({
  createChangeSet: vi.fn(),
  canPublishChangeSet: vi.fn(() => false),
  canReviewChangeSetExternally: vi.fn(() => false),
  isChangeSetReviewedExternally: vi.fn(() => false),
  canDiscardChangeSet: vi.fn(() => true),
  discardChangeSet: vi.fn(),
  moveChangeSet: vi.fn(),
  publishChangeSet: vi.fn(),
  recoverChangeSetRequest: vi.fn(async () => {}),
}));
vi.mock('$lib/services/workflow/load', () => ({ reloadUnpublishedEntries: vi.fn() }));
vi.mock('$lib/services/workflow/unpublished-store', () => ({
  upsertUnpublishedEntry: vi.fn(),
  removeUnpublishedEntry: vi.fn(),
}));
vi.mock('$lib/services/workflow/save', () => ({ saveWorkflowChanges: vi.fn() }));
vi.mock('$lib/services/workflow/status', () => ({ updateWorkflowStatus: vi.fn() }));
vi.mock('$lib/services/workflow/publish', () => ({ publishReviewedEntry: vi.fn() }));
vi.mock('$lib/services/workflow/removal', () => ({
  discardWorkflowEntry: vi.fn(),
  deleteWorkflowEntry: vi.fn(),
  discardWorkflowEntries: vi.fn(),
  deleteWorkflowEntries: vi.fn(),
}));
vi.mock('$lib/services/workflow/asset-requests', () => ({
  moveAssetRequest: vi.fn(),
  publishAssetRequest: vi.fn(),
  discardAssetRequest: vi.fn(),
}));
vi.mock('$lib/services/workflow/reviews/load', () => ({
  loadReviewActivity: vi.fn(),
  loadReviewStates: vi.fn(),
}));
vi.mock('$lib/services/workflow/schedule', () => ({ isUnscheduledByMove: vi.fn(() => false) }));
vi.mock('$lib/services/workflow/validate', () => ({
  canMoveToStatus: vi.fn(async () => true),
  canPublish: vi.fn(async () => true),
}));

/**
 * Build an unpublished entry.
 * @param {string} slug Slug.
 * @param {string} status Workflow status.
 * @returns {any} Entry.
 */
const createEntry = (slug, status) =>
  createMockWorkflowEntry({
    slug,
    status,
    content: { _default: { title: slug } },
    pullRequest: { updatedDate: new Date() },
  });

/**
 * Simulate dragging a card to a column.
 * @param {HTMLElement} card Card.
 * @param {HTMLElement} column Column list.
 * @returns {void}
 */
const dragTo = (card, column) => {
  const dataTransfer = /** @type {any} */ ({
    effectAllowed: '',
    dropEffect: '',
    setData: vi.fn(),
  });

  card.dispatchEvent(Object.assign(new Event('dragstart', { bubbles: true }), { dataTransfer }));
  column.dispatchEvent(
    Object.assign(new Event('dragover', { bubbles: true, cancelable: true }), { dataTransfer }),
  );
  column.dispatchEvent(
    Object.assign(new Event('drop', { bubbles: true, cancelable: true }), { dataTransfer }),
  );
  card.dispatchEvent(new Event('dragend', { bubbles: true }));
};

describe('WorkflowPage', () => {
  beforeEach(async () => {
    await initTestConfig({
      publish_mode: 'editorial_workflow',
      collections: [
        {
          name: 'posts',
          label: 'Posts',
          folder: 'content/posts',
          fields: [{ name: 'title', widget: 'string' }],
        },
      ],
    });
    setEntries([]);
    backendName.current = undefined;
    forkedRepository.current = undefined;
    unpublishedEntriesLoaded.current = true;
    publishingBranches.current = [];
    resetDeployingEntries();
    deployments.current = {};
    productionSHA.current = '';
    allUnpublishedEntries.current = [
      createEntry('draft-1', 'draft'),
      createEntry('draft-2', 'draft'),
      createEntry('review-1', 'pending_review'),
      createEntry('ready-1', 'pending_publish'),
      createEntry('gone-1', 'pending_deletion'),
    ];
    vi.mocked(canMoveToStatus).mockResolvedValue(true);
    vi.mocked(canPublish).mockResolvedValue(true);
    vi.mocked(updateWorkflowStatus).mockResolvedValue(/** @type {any} */ ({}));
    vi.mocked(publishReviewedEntry).mockResolvedValue(/** @type {any} */ (undefined));
    vi.mocked(discardWorkflowEntry).mockResolvedValue(undefined);
  });

  test('lays the entries out by stage, with the pending deletions below', async () => {
    await render(WorkflowPage);

    const board = page.getByRole('group', { name: 'Editorial Workflow' });

    /**
     * Get the titles of the cards in the given column.
     * @param {string} name Column label.
     * @returns {(string | null | undefined)[]} Titles.
     */
    const getCards = (name) =>
      board
        .getByRole('list', { name })
        .getByRole('listitem')
        .elements()
        .map((el) => el.querySelector('.title')?.textContent);

    await expect.poll(() => getCards('Drafts')).toEqual(['draft-1', 'draft-2']);
    expect(getCards('In Review')).toEqual(['review-1']);
    expect(getCards('Ready')).toEqual(['ready-1']);
    expect(getCards('Pending Deletion')).toEqual(['gone-1']);
    // Each column is named by its own heading
    await expect
      .element(board.getByRole('group', { name: 'In Review' }))
      .toHaveAttribute('aria-labelledby', 'pending_review-column-title');
    expect(announcedPageStatus.current).toBe(
      'You’re now viewing the Editorial Workflow board. Drafts: 2. In Review: 1. Ready: 1. Pending Deletion: 1.',
    );
  });

  test('leaves out a singleton with the `admin` option the user can’t see', async () => {
    await initTestConfig({
      publish_mode: 'editorial_workflow',
      singletons: [
        { name: 'site', file: 'data/site.yml', fields: [{ name: 'title' }], admin: true },
      ],
    });
    unpublishedEntriesLoaded.current = true;
    allUnpublishedEntries.current = [
      createEntry('draft-1', 'draft'),
      createMockWorkflowEntry({
        slug: 'site',
        collectionName: '_singletons',
        workflow: { fileName: 'site' },
      }),
    ];
    user.account = /** @type {any} */ ({ role: 'editor' });

    try {
      const { container } = await render(WorkflowPage);

      await expect.poll(() => container.querySelectorAll('.card').length).toBe(1);

      user.account = /** @type {any} */ ({ role: 'admin' });
      await expect.poll(() => container.querySelectorAll('.card').length).toBe(2);
    } finally {
      user.account = undefined;
    }
  });

  test('moves an entry to another stage by dragging', async () => {
    const { container } = await render(WorkflowPage);

    await expect.poll(() => container.querySelectorAll('.card').length).toBe(5);

    const card = /** @type {HTMLElement} */ (container.querySelector('.card'));

    const column = /** @type {HTMLElement} */ (
      page.getByRole('list', { name: 'In Review' }).element()
    );

    dragTo(card, column);

    await vi.waitFor(() =>
      expect(updateWorkflowStatus).toHaveBeenCalledWith(
        expect.objectContaining({ slug: 'draft-1' }),
        'pending_review',
        { reviewedHeadSHA: undefined },
      ),
    );
    await expect
      .element(page.getByRole('status'))
      .toHaveTextContent('check_circle Success Status updated.');
    // The toast goes away on its own
    await expect
      .poll(() => document.querySelector('.sui.toast')?.getAttribute('aria-hidden'), {
        timeout: 7000,
      })
      .toBe('true');
  });

  test('asks before taking back an entry scheduled to be published', async () => {
    vi.mocked(isUnscheduledByMove).mockReturnValue(true);

    try {
      const { container } = await render(WorkflowPage);

      await expect.poll(() => container.querySelectorAll('.card').length).toBe(5);

      const card = /** @type {HTMLElement} */ (
        [...container.querySelectorAll('.card')].find((el) => el.textContent?.includes('ready-1'))
      );

      const column = /** @type {HTMLElement} */ (
        page.getByRole('list', { name: 'In Review' }).element()
      );

      dragTo(card, column);

      const dialog = page.getByRole('alertdialog', { name: 'Unschedule and Move' });

      await expect
        .element(dialog)
        .toMatchTextContent(/Moving it to \u2068In Review\u2069 unschedules it\./);
      expect(updateWorkflowStatus).not.toHaveBeenCalled();
      await dialog.getByRole('button', { name: 'Move and Unschedule' }).click();

      await vi.waitFor(() =>
        expect(updateWorkflowStatus).toHaveBeenCalledWith(
          expect.objectContaining({ slug: 'ready-1' }),
          'pending_review',
        ),
      );
    } finally {
      vi.mocked(isUnscheduledByMove).mockReturnValue(false);
    }
  });

  test('moves nothing when the scheduled entry has gone meanwhile', async () => {
    vi.mocked(isUnscheduledByMove).mockReturnValue(true);

    try {
      const { container } = await render(WorkflowPage);

      await expect.poll(() => container.querySelectorAll('.card').length).toBe(5);

      const card = /** @type {HTMLElement} */ (
        [...container.querySelectorAll('.card')].find((el) => el.textContent?.includes('ready-1'))
      );

      dragTo(
        card,
        /** @type {HTMLElement} */ (page.getByRole('list', { name: 'Drafts' }).element()),
      );

      const dialog = page.getByRole('alertdialog', { name: 'Unschedule and Move' });

      await expect.element(dialog).toBeVisible();
      allUnpublishedEntries.current = allUnpublishedEntries.current.filter(
        ({ slug }) => slug !== 'ready-1',
      );
      await dialog.getByRole('button', { name: 'Move and Unschedule' }).click();
      await expect.element(dialog).not.toBeInTheDocument();

      expect(updateWorkflowStatus).not.toHaveBeenCalled();
    } finally {
      vi.mocked(isUnscheduledByMove).mockReturnValue(false);
    }
  });

  test('keeps asking about the first of two scheduled entries moved in a row', async () => {
    const first = Promise.withResolvers();
    const second = Promise.withResolvers();

    vi.mocked(isUnscheduledByMove).mockReturnValue(true);
    vi.mocked(canMoveToStatus).mockImplementation(
      ({ entry }) => /** @type {any} */ ((entry.slug === 'ready-1' ? first : second).promise),
    );

    try {
      const { container } = await render(WorkflowPage);

      await expect.poll(() => container.querySelectorAll('.card').length).toBe(5);

      /**
       * Drag the card of an entry to a column.
       * @param {string} slug Entry slug.
       * @param {string} name Column label.
       */
      const move = (slug, name) => {
        dragTo(
          /** @type {HTMLElement} */ (
            [...container.querySelectorAll('.card')].find((el) => el.textContent?.includes(slug))
          ),
          /** @type {HTMLElement} */ (page.getByRole('list', { name }).element()),
        );
      };

      // Both are dropped before either has been validated, so no dialog is in the way yet
      move('ready-1', 'In Review');
      move('review-1', 'Drafts');
      first.resolve(true);

      const dialog = page.getByRole('alertdialog', { name: 'Unschedule and Move' });

      await expect.element(dialog).toBeVisible();
      second.resolve(true);
      await vi.waitFor(() =>
        expect(isUnscheduledByMove).toHaveBeenCalledWith(
          expect.objectContaining({ slug: 'review-1' }),
          'draft',
        ),
      );

      await expect
        .element(dialog)
        .toMatchTextContent(/Moving it to \u2068In Review\u2069 unschedules it\./);
      await dialog.getByRole('button', { name: 'Move and Unschedule' }).click();
      await expect.element(dialog).not.toBeInTheDocument();

      expect(updateWorkflowStatus).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ slug: 'ready-1' }),
        'pending_review',
      );
    } finally {
      vi.mocked(isUnscheduledByMove).mockReturnValue(false);
    }
  });

  test('says what stands in the way of a status change', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(updateWorkflowStatus).mockRejectedValue(
      createLocalizedError('The workflow branch is in use.', 'workflow.branch_in_use', {
        number: '!3',
      }),
    );

    const { container } = await render(WorkflowPage);

    await expect.poll(() => container.querySelectorAll('.card').length).toBe(5);
    dragTo(
      /** @type {HTMLElement} */ (container.querySelector('.card')),
      /** @type {HTMLElement} */ (page.getByRole('list', { name: 'In Review' }).element()),
    );

    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent(
        'error Error Another request (\u2068!3\u2069) is already open for this entry outside the CMS. Ask a developer to close it first.',
      );
  });

  test('reports a failed status change', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    // An API error’s own message isn’t meant for the user
    vi.mocked(updateWorkflowStatus).mockRejectedValue(
      new Error('Server responded with an error', { cause: { status: 500, message: 'Oops' } }),
    );

    const { container } = await render(WorkflowPage);

    await expect.poll(() => container.querySelectorAll('.card').length).toBe(5);
    dragTo(
      /** @type {HTMLElement} */ (container.querySelector('.card')),
      /** @type {HTMLElement} */ (page.getByRole('list', { name: 'In Review' }).element()),
    );

    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent('error Error Couldn’t change the status. Please try again.');
  });

  test('ignores a drop in the same stage, or from elsewhere', async () => {
    const { container } = await render(WorkflowPage);

    await expect.poll(() => container.querySelectorAll('.card').length).toBe(5);

    const card = /** @type {HTMLElement} */ (container.querySelector('.card'));

    const drafts = /** @type {HTMLElement} */ (
      page.getByRole('list', { name: 'Drafts' }).element()
    );

    const review = /** @type {HTMLElement} */ (
      page.getByRole('list', { name: 'In Review' }).element()
    );

    // Nothing is being dragged, so the column doesn’t take a drop
    const event = new Event('dragover', { bubbles: true, cancelable: true });

    review.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);

    // Leaving a column while dragging over it
    card.dispatchEvent(new Event('dragstart', { bubbles: true }));
    review.dispatchEvent(new Event('dragover', { bubbles: true, cancelable: true }));
    await expect.poll(() => review.classList.contains('drop-target')).toBe(true);
    // Leaving another column changes nothing
    drafts.dispatchEvent(new Event('dragleave', { bubbles: true }));
    expect(review.classList.contains('drop-target')).toBe(true);
    review.dispatchEvent(new Event('dragleave', { bubbles: true }));
    await expect.poll(() => review.classList.contains('drop-target')).toBe(false);

    // Dropping the entry back where it was
    dragTo(card, drafts);
    await new Promise((resolve) => {
      setTimeout(resolve, 100);
    });
    expect(updateWorkflowStatus).not.toHaveBeenCalled();
  });

  test('refuses to move an invalid entry forward', async () => {
    vi.mocked(canMoveToStatus).mockResolvedValue(false);

    const { container } = await render(WorkflowPage);

    await expect.poll(() => container.querySelectorAll('.card').length).toBe(5);
    dragTo(
      /** @type {HTMLElement} */ (container.querySelector('.card')),
      /** @type {HTMLElement} */ (page.getByRole('list', { name: 'Ready' }).element()),
    );

    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent(
        'error Error The entry has errors. Please correct them before changing the status.',
      );
    expect(updateWorkflowStatus).not.toHaveBeenCalled();
  });

  test('keeps a card busy while validating, so it isn’t moved twice', async () => {
    const { promise, resolve } = Promise.withResolvers();

    vi.mocked(canMoveToStatus).mockReturnValue(/** @type {any} */ (promise));

    const { container } = await render(WorkflowPage);

    await expect.poll(() => container.querySelectorAll('.card').length).toBe(5);

    const card = /** @type {HTMLElement} */ (container.querySelector('.card'));

    const column = /** @type {HTMLElement} */ (
      page.getByRole('list', { name: 'In Review' }).element()
    );

    dragTo(card, column);
    await expect.poll(() => card.getAttribute('draggable')).toBe('false');
    dragTo(card, column);
    resolve(true);

    await vi.waitFor(() => expect(updateWorkflowStatus).toHaveBeenCalledOnce());
    expect(canMoveToStatus).toHaveBeenCalledOnce();
  });

  test('asks before marking ready an entry that others are published along with', async () => {
    /**
     * Update the draft entry being moved.
     * @param {object} props Workflow properties.
     * @param {string} headSHA Head commit.
     */
    const setDraft = (props, headSHA) => {
      allUnpublishedEntries.current = allUnpublishedEntries.current.map((entry) => {
        const { workflow } = entry;

        return entry.slug === 'draft-1'
          ? {
              ...entry,
              workflow: {
                ...workflow,
                ...props,
                pullRequest: { ...workflow.pullRequest, headSHA },
              },
            }
          : entry;
      });
    };

    setDraft({ companions: [createCompanion('about', 'About Us')] }, 'reviewed');

    const { container } = await render(WorkflowPage);
    const dialog = page.getByRole('alertdialog', { name: 'Mark as Ready' });

    await expect.poll(() => container.querySelectorAll('.card').length).toBe(5);

    /**
     * Drag the first draft to the ready column.
     */
    const drag = () => {
      dragTo(
        /** @type {HTMLElement} */ (container.querySelector('.card')),
        /** @type {HTMLElement} */ (page.getByRole('list', { name: 'Ready' }).element()),
      );
    };

    drag();
    await expect
      .element(dialog.getByRole('listitem').first())
      .toMatchTextContent('content/sections/about.md');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect.element(dialog).not.toBeInTheDocument();
    expect(updateWorkflowStatus).not.toHaveBeenCalled();
    // The card stays where it was
    await expect.element(page.getByRole('list', { name: 'Drafts' })).toMatchTextContent('draft-1');

    drag();
    await expect.element(dialog).toBeVisible();
    // Pushed while the dialog is open
    setDraft({}, 'pushed');
    await dialog.getByRole('button', { name: 'Mark as Ready' }).click();

    await vi.waitFor(() =>
      expect(updateWorkflowStatus).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ slug: 'draft-1' }),
        'pending_publish',
        { reviewedHeadSHA: 'reviewed' },
      ),
    );
  });

  test('lists values the editor doesn’t show before publishing', async () => {
    allUnpublishedEntries.current = [
      createMockWorkflowEntry({
        slug: 'ready-1',
        status: 'pending_publish',
        content: { _default: { layout: 'evil' } },
        pullRequest: { updatedDate: new Date() },
      }),
    ];

    await render(WorkflowPage);
    await page.getByRole('button', { name: /^Publish/ }).click();

    await expect
      .element(page.getByRole('alertdialog').getByRole('listitem'))
      .toMatchTextContent('layout: "evil"');
  });

  test('asks before marking ready an entry with values the editor doesn’t show', async () => {
    allUnpublishedEntries.current = allUnpublishedEntries.current.map((entry) =>
      entry.slug === 'draft-1'
        ? createMockWorkflowEntry({
            slug: 'draft-1',
            status: 'draft',
            content: { _default: { title: 'draft-1', layout: '<img src=x>' } },
            pullRequest: { updatedDate: new Date(), headSHA: 'reviewed' },
          })
        : entry,
    );

    const { container } = await render(WorkflowPage);
    const dialog = page.getByRole('alertdialog', { name: 'Mark as Ready' });

    await expect.poll(() => container.querySelectorAll('.card').length).toBe(5);
    dragTo(
      /** @type {HTMLElement} */ (container.querySelector('.card')),
      /** @type {HTMLElement} */ (page.getByRole('list', { name: 'Ready' }).element()),
    );

    // The value is shown as text
    await expect.element(dialog.getByRole('listitem')).toMatchTextContent('layout: "<img src=x>"');
    expect(dialog.element().querySelector('img')).toBeNull();
    expect(updateWorkflowStatus).not.toHaveBeenCalled();
    await dialog.getByRole('button', { name: 'Mark as Ready' }).click();

    await vi.waitFor(() =>
      expect(updateWorkflowStatus).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ slug: 'draft-1' }),
        'pending_publish',
        { reviewedHeadSHA: 'reviewed' },
      ),
    );
  });

  test('approves the version that was moved, not one pushed while validating', async () => {
    const { promise, resolve } = Promise.withResolvers();

    /**
     * Replace the head commit of the entry in the store.
     * @param {string} headSHA Commit.
     */
    const setHead = (headSHA) => {
      allUnpublishedEntries.current = allUnpublishedEntries.current.map((entry) => {
        const { workflow } = entry;

        return entry.slug === 'draft-1'
          ? {
              ...entry,
              workflow: { ...workflow, pullRequest: { ...workflow.pullRequest, headSHA } },
            }
          : entry;
      });
    };

    setHead('reviewed');
    vi.mocked(canMoveToStatus).mockReturnValue(/** @type {any} */ (promise));

    const { container } = await render(WorkflowPage);

    await expect.poll(() => container.querySelectorAll('.card').length).toBe(5);
    dragTo(
      /** @type {HTMLElement} */ (container.querySelector('.card')),
      /** @type {HTMLElement} */ (page.getByRole('list', { name: 'Ready' }).element()),
    );
    setHead('pushed');
    resolve(true);

    await vi.waitFor(() =>
      expect(updateWorkflowStatus).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ slug: 'draft-1' }),
        'pending_publish',
        { reviewedHeadSHA: 'reviewed' },
      ),
    );
  });

  test('doesn’t move an entry that has changed stage while being validated', async () => {
    const { promise, resolve } = Promise.withResolvers();

    vi.mocked(canMoveToStatus).mockReturnValue(/** @type {any} */ (promise));

    const { container } = await render(WorkflowPage);

    await expect.poll(() => container.querySelectorAll('.card').length).toBe(5);
    dragTo(
      /** @type {HTMLElement} */ (container.querySelector('.card')),
      /** @type {HTMLElement} */ (page.getByRole('list', { name: 'In Review' }).element()),
    );
    allUnpublishedEntries.current = allUnpublishedEntries.current.map((entry) =>
      entry.slug === 'draft-1'
        ? { ...entry, workflow: { ...entry.workflow, status: 'pending_publish' } }
        : entry,
    );
    resolve(true);
    await new Promise((done) => {
      setTimeout(done, 100);
    });

    expect(updateWorkflowStatus).not.toHaveBeenCalled();
  });

  test.each([
    ['gone', () => []],
    ['still there', () => allUnpublishedEntries.current],
  ])('publishes once validated only if the entry is %s', async (name, getEntries) => {
    const { promise, resolve } = Promise.withResolvers();

    vi.mocked(canPublish).mockReturnValue(/** @type {any} */ (promise));
    await render(WorkflowPage);

    const button = page
      .getByRole('list', { name: 'Ready' })
      .getByRole('button', { name: 'Publish Entry' });

    await button.click();
    await page
      .getByRole('alertdialog', { name: 'Publish Entry' })
      .getByRole('button', { name: 'Publish' })
      .click();
    await expect.element(button).toBeDisabled();
    allUnpublishedEntries.current = getEntries();
    resolve(true);
    await new Promise((done) => {
      setTimeout(done, 100);
    });

    expect(publishReviewedEntry).toHaveBeenCalledTimes(name === 'gone' ? 0 : 1);
  });

  test('reports a validation that fails, freeing the card', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(canMoveToStatus).mockRejectedValueOnce(new Error('Boom'));

    const { container } = await render(WorkflowPage);

    await expect.poll(() => container.querySelectorAll('.card').length).toBe(5);

    const card = /** @type {HTMLElement} */ (container.querySelector('.card'));

    dragTo(
      card,
      /** @type {HTMLElement} */ (page.getByRole('list', { name: 'In Review' }).element()),
    );

    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent('error Error Couldn’t change the status. Please try again.');
    await expect.poll(() => card.getAttribute('draggable')).toBe('true');
    expect(updateWorkflowStatus).not.toHaveBeenCalled();
  });

  test('publishes an entry after confirmation', async () => {
    await render(WorkflowPage);

    await page
      .getByRole('list', { name: 'Ready' })
      .getByRole('button', { name: 'Publish Entry' })
      .click();

    const dialog = page.getByRole('alertdialog', { name: 'Publish Entry' });

    await expect
      .element(dialog)
      .toHaveTextContent(
        'Publish Entry Are you sure you want to publish this entry? Your changes will go live once your site has been rebuilt. Publish Cancel',
      );

    // An invalid entry can’t be published
    vi.mocked(canPublish).mockResolvedValueOnce(false);
    await dialog.getByRole('button', { name: 'Publish' }).click();
    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent(
        'error Error The entry has errors. Please correct them before publishing it.',
      );
    expect(publishReviewedEntry).not.toHaveBeenCalled();

    await page
      .getByRole('list', { name: 'Ready' })
      .getByRole('button', { name: 'Publish Entry' })
      .click();
    await expect.element(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Publish' }).click();

    await vi.waitFor(() =>
      expect(publishReviewedEntry).toHaveBeenCalledWith(
        expect.objectContaining({ slug: 'ready-1' }),
        expect.objectContaining({ slug: 'ready-1' }),
      ),
    );
    await expect
      .element(page.getByRole('status'))
      .toHaveTextContent('check_circle Success Entry published.');
  });

  test('says why a publish was refused', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(publishReviewedEntry).mockRejectedValue(
      new Error('publish_refused', { cause: { reason: 'other_changes', paths: ['src/app.js'] } }),
    );

    await render(WorkflowPage);

    await page
      .getByRole('list', { name: 'Ready' })
      .getByRole('button', { name: 'Publish Entry' })
      .click();
    await page
      .getByRole('alertdialog', { name: 'Publish Entry' })
      .getByRole('button', { name: 'Publish' })
      .click();

    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent(
        'error Error This entry can’t be published here, because it comes with other changes the CMS can’t show you. Ask a developer to review it.',
      );
  });

  test('lists the merged entries until the site has caught up', async () => {
    productionSHA.current = 'prod';
    trackDeployingEntry(createEntry('live-1', 'pending_publish'));
    trackDeployingEntry(createEntry('gone-2', 'pending_deletion'));

    const { container } = await render(WorkflowPage);
    const tray = page.getByRole('list', { name: 'Deploying' });

    await expect.poll(() => tray.getByRole('listitem').elements().length).toBe(2);

    const [published, deleted] = tray.getByRole('listitem').elements();

    expect(published.querySelector('.title')).toHaveTextContent('live-1');
    expect(published.querySelector('.note')).toBeNull();
    expect(deleted.querySelector('.title')).toHaveTextContent('gone-2');
    expect(deleted.querySelector('.note')).toHaveTextContent('Deletion');
    // Nothing to do with them
    expect(tray.getByRole('button', { name: 'Publish Entry' }).elements()).toHaveLength(0);
    expect(tray.getByRole('button', { name: 'Delete Entry' }).elements()).toHaveLength(0);

    deployments.current = { prod: { state: 'pending', checkedTime: 0 } };
    await expect.poll(() => container.querySelectorAll('.deploy-status-badge').length).toBe(2);

    // The tray goes with the last of them
    deployments.current = { prod: { state: 'ready', checkedTime: 0 } };
    await expect.poll(() => tray.elements().length).toBe(0);
  });

  test('keeps a card busy while a merge started elsewhere is in flight', async () => {
    // A merge can take minutes and outlive the page it was started from
    publishingBranches.current = ['cms/posts/ready-1'];

    await render(WorkflowPage);

    const ready = page.getByRole('list', { name: 'Ready' });

    await expect
      .element(ready.getByRole('button', { name: 'Publish Entry' }))
      .toHaveAttribute('aria-disabled', 'true');
    await expect
      .element(ready.getByRole('button', { name: 'Delete Entry' }))
      .toHaveAttribute('aria-disabled', 'true');

    publishingBranches.current = [];

    await expect
      .element(ready.getByRole('button', { name: 'Publish Entry' }))
      .toHaveAttribute('aria-disabled', 'false');
  });

  test('deletes a draft after confirmation, reporting a failure', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(discardWorkflowEntry).mockRejectedValue(new Error('Boom'));

    await render(WorkflowPage);

    await page
      .getByRole('list', { name: 'Drafts' })
      .getByRole('button', { name: 'Delete Entry' })
      .nth(0)
      .click();

    const dialog = page.getByRole('alertdialog', { name: 'Delete Entry' });

    await expect
      .element(dialog)
      .toHaveTextContent(
        'Delete Entry This entry hasn’t been published yet, so deleting it will discard it completely. Delete Cancel',
      );
    await dialog.getByRole('button', { name: 'Delete' }).click();

    await vi.waitFor(() =>
      expect(discardWorkflowEntry).toHaveBeenCalledWith(
        expect.objectContaining({ slug: 'draft-1' }),
      ),
    );
    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent('error Error Couldn’t delete the entry. Please try again.');
  });

  test('discards the changes to a published entry after confirmation', async () => {
    setEntries([createMockEntry({ slug: 'draft-1' })]);

    await render(WorkflowPage);

    await page
      .getByRole('list', { name: 'Drafts' })
      .getByRole('button', { name: 'Discard Changes' })
      .nth(0)
      .click();

    const dialog = page.getByRole('alertdialog', { name: 'Discard Changes' });

    await expect
      .element(dialog)
      .toHaveTextContent(
        'Discard Changes This entry has unpublished changes. Discarding them will restore the published version. The entry itself won’t be deleted. Discard Cancel',
      );
    await dialog.getByRole('button', { name: 'Discard' }).click();

    await vi.waitFor(() =>
      expect(discardWorkflowEntry).toHaveBeenCalledWith(
        expect.objectContaining({ slug: 'draft-1' }),
      ),
    );
  });

  test('cancels or carries out a pending deletion', async () => {
    await render(WorkflowPage);

    const list = page.getByRole('list', { name: 'Pending Deletion' });

    await list.getByRole('button', { name: 'Cancel Deletion' }).click();
    await page
      .getByRole('alertdialog', { name: 'Cancel Deletion' })
      .getByRole('button', { name: 'Cancel Deletion' })
      .click();
    await vi.waitFor(() =>
      expect(discardWorkflowEntry).toHaveBeenCalledWith(
        expect.objectContaining({ slug: 'gone-1' }),
      ),
    );
    await expect
      .element(page.getByRole('status'))
      .toHaveTextContent('check_circle Success Deletion cancelled.');

    await list.getByRole('button', { name: 'Delete Entry' }).click();

    const dialog = page.getByRole('alertdialog', { name: 'Delete Entry' });

    await expect
      .element(dialog)
      .toHaveTextContent(
        'Delete Entry Are you sure you want to delete this entry? It will be removed right away. Delete Cancel',
      );
    await dialog.getByRole('button', { name: 'Delete' }).click();
    await vi.waitFor(() =>
      expect(publishReviewedEntry).toHaveBeenCalledWith(
        expect.objectContaining({ slug: 'gone-1' }),
        expect.objectContaining({ slug: 'gone-1' }),
      ),
    );
    await expect
      .element(page.getByRole('status'))
      .toHaveTextContent('check_circle Success Entry deleted.');
  });

  test('leaves out the Ready stage while contributing via a fork', async () => {
    forkedRepository.current = /** @type {any} */ ({ owner: 'me', repo: 'site' });

    await render(WorkflowPage);

    await expect.element(page.getByRole('list', { name: 'In Review' })).toBeInTheDocument();
    expect(page.getByRole('list', { name: 'Ready' }).elements()).toHaveLength(0);
    // An entry a maintainer has marked ready stays on the board, in the contributor’s last stage
    expect(announcedPageStatus.current).toBe(
      'You’re now viewing the Editorial Workflow board. Drafts: 2. In Review: 2. Pending Deletion: 1.',
    );
  });

  test('refreshes the board on request, saying when it’s done', async () => {
    const { promise, resolve } = Promise.withResolvers();

    vi.mocked(reloadUnpublishedEntries).mockReturnValueOnce(/** @type {any} */ (promise));
    await render(WorkflowPage);

    await expect
      .element(page.getByRole('main', { name: 'Editorial Workflow' }).getByRole('toolbar'))
      .toMatchTextContent('Editorial Workflow');

    const button = page.getByRole('button', { name: 'Refresh' });

    await button.click();
    // A reload already in flight may have started before the click, so it isn’t joined
    expect(reloadUnpublishedEntries).toHaveBeenCalledExactlyOnceWith({
      fresh: true,
      rereadReviews: true,
    });
    await expect.element(page.getByRole('status')).toMatchTextContent('Refreshing…');
    // Not asked again while the request is on its way
    await expect.element(button).toBeDisabled();

    resolve(true);
    await expect.element(page.getByRole('status')).toMatchTextContent('The board is up to date.');
    await expect.element(button).toBeEnabled();
    await waitForToastsToHide();
  });

  test('reports a failed refresh', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(reloadUnpublishedEntries).mockRejectedValueOnce(new Error('offline'));
    await render(WorkflowPage);

    await page.getByRole('button', { name: 'Refresh' }).click();
    await expect
      .element(page.getByRole('alert'))
      .toMatchTextContent('Couldn’t refresh the board. Please try again.');
    await expect.element(page.getByRole('button', { name: 'Refresh' })).toBeEnabled();
    await waitForToastsToHide();
  });

  test('acts on an entry as it is once a reload has replaced it', async () => {
    await render(WorkflowPage);

    await page
      .getByRole('list', { name: 'Ready' })
      .getByRole('button', { name: 'Publish Entry' })
      .click();

    const dialog = page.getByRole('alertdialog', { name: 'Publish Entry' });

    await expect.element(dialog).toBeVisible();

    // The pull requests are read again while the dialog is open, and a colleague’s commit has
    // changed the entry since; the reload keeps its ID
    const [, , , ready, ...rest] = allUnpublishedEntries.current;
    const { pullRequest } = ready.workflow;

    const reloaded = {
      ...ready,
      slug: 'ready-1-reloaded',
      workflow: { ...ready.workflow, pullRequest: { ...pullRequest, headSHA: 'pushed-since' } },
    };

    allUnpublishedEntries.current = [
      ...allUnpublishedEntries.current.slice(0, 3),
      reloaded,
      ...rest,
    ];
    await dialog.getByRole('button', { name: 'Publish' }).click();

    // The entry is the one in the store, but the merge stays pinned to the version the dialog was
    // opened for, so the colleague’s commit isn’t published unseen
    await vi.waitFor(() => expect(publishReviewedEntry).toHaveBeenCalledWith(reloaded, ready));
    await waitForToastsToHide();
  });

  test('leaves an entry alone once a reload has taken it off the board', async () => {
    await render(WorkflowPage);

    await page
      .getByRole('list', { name: 'Ready' })
      .getByRole('button', { name: 'Publish Entry' })
      .click();
    await expect.element(page.getByRole('alertdialog', { name: 'Publish Entry' })).toBeVisible();

    // Its pull request has been merged or closed on the Git service in the meantime
    allUnpublishedEntries.current = allUnpublishedEntries.current.filter(
      ({ slug }) => slug !== 'ready-1',
    );
    await page
      .getByRole('alertdialog', { name: 'Publish Entry' })
      .getByRole('button', { name: 'Publish' })
      .click();
    await expect
      .element(page.getByRole('alertdialog', { name: 'Publish Entry' }))
      .not.toBeInTheDocument();

    await page
      .getByRole('list', { name: 'Drafts' })
      .getByRole('button', { name: 'Delete Entry' })
      .nth(0)
      .click();
    await expect.element(page.getByRole('alertdialog', { name: 'Delete Entry' })).toBeVisible();
    allUnpublishedEntries.current = allUnpublishedEntries.current.filter(
      ({ slug }) => slug !== 'draft-1',
    );
    await page
      .getByRole('alertdialog', { name: 'Delete Entry' })
      .getByRole('button', { name: 'Delete' })
      .click();
    await expect
      .element(page.getByRole('alertdialog', { name: 'Delete Entry' }))
      .not.toBeInTheDocument();

    expect(publishReviewedEntry).not.toHaveBeenCalled();
    expect(discardWorkflowEntry).not.toHaveBeenCalled();
  });

  test('shows a loading state until the pull requests are fetched', async () => {
    // The data is only awaited when the workflow is enabled, which takes a Git backend
    await initTestConfig({
      backend: { name: 'github', repo: 'me/site' },
      publish_mode: 'editorial_workflow',
    });
    backendName.current = 'github';
    unpublishedEntriesLoaded.current = false;
    allUnpublishedEntries.current = [];

    await render(WorkflowPage);

    await expect.element(page.getByText('Loading entries…')).toBeInTheDocument();
    // There’s nothing to refresh yet
    await expect.element(page.getByRole('button', { name: 'Refresh' })).toBeDisabled();

    unpublishedEntriesLoaded.current = true;
    await expect
      .element(page.getByRole('list', { name: 'Drafts' }))
      .toHaveTextContent('No entries.');
  });

  test('lists the drafts in a single column with Preview Workflow', async () => {
    await initTestConfig({ publish_mode: 'preview' });

    const { container } = await render(WorkflowPage);

    // Every entry is a draft that can be published right away, whatever its label says
    // The page is named after the drafts, like its only column
    await expect
      .element(page.getByRole('group', { name: 'Drafts' }).first())
      .toHaveAttribute('aria-label', 'Drafts');
    await expect.poll(() => container.querySelectorAll('.column').length).toBe(1);
    expect(container.querySelector('.board.single')).not.toBeNull();
    // The column has no heading of its own to repeat the page title, but keeps its name
    expect(container.querySelector('.column header')).toBeNull();
    expect(container.querySelector('.column')?.getAttribute('aria-label')).toBe('Drafts');
    expect(container.querySelector('.column')?.hasAttribute('aria-labelledby')).toBe(false);
    expect(
      page.getByRole('list', { name: 'Drafts' }).getByRole('listitem').elements(),
    ).toHaveLength(4);
    expect(page.getByRole('list', { name: 'In Review' }).elements()).toHaveLength(0);
    expect(page.getByRole('button', { name: 'Publish Entry' }).elements()).toHaveLength(4);
    // There’s no other stage to drag a card to
    expect(container.querySelector('.card[draggable="true"]')).toBeNull();
    expect(announcedPageStatus.current).toBe(
      'You’re now viewing the Drafts page. Drafts: 4. Pending Deletion: 1.',
    );
  });

  test('leaves out the In Review stage when it’s not configured', async () => {
    await initTestConfig({
      publish_mode: { type: 'editorial_workflow', stages: ['draft', 'pending_publish'] },
    });

    await render(WorkflowPage);

    await expect.element(page.getByRole('list', { name: 'Ready' })).toBeInTheDocument();
    expect(page.getByRole('list', { name: 'In Review' }).elements()).toHaveLength(0);
    // The entry labelled In Review is still a draft
    expect(announcedPageStatus.current).toBe(
      'You’re now viewing the Editorial Workflow board. Drafts: 3. Ready: 1. Pending Deletion: 1.',
    );
  });

  test('only moves an entry to a stage its collection has', async () => {
    await initTestConfig({
      publish_mode: 'editorial_workflow',
      collections: [
        {
          name: 'posts',
          label: 'Posts',
          folder: 'content/posts',
          publish_mode: { stages: ['draft', 'pending_publish'] },
          fields: [{ name: 'title', widget: 'string' }],
        },
        {
          name: 'pages',
          label: 'Pages',
          folder: 'content/pages',
          fields: [{ name: 'title', widget: 'string' }],
        },
      ],
    });

    const { container } = await render(WorkflowPage);

    await expect.poll(() => container.querySelectorAll('.card').length).toBe(5);

    dragTo(
      /** @type {HTMLElement} */ (container.querySelector('.card')),
      /** @type {HTMLElement} */ (page.getByRole('list', { name: 'In Review' }).element()),
    );
    dragTo(
      /** @type {HTMLElement} */ (container.querySelector('.card')),
      /** @type {HTMLElement} */ (page.getByRole('list', { name: 'Ready' }).element()),
    );

    await vi.waitFor(() =>
      expect(updateWorkflowStatus).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ slug: 'draft-1' }),
        'pending_publish',
        { reviewedHeadSHA: undefined },
      ),
    );
  });

  test('lists the unsaved drafts, which can be opened and discarded', async () => {
    vi.mocked(getBackups).mockResolvedValue(
      /** @type {any} */ ([
        {
          collectionName: 'posts',
          slug: '?_draft=abc',
          timestamp: new Date(),
          currentValues: { _default: { title: 'Unsaved one' } },
        },
      ]),
    );

    await render(WorkflowPage);

    const list = page.getByRole('list', { name: 'Unsaved Drafts' });

    await expect.element(list.getByRole('button', { name: 'Unsaved one' })).toBeVisible();
    await list.getByRole('button', { name: 'Unsaved one' }).click();
    await expect.poll(() => window.location.hash).toBe('#/collections/posts/new');

    await list.getByRole('button', { name: 'Discard Draft “\u2068Unsaved one\u2069”' }).click();
    await page
      .getByRole('alertdialog', { name: 'Discard Draft' })
      .getByRole('button', { name: 'Discard' })
      .click();
    await vi.waitFor(() => expect(deleteBackup).toHaveBeenCalledWith('posts', '?_draft=abc'));
    await waitForToastsToHide();
    backupToastState.current = { saved: false, restored: false, deleted: false };
  });

  test('lists the unsaved drafts first with Preview Workflow', async () => {
    await initTestConfig({
      publish_mode: 'preview',
      collections: [
        {
          name: 'posts',
          folder: 'content/posts',
          fields: [{ name: 'title', widget: 'string' }],
        },
      ],
    });
    allUnpublishedEntries.current = [createEntry('draft-1', 'draft')];
    vi.mocked(getBackups).mockResolvedValue(
      /** @type {any} */ ([
        { collectionName: 'posts', slug: '?_draft=a', timestamp: new Date(), currentValues: {} },
      ]),
    );

    await render(WorkflowPage);

    const unsaved = page.getByRole('group', { name: 'Unsaved Drafts' });

    const saved = page
      .getByRole('group', { name: 'Drafts', exact: true })
      .getByRole('group', { name: 'Drafts', exact: true });

    await expect.element(unsaved.getByRole('button', { name: 'Untitled' })).toBeInTheDocument();
    await expect.element(saved.getByRole('button', { name: 'draft-1' })).toBeInTheDocument();

    // Unsaved first
    const groups = [...document.querySelectorAll('[role="group"]')];

    expect(groups.indexOf(unsaved.element())).toBeLessThan(groups.indexOf(saved.element()));
  });

  describe('files uploaded from the Asset Library', () => {
    /**
     * Wait for the card of the files and get it.
     * @param {HTMLElement} container Container.
     * @returns {Promise<HTMLElement>} Card.
     */
    const findCard = async (container) => {
      await expect.poll(() => container.querySelector('[data-asset-request]')).not.toBeNull();

      return /** @type {HTMLElement} */ (container.querySelector('[data-asset-request]'));
    };

    /**
     * Open a pull request of the files.
     * @param {string} status Status.
     */
    const openRequest = (status) => {
      assetRequests.current = /** @type {any} */ ([
        {
          branch: 'cms/=assets/aaaa1111',
          status,
          headSHA: 'head1',
          files: [{ path: 'static/a.png' }],
          updatedDate: new Date(),
        },
      ]);
      allAssets.current = /** @type {any} */ ([
        { name: 'a.png', workflow: { branch: 'cms/=assets/aaaa1111' } },
      ]);
    };

    afterEach(() => {
      assetRequests.current = [];
      allAssets.current = [];
    });

    test('moves the files to another stage by dragging or with the button', async () => {
      openRequest('draft');

      const { container } = await render(WorkflowPage);
      const card = await findCard(container);

      await expect
        .element(page.getByRole('list', { name: 'Drafts' }).getByText('Changed file'))
        .toBeVisible();

      dragTo(
        card,
        /** @type {HTMLElement} */ (page.getByRole('list', { name: 'In Review' }).element()),
      );

      await vi.waitFor(() =>
        expect(moveAssetRequest).toHaveBeenCalledWith(
          expect.objectContaining({ branch: 'cms/=assets/aaaa1111' }),
          'pending_review',
        ),
      );

      // Dropping it where it is moves nothing
      vi.mocked(moveAssetRequest).mockClear();
      dragTo(
        card,
        /** @type {HTMLElement} */ (page.getByRole('list', { name: 'Drafts' }).element()),
      );
      expect(moveAssetRequest).not.toHaveBeenCalled();

      await page.getByRole('button', { name: /Move to .*In Review/ }).click();
      await vi.waitFor(() => expect(moveAssetRequest).toHaveBeenCalledTimes(1));
    });

    test('opens and closes the Review dialog of the files', async () => {
      openRequest('draft');
      assetRequests.current[0].number = 7;
      await render(WorkflowPage);

      const reviewButton = page
        .getByRole('list', { name: 'Drafts' })
        .getByRole('button', { name: 'Review' });

      const dialog = page.getByRole('dialog', { name: 'Review' });

      await reviewButton.click();

      await expect.element(dialog.getByRole('list', { name: 'Changes' })).toBeVisible();
      await dialog.getByRole('button', { name: 'Close' }).click();
      await expect.element(dialog).not.toBeInTheDocument();

      // The dialog can be opened again once closed
      await reviewButton.click();
      await expect.element(dialog.getByRole('list', { name: 'Changes' })).toBeVisible();
    });

    test('discards the files after confirmation', async () => {
      openRequest('draft');
      await render(WorkflowPage);

      await page.getByRole('button', { name: 'Discard' }).last().click();
      await page
        .getByRole('alertdialog', { name: 'Discard Changes' })
        .getByRole('button', { name: 'Discard' })
        .click();

      await vi.waitFor(() => expect(discardAssetRequest).toHaveBeenCalled());
    });

    test('publishes the files from the last stage after confirmation', async () => {
      openRequest('pending_publish');
      await render(WorkflowPage);

      await page
        .getByRole('list', { name: 'Ready' })
        .getByRole('button', { name: 'Publish' })
        .click();
      await page
        .getByRole('alertdialog', { name: 'Publish Changes' })
        .getByRole('button', { name: 'Publish' })
        .click();

      await vi.waitFor(() => expect(publishAssetRequest).toHaveBeenCalled());
    });

    test('says why a publish of the files was refused, in terms of files', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      vi.mocked(publishAssetRequest).mockRejectedValueOnce(
        new Error('publish_refused', { cause: { reason: 'other_changes', paths: ['src/app.js'] } }),
      );
      openRequest('pending_publish');
      await render(WorkflowPage);

      await page
        .getByRole('list', { name: 'Ready' })
        .getByRole('button', { name: 'Publish' })
        .click();
      await page
        .getByRole('alertdialog', { name: 'Publish Changes' })
        .getByRole('button', { name: 'Publish' })
        .click();

      await expect
        .element(page.getByRole('alert'))
        .toHaveTextContent(
          'error Error These files can’t be published here, because they come with other changes the CMS can’t show you. Ask a developer to review them.',
        );
    });
  });

  describe('change sets', () => {
    afterEach(() => {
      changeSet.current = undefined;
      changeSetRequests.current = [];
    });

    /**
     * Enable change sets and show the page.
     */
    const renderWithChangeSets = async () => {
      await initTestConfig({
        backend: { name: 'github', repo: 'owner/repo' },
        publish_mode: { type: 'editorial_workflow', change_sets: true },
      });
      unpublishedEntriesLoaded.current = true;
      await render(WorkflowPage);
    };

    test('creates a change set from the dialog', async () => {
      await renderWithChangeSets();
      await page.getByRole('button', { name: 'New Change Set' }).click();
      await page.getByRole('textbox', { name: 'Change set name' }).fill('Spring');
      await page.getByRole('button', { name: 'Create' }).click();

      await vi.waitFor(() => expect(createChangeSet).toHaveBeenCalledWith('Spring'));
    });

    test('reports a failure to create a change set', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      vi.mocked(createChangeSet).mockRejectedValueOnce(new Error('Failed'));
      await renderWithChangeSets();
      await page.getByRole('button', { name: 'New Change Set' }).click();
      await page.getByRole('textbox', { name: 'Change set name' }).fill('Spring');
      await page.getByRole('button', { name: 'Create' }).click();

      await expect
        .element(page.getByText('Couldn’t create the change set', { exact: false }))
        .toBeVisible();
      await waitForToastsToHide();
    });

    test('lists the open change sets', async () => {
      changeSetRequests.current = [
        /** @type {any} */ ({
          branch: 'cms/=changes/spring',
          title: 'Spring',
          status: 'draft',
          files: [],
          updatedDate: new Date(),
        }),
      ];
      await renderWithChangeSets();

      await expect
        .element(page.getByRole('list', { name: 'Change Sets' }))
        .toMatchTextContent('Spring');
    });

    test('shows the review of the change set being worked on', async () => {
      changeSet.current = { id: 'spring', branch: 'cms/=changes/spring' };
      await renderWithChangeSets();

      await expect.element(page.getByText('No changes yet', { exact: false })).toBeVisible();
      await expect
        .element(page.getByRole('button', { name: 'New Change Set' }))
        .not.toBeInTheDocument();
    });
  });

  test('warns of requested changes before publishing', async () => {
    const ready = createMockWorkflowEntry({
      slug: 'ready-1',
      status: 'pending_publish',
      content: { _default: { title: 'ready-1' } },
      pullRequest: { number: 9, updatedDate: new Date() },
    });

    allUnpublishedEntries.current = [ready];
    setReviews(9, [createReview('Ann', 'changes_requested')]);
    await render(WorkflowPage);
    await page
      .getByRole('list', { name: 'Ready' })
      .getByRole('button', { name: 'Publish Entry' })
      .click();

    await expect
      .element(page.getByRole('alertdialog').getByText(/requested changes/))
      .toBeVisible();
    resetReviews();
  });
});
