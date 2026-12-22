import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';

import { backendName } from '$lib/services/backends';
import { getCommitMessagePromptMode } from '$lib/services/backends/commit-prompt';
import { fetchEntryHistory } from '$lib/services/contents/entry/history';
import { fetchRevision } from '$lib/services/contents/entry/revisions/fetch';
import { revisionsChunk } from '$lib/services/contents/entry/revisions-loader';
import { createMockEntry } from '$lib/test/config';
import { createMockDraft, renderWithDraft } from '$lib/test/draft';
import { getShownToastText, waitForToastsToHide } from '$lib/test/toast';

import HistoryPanel from './history-panel.svelte';

vi.mock('$lib/services/contents/entry/history', () => ({
  fetchEntryHistory: vi.fn(),
  clearEntryHistoryCache: vi.fn(),
}));
vi.mock('$lib/services/contents/entry/revisions/fetch', () => ({ fetchRevision: vi.fn() }));

vi.mock('$lib/services/backends/commit-prompt', async (importOriginal) => ({
  .../** @type {object} */ (await importOriginal()),
  getCommitMessagePromptMode: vi.fn(),
}));

const entry = createMockEntry({ slug: 'hello' });

/**
 * Render the panel.
 * @returns {Promise<void>}
 */
const renderPanel = async () => {
  await renderWithDraft(HistoryPanel, {
    draft: createMockDraft({ draft: { isNew: false, originalEntry: entry } }),
  });
};

describe('HistoryPanel', () => {
  beforeEach(() => {
    backendName.current = undefined;
    // The commit messages are only shown with the `prompt_commit_messages` option
    vi.mocked(getCommitMessagePromptMode).mockReturnValue('prefix');
  });

  test('marks the commits of an unpublished draft', async () => {
    vi.mocked(fetchEntryHistory).mockResolvedValue(
      /** @type {any} */ ({
        commits: [
          {
            sha: 'abc',
            message: '',
            authorName: 'Melvin',
            date: new Date('2024-01-15T10:00:00Z'),
            unpublished: true,
          },
        ],
        error: false,
      }),
    );

    await renderPanel();

    await expect.element(page.getByText('Unpublished')).toBeVisible();
  });

  test('lists the commits', async () => {
    const { promise, resolve } = Promise.withResolvers();

    vi.mocked(fetchEntryHistory).mockReturnValue(/** @type {any} */ (promise));

    await renderPanel();

    const panel = page.getByRole('group', { name: 'History' });

    await expect.element(panel.getByText('Loading…')).toBeInTheDocument();
    expect(fetchEntryHistory).toHaveBeenCalledWith(
      entry,
      expect.objectContaining({ collection: expect.any(Object) }),
    );

    resolve({
      commits: [
        {
          sha: 'abc',
          message: 'Update “Hello”',
          authorName: 'Melvin',
          authorAvatarURL: 'data:image/gif;base64,R0lGODlhAQABAAAAACwAAAAAAQABAAA=',
          date: new Date('2024-01-15T10:00:00Z'),
        },
        // A backend that returns no message
        { sha: 'def', message: '', authorName: 'Elsie', date: new Date('2024-01-14T10:00:00Z') },
        // An avatar that can’t be loaded
        {
          sha: 'ghi',
          message: '',
          authorName: 'Real Kohei',
          authorAvatarURL: 'data:image/png;base64,AAAA',
          date: new Date('2024-01-13T10:00:00Z'),
        },
      ],
      error: false,
    });

    const items = panel.getByRole('list').getByRole('listitem');

    await expect.poll(() => items.elements().length).toBe(3);
    // Without an avatar, the author’s initials are shown, hidden from screen readers
    await expect
      .poll(() => items.nth(2).element().querySelector('.initials')?.textContent)
      .toBe('RK');
    expect(
      items.elements().map((el) => {
        const clone = /** @type {HTMLElement} */ (el.cloneNode(true));

        clone.querySelectorAll('[aria-hidden="true"]').forEach((hidden) => hidden.remove());

        return clone.textContent?.replace(/\s+/g, ' ').trim();
      }),
    ).toEqual([
      'Update “Hello” Melvin Jan 15, 2024, 10:00 AM',
      'Elsie Jan 14, 2024, 10:00 AM',
      'Real Kohei Jan 13, 2024, 10:00 AM',
    ]);

    // The message headline comes first, shown in full
    const message = items.nth(0).element().querySelector('.message');

    expect(message).toHaveTextContent('Update “Hello”');
    expect(message).not.toHaveAttribute('title');
    expect(message?.parentElement).toHaveClass('details');
    expect(message?.querySelector('bdi')).not.toBeNull();
    expect(message?.nextElementSibling).toHaveClass('meta', 'secondary');
    expect(message?.nextElementSibling).toHaveTextContent('Melvin Jan 15, 2024, 10:00 AM');
    // Without a message, the author and the date are shown as before
    expect(items.nth(1).element().querySelector('.message')).toBeNull();
    expect(items.nth(1).element().querySelector('.meta')).not.toHaveClass('secondary');
    expect(items.nth(0).element().querySelector('img')).toHaveAttribute(
      'src',
      'data:image/gif;base64,R0lGODlhAQABAAAAACwAAAAAAQABAAA=',
    );
    expect(items.nth(1).element().querySelector('.initials')).toHaveTextContent('E');
    // The commits are only linked to from the Revisions dialog
    expect(panel.getByRole('link').elements()).toHaveLength(0);
  });

  test('hides the commit messages without the commit message prompt', async () => {
    vi.mocked(getCommitMessagePromptMode).mockReturnValue(undefined);

    vi.mocked(fetchEntryHistory).mockResolvedValue({
      commits: [
        {
          sha: 'abc',
          message: 'Update “Hello”',
          authorName: 'Melvin',
          date: new Date('2024-01-15T10:00:00Z'),
        },
      ],
      loading: false,
      error: false,
    });

    await renderPanel();

    const item = page.getByRole('listitem');

    await expect.element(item).toBeInTheDocument();
    expect(item.element().querySelector('.meta')?.textContent?.replace(/\s+/g, ' ').trim()).toBe(
      'Melvin Jan 15, 2024, 10:00 AM',
    );
    expect(item.element().querySelector('.message')).toBeNull();
    expect(item.element().querySelector('.meta')).not.toHaveClass('secondary');
  });

  test('reports an empty history or a failure', async () => {
    vi.mocked(fetchEntryHistory).mockResolvedValue({ commits: [], loading: false, error: false });
    await renderPanel();
    await expect.element(page.getByText('No history found.')).toBeInTheDocument();

    vi.mocked(fetchEntryHistory).mockResolvedValue({ commits: [], loading: false, error: true });
    await renderPanel();
    await expect.element(page.getByText('Failed to load history.')).toBeInTheDocument();
  });

  test('reloads the history once the draft is replaced, e.g. after a save', async () => {
    const first = createMockEntry({ slug: 'first' });
    const second = createMockEntry({ slug: 'second' });
    /** @type {((value: any) => void)[]} */
    const resolvers = [];

    vi.mocked(fetchEntryHistory).mockImplementation(
      (target) =>
        new Promise((resolve) => {
          resolvers.push(() =>
            resolve({
              commits: [
                {
                  sha: target.slug,
                  message: '',
                  authorName: `Author of ${target.slug}`,
                  date: new Date('2024-01-15T10:00:00Z'),
                },
              ],
              loading: false,
              error: false,
            }),
          );
        }),
    );

    const { entryDraft } = await renderWithDraft(HistoryPanel, {
      draft: createMockDraft({ draft: { isNew: false, originalEntry: first } }),
    });

    const panel = page.getByRole('group', { name: 'History' });

    await expect.poll(() => resolvers.length).toBe(1);

    // Saving without closing the editor resets the draft to the saved entry while the panel stays
    // mounted, before the first history has even arrived
    entryDraft.current = createMockDraft({ draft: { isNew: false, originalEntry: second } });

    await expect.poll(() => resolvers.length).toBe(2);
    expect(fetchEntryHistory).toHaveBeenLastCalledWith(second, expect.any(Object));

    // The stale result for the previous entry is discarded
    resolvers[0](undefined);
    await new Promise((resolve) => {
      setTimeout(resolve, 50);
    });
    await expect.element(panel.getByText('Loading…')).toBeInTheDocument();
    expect(panel.getByText('Author of first').query()).toBeNull();

    resolvers[1](undefined);
    await expect.element(panel.getByText('Author of second')).toBeInTheDocument();
    expect(panel.getByText('Author of first').query()).toBeNull();
  });

  describe('Revisions dialog', () => {
    const fields = [{ name: 'title', label: 'Title', widget: 'string' }];
    const savedEntry = createMockEntry({ slug: 'hello', content: { _default: { title: 'Now' } } });

    const commits = [
      { sha: 'new', message: 'Update', authorName: 'Melvin', date: new Date('2024-01-15') },
      { sha: 'old', message: 'Create', authorName: 'Elsie', date: new Date('2024-01-14') },
    ];

    /**
     * Render the panel for an entry with a title, whose history has two commits.
     * @returns {Promise<import('$lib/types/private').EntryDraft>} Draft.
     */
    const renderComparablePanel = async () => {
      const draft = createMockDraft({
        fields: /** @type {any} */ (fields),
        values: { _default: { title: 'Now' } },
        draft: { isNew: false, originalEntry: savedEntry },
      });

      await renderWithDraft(HistoryPanel, { draft });

      return draft;
    };

    beforeEach(() => {
      backendName.current = 'github';

      vi.mocked(fetchEntryHistory).mockResolvedValue({ commits, loading: false, error: false });
      vi.mocked(fetchRevision).mockImplementation(async ({ sha }) => ({
        entry: createMockEntry({
          slug: 'hello',
          content: { _default: { title: sha === 'new' ? 'Now' : 'Before' } },
        }),
        files: {},
        deleted: false,
        unparsable: false,
      }));
    });

    afterEach(() => {
      backendName.current = undefined;
    });

    test('opens the Revisions dialog on the commit, and restores a revision', async () => {
      const draft = await renderComparablePanel();
      const buttons = page.getByRole('listitem').getByRole('button');

      await expect.poll(() => buttons.elements().length).toBe(2);
      // The button is named after the commit it opens
      await expect.element(buttons.nth(1)).toHaveAccessibleName(/Create.*Elsie/);

      await buttons.nth(1).click();

      const dialog = page.getByRole('dialog', { name: 'Revisions of “\u2068Now\u2069”' });

      await expect.element(dialog).toBeVisible();
      // On the commit clicked, the first one
      await expect
        .element(dialog.getByText('This is the first revision of the entry.'))
        .toBeVisible();
      await expect.element(dialog.getByText('Elsie')).toBeVisible();
      expect(fetchRevision).toHaveBeenCalledWith(expect.objectContaining({ sha: 'old' }));

      await dialog.getByRole('button', { name: 'Restore This Revision' }).click();
      await expect.element(dialog).not.toBeInTheDocument();
      expect(draft.currentValues._default.title).toBe('Before');
      await expect
        .poll(() => getShownToastText('success'))
        .toMatch(/The revision has been restored\. Save the entry to keep it\./);
      await waitForToastsToHide();

      // Opened again on another commit
      await buttons.nth(0).click();
      await expect.element(dialog.getByText('Current revision')).toBeVisible();
      await expect.element(dialog.getByText('Melvin')).toBeVisible();
    });

    test('logs a failure to load the dialog', async () => {
      const error = new Error('Failed to load the revisions chunk.');
      const load = vi.spyOn(revisionsChunk, 'load').mockRejectedValueOnce(error);
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

      try {
        await renderComparablePanel();

        const button = page.getByRole('listitem').first().getByRole('button');

        await button.click();
        await expect.poll(() => consoleError).toHaveBeenCalledWith(error);
        expect(load).toHaveBeenCalledOnce();
        expect(page.getByRole('dialog').query()).toBeNull();
      } finally {
        load.mockRestore();
        consoleError.mockRestore();
      }
    });
  });
});
