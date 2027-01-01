import { beforeEach, describe, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { allAssets } from '$lib/services/assets/state';
import { getCollection } from '$lib/services/contents/collection';
import { revisionsChunk } from '$lib/services/contents/entry/revisions-loader';
import { user } from '$lib/services/user/account.svelte';
import { submitEntryReview } from '$lib/services/workflow/operations';
import { canMoveToStatus } from '$lib/services/workflow/validate';
import { createMockAsset, initTestConfig, setEntries } from '$lib/test/config';
import { renderWithDraft } from '$lib/test/draft';
import { addEntry, createDraft, publishedEntry, reviewConfig } from '$lib/test/review-ui';
import { getShownToastText, waitForToastsToHide } from '$lib/test/toast';

import ReviewDialog from './review-dialog.svelte';

vi.mock('$lib/services/workflow/operations', () => ({ submitEntryReview: vi.fn() }));
vi.mock('$lib/services/workflow/validate', () => ({ canMoveToStatus: vi.fn() }));

/**
 * Get the dialog.
 * @returns {any} Locator.
 */
const dialog = () => page.getByRole('dialog', { name: 'Review' });
/**
 * Get a button of the dialog by its exact name.
 * @param {string} name Name.
 * @returns {any} Locator.
 */
const button = (name) => dialog().getByRole('button', { name, exact: true });
/**
 * Get the Summary field.
 * @returns {any} Locator.
 */
const summaryBox = () => dialog().getByRole('textbox', { name: 'Summary' });
/**
 * Get the button to comment on the title.
 * @returns {any} Locator.
 */
const titleComment = () => button('Comment on \u2068Title\u2069');

/**
 * Render the open dialog.
 * @param {object} [options] Options.
 * @param {any} [options.entry] Entry.
 * @param {boolean} [options.isBranchAuthor] Whether the user is the author.
 * @returns {Promise<any>} Props and entry.
 */
const renderDialog = async ({ entry = addEntry(), isBranchAuthor = false } = {}) => {
  const props = $state({ open: true, entry, isBranchAuthor });

  await renderWithDraft(ReviewDialog, { draft: createDraft(entry), props });

  return { props, entry };
};

describe('ReviewDialog', () => {
  beforeEach(async () => {
    await initTestConfig(reviewConfig);
    setEntries([publishedEntry]);
    user.account = /** @type {any} */ ({ login: 'bob' });
    vi.mocked(canMoveToStatus).mockResolvedValue(true);
    vi.mocked(submitEntryReview).mockResolvedValue(undefined);
  });

  // First, as the chunk stays loaded once it has been
  test('offers to load the changes again after a failure', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const load = vi.spyOn(revisionsChunk, 'load').mockRejectedValueOnce(new Error('No chunk'));

    await renderDialog();
    await expect.element(dialog().getByText(/Couldn’t load the changes/)).toBeVisible();
    // Nothing can be approved unseen
    await expect.element(button('Approve')).toBeDisabled();
    await button('Try Again').click();
    await expect.element(titleComment()).toBeVisible();
    load.mockRestore();
    consoleError.mockRestore();
  });

  test('lists the values the diff doesn’t show', async () => {
    const entry = addEntry();

    entry.locales._default.content = {
      ...entry.locales._default.content,
      // The diff shows this one itself
      flag: null,
      tags: new Set(['a']),
    };
    await renderDialog({ entry });

    await expect.element(dialog().getByRole('listitem')).toMatchTextContent('tags: Set ["a"]');
    await expect.element(dialog().getByText('flag', { exact: true })).toBeVisible();
  });

  test('shows the changes with a comment button on each changed field', async () => {
    await renderDialog();

    await expect.element(dialog().getByRole('region', { name: 'Title' })).toBeVisible();
    await expect.element(dialog().getByRole('region', { name: 'Body' })).toBeVisible();
    await expect.element(titleComment()).toBeVisible();
    await expect.element(button('Comment on \u2068Body\u2069')).toBeVisible();
    await expect.element(button('Comment on the Whole Entry')).toBeVisible();
    await expect.element(button('Comment')).toBeDisabled();
    await expect.element(button('Request Changes')).toBeDisabled();
    await expect.element(button('Approve')).toBeEnabled();
    expect(
      dialog()
        .getByText(/hasn’t been published/)
        .query(),
    ).toBeNull();
  });

  test('says when everything is new', async () => {
    setEntries([]);
    await renderDialog();

    await expect.element(dialog().getByText(/hasn’t been published yet/)).toBeVisible();
    await expect.element(titleComment()).toBeVisible();
  });

  test('lists a replaced file, which the changes don’t tell', async () => {
    allAssets.current = [createMockAsset({ name: 'logo.png' })];

    await renderDialog({
      entry: addEntry({
        pullRequest: { files: [{ path: 'static/uploads/logo.png', deleted: false }] },
      }),
    });

    await expect
      .element(dialog().getByRole('listitem').filter({ hasText: 'logo.png' }))
      .toHaveTextContent('static/uploads/logo.png Replaces the published file');
    allAssets.current = [];
  });

  test('shows the changes in the companion files, with comments of their own', async () => {
    const [posts] = reviewConfig.collections;
    const seoFields = [{ name: 'title', label: 'SEO Title', widget: 'string' }];

    await initTestConfig({
      ...reviewConfig,
      collections: [
        {
          ...posts,
          path: '{{slug}}',
          companion_files: [
            {
              name: 'seo',
              label: 'SEO',
              path: '{{slug}}/seo',
              extension: 'yaml',
              fields: seoFields,
            },
            { name: 'ad', label: 'Ad', path: '{{slug}}/ad', extension: 'yaml', fields: seoFields },
          ],
        },
      ],
    });

    /**
     * Create a companion entry.
     * @param {string} name File name.
     * @param {string} title Title.
     * @returns {any} Entry.
     */
    const createFile = (name, title) => {
      const path = `content/posts/hello/${name}.yaml`;

      return {
        id: name,
        slug: 'hello',
        subPath: `hello/${name}`,
        locales: { _default: { slug: 'hello', path, content: { title } } },
      };
    };

    setEntries([publishedEntry, createFile('ad', 'Old ad')]);

    const entry = addEntry();

    entry.workflow.companionFiles = [
      {
        name: 'seo',
        collectionName: 'posts>seo',
        entry: createFile('seo', 'New'),
        previousPaths: [],
      },
      {
        name: 'ad',
        collectionName: 'posts>ad',
        entry: undefined,
        previousPaths: ['content/posts/hello/ad.yaml'],
      },
    ];

    const files = ['seo', 'ad'].map((name) => ({
      name,
      label: name === 'seo' ? 'SEO' : 'Ad',
      draft: createDraft(entry, {
        fields: seoFields,
        collection: getCollection(`posts>${name}`),
        collectionName: `posts>${name}`,
      }),
    }));

    await renderWithDraft(ReviewDialog, {
      draft: createDraft(entry, { companionFiles: files }),
      props: { open: true, entry, isBranchAuthor: false },
    });

    await expect.element(dialog().getByRole('heading', { name: 'SEO' })).toBeVisible();
    await expect.element(dialog().getByText(/This file hasn’t been published yet/)).toBeVisible();
    await expect.element(dialog().getByText(/This file will be deleted/)).toBeVisible();

    // Both files have a field with the same name
    await titleComment().click();
    await dialog().getByRole('textbox', { name: 'Comment on \u2068Title\u2069' }).fill('Main');
    await button('Comment on \u2068SEO › SEO Title\u2069').click();
    await dialog()
      .getByRole('textbox', { name: 'Comment on \u2068SEO › SEO Title\u2069' })
      .fill('Other');
    await button('Request Changes').click();
    await expect.poll(() => submitEntryReview).toHaveBeenCalledOnce();
    expect(vi.mocked(submitEntryReview).mock.calls[0][0].comments).toEqual([
      expect.objectContaining({ path: publishedEntry.locales._default.path, body: 'Main' }),
      {
        id: expect.any(String),
        path: 'content/posts/hello/seo.yaml',
        locale: '_default',
        field: 'title',
        label: 'SEO › SEO Title',
        body: 'Other',
      },
    ]);
    await waitForToastsToHide();
  });

  test('shows the companion entries of other collections, with comments of their own', async () => {
    await initTestConfig({
      ...reviewConfig,
      collections: [
        ...reviewConfig.collections,
        {
          name: 'pages',
          label_singular: 'Page',
          folder: 'content/pages',
          fields: [{ name: 'title', label: 'Title', widget: 'string' }],
        },
      ],
    });

    /**
     * Create a page.
     * @param {string} slug Slug.
     * @param {string} title Title.
     * @returns {any} Entry.
     */
    const createPage = (slug, title) => ({
      id: slug,
      slug,
      subPath: slug,
      locales: {
        _default: { slug, path: `content/pages/${slug}.md`, content: { title } },
      },
    });

    setEntries([publishedEntry, createPage('about', 'About us')]);

    const entry = addEntry();

    entry.workflow.companions = [
      { collectionName: 'pages', entry: createPage('about', 'Sneaky title'), edited: true },
      { collectionName: 'pages', entry: createPage('new', 'Surprise title') },
    ];

    await renderWithDraft(ReviewDialog, {
      draft: createDraft(entry),
      props: { open: true, entry, isBranchAuthor: false },
    });

    const about = dialog().getByRole('group', { name: /Page.*Sneaky title/ });
    const added = dialog().getByRole('group', { name: /Page.*Surprise title/ });

    await expect.element(dialog().getByRole('heading', { name: 'Posts' })).toBeVisible();
    await expect.element(about.getByText('content/pages/about.md')).toBeVisible();
    await expect
      .element(about.getByRole('region', { name: 'Title' }))
      .toMatchTextContent(/About us.*Sneaky title/);
    await expect.element(added.getByText('content/pages/new.md')).toBeVisible();
    await expect.element(added.getByText(/This entry hasn’t been published yet/)).toBeVisible();
    await expect.element(added.getByRole('region', { name: 'Title' })).toBeVisible();

    /**
     * Comment on the title of a companion entry. The interpolated values are isolated in the names,
     * which are matched loosely.
     * @param {string} title Title of the entry.
     */
    const comment = async (title) => {
      const name = new RegExp(`${title}.*› Title`);

      await dialog().getByRole('button', { name }).click();
      await dialog().getByRole('textbox', { name }).fill(title);
    };

    // Every entry has a field with the same name
    await comment('Sneaky title');
    await comment('Surprise title');
    await button('Request Changes').click();
    await expect.poll(() => submitEntryReview).toHaveBeenCalledOnce();
    expect(vi.mocked(submitEntryReview).mock.calls[0][0].comments).toEqual(
      ['about', 'new'].map((slug) =>
        expect.objectContaining({
          path: `content/pages/${slug}.md`,
          locale: '_default',
          field: 'title',
          label: expect.stringContaining('› Title'),
        }),
      ),
    );
    await waitForToastsToHide();
  });

  test('writes, edits and removes comments, then sends them', async () => {
    const { entry, props } = await renderDialog();

    await titleComment().click();

    const box = dialog().getByRole('textbox', { name: 'Comment on \u2068Title\u2069' });

    await expect.element(box).toHaveFocus();
    await expect.element(button('Add')).toBeDisabled();
    await button('Cancel').click();
    await expect.element(titleComment()).toHaveFocus();

    await titleComment().click();
    await box.fill('Too long');
    await button('Add').click();
    await expect.element(dialog().getByText('Too long')).toBeVisible();
    await expect.element(dialog().getByText('Pending')).toBeVisible();
    await button('Edit').click();
    await box.fill('Much too long');
    await button('Add').click();
    await expect.element(dialog().getByText('Much too long')).toBeVisible();
    await button('Remove').click();
    await expect.element(titleComment()).toHaveFocus();

    await titleComment().click();
    await box.fill('Shorter, please');
    await button('Comment on the Whole Entry').click();
    await dialog().getByRole('textbox', { name: 'Whole entry' }).fill('Nice work');
    await summaryBox().fill('See my comments');
    await button('Request Changes').click();

    await expect.poll(() => submitEntryReview).toHaveBeenCalledOnce();
    expect(submitEntryReview).toHaveBeenCalledWith({
      entry,
      verdict: 'changes_requested',
      reviewedHeadSHA: 'abc',
      summary: 'See my comments',
      comments: [
        expect.objectContaining({
          path: publishedEntry.locales._default.path,
          locale: '_default',
          field: 'title',
          label: 'Title',
          body: 'Shorter, please',
        }),
        expect.objectContaining({ label: 'Whole entry', body: 'Nice work' }),
      ],
      isBranchAuthor: false,
    });
    await expect.poll(() => props.open).toBe(false);
    await expect.poll(() => getShownToastText('success')).toMatch(/has been submitted/);
    await waitForToastsToHide();
  });

  test('keeps the text after a failure', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { props } = await renderDialog();

    vi.mocked(submitEntryReview).mockRejectedValueOnce(new Error('x'));
    await summaryBox().fill('Looks good');
    await button('Comment').click();

    await expect
      .element(dialog().getByRole('alert').filter({ hasText: 'Couldn’t send your review' }))
      .toBeVisible();
    await expect.element(summaryBox()).toHaveValue('Looks good');
    expect(props.open).toBe(true);
    consoleError.mockRestore();
  });

  test('refuses to approve an incomplete entry', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    vi.mocked(canMoveToStatus).mockResolvedValue(false);
    await renderDialog();
    await button('Approve').click();

    await expect.element(dialog().getByRole('alert').filter({ hasText: /./ })).toBeVisible();
    expect(submitEntryReview).not.toHaveBeenCalled();
    consoleError.mockRestore();
  });

  test('can’t be sent again once it has been', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { props } = await renderDialog();

    vi.mocked(submitEntryReview).mockRejectedValueOnce(
      new Error('Sent but not moved', { cause: { reviewSubmitted: true } }),
    );
    await summaryBox().fill('Fix it');
    await button('Request Changes').click();

    await expect.element(dialog().getByText('Sent but not moved')).toBeVisible();
    await expect.element(button('Request Changes')).toBeDisabled();
    await expect.element(button('Approve')).toBeDisabled();
    // Nothing is lost by closing
    await button('Close').click();
    await expect.poll(() => props.open).toBe(false);
    consoleError.mockRestore();
  });

  test('asks before closing with unsent text', async () => {
    const { props } = await renderDialog();

    await summaryBox().fill('Draft');
    await button('Close').click();

    const confirm = page.getByRole('alertdialog', { name: 'Discard Review?' });

    await expect.element(confirm).toBeVisible();
    await confirm.getByRole('button', { name: 'Cancel' }).click();
    await expect.element(confirm).not.toBeInTheDocument();
    expect(props.open).toBe(true);
    await expect.element(summaryBox()).toHaveValue('Draft');

    await userEvent.keyboard('{Escape}');
    await confirm.getByRole('button', { name: 'Discard' }).click();
    await expect.poll(() => props.open).toBe(false);
    await expect.element(dialog()).not.toBeInTheDocument();

    // A new review is started the next time
    props.open = true;
    await expect.element(summaryBox()).toHaveValue('');
    await button('Close').click();
    await expect.poll(() => props.open).toBe(false);
  });

  test('says when the entry has moved on, and can show the latest', async () => {
    const { props, entry } = await renderDialog();

    await summaryBox().fill('Fine');
    props.entry = addEntry({ pullRequest: { headSHA: 'def' } });

    await expect.element(dialog().getByText(/has been changed since you opened/)).toBeVisible();
    await expect.element(button('Approve')).toBeDisabled();
    await button('Show Latest Changes').click();
    await expect.element(button('Approve')).toBeEnabled();
    await button('Approve').click();
    await expect.poll(() => submitEntryReview).toHaveBeenCalled();
    expect(submitEntryReview).toHaveBeenCalledWith(
      expect.objectContaining({ reviewedHeadSHA: 'def', entry: props.entry }),
    );
    expect(entry.workflow.pullRequest.headSHA).toBe('abc');
    await waitForToastsToHide();
  });

  test('lists a comment on a field that is no longer changed, and still sends it', async () => {
    const { props } = await renderDialog();

    await titleComment().click();
    await dialog().getByRole('textbox', { name: 'Comment on \u2068Title\u2069' }).fill('Odd');
    await button('Add').click();

    const entry = addEntry({ pullRequest: { headSHA: 'def' } });

    entry.locales._default.content = { ...entry.locales._default.content, title: 'Hello' };
    props.entry = entry;
    await button('Show Latest Changes').click();

    await expect.element(titleComment()).not.toBeInTheDocument();
    await expect.element(dialog().getByText('Odd')).toBeVisible();
    await button('Edit').click();
    await dialog().getByRole('textbox', { name: 'Comment on \u2068Title\u2069' }).fill('Still odd');
    await button('Add').click();
    await button('Request Changes').click();
    await expect.poll(() => submitEntryReview).toHaveBeenCalledOnce();
    expect(vi.mocked(submitEntryReview).mock.calls[0][0].comments).toEqual([
      expect.objectContaining({ field: 'title', body: 'Still odd' }),
    ]);
    await waitForToastsToHide();
  });

  test('only offers to comment to the author', async () => {
    await renderDialog({
      entry: addEntry({ pullRequest: { author: { login: 'bob', name: 'Bob' } } }),
    });

    await expect.element(button('Comment')).toBeVisible();
    expect(button('Approve').query()).toBeNull();
    expect(button('Request Changes').query()).toBeNull();
  });
});
