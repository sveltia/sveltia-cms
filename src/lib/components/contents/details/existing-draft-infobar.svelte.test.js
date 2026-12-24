import { beforeEach, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';

import { getCollection } from '$lib/services/contents/collection';
import { fetchEntryHistory } from '$lib/services/contents/entry/history';
import { revisionsChunk } from '$lib/services/contents/entry/revisions-loader';
import { user } from '$lib/services/user/account.svelte';
import { allUnpublishedEntries } from '$lib/services/workflow';
import { createMockEntry, initTestConfig, setEntries } from '$lib/test/config';
import { createMockDraft, renderWithDraft } from '$lib/test/draft';
import { waitForToastsToHide } from '$lib/test/toast';

import ExistingDraftInfobar from './existing-draft-infobar.svelte';

vi.mock('$lib/services/contents/entry/history', () => ({ fetchEntryHistory: vi.fn() }));
vi.mock('$lib/services/contents/entry/revisions/fetch', () => ({
  fetchRevision: vi.fn(async () => ({
    entry: { ...createMockEntry({ slug: 'hello', content: { _default: { title: 'Old' } } }) },
    files: {},
    deleted: false,
    unparsable: false,
  })),
}));

const fields = [{ name: 'title', widget: 'string' }];
const collection = { name: 'posts', label: 'Posts', folder: 'content/posts', fields };
const publishedEntry = createMockEntry({ slug: 'hello', content: { _default: { title: 'Hi' } } });
const author = { name: 'Ada Lovelace', email: 'ada@example.com', id: 1, login: 'ada' };

/**
 * Put a draft of the “hello” entry on the board.
 * @param {Record<string, any>} [pullRequest] Pull request properties to override.
 * @returns {any} Unpublished entry.
 */
const addDraft = (pullRequest = {}) => {
  const entry = {
    ...publishedEntry,
    workflow: {
      collectionName: 'posts',
      status: 'draft',
      pullRequest: {
        branch: 'cms/posts/hello',
        author,
        updatedDate: new Date(),
        files: [],
        ...pullRequest,
      },
    },
  };

  allUnpublishedEntries.current = [/** @type {any} */ (entry)];

  return entry;
};

/**
 * Render the infobar for a draft of the “hello” entry.
 * @param {any} originalEntry Entry being edited.
 * @param {Record<string, any>} [draftProps] Draft properties to override.
 */
const renderInfobar = async (originalEntry, draftProps = {}) => {
  const draft = createMockDraft({
    fields,
    values: { _default: { title: 'Hi' } },
    draft: {
      isNew: false,
      originalEntry,
      collection: getCollection('posts'),
      collectionName: 'posts',
      ...draftProps,
    },
  });

  await renderWithDraft(ExistingDraftInfobar, { draft });
};

describe('ExistingDraftInfobar', () => {
  beforeEach(async () => {
    await initTestConfig({ collections: [collection] });
    allUnpublishedEntries.current = [];
    setEntries([publishedEntry]);
    user.account = /** @type {any} */ ({ backendName: 'github', id: 2, login: 'bob' });
  });

  test('warns that someone else has unpublished changes to the entry', async () => {
    await renderInfobar(addDraft());

    await expect
      .element(page.getByRole('alert'))
      .toMatchTextContent(/Ada Lovelace.* has unpublished changes to this entry/);
  });

  test('shows nothing to the author of the draft', async () => {
    user.account = /** @type {any} */ ({ backendName: 'github', id: 1, login: 'ada' });
    await renderInfobar(addDraft());

    expect(page.getByRole('alert').query()).toBeNull();
  });

  test('shows nothing for an entry without a draft', async () => {
    await renderInfobar(publishedEntry);

    expect(page.getByRole('alert').query()).toBeNull();
  });

  test('shows nothing for a new entry', async () => {
    await renderInfobar(addDraft(), { isNew: true, originalEntry: undefined });

    expect(page.getByRole('alert').query()).toBeNull();
  });

  test('compares the draft with the published version', async () => {
    vi.mocked(fetchEntryHistory).mockResolvedValue({
      commits: [{ sha: 'c1', message: 'Create', authorName: 'Ada', date: new Date() }],
      loading: false,
      error: false,
    });
    await renderInfobar(addDraft());
    await page.getByRole('button', { name: 'Compare with Published' }).click();

    const dialog = page.getByRole('dialog', { name: /Revisions of/ });

    await expect.element(dialog).toBeVisible();
    await expect.element(dialog.getByText('Unpublished changes')).toBeVisible();
  });

  test.each([
    { commits: [], error: true },
    { commits: [], error: false },
    // Only the saves of the draft, with no published version to compare with
    {
      commits: [
        { sha: 'd1', message: 'Edit', authorName: 'Ada', date: new Date(), unpublished: true },
      ],
      error: false,
    },
  ])('reports a history that can’t be fetched or is empty: %o', async (result) => {
    vi.mocked(fetchEntryHistory).mockResolvedValue({ ...result, loading: false });
    await renderInfobar(addDraft());
    await page.getByRole('button', { name: 'Compare with Published' }).click();

    await expect.element(page.getByRole('alert').filter({ hasText: /Failed/ })).toBeVisible();
    expect(page.getByRole('dialog').query()).toBeNull();
    await waitForToastsToHide();
  });

  test('reports a dialog that can’t be loaded', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(revisionsChunk, 'load').mockRejectedValueOnce(new Error('Offline'));
    vi.mocked(fetchEntryHistory).mockResolvedValue({
      commits: [{ sha: 'c1', message: 'Create', authorName: 'Ada', date: new Date() }],
      loading: false,
      error: false,
    });
    await renderInfobar(addDraft());
    await page.getByRole('button', { name: 'Compare with Published' }).click();

    await expect.element(page.getByRole('alert').filter({ hasText: /Failed/ })).toBeVisible();
    expect(page.getByRole('dialog').query()).toBeNull();
    await waitForToastsToHide();
  });
});
