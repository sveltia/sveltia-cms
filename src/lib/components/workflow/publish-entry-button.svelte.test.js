import { isMac } from '@sveltia/utils/events';
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';

import { additionsSchedules } from '$lib/services/additions/schedules.svelte';
import { loadAdditions } from '$lib/services/app/additions';
import { mergeLockedBranch } from '$lib/services/backends/branch-access';
import { createLocalizedError } from '$lib/services/backends/git/shared/errors';
import { cmsConfig } from '$lib/services/config';
import { fetchEntryHistory } from '$lib/services/contents/entry/history';
import { user } from '$lib/services/user/account.svelte';
import { env } from '$lib/services/user/env.svelte';
import { openNewTab } from '$lib/services/utils/window';
import { allUnpublishedEntries, publishingBranches } from '$lib/services/workflow';
import { forkedRepository } from '$lib/services/workflow/open-authoring';
import { publishReviewedEntry } from '$lib/services/workflow/operations';
import { resetReviews } from '$lib/services/workflow/reviews/state';
import { canPublish } from '$lib/services/workflow/validate';
import {
  createMockEntry,
  createMockForkPullRequest,
  createMockWorkflowEntry,
  initTestConfig,
  setEntries,
} from '$lib/test/config';
import { createMockDraft, renderWithDraft } from '$lib/test/draft';
import { createReview, setReviews } from '$lib/test/reviews';
import { storeSchedule } from '$lib/test/schedules';
import { waitForToastsToHide } from '$lib/test/toast';

import PublishEntryButton from './publish-entry-button.svelte';

vi.mock('$lib/services/workflow/operations', async (importOriginal) => ({
  .../** @type {object} */ (await importOriginal()),
  publishReviewedEntry: vi.fn(),
}));
vi.mock('$lib/services/workflow/validate', () => ({ canPublish: vi.fn(async () => true) }));
vi.mock('$lib/services/contents/entry/history', () => ({
  fetchEntryHistory: vi.fn(),
  clearEntryHistoryCache: vi.fn(),
}));
vi.mock('$lib/services/contents/entry/revisions/fetch', () => ({
  fetchRevision: vi.fn(async () => ({
    entry: createMockEntry({ slug: 'hello', content: { _default: { title: 'Old' } } }),
    files: {},
    deleted: false,
    unparsable: false,
  })),
}));
vi.mock('$lib/services/utils/window', () => ({ openNewTab: vi.fn() }));

/**
 * Build an unpublished entry.
 * @param {string} status Workflow status.
 * @param {string} [slug] Entry slug.
 * @param {Record<string, any>} [pullRequest] Pull request properties to override.
 * @returns {any} Entry.
 */
const createEntry = (status, slug = 'hello', pullRequest = {}) => {
  const entry = createMockWorkflowEntry({ status, slug, pullRequest });

  allUnpublishedEntries.current = [
    ...allUnpublishedEntries.current.filter(({ id }) => id !== entry.id),
    entry,
  ];

  return entry;
};

/**
 * Build a draft editing the given unpublished entry.
 * @param {any} entry Entry.
 * @returns {any} Draft.
 */
const createEntryDraft = (entry) =>
  createMockDraft({ draft: { isNew: false, originalEntry: entry } });

describe('PublishEntryButton', () => {
  beforeAll(async () => {
    await initTestConfig();
  });

  beforeEach(() => {
    env.isSmallScreen = false;
    forkedRepository.current = undefined;
    mergeLockedBranch.current = undefined;
    publishingBranches.current = [];
    allUnpublishedEntries.current = [];
    vi.mocked(canPublish).mockResolvedValue(true);
    window.location.hash = '#/collections/posts/entries/hello';
  });

  test('is hidden until the entry is ready to publish', async () => {
    const { container } = await renderWithDraft(PublishEntryButton, {
      draft: createMockDraft(),
      props: { entry: createEntry('pending_review') },
    });

    expect(container.querySelector('button')).toBeNull();
  });

  test('links to a contributor’s pull request on the Git service instead', async () => {
    const entry = createEntry('pending_publish', 'hello', createMockForkPullRequest());

    await renderWithDraft(PublishEntryButton, {
      draft: createEntryDraft(entry),
      props: { entry },
    });

    await expect
      .element(page.getByRole('button', { name: 'Publish Entry' }))
      .not.toBeInTheDocument();
    await page.getByRole('button', { name: /^Review on/ }).click();
    expect(openNewTab).toHaveBeenCalledWith('https://github.com/owner/repo/pull/7');
  });

  test('publishes the entry after confirmation, then leaves the editor', async () => {
    vi.mocked(publishReviewedEntry).mockResolvedValue(/** @type {any} */ (undefined));

    const entry = createEntry('pending_publish');

    const { entryDraft } = await renderWithDraft(PublishEntryButton, {
      draft: createEntryDraft(entry),
      props: { entry },
    });

    await page.getByRole('button', { name: 'Publish Entry' }).click();

    const dialog = page.getByRole('alertdialog', { name: 'Publish Entry' });

    await expect
      .element(dialog)
      .toHaveTextContent(
        'Publish Entry Are you sure you want to publish this entry? Your changes will go live once your site has been rebuilt. Publish Cancel',
      );
    await dialog.getByRole('button', { name: 'Publish' }).click();

    await vi.waitFor(() => expect(publishReviewedEntry).toHaveBeenCalledWith(entry, entry));
    await expect.poll(() => entryDraft.current).toBe(null);
    await expect.poll(() => window.location.hash).toBe('#/collections/posts');
  });

  test('lists values the editor doesn’t show before publishing', async () => {
    const entry = createMockWorkflowEntry({
      status: 'pending_publish',
      slug: 'hello',
      content: { _default: { layout: 'evil' } },
    });

    allUnpublishedEntries.current = [entry];
    await renderWithDraft(PublishEntryButton, {
      draft: createEntryDraft(entry),
      props: { entry },
    });
    await page.getByRole('button', { name: 'Publish Entry' }).click();

    await expect
      .element(page.getByRole('alertdialog').getByRole('listitem'))
      .toMatchTextContent('layout: "evil"');
  });

  test('warns of requested changes in the confirmation', async () => {
    const entry = createEntry('pending_publish', 'hello', { number: 9 });

    setReviews(9, [createReview('Ann', 'changes_requested')]);
    await renderWithDraft(PublishEntryButton, { draft: createEntryDraft(entry), props: { entry } });
    await page.getByRole('button', { name: 'Publish Entry' }).click();

    await expect
      .element(page.getByRole('alertdialog').getByText(/requested changes/))
      .toBeVisible();
    resetReviews();
  });

  describe('comparing with the published version', () => {
    afterEach(() => {
      setEntries([]);
    });

    test('offers to compare the changes with the published entry, keeping the confirmation', async () => {
      setEntries([createMockEntry({ slug: 'hello', content: { _default: { title: 'Old' } } })]);
      vi.mocked(fetchEntryHistory).mockResolvedValue({
        commits: [{ sha: 'c1', message: 'Create', authorName: 'Ada', date: new Date() }],
        loading: false,
        error: false,
      });

      const entry = createEntry('pending_publish');

      await renderWithDraft(PublishEntryButton, {
        draft: createEntryDraft(entry),
        props: { entry },
      });
      await page.getByRole('button', { name: 'Publish Entry' }).click();

      const confirmation = page.getByRole('alertdialog', { name: 'Publish Entry' });

      await confirmation.getByRole('button', { name: 'Compare with Published' }).click();

      const revisions = page.getByRole('dialog', { name: /^Revisions/ });

      await expect.element(revisions.getByText('Unpublished changes')).toBeVisible();
      await revisions.getByRole('button', { name: 'Close' }).click();
      await expect.element(revisions).not.toBeInTheDocument();
      await expect.element(confirmation).toBeVisible();
      expect(publishReviewedEntry).not.toHaveBeenCalled();
    });

    test('can’t publish over unsaved changes, such as a restored revision', async () => {
      const entry = createEntry('pending_publish');
      const props = $state({ entry, modified: false });

      await renderWithDraft(PublishEntryButton, { draft: createEntryDraft(entry), props });
      await page.getByRole('button', { name: 'Publish Entry' }).click();

      const publish = page
        .getByRole('alertdialog', { name: 'Publish Entry' })
        .getByRole('button', { name: 'Publish', exact: true });

      await expect.element(publish).toBeEnabled();
      props.modified = true;
      await expect.element(publish).toBeDisabled();
    });

    test('has nothing to compare a new entry with', async () => {
      const entry = createEntry('pending_publish');

      await renderWithDraft(PublishEntryButton, {
        draft: createEntryDraft(entry),
        props: { entry },
      });
      await page.getByRole('button', { name: 'Publish Entry' }).click();
      await expect.element(page.getByRole('alertdialog')).toBeVisible();
      expect(page.getByRole('button', { name: 'Compare with Published' }).query()).toBeNull();
    });

    test('has nothing to compare a removal with', async () => {
      setEntries([createMockEntry({ slug: 'hello' })]);

      const entry = createEntry('pending_deletion');

      await renderWithDraft(PublishEntryButton, {
        draft: createEntryDraft(entry),
        props: { entry },
      });
      await page.getByRole('button', { name: 'Delete Entry' }).click();
      await expect.element(page.getByRole('alertdialog')).toBeVisible();
      expect(page.getByRole('button', { name: 'Compare with Published' }).query()).toBeNull();
    });
  });

  test('publishes the version the editor shows, not one a reload has brought in', async () => {
    vi.mocked(publishReviewedEntry).mockResolvedValue(/** @type {any} */ (undefined));

    // The editor was opened at one commit, and the pull requests have been read again since a
    // commit nobody has reviewed was pushed to the branch
    const reviewed = createEntry('pending_publish', 'hello', { headSHA: 'reviewed' });
    const reloaded = createEntry('pending_publish', 'hello', { headSHA: 'pushed-since' });

    await renderWithDraft(PublishEntryButton, {
      draft: createEntryDraft(reviewed),
      props: { entry: reloaded },
    });

    await page.getByRole('button', { name: 'Publish Entry' }).click();
    await page
      .getByRole('alertdialog', { name: 'Publish Entry' })
      .getByRole('button', { name: 'Publish' })
      .click();

    // Pinned to the reviewed version, so the merge is refused rather than taking the push along
    await vi.waitFor(() => expect(publishReviewedEntry).toHaveBeenCalledWith(reloaded, reviewed));
  });

  test('leaves another entry’s draft alone when the merge lands late', async () => {
    const { promise: merging, resolve: merge } = /** @type {PromiseWithResolvers<void>} */ (
      Promise.withResolvers()
    );

    vi.mocked(publishReviewedEntry).mockReturnValue(merging);

    const entry = createEntry('pending_publish');
    const otherEntry = createEntry('draft', 'world');

    const { entryDraft } = await renderWithDraft(PublishEntryButton, {
      draft: createEntryDraft(entry),
      props: { entry },
    });

    await page.getByRole('button', { name: 'Publish Entry' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Publish' }).click();
    await vi.waitFor(() => expect(publishReviewedEntry).toHaveBeenCalledWith(entry, entry));

    // The merge waits for a pipeline, and the author opens another entry meanwhile
    const otherDraft = createEntryDraft(otherEntry);

    entryDraft.current = otherDraft;
    window.location.hash = '#/collections/posts/entries/world';
    merge();
    // Let the merge settle. A change would happen right after, so the checks would otherwise pass
    // too early
    await new Promise((resolve) => {
      setTimeout(resolve, 100);
    });

    expect(entryDraft.current).toBe(otherDraft);
    expect(window.location.hash).toBe('#/collections/posts/entries/world');
  });

  test('is disabled while a merge started elsewhere is in flight', async () => {
    const entry = createEntry('pending_publish');

    // A merge can take minutes and outlive the editor, which the service keeps track of
    publishingBranches.current = ['cms/posts/hello'];

    await renderWithDraft(PublishEntryButton, {
      draft: createEntryDraft(entry),
      props: { entry },
    });

    const button = page.getByRole('button', { name: 'Publish Entry' });

    await expect.element(button).toHaveTextContent('Publishing…');
    await expect.element(button).toHaveAttribute('aria-disabled', 'true');

    publishingBranches.current = [];

    await expect.element(button).toHaveTextContent('Publish');
    await expect.element(button).toHaveAttribute('aria-disabled', 'false');
  });

  test('reports a failure to publish', async () => {
    vi.mocked(publishReviewedEntry).mockRejectedValue(new Error('Boom'));
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const { entryDraft } = await renderWithDraft(PublishEntryButton, {
      draft: createMockDraft(),
      props: { entry: createEntry('pending_publish') },
    });

    await page.getByRole('button', { name: 'Publish Entry' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Publish' }).click();

    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent('error Error Couldn’t publish the entry. Please try again.');
    expect(entryDraft.current).not.toBeNull();
    await waitForToastsToHide();
  });

  test('says what stands in the way when trying again wouldn’t help', async () => {
    vi.mocked(publishReviewedEntry).mockRejectedValue(
      createLocalizedError(
        'Cannot publish as an Open Authoring contributor',
        'open_authoring.publish_unsupported',
      ),
    );
    vi.spyOn(console, 'error').mockImplementation(() => {});

    await renderWithDraft(PublishEntryButton, {
      draft: createMockDraft(),
      props: { entry: createEntry('pending_publish') },
    });

    await page.getByRole('button', { name: 'Publish Entry' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Publish' }).click();

    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent(
        'error Error Only a maintainer can publish changes to this site. Mark your entry as In Review instead, and someone will take a look.',
      );
    await waitForToastsToHide();
  });

  test.each([
    [
      'other_changes',
      'This entry can’t be published here, because it comes with other changes the CMS can’t show you. Ask a developer to review it.',
    ],
    [
      'entry_changed',
      'The entry has been changed since you opened it. Reload the page to review the latest version before publishing it.',
    ],
    [
      'svg_images',
      'This entry can’t be published here, because it uses an SVG image, which can contain a script. Use another image format, or ask a developer to check the image and allow SVG images in the field.',
    ],
  ])('says why a publish was refused: %s', async (reason, message) => {
    vi.mocked(publishReviewedEntry).mockRejectedValue(
      new Error('publish_refused', { cause: { reason, paths: [] } }),
    );
    vi.spyOn(console, 'error').mockImplementation(() => {});

    await renderWithDraft(PublishEntryButton, {
      draft: createMockDraft(),
      props: { entry: createEntry('pending_publish') },
    });

    await page.getByRole('button', { name: 'Publish Entry' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Publish' }).click();

    // Trying again wouldn’t help, so the message says what stands in the way instead
    await expect.element(page.getByRole('alert')).toHaveTextContent(`error Error ${message}`);
    await waitForToastsToHide();
  });

  test('is presented as Delete for a pending deletion', async () => {
    await renderWithDraft(PublishEntryButton, {
      draft: createMockDraft(),
      props: { entry: createEntry('pending_deletion'), modified: true },
    });

    const button = page.getByRole('button', { name: 'Delete Entry' });

    await expect.element(button).toHaveTextContent('Delete');
    // Unsaved changes don’t matter for a deletion
    await expect.element(button).toHaveAttribute('aria-disabled', 'false');

    await button.click();
    await expect
      .element(page.getByRole('alertdialog', { name: 'Delete Entry' }))
      .toHaveTextContent(
        'Delete Entry Are you sure you want to delete this entry? It will be removed right away. Delete Cancel',
      );
  });

  describe('with saving', () => {
    const menuButton = page.getByRole('button', { name: 'More Options' });
    const saveButton = page.getByRole('button', { name: 'Save', exact: true });

    /**
     * Render the button.
     * @param {Record<string, any>} [props] Props.
     * @returns {Promise<{ save: import('vitest').Mock }>} Mock save function.
     */
    const renderButton = async (props = {}) => {
      const save = vi.fn(async () => true);

      await renderWithDraft(PublishEntryButton, {
        draft: createMockDraft(),
        props: { entry: createEntry('pending_publish'), save, ...props },
      });

      return { save };
    };

    /**
     * Press the shortcut to save.
     * @returns {boolean} Whether the browser’s own action has been prevented.
     */
    const pressSaveShortcut = () =>
      !document.body.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 's',
          code: 'KeyS',
          [isMac() ? 'metaKey' : 'ctrlKey']: true,
          bubbles: true,
          cancelable: true,
        }),
      );

    test('saves the entry first while it has unsaved changes', async () => {
      const { save } = await renderButton({ modified: true });

      await expect
        .element(page.getByRole('button', { name: 'Publish Entry' }))
        .not.toBeInTheDocument();
      await saveButton.click();
      expect(save).toHaveBeenCalledExactlyOnceWith();

      await menuButton.click();
      await expect
        .element(page.getByRole('menuitem', { name: 'Publish' }))
        .toHaveAttribute('aria-disabled', 'true');
    });

    test('saves with the shortcut', async () => {
      const { save } = await renderButton({ modified: true });

      await expect.element(saveButton).toBeVisible();
      expect(pressSaveShortcut()).toBe(true);
      expect(save).toHaveBeenCalledOnce();
    });

    test.each([
      [false, 'send'],
      [true, 'progress_activity'],
    ])('is an icon on a small screen, turning while saving: %s', async (saving, icon) => {
      env.isSmallScreen = true;
      await renderButton({ modified: true, saving });

      await expect.element(saveButton).toHaveClass('iconic');
      expect(saveButton.element().querySelector('.save-icon')?.textContent?.trim()).toBe(icon);
    });

    test('says when a save is in progress', async () => {
      await renderButton({ modified: true, disabled: true, saveLabel: 'Saving…' });

      await expect
        .element(page.getByRole('button', { name: 'Saving…', exact: true }))
        .toBeDisabled();
    });

    test('has nothing to save once the changes are saved', async () => {
      const { save } = await renderButton();

      await expect.element(page.getByRole('button', { name: 'Publish Entry' })).toBeEnabled();
      // The browser doesn’t offer to save the page instead
      expect(pressSaveShortcut()).toBe(true);
      expect(save).not.toHaveBeenCalled();

      await menuButton.click();
      await expect
        .element(page.getByRole('menuitem', { name: 'Save' }))
        .toHaveAttribute('aria-disabled', 'true');
    });

    test('leaves the shortcut alone for a pending deletion', async () => {
      await renderButton({ entry: createEntry('pending_deletion'), modified: true });

      await expect.element(page.getByRole('button', { name: 'Delete Entry' })).toBeEnabled();
      await expect.element(menuButton).not.toBeInTheDocument();
      expect(pressSaveShortcut()).toBe(false);
    });

    test('doesn’t offer to save when saving has a button of its own', async () => {
      await renderButton({ separateSave: true });

      await expect.element(page.getByRole('button', { name: 'Publish Entry' })).toBeVisible();
      expect(page.getByRole('button', { name: 'More Options' }).elements()).toHaveLength(0);
    });

    test('leaves its button out while another one publishes the entry', async () => {
      await renderButton({ separateSave: true, hideButton: true });

      expect(page.getByRole('button').elements()).toHaveLength(0);
    });

    test('saves and publishes in one go when direct publishing is enabled', async () => {
      const { save } = await renderButton({ modified: true, directPublish: true });

      await menuButton.click();
      await page.getByRole('menuitem', { name: 'Save and Publish' }).click();
      expect(save).toHaveBeenCalledExactlyOnceWith({ publish: true, skipCI: false });
    });

    test('says when direct publishing is blocked by a related entry', async () => {
      await renderButton({ modified: true, directPublish: true, directPublishBlocked: true });
      await menuButton.click();

      await expect
        .element(
          page.getByRole('menuitem', { name: 'Save and Publish (Related Entries Need Review)' }),
        )
        .toHaveAttribute('aria-disabled', 'true');
    });
  });

  test('blocks publishing an invalid entry', async () => {
    vi.mocked(canPublish).mockResolvedValue(false);

    await renderWithDraft(PublishEntryButton, {
      draft: createMockDraft({
        draft: /** @type {any} */ ({
          validities: { _default: { _entry: { validatorMessages: ['No photo'] } } },
        }),
      }),
      props: { entry: createEntry('pending_publish') },
    });

    await page.getByRole('button', { name: 'Publish Entry' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Publish' }).click();

    expect(publishReviewedEntry).not.toHaveBeenCalled();
    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent(
        'error Error The entry has errors. Please correct them before publishing it. No photo',
      );
    await waitForToastsToHide();
  });

  /**
   * Render the button and confirm publishing, with the validation left pending.
   * @returns {Promise<any>} The entry, its draft state and the function settling the validation.
   */
  const publishWhileValidating = async () => {
    const { promise, resolve } = Promise.withResolvers();

    vi.mocked(canPublish).mockReturnValue(/** @type {any} */ (promise));

    const entry = createEntry('pending_publish');

    const { entryDraft } = await renderWithDraft(PublishEntryButton, {
      draft: createEntryDraft(entry),
      props: { entry },
    });

    await page.getByRole('button', { name: 'Publish Entry' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Publish' }).click();

    return { entry, entryDraft, resolve };
  };

  test('publishes only once while validating', async () => {
    // Left pending: once published, the editor is closed with a view transition, which would still
    // be running, with the page not rendered for a moment, during one of the next tests
    vi.mocked(publishReviewedEntry).mockReturnValue(new Promise(() => {}));

    const { resolve } = await publishWhileValidating();

    // The control is busy until the validation has settled
    await expect.element(page.getByRole('button', { name: 'Publish Entry' })).toBeDisabled();
    expect(publishReviewedEntry).not.toHaveBeenCalled();
    resolve(true);
    await vi.waitFor(() => expect(publishReviewedEntry).toHaveBeenCalledOnce());
    expect(canPublish).toHaveBeenCalledOnce();
  });

  test('doesn’t publish an entry that has gone while being validated', async () => {
    const { resolve } = await publishWhileValidating();

    allUnpublishedEntries.current = [];
    resolve(true);

    await expect.element(page.getByRole('button', { name: 'Publish Entry' })).toBeEnabled();
    expect(publishReviewedEntry).not.toHaveBeenCalled();
  });

  test('is hidden for an Open Authoring contributor', async () => {
    forkedRepository.current = /** @type {any} */ ({ owner: 'me', repo: 'site' });

    const { container } = await renderWithDraft(PublishEntryButton, {
      draft: createMockDraft(),
      props: { entry: createEntry('pending_publish') },
    });

    expect(container.querySelector('button')).toBeNull();
  });

  test('is hidden for a user who can’t merge the pull request', async () => {
    const { container } = await renderWithDraft(PublishEntryButton, {
      draft: createMockDraft(),
      props: { entry: createEntry('pending_publish', 'hello', { canMerge: false }) },
    });

    expect(container.querySelector('button')).toBeNull();
  });

  test('is shown for a user who can merge the pull request', async () => {
    await renderWithDraft(PublishEntryButton, {
      draft: createMockDraft(),
      props: { entry: createEntry('pending_publish', 'hello', { canMerge: true }) },
    });

    await expect.element(page.getByRole('button', { name: 'Publish Entry' })).toBeVisible();
  });

  test('is hidden when the configured branch doesn’t let the user merge into it', async () => {
    mergeLockedBranch.current = 'main';

    const { container } = await renderWithDraft(PublishEntryButton, {
      draft: createMockDraft(),
      props: { entry: createEntry('pending_publish') },
    });

    expect(container.querySelector('button')).toBeNull();
  });

  describe('with Sveltia CMS Additions', () => {
    /** @type {any} */
    let originalConfig;

    beforeEach(async () => {
      originalConfig = cmsConfig.current;
      cmsConfig.current = /** @type {any} */ ({
        ...originalConfig,
        backend: { name: 'github', repo: 'me/site', auth_type: 'additions' },
      });
      user.account = /** @type {any} */ ({ role: 'editor' });
      Object.assign(additionsSchedules, { supported: true, items: {} });
      await loadAdditions();
    });

    afterEach(() => {
      cmsConfig.current = originalConfig;
      user.account = undefined;
      Object.assign(additionsSchedules, { supported: false, items: {} });
    });

    /**
     * Render the button for an entry.
     * @param {any} entry Entry.
     * @param {Record<string, any>} [props] Other props.
     * @returns {Promise<any>} Render result.
     */
    const renderButton = (entry, props = {}) =>
      renderWithDraft(PublishEntryButton, {
        draft: createEntryDraft(entry),
        props: { entry, ...props },
      });

    const menuButton = page.getByRole('button', { name: 'More Options' });

    test('offers to schedule the entry in the menu', async () => {
      await renderButton(createEntry('pending_publish'));

      await expect.element(page.getByRole('button', { name: 'Publish Entry' })).toBeEnabled();
      await menuButton.click();
      await page.getByRole('menuitem', { name: 'Schedule', exact: true }).click();

      await expect.element(page.getByRole('dialog', { name: 'Schedule Publishing' })).toBeVisible();
    });

    test('offers to reschedule an entry that is scheduled', async () => {
      const entry = createEntry('pending_publish', 'hello', { number: 7 });

      storeSchedule();
      await renderButton(entry);
      await menuButton.click();

      await expect.element(page.getByRole('menuitem', { name: 'Reschedule' })).toBeVisible();
    });

    test('offers to schedule a pending deletion', async () => {
      await renderButton(createEntry('pending_deletion'));
      await menuButton.click();
      await page.getByRole('menuitem', { name: 'Schedule', exact: true }).click();

      await expect.element(page.getByRole('dialog', { name: 'Schedule Deletion' })).toBeVisible();
    });

    test('doesn’t schedule an entry with unsaved changes', async () => {
      await renderButton(createEntry('pending_publish'), { modified: true });
      await menuButton.click();

      await expect
        .element(page.getByRole('menuitem', { name: 'Schedule', exact: true }))
        .toHaveAttribute('aria-disabled', 'true');
    });

    test('has no menu for an entry that isn’t ready', async () => {
      const { container } = await renderButton(createEntry('pending_review'));

      expect(container.querySelector('button')).toBeNull();
    });

    test.each([
      [
        'the service can’t schedule',
        () => {
          additionsSchedules.supported = false;
        },
      ],
      [
        'the user is a viewer',
        () => {
          user.account = /** @type {any} */ ({ role: 'viewer' });
        },
      ],
    ])('doesn’t offer to schedule when %s', async (_label, change) => {
      change();
      await renderButton(createEntry('pending_publish'));

      await menuButton.click();
      await expect.element(page.getByRole('menuitem', { name: 'Save' })).toBeVisible();
      expect(page.getByRole('menuitem', { name: 'Schedule' }).elements()).toHaveLength(0);
    });
  });

  test('links to the pull request of an entry reviewed externally, once it has left drafting', async () => {
    cmsConfig.current = /** @type {any} */ ({
      ...cmsConfig.current,
      publish_mode: { type: 'editorial_workflow', external_review: true },
    });

    const entry = createEntry('pending_review', 'hello', { url: 'https://example.com/pull/2' });

    await renderWithDraft(PublishEntryButton, {
      draft: createEntryDraft(entry),
      props: { entry },
    });

    await expect
      .element(page.getByRole('button', { name: 'Publish Entry' }))
      .not.toBeInTheDocument();
    await page.getByRole('button', { name: /^Review on/ }).click();
    expect(openNewTab).toHaveBeenCalledWith('https://example.com/pull/2');
  });
});
