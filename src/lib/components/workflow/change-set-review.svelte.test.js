import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { goto } from '$lib/services/app/navigation';
import { changeSet, switchChangeSet } from '$lib/services/backends/branch-selection';
import { getAllLocalDrafts } from '$lib/services/contents/draft/local-drafts';
import { deployments, deployPollTimedOut, productionSHA } from '$lib/services/deployments';
import { recheckDeployments } from '$lib/services/deployments/poll';
import { getChangeSetStages } from '$lib/services/workflow/change-set-stages';
import { changeSetRequests, reviewedHead } from '$lib/services/workflow/change-set-state';
import { getChangeSetValues } from '$lib/services/workflow/change-set-values';
import {
  canDiscardChangeSet,
  canPublishChangeSet,
  canReviewChangeSetExternally,
  discardChangeSet,
  isChangeSetReviewedExternally,
  moveChangeSet,
  publishChangeSet,
  recoverChangeSetRequest,
} from '$lib/services/workflow/change-sets';
import { forkedRepository } from '$lib/services/workflow/open-authoring';
import { submitRequestReview } from '$lib/services/workflow/operations';
import { ReviewDraft } from '$lib/services/workflow/reviews/draft.svelte';
import { buildReviewBody } from '$lib/services/workflow/reviews/records';
import { requestDrafts, resetReviews } from '$lib/services/workflow/reviews/state';
import { createMockEntry, initTestConfig, setEntries } from '$lib/test/config';
import { createItem, setActivity } from '$lib/test/review-ui';
import { createReview, setReviews } from '$lib/test/reviews';
import { getShownToastText, waitForToastsToHide } from '$lib/test/toast';

import ChangeSetReview from './change-set-review.svelte';

vi.mock('$lib/services/workflow/operations', () => ({
  addReviewComment: vi.fn(),
  fetchReviewerCandidates: vi.fn(),
  loadReviewActivity: vi.fn(),
  replyToComment: vi.fn(),
  replyToThread: vi.fn(),
  resolveComment: vi.fn(),
  resolveThread: vi.fn(),
  setReviewerRequest: vi.fn(),
  submitRequestReview: vi.fn(),
}));
vi.mock('$lib/services/app/navigation', async (importOriginal) => ({
  ...(await importOriginal()),
  goto: vi.fn(),
}));
vi.mock('$lib/services/backends/branch-selection', async (importOriginal) => ({
  ...(await importOriginal()),
  switchChangeSet: vi.fn(),
}));
vi.mock('$lib/services/contents/draft/local-drafts', () => ({
  getAllLocalDrafts: vi.fn(() => []),
  watchStoredBackups: vi.fn(),
}));
vi.mock('$lib/services/deployments/resolve', async (importOriginal) => ({
  ...(await importOriginal()),
  canResolveDeployments: vi.fn(() => true),
}));
vi.mock('$lib/services/deployments/poll', () => ({
  recheckDeployments: vi.fn(async () => {}),
  retainDeployPolling: vi.fn(() => () => {}),
}));
vi.mock('$lib/services/workflow/change-set-stages', async (importOriginal) => ({
  ...(await importOriginal()),
  getChangeSetStage: vi.fn(() => 'draft'),
  getChangeSetStages: vi.fn(() => ['draft', 'pending_review', 'pending_publish']),
}));
vi.mock('$lib/services/workflow/change-set-values', () => ({
  getChangeSetValues: vi.fn(async () => ({ changes: [], failed: false })),
}));
vi.mock('$lib/services/workflow/change-sets', async (importOriginal) => ({
  getChangeSetContents: /** @type {typeof import('$lib/services/workflow/change-sets')} */ (
    await importOriginal()
  ).getChangeSetContents,
  canDiscardChangeSet: vi.fn(() => true),
  canPublishChangeSet: vi.fn(() => true),
  canReviewChangeSetExternally: vi.fn(() => false),
  isChangeSetReviewedExternally: vi.fn(() => false),
  discardChangeSet: vi.fn(),
  moveChangeSet: vi.fn(),
  publishChangeSet: vi.fn(),
  recoverChangeSetRequest: vi.fn(async () => {}),
}));

const BRANCH = 'cms/=changes/spring';

/**
 * Render the review of a change set holding the given files.
 * @param {any[]} [files] Files of the pull request. Without them, there’s no pull request.
 */
const renderReview = async (files) => {
  changeSetRequests.current = files
    ? [/** @type {any} */ ({ branch: BRANCH, title: 'Spring', files })]
    : [];
  await render(ChangeSetReview);
};

describe('ChangeSetReview', () => {
  beforeEach(async () => {
    await initTestConfig({
      collections: [
        {
          name: 'posts',
          label: 'Posts',
          folder: 'content/posts',
          fields: [{ name: 'title', widget: 'string' }],
        },
      ],
      media_folder: 'static',
    });
    setEntries([createMockEntry({ slug: 'hello', content: { _default: { title: 'Hello' } } })]);
    changeSet.current = { id: 'spring', branch: BRANCH };
  });

  afterEach(async () => {
    await waitForToastsToHide();
    changeSet.current = undefined;
    changeSetRequests.current = [];
    deployments.current = {};
    deployPollTimedOut.current = false;
    productionSHA.current = '';
    globalThis.history.replaceState(null, '', globalThis.location.pathname);
  });

  test('says when there are no changes, and discards the set', async () => {
    productionSHA.current = 'abc';
    deployments.current = /** @type {any} */ ({
      abc: { state: 'ready', url: 'https://example.com' },
    });
    await renderReview();

    await expect.element(page.getByText('No changes yet', { exact: false })).toBeVisible();
    await expect
      .element(page.getByRole('button', { name: 'Open Preview' }))
      .not.toBeInTheDocument();
    await expect.element(page.getByRole('button', { name: 'Publish' })).toBeDisabled();
    await page.getByRole('button', { name: 'Discard' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Discard' }).click();
    await vi.waitFor(() => expect(discardChangeSet).toHaveBeenCalled());
    await page.getByRole('button', { name: 'Leave' }).click();
    expect(switchChangeSet).toHaveBeenCalled();
  });

  test('looks for a pull request left unopened, and logs a failure', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    vi.mocked(recoverChangeSetRequest).mockRejectedValueOnce(new Error('Failed'));
    await renderReview();

    await vi.waitFor(() => expect(warn).toHaveBeenCalled());
    await expect
      .element(page.getByText('Couldn’t open a review request', { exact: false }))
      .toBeVisible();
    await waitForToastsToHide();
  });

  test('says nothing when the request turns out to be open already', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    vi.mocked(recoverChangeSetRequest).mockRejectedValueOnce(new Error('Already open'));
    await renderReview([{ path: 'static/a.png' }]);

    await vi.waitFor(() => expect(warn).toHaveBeenCalled());
    await expect
      .element(page.getByText('Couldn’t open a review request', { exact: false }))
      .not.toBeInTheDocument();
  });

  test('warns that publishing leaves unsaved drafts behind', async () => {
    vi.mocked(getAllLocalDrafts).mockReturnValue(/** @type {any} */ ([{}]));
    await renderReview([{ path: 'static/a.png' }]);
    await page.getByRole('button', { name: 'Publish' }).click();

    await expect.element(page.getByText('unsaved drafts', { exact: false })).toBeVisible();
    vi.mocked(getAllLocalDrafts).mockReturnValue([]);
  });

  test('warns about files that can run scripts before publishing', async () => {
    await renderReview([{ path: 'static/logo.svg' }, { path: 'static/a.png' }]);
    await page.getByRole('button', { name: 'Publish' }).click();

    const dialog = page.getByRole('alertdialog');

    await expect.element(dialog.getByText('may run scripts', { exact: false })).toBeVisible();
    await expect.element(dialog.getByRole('listitem')).toHaveTextContent('static/logo.svg');
  });

  test('warns of requested changes before publishing', async () => {
    setReviews(4, [createReview('Ann', 'changes_requested')]);
    changeSetRequests.current = [
      /** @type {any} */ ({
        branch: BRANCH,
        title: 'Spring',
        number: 4,
        files: [{ path: 'static/a.png' }],
      }),
    ];
    await render(ChangeSetReview);
    await page.getByRole('button', { name: 'Publish' }).click();

    await expect
      .element(page.getByRole('alertdialog').getByText(/requested changes/))
      .toBeVisible();
    resetReviews();
  });

  test('lists the changed entries and files', async () => {
    await renderReview([
      { path: 'content/posts/hello.md' },
      { path: 'static/old.png', deleted: true },
      { path: 'static/after.png', previousPath: 'static/before.png' },
    ]);

    await page.getByRole('button', { name: 'Hello' }).click();
    expect(goto).toHaveBeenCalledWith('/collections/posts/entries/hello', expect.anything());
    await expect.element(page.getByText('static/old.png')).toBeVisible();
    await expect.element(page.getByText('static/before.png')).toBeVisible();
    await expect.element(page.getByText('(deleted)')).toBeVisible();
  });

  test('leaves out the other files when there are only entries', async () => {
    await renderReview([{ path: 'content/posts/hello.md' }]);

    await expect.element(page.getByRole('button', { name: 'Hello' })).toBeVisible();
    await expect.element(page.getByText('Other Files')).not.toBeInTheDocument();
  });

  test('moves and publishes the set', async () => {
    await renderReview([{ path: 'static/a.png' }]);
    await page.getByRole('button', { name: /^Status:/ }).click();
    await page.getByRole('menuitemradio', { name: 'In Review' }).click();
    await vi.waitFor(() =>
      expect(moveChangeSet).toHaveBeenCalledWith(expect.anything(), 'pending_review'),
    );
    await page.getByRole('button', { name: 'Publish' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Publish' }).click();
    await vi.waitFor(() => expect(publishChangeSet).toHaveBeenCalled());
  });

  describe('with values the editor doesn’t show', () => {
    const files = [{ path: 'content/posts/hello.md' }];

    const values = {
      changes: [
        {
          source: 'Post: Hello',
          locale: '',
          key: 'layout',
          value: '"evil"',
          partial: false,
          unseen: false,
        },
      ],
      failed: false,
    };

    /**
     * Pick a stage in the menu.
     * @param {string} name Name of the stage.
     */
    const pickStage = async (name) => {
      await page.getByRole('button', { name: /^Status:/ }).click();
      await page.getByRole('menuitemradio', { name }).click();
    };

    test('lists them on the page, and before publishing', async () => {
      vi.mocked(getChangeSetValues).mockResolvedValueOnce(values);
      await renderReview(files);

      const item = /Post: Hello ›\s*layout\s*:\s*"evil"/;

      await expect
        .element(page.getByRole('list', { name: /the editor doesn’t show/ }))
        .toMatchTextContent(item);
      await page.getByRole('button', { name: 'Publish' }).click();
      await expect
        .element(page.getByRole('alertdialog').getByRole('listitem'))
        .toMatchTextContent(item);
    });

    test('asks before marking the set ready', async () => {
      vi.mocked(getChangeSetValues).mockResolvedValueOnce(values);
      await renderReview(files);

      const dialog = page.getByRole('alertdialog');

      // Nothing is approved by another stage
      await pickStage('In Review');
      await vi.waitFor(() =>
        expect(moveChangeSet).toHaveBeenCalledExactlyOnceWith(expect.anything(), 'pending_review'),
      );

      await pickStage('Ready');
      await expect.element(dialog.getByRole('listitem')).toMatchTextContent('layout');
      await dialog.getByRole('button', { name: 'Cancel' }).click();
      await expect.element(dialog).not.toBeInTheDocument();
      expect(moveChangeSet).toHaveBeenCalledOnce();

      // The stage can be picked again
      await pickStage('Ready');
      await dialog.getByRole('button', { name: 'Mark as Ready' }).click();
      await vi.waitFor(() =>
        expect(moveChangeSet).toHaveBeenLastCalledWith(expect.anything(), 'pending_publish'),
      );
    });

    test('says so if they couldn’t be checked', async () => {
      vi.mocked(getChangeSetValues).mockResolvedValueOnce({ changes: [], failed: true });
      await renderReview(files);

      await expect.element(page.getByText('couldn’t be checked', { exact: false })).toBeVisible();
      await pickStage('Ready');
      await expect
        .element(page.getByRole('alertdialog').getByText('couldn’t be checked', { exact: false }))
        .toBeVisible();
      expect(moveChangeSet).not.toHaveBeenCalled();
    });

    test('doesn’t mark the set ready from a menu left open until the values are known', async () => {
      await renderReview(files);
      await page.getByRole('button', { name: /^Status:/ }).click();

      const { promise, resolve } = Promise.withResolvers();

      vi.mocked(getChangeSetValues).mockReturnValueOnce(/** @type {any} */ (promise));
      changeSetRequests.current = [{ ...changeSetRequests.current[0], headSHA: 'new' }];
      await page.getByRole('menuitemradio', { name: 'Ready' }).click();

      const dialog = page.getByRole('alertdialog');

      await expect.element(dialog).not.toBeInTheDocument();
      expect(moveChangeSet).not.toHaveBeenCalled();
      resolve(values);
      await pickStage('Ready');
      await expect.element(dialog.getByRole('listitem')).toMatchTextContent('layout');
    });

    test('checks them again once other entries are loaded', async () => {
      await renderReview(files);
      await expect.element(page.getByRole('button', { name: 'Publish' })).toBeEnabled();
      await page.getByRole('button', { name: 'Publish' }).click();

      const button = page.getByRole('alertdialog').getByRole('button', { name: 'Publish' });
      const { promise, resolve } = Promise.withResolvers();

      await expect.element(button).toBeEnabled();
      vi.mocked(getChangeSetValues).mockReturnValueOnce(/** @type {any} */ (promise));
      setEntries([createMockEntry({ slug: 'hello', content: { _default: { title: 'New' } } })]);
      await expect.element(button).toBeDisabled();
      resolve(values);
      await expect.element(button).toBeEnabled();
      await expect
        .element(page.getByRole('alertdialog').getByRole('listitem'))
        .toMatchTextContent('layout');
    });

    test('waits for them, leaving out those of an earlier version', async () => {
      const first = Promise.withResolvers();
      const second = Promise.withResolvers();

      vi.mocked(getChangeSetValues)
        .mockReturnValueOnce(/** @type {any} */ (first.promise))
        .mockReturnValueOnce(/** @type {any} */ (second.promise));
      await renderReview(files);
      await expect.element(page.getByRole('button', { name: 'Publish' })).toBeDisabled();
      await expect.element(page.getByRole('button', { name: /^Status:/ })).toBeDisabled();

      changeSetRequests.current = [{ ...changeSetRequests.current[0], headSHA: 'new' }];
      await vi.waitFor(() => expect(getChangeSetValues).toHaveBeenCalledTimes(2));
      first.resolve(values);
      await first.promise;
      await expect.element(page.getByRole('button', { name: 'Publish' })).toBeDisabled();
      await expect.element(page.getByText('layout')).not.toBeInTheDocument();

      second.resolve({ changes: [], failed: false });
      await expect.element(page.getByRole('button', { name: 'Publish' })).toBeEnabled();
      await expect.element(page.getByText('layout')).not.toBeInTheDocument();
    });
  });

  test('shows the only stage without a menu', async () => {
    vi.mocked(getChangeSetStages).mockReturnValueOnce(['draft']);
    await renderReview([{ path: 'static/a.png' }]);

    await expect.element(page.getByText('Draft', { exact: true })).toBeVisible();
    await expect.element(page.getByRole('button', { name: /^Status:/ })).not.toBeInTheDocument();
  });

  test('reports a failure', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(moveChangeSet).mockRejectedValueOnce(new Error('Failed'));
    await renderReview([{ path: 'static/a.png' }]);
    await page.getByRole('button', { name: /^Status:/ }).click();
    await page.getByRole('menuitemradio', { name: 'Ready' }).click();

    await expect
      .element(page.getByText('Couldn’t change the status', { exact: false }))
      .toBeVisible();

    // The stage the set is in is left alone, and the failed one can be picked again
    await page.getByRole('button', { name: /^Status:/ }).click();
    await page.getByRole('menuitemradio', { name: 'Draft' }).click();
    await page.getByRole('button', { name: /^Status:/ }).click();
    await page.getByRole('menuitemradio', { name: 'Ready' }).click();
    await vi.waitFor(() => expect(moveChangeSet).toHaveBeenCalledTimes(2));
  });

  test('offers no changes to a read-only CMS', async () => {
    await initTestConfig({ readonly: true });
    await renderReview([{ path: 'static/a.png' }]);

    await expect.element(page.getByRole('button', { name: 'Discard' })).toBeDisabled();
    await expect.element(page.getByRole('button', { name: 'Publish' })).toBeDisabled();
    await expect.element(page.getByRole('button', { name: /^Status:/ })).not.toBeInTheDocument();
  });

  test('asks for a reload once the set has been changed elsewhere', async () => {
    reviewedHead.current = 'old';
    await renderReview([{ path: 'static/a.png' }]);

    await expect.element(page.getByRole('button', { name: 'Reload' })).toBeVisible();
    await expect.element(page.getByRole('button', { name: 'Publish' })).toBeDisabled();
    reviewedHead.current = undefined;
  });

  test('links to the preview, and offers no discard to a user who can’t merge', async () => {
    const open = vi.spyOn(globalThis, 'open').mockImplementation(() => null);

    vi.mocked(canDiscardChangeSet).mockReturnValue(false);
    vi.mocked(canPublishChangeSet).mockReturnValue(false);
    productionSHA.current = 'abc';
    deployments.current = /** @type {any} */ ({
      abc: { state: 'ready', url: 'https://preview.example.com' },
    });
    await renderReview([{ path: 'static/a.png' }]);
    await page.getByRole('button', { name: 'Open Preview' }).click();

    expect(open).toHaveBeenCalledWith(
      'https://preview.example.com',
      '_blank',
      'noopener,noreferrer',
    );
    await expect.element(page.getByRole('button', { name: /^Status:/ })).toBeVisible();
    await expect.element(page.getByRole('button', { name: 'Discard' })).toBeDisabled();
  });

  test('follows the build of the preview', async () => {
    productionSHA.current = 'abc';
    await renderReview([{ path: 'static/a.png' }]);

    const status = page.getByRole('status').filter({ hasText: /preview/i });

    await expect.element(page.getByRole('button', { name: 'Checking for Preview' })).toBeDisabled();

    deployments.current = /** @type {any} */ ({ abc: { state: 'pending' } });
    await expect.element(page.getByRole('button', { name: 'Building Preview…' })).toBeDisabled();
    await expect.element(status).not.toBeInTheDocument();

    deployPollTimedOut.current = true;
    await expect.element(page.getByRole('button', { name: 'Check for Preview' })).toBeEnabled();
    await expect.element(status).toHaveTextContent('The preview is still being built.');

    deployPollTimedOut.current = false;
    deployments.current = /** @type {any} */ ({ abc: { state: 'error' } });
    await expect.element(status).toMatchTextContent('The preview couldn’t be built.');

    deployments.current = /** @type {any} */ ({ abc: { state: 'unknown' } });
    await expect
      .element(status)
      .toHaveTextContent('No preview has been found for these changes yet.');

    deployments.current = /** @type {any} */ ({
      abc: { state: 'ready', url: 'https://preview.example.com' },
    });
    await expect.element(page.getByRole('button', { name: 'Open Preview' })).toBeEnabled();
    await expect.element(status).not.toBeInTheDocument();
  });

  test('looks for the preview again, once at a time', async () => {
    const { promise, resolve } = Promise.withResolvers();

    vi.mocked(recheckDeployments).mockReturnValueOnce(/** @type {Promise<void>} */ (promise));
    productionSHA.current = 'abc';
    deployments.current = /** @type {any} */ ({ abc: { state: 'unknown' } });
    await renderReview([{ path: 'static/a.png' }]);

    const button = page.getByRole('button', { name: 'Check for Preview' });

    await button.click();
    await expect.element(button).toBeDisabled();
    expect(recheckDeployments).toHaveBeenCalledOnce();
    resolve(undefined);
    await expect.element(button).toBeEnabled();
  });

  test('has no Publish button for an Open Authoring contributor', async () => {
    forkedRepository.current = { owner: 'contributor', repo: 'site' };
    vi.mocked(canDiscardChangeSet).mockReturnValue(true);
    await renderReview([{ path: 'static/a.png' }]);

    await expect.element(page.getByRole('button', { name: 'Discard' })).toBeEnabled();
    await expect.element(page.getByRole('button', { name: 'Publish' })).not.toBeInTheDocument();
    forkedRepository.current = undefined;
  });

  test.each([
    [true, 'the link'],
    [false, 'nothing yet'],
  ])('replaces Publish when reviewed externally: %s, %s', async (reviewable) => {
    vi.mocked(isChangeSetReviewedExternally).mockReturnValue(true);
    vi.mocked(canReviewChangeSetExternally).mockReturnValue(reviewable);
    await renderReview([{ path: 'content/posts/hello.md' }]);

    await expect.element(page.getByRole('button', { name: 'Discard' })).toBeVisible();
    await expect.element(page.getByRole('button', { name: 'Publish' })).not.toBeInTheDocument();
    expect(page.getByRole('button', { name: /^Review on/ }).query() !== null).toBe(reviewable);
    vi.mocked(isChangeSetReviewedExternally).mockReturnValue(false);
    vi.mocked(canReviewChangeSetExternally).mockReturnValue(false);
  });

  describe('reviewing', () => {
    const files = [
      { path: 'content/posts/hello.md' },
      { path: 'static/new.png', previousPath: 'static/old.png' },
      { path: 'static/a.png', deleted: true },
    ];

    /**
     * Render the review of a change set with a pull request.
     * @param {any[]} [changed] Files of the pull request.
     */
    const renderWithNumber = async (changed = files) => {
      changeSetRequests.current = [
        /** @type {any} */ ({
          number: 7,
          branch: BRANCH,
          title: 'Spring',
          headSHA: 'abc',
          files: changed,
          updatedDate: new Date(),
        }),
      ];
      await render(ChangeSetReview);
    };

    beforeEach(() => {
      resetReviews();
      setActivity();
    });

    test('has a comment button for each entry and file, and the conversation', async () => {
      await renderWithNumber();

      await expect.element(page.getByText('Requested Reviewers')).toBeVisible();
      await expect.element(page.getByRole('button', { name: 'Approve' })).toBeEnabled();
      await page.getByRole('button', { name: 'Comment on \u2068Hello\u2069' }).click();
      await page.getByRole('button', { name: 'Comment on \u2068static/new.png\u2069' }).click();
      await page.getByRole('button', { name: 'Comment on \u2068static/a.png\u2069' }).click();
      await expect
        .element(page.getByRole('textbox', { name: 'Comment on \u2068static/a.png\u2069' }))
        .toBeVisible();
      await expect
        .element(page.getByRole('textbox', { name: 'Comment on \u2068Hello\u2069' }))
        .toBeVisible();
    });

    test('comments on a renamed entry file with the entry only', async () => {
      await renderWithNumber([
        { path: 'content/posts/hello.md', previousPath: 'content/posts/old.md' },
      ]);

      await expect
        .element(page.getByRole('button', { name: 'Comment on \u2068Hello\u2069' }))
        .toBeVisible();
      await expect
        .element(
          page.getByRole('button', { name: 'Comment on \u2068content/posts/hello.md\u2069' }),
        )
        .not.toBeInTheDocument();
    });

    test('opens or scrolls to what a comment is on, if it’s still changed', async () => {
      setActivity({
        reviews: [
          createItem('r1', {
            verdict: 'commented',
            body: buildReviewBody({
              verdict: 'commented',
              commit: 'abc',
              summary: '',
              comments: [
                { id: 'c1', path: 'content/posts/hello.md', label: 'Hello', body: 'A' },
                { id: 'c2', path: 'static/a.png', label: 'a.png', body: 'B' },
                { id: 'c3', path: 'static/gone.png', label: 'gone.png', body: 'C' },
              ],
            }),
          }),
        ],
      });
      await renderWithNumber();

      await expect
        .element(page.getByRole('button', { name: 'Go to \u2068gone.png\u2069' }))
        .not.toBeInTheDocument();
      await page.getByRole('button', { name: 'Go to \u2068Hello\u2069' }).click();
      expect(goto).toHaveBeenCalledWith(expect.any(String), { transitionType: 'forwards' });
      await page.getByRole('button', { name: 'Go to \u2068a.png\u2069' }).click();
      await vi.waitFor(() =>
        expect(document.activeElement?.getAttribute('data-path')).toBe('static/a.png'),
      );
    });

    test('drops the comments on files no longer changed once the latest are shown', async () => {
      const draft = new ReviewDraft();

      ['content/posts/hello.md', 'static/a.png', 'static/gone.png'].forEach((path) => {
        draft.edit({ path, label: path });
        draft.comments[path].text = 'Old';
        draft.save(path);
      });
      requestDrafts.set(BRANCH, { draft, headSHA: 'old' });
      await renderWithNumber();

      await page.getByRole('button', { name: 'Show Latest Changes' }).click();
      expect(Object.keys(draft.comments)).toEqual(['content/posts/hello.md', 'static/a.png']);
    });

    test('approves through the stage move of the page, waiting with other actions', async () => {
      const { promise, resolve } = Promise.withResolvers();

      vi.mocked(submitRequestReview).mockImplementation(async ({ move }) => {
        await move('pending_publish', { reviewBody: 'Good' });
        await promise;
      });
      await renderWithNumber();
      await page.getByRole('button', { name: 'Approve' }).click();

      await expect.element(page.getByRole('button', { name: 'Discard' })).toBeDisabled();
      expect(moveChangeSet).toHaveBeenCalledWith(
        expect.objectContaining({ branch: BRANCH }),
        'pending_publish',
        { reviewBody: 'Good' },
      );
      resolve(undefined);
      await expect.poll(() => getShownToastText()).toContain('Your review has been submitted.');
    });
  });
});
