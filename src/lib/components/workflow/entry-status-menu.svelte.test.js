import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { UPDATE_TOAST_DEFAULT_STATE } from '$lib/services/app/update-toast';
import { createLocalizedError } from '$lib/services/backends/git/shared/errors';
import { contentUpdatesToast } from '$lib/services/contents/collection/data';
import { env } from '$lib/services/user/env.svelte';
import { allUnpublishedEntries } from '$lib/services/workflow';
import { forkedRepository } from '$lib/services/workflow/open-authoring';
import { updateWorkflowStatus } from '$lib/services/workflow/operations';
import { isUnscheduledByMove } from '$lib/services/workflow/schedule';
import { canMoveToStatus } from '$lib/services/workflow/validate';
import { initTestConfig } from '$lib/test/config';
import { createMockDraft, renderWithDraft } from '$lib/test/draft';
import { waitForToastsToHide } from '$lib/test/toast';
import { createCompanion } from '$lib/test/workflow';

import EntryStatusMenu from './entry-status-menu.svelte';

vi.mock('$lib/services/workflow/operations', async (importOriginal) => ({
  .../** @type {object} */ (await importOriginal()),
  updateWorkflowStatus: vi.fn(),
}));
vi.mock('$lib/services/workflow/validate', () => ({ canMoveToStatus: vi.fn(async () => true) }));
vi.mock('$lib/services/workflow/schedule', () => ({ isUnscheduledByMove: vi.fn(() => false) }));

const entry = /** @type {any} */ ({
  id: 'posts/hello',
  slug: 'hello',
  subPath: 'hello',
  locales: {},
  workflow: {
    status: 'draft',
    collectionName: 'posts',
    pullRequest: { number: 1, branch: 'cms/posts/hello', files: [] },
  },
});

describe('EntryStatusMenu', () => {
  beforeEach(() => {
    env.isLargeScreen = true;
    forkedRepository.current = undefined;
    vi.mocked(canMoveToStatus).mockResolvedValue(true);
    allUnpublishedEntries.current = [entry];
  });

  test('shows the status and offers the other stages', async () => {
    vi.mocked(updateWorkflowStatus).mockResolvedValue(entry);

    await renderWithDraft(EntryStatusMenu, { draft: createMockDraft(), props: { entry } });

    const button = page.getByRole('button', { name: 'Status: \u2068Draft\u2069' });

    await expect.element(button).toHaveTextContent('Status: \u2068Draft\u2069 arrow_drop_down');
    await button.click();

    const items = page.getByRole('menuitemradio');

    // The checked item shows a check icon
    expect(items.elements().map((el) => el.textContent?.replace(/\s+/g, ' ').trim())).toEqual([
      'Draft check',
      'In Review',
      'Ready',
    ]);
    await expect.element(items.nth(0)).toHaveAttribute('aria-checked', 'true');

    await page.getByRole('menuitemradio', { name: 'In Review' }).click();
    await vi.waitFor(() =>
      expect(updateWorkflowStatus).toHaveBeenCalledWith(entry, 'pending_review', {
        reviewedHeadSHA: undefined,
      }),
    );
  });

  test('passes the head commit of the version open in the editor as the reviewed one', async () => {
    /**
     * Get the entry with the given head commit on its pull request.
     * @param {string} headSHA Head commit.
     * @returns {any} Entry.
     */
    const withHead = (headSHA) => ({
      ...entry,
      workflow: { ...entry.workflow, pullRequest: { ...entry.workflow.pullRequest, headSHA } },
    });

    // A commit has been pushed since the editor was opened
    const storeEntry = withHead('new');

    vi.mocked(updateWorkflowStatus).mockResolvedValue(storeEntry);
    allUnpublishedEntries.current = [storeEntry];

    await renderWithDraft(EntryStatusMenu, {
      draft: createMockDraft({ draft: { isNew: false, originalEntry: withHead('old') } }),
      props: { entry: storeEntry },
    });

    await page.getByRole('button').click();
    await page.getByRole('menuitemradio', { name: 'Ready' }).click();

    await vi.waitFor(() =>
      expect(updateWorkflowStatus).toHaveBeenCalledWith(storeEntry, 'pending_publish', {
        reviewedHeadSHA: 'old',
      }),
    );
  });

  test('asks before marking ready an entry that others are published along with', async () => {
    /**
     * Get the entry with a companion entry and the given head commit.
     * @param {string} headSHA Head commit.
     * @returns {any} Entry.
     */
    const withCompanion = (headSHA) => ({
      ...entry,
      workflow: {
        ...entry.workflow,
        pullRequest: { ...entry.workflow.pullRequest, headSHA },
        companions: [createCompanion('about', 'About Us')],
      },
    });

    // A commit has been pushed since the editor was opened
    const storeEntry = withCompanion('new');

    vi.mocked(updateWorkflowStatus).mockResolvedValue(storeEntry);
    allUnpublishedEntries.current = [storeEntry];

    await renderWithDraft(EntryStatusMenu, {
      draft: createMockDraft({ draft: { isNew: false, originalEntry: withCompanion('old') } }),
      props: { entry: storeEntry },
    });

    const button = page.getByRole('button', { name: 'Status: \u2068Draft\u2069' });
    const dialog = page.getByRole('alertdialog', { name: 'Mark as Ready' });

    await button.click();
    await page.getByRole('menuitemradio', { name: 'Ready' }).click();
    await expect
      .element(dialog.getByRole('listitem').first())
      .toMatchTextContent('content/sections/about.md');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect.element(dialog).not.toBeInTheDocument();
    expect(updateWorkflowStatus).not.toHaveBeenCalled();

    // The stage can be picked again
    await button.click();
    await expect
      .element(page.getByRole('menuitemradio', { name: 'Draft' }))
      .toHaveAttribute('aria-checked', 'true');
    await page.getByRole('menuitemradio', { name: 'Ready' }).click();
    await dialog.getByRole('button', { name: 'Mark as Ready' }).click();

    await vi.waitFor(() =>
      expect(updateWorkflowStatus).toHaveBeenCalledExactlyOnceWith(storeEntry, 'pending_publish', {
        reviewedHeadSHA: 'old',
      }),
    );
  });

  test('doesn’t ask when moving such an entry to another stage', async () => {
    const withFile = {
      ...entry,
      workflow: {
        ...entry.workflow,
        pullRequest: {
          ...entry.workflow.pullRequest,
          files: [{ path: 'static/uploads/photo.png' }],
        },
      },
    };

    vi.mocked(updateWorkflowStatus).mockResolvedValue(withFile);
    allUnpublishedEntries.current = [withFile];

    await renderWithDraft(EntryStatusMenu, {
      draft: createMockDraft(),
      props: { entry: withFile },
    });

    await page.getByRole('button').click();
    await page.getByRole('menuitemradio', { name: 'In Review' }).click();

    await vi.waitFor(() => expect(updateWorkflowStatus).toHaveBeenCalled());
    await expect.element(page.getByRole('alertdialog')).not.toBeInTheDocument();
  });

  test('asks before marking ready an entry with values the editor doesn’t show', async () => {
    await initTestConfig({
      publish_mode: 'editorial_workflow',
      collections: [{ name: 'posts', folder: 'content/posts', fields: [{ name: 'title' }] }],
    });

    const hidden = {
      ...entry,
      locales: {
        _default: {
          slug: 'hello',
          path: 'content/posts/hello.md',
          content: { title: 'Hello', redirect_to: 'https://example.com/' },
        },
      },
    };

    vi.mocked(updateWorkflowStatus).mockResolvedValue(hidden);
    allUnpublishedEntries.current = [hidden];

    await renderWithDraft(EntryStatusMenu, {
      draft: createMockDraft(),
      props: { entry: hidden },
    });

    const dialog = page.getByRole('alertdialog', { name: 'Mark as Ready' });

    await page.getByRole('button').click();
    await page.getByRole('menuitemradio', { name: 'Ready' }).click();
    await expect
      .element(dialog.getByRole('listitem'))
      .toMatchTextContent(/redirect_to: "https:\/\/example\.com\/"/);
    await expect
      .element(dialog)
      .toMatchTextContent(/Check the values below, then mark the entry as ready\./);
    await expect
      .element(dialog)
      .toMatchTextContent(/which the editor doesn’t show, will be published too/);
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect.element(dialog).not.toBeInTheDocument();
    expect(updateWorkflowStatus).not.toHaveBeenCalled();
  });

  test('asks before taking back an entry scheduled to be published', async () => {
    const readyEntry = { ...entry, workflow: { ...entry.workflow, status: 'pending_publish' } };

    vi.mocked(updateWorkflowStatus).mockResolvedValue(readyEntry);
    vi.mocked(isUnscheduledByMove).mockReturnValue(true);
    allUnpublishedEntries.current = [readyEntry];

    try {
      await renderWithDraft(EntryStatusMenu, {
        draft: createMockDraft(),
        props: { entry: readyEntry },
      });

      const button = page.getByRole('button', { name: 'Status: \u2068Ready\u2069' });

      // Called off: nothing changes, and the stage can be picked again
      await button.click();
      await page.getByRole('menuitemradio', { name: 'Draft' }).click();

      let dialog = page.getByRole('alertdialog', { name: 'Unschedule and Move' });

      await expect
        .element(dialog)
        .toMatchTextContent(/Moving it to \u2068Draft\u2069 unschedules it\./);
      await dialog.getByRole('button', { name: 'Cancel' }).click();
      await expect.element(dialog).not.toBeInTheDocument();
      expect(isUnscheduledByMove).toHaveBeenCalledWith(readyEntry, 'draft');
      expect(updateWorkflowStatus).not.toHaveBeenCalled();

      await button.click();
      await expect
        .element(page.getByRole('menuitemradio', { name: 'Ready' }))
        .toHaveAttribute('aria-checked', 'true');

      // Dismissed with Escape: the same stage can be picked again
      await page.getByRole('menuitemradio', { name: 'Draft' }).click();
      await expect.element(dialog).toBeVisible();
      await userEvent.keyboard('{Escape}');
      await expect.element(dialog).not.toBeInTheDocument();
      await button.click();
      await expect
        .element(page.getByRole('menuitemradio', { name: 'Ready' }))
        .toHaveAttribute('aria-checked', 'true');
      await page.getByRole('menuitemradio', { name: 'Draft' }).click();
      await expect.element(dialog).toBeVisible();
      await userEvent.keyboard('{Escape}');
      await expect.element(dialog).not.toBeInTheDocument();
      expect(updateWorkflowStatus).not.toHaveBeenCalled();

      await button.click();
      await page.getByRole('menuitemradio', { name: 'In Review' }).click();

      dialog = page.getByRole('alertdialog', { name: 'Unschedule and Move' });
      await dialog.getByRole('button', { name: 'Move and Unschedule' }).click();

      await vi.waitFor(() =>
        expect(updateWorkflowStatus).toHaveBeenCalledWith(readyEntry, 'pending_review', {
          reviewedHeadSHA: undefined,
        }),
      );
    } finally {
      vi.mocked(isUnscheduledByMove).mockReturnValue(false);
    }
  });

  test('shows the status alone on a small screen', async () => {
    env.isLargeScreen = false;

    await renderWithDraft(EntryStatusMenu, { draft: createMockDraft(), props: { entry } });
    await expect
      .element(page.getByRole('button', { name: 'Status: \u2068Draft\u2069' }))
      .toHaveTextContent('Draft arrow_drop_down');
  });

  test('offers the Open Authoring stages only while contributing via a fork', async () => {
    forkedRepository.current = /** @type {any} */ ({ owner: 'me', repo: 'site' });

    await renderWithDraft(EntryStatusMenu, { draft: createMockDraft(), props: { entry } });
    await page.getByRole('button').click();

    expect(page.getByRole('menuitemradio').elements()).toHaveLength(2);
  });

  test('blocks moving an invalid entry forward', async () => {
    vi.mocked(canMoveToStatus).mockResolvedValue(false);

    await renderWithDraft(EntryStatusMenu, {
      draft: createMockDraft({
        draft: /** @type {any} */ ({
          validities: { _default: { _entry: { validatorMessages: ['No photo'] } } },
        }),
      }),
      props: { entry },
    });
    await page.getByRole('button').click();
    await page.getByRole('menuitemradio', { name: 'Ready' }).click();

    expect(updateWorkflowStatus).not.toHaveBeenCalled();
    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent(
        'error Error The entry has errors. Please correct them before changing the status. No photo',
      );

    // The entry is still in the drafting stage, which the menu says when it’s opened again
    await page.getByRole('button', { name: 'Status: \u2068Draft\u2069' }).click();
    await expect
      .element(page.getByRole('menuitemradio', { name: 'Draft' }))
      .toHaveAttribute('aria-checked', 'true');
    await expect
      .element(page.getByRole('menuitemradio', { name: 'Ready' }))
      .toHaveAttribute('aria-checked', 'false');
    await waitForToastsToHide();
  });

  test('changes the status only once while validating', async () => {
    const { promise, resolve } = Promise.withResolvers();

    vi.mocked(canMoveToStatus).mockReturnValue(/** @type {any} */ (promise));
    vi.mocked(updateWorkflowStatus).mockResolvedValue(entry);

    await renderWithDraft(EntryStatusMenu, { draft: createMockDraft(), props: { entry } });
    await page.getByRole('button').click();
    await page.getByRole('menuitemradio', { name: 'Ready' }).click();

    // The control is busy until the validation has settled
    await expect.element(page.getByRole('button', { name: 'Changing Status…' })).toBeDisabled();
    expect(updateWorkflowStatus).not.toHaveBeenCalled();
    resolve(true);
    await vi.waitFor(() => expect(updateWorkflowStatus).toHaveBeenCalledOnce());
    expect(canMoveToStatus).toHaveBeenCalledOnce();
  });

  test.each([
    ['gone', []],
    ['already moved', [{ ...entry, workflow: { ...entry.workflow, status: 'pending_publish' } }]],
  ])('leaves an entry alone that is %s once validated', async (_name, entries) => {
    const { promise, resolve } = Promise.withResolvers();

    vi.mocked(canMoveToStatus).mockReturnValue(/** @type {any} */ (promise));

    await renderWithDraft(EntryStatusMenu, { draft: createMockDraft(), props: { entry } });
    await page.getByRole('button').click();
    await page.getByRole('menuitemradio', { name: 'Ready' }).click();
    allUnpublishedEntries.current = entries;
    resolve(true);

    await expect
      .element(page.getByRole('button', { name: 'Status: \u2068Draft\u2069' }))
      .toBeEnabled();
    expect(updateWorkflowStatus).not.toHaveBeenCalled();
  });

  test('reports a failure', async () => {
    vi.mocked(updateWorkflowStatus).mockRejectedValue(new Error('Boom'));
    vi.spyOn(console, 'error').mockImplementation(() => {});

    await renderWithDraft(EntryStatusMenu, { draft: createMockDraft(), props: { entry } });
    await page.getByRole('button').click();
    await page.getByRole('menuitemradio', { name: 'In Review' }).click();

    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent('error Error Couldn’t change the status. Please try again.');

    // The stage can be picked again to try again
    await page.getByRole('button', { name: 'Status: \u2068Draft\u2069' }).click();
    await expect
      .element(page.getByRole('menuitemradio', { name: 'In Review' }))
      .toHaveAttribute('aria-checked', 'false');
    await page.getByRole('menuitemradio', { name: 'In Review' }).click();
    await vi.waitFor(() => expect(updateWorkflowStatus).toHaveBeenCalledTimes(2));
    await waitForToastsToHide();
  });

  test('says what stands in the way when trying again wouldn’t help', async () => {
    vi.mocked(updateWorkflowStatus).mockRejectedValue(
      createLocalizedError('The workflow branch is in use.', 'workflow.branch_in_use', {
        number: '!3',
      }),
    );
    vi.spyOn(console, 'error').mockImplementation(() => {});

    await renderWithDraft(EntryStatusMenu, { draft: createMockDraft(), props: { entry } });
    await page.getByRole('button').click();
    await page.getByRole('menuitemradio', { name: 'In Review' }).click();

    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent(
        'error Error Another request (\u2068!3\u2069) is already open for this entry outside the CMS. Ask a developer to close it first.',
      );
    await waitForToastsToHide();
  });

  test('closes the editor on an entry that turned out to have been published', async () => {
    // A maintainer merged the contributor’s request since the editor was opened
    vi.mocked(updateWorkflowStatus).mockRejectedValue(new Error('entry_already_published'));
    window.location.hash = '#/collections/posts/entries/hello';

    const { entryDraft } = await renderWithDraft(EntryStatusMenu, {
      draft: createMockDraft({ draft: { isNew: false, originalEntry: entry } }),
      props: { entry },
    });

    await page.getByRole('button').click();
    await page.getByRole('menuitemradio', { name: 'In Review' }).click();

    await expect.poll(() => entryDraft.current).toBe(null);
    await expect.poll(() => window.location.hash).toBe('#/collections/posts');
    // The global toast says why, as this menu goes away with the entry
    expect(contentUpdatesToast.current.alreadyPublished).toBe(true);
    contentUpdatesToast.current = { ...UPDATE_TOAST_DEFAULT_STATE };
  });

  describe('with configured stages', () => {
    afterEach(async () => {
      await initTestConfig();
    });

    test('offers the stages the collection is configured with', async () => {
      await initTestConfig({
        publish_mode: { type: 'editorial_workflow', stages: ['draft', 'pending_publish'] },
      });

      // A pull request labelled with a stage that isn’t configured is shown in the earlier one
      const reviewed = { ...entry, workflow: { ...entry.workflow, status: 'pending_review' } };

      allUnpublishedEntries.current = [reviewed];
      await renderWithDraft(EntryStatusMenu, {
        draft: createMockDraft(),
        props: { entry: reviewed },
      });
      await page.getByRole('button', { name: 'Status: \u2068Draft\u2069' }).click();

      expect(
        page
          .getByRole('menuitemradio')
          .elements()
          .map((el) => el.textContent?.replace(/\s+/g, ' ').trim()),
      ).toEqual(['Draft check', 'Ready']);
    });

    test('shows a badge rather than a menu with Preview Workflow', async () => {
      await initTestConfig({ publish_mode: 'preview' });

      await renderWithDraft(EntryStatusMenu, { draft: createMockDraft(), props: { entry } });

      await expect.element(page.getByText('Draft', { exact: true })).toBeInTheDocument();
      expect(page.getByRole('button').elements()).toHaveLength(0);
    });
  });
});
