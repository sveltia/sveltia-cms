import { WORKFLOW_CONFIG } from '../../fixtures/configs/workflow.js';
import { expect, test } from '../../fixtures/test.js';

/**
 * Under Editorial Workflow, files uploaded from the Asset Library are saved to a pull request of
 * their own, which is reviewed and published from the asset details, unless the
 * `direct_asset_changes` option lets the Library commit them straight to the configured branch.
 */

const CONFIG = {
  ...WORKFLOW_CONFIG,
  media_folder: 'static',
  public_folder: '/',
  collections: [
    {
      name: 'posts',
      label: 'Posts',
      folder: 'content/posts',
      create: true,
      fields: [{ name: 'title', label: 'Title' }],
    },
  ],
};

/**
 * Upload a text file from the Asset Library.
 * @param {import('@playwright/test').Page} page Page.
 * @param {{ dropFiles: (target: any, files: any[]) => Promise<void> }} cms CMS fixture.
 */
const uploadNote = async (page, cms) => {
  await page.getByRole('radio', { name: 'Assets' }).click();
  await cms.dropFiles(page.getByRole('grid', { name: 'Assets' }), [
    { name: 'note.txt', buffer: Buffer.from('hello') },
  ]);
  await page
    .getByRole('alertdialog', { name: 'Upload New Assets' })
    .getByRole('button', { name: 'Upload' })
    .click();
};

test.describe('with a review', () => {
  test.use({ config: CONFIG });

  test('saves an upload to a pull request and publishes it from the asset details', async ({
    cms,
    github,
    page,
  }) => {
    github.commit({ 'static/existing.txt': 'old' });
    await cms.open();
    await uploadNote(page, cms);

    await expect(
      page.getByRole('status').filter({ hasText: 'submitted for review' }),
    ).toBeVisible();

    // Nothing has reached the configured branch
    expect(github.readFile('static/note.txt')).toBeUndefined();

    const [pullRequest] = github.pullRequests;

    expect(pullRequest.state).toBe('open');
    expect(pullRequest.head).toMatch(/^cms\/@assets\/[0-9a-f]{8}$/);

    await page.getByRole('row', { name: 'note.txt' }).click();
    await expect(page.getByRole('heading', { name: 'Awaiting Review' })).toBeVisible();

    // Not before the files have been through the stages
    await expect(page.getByRole('button', { name: 'Publish', exact: true })).toBeDisabled();

    await page.getByRole('radio', { name: 'Editorial Workflow' }).click();

    const board = page.getByRole('group', { name: 'Editorial Workflow' });

    await board.getByRole('button', { name: /Move to .*In Review/ }).click();
    await expect(
      board.getByRole('list', { name: 'In Review' }).getByText('note.txt'),
    ).toBeVisible();
    await board.getByRole('button', { name: /Move to .*Ready/ }).click();
    await expect(board.getByRole('list', { name: 'Ready' }).getByText('note.txt')).toBeVisible();

    await board.getByRole('button', { name: 'Publish', exact: true }).click();
    await page
      .getByRole('alertdialog', { name: 'Publish Changes' })
      .getByRole('button', { name: 'Publish' })
      .click();

    await expect.poll(() => pullRequest.state).toBe('merged');
    expect(github.readFile('static/note.txt')).toBe('hello');
    await expect(board.getByText('note.txt')).toBeHidden();
  });

  test('discards an upload', async ({ cms, github, page }) => {
    github.commit({ 'static/existing.txt': 'old' });
    await cms.open();
    await uploadNote(page, cms);

    await expect.poll(() => github.pullRequests.length).toBe(1);

    const [pullRequest] = github.pullRequests;

    await page.getByRole('row', { name: 'note.txt' }).click();
    await page.getByRole('button', { name: 'Discard', exact: true }).click();
    await page
      .getByRole('alertdialog', { name: 'Discard Changes' })
      .getByRole('button', { name: 'Discard' })
      .click();

    await expect.poll(() => pullRequest.state).toBe('closed');
    expect(github.readFile('static/note.txt')).toBeUndefined();
    await expect(page.getByRole('row', { name: 'note.txt' })).toBeHidden();
  });

  test('shows an upload waiting for review after a reload', async ({ cms, github, page }) => {
    github.commit({ 'static/existing.txt': 'old' });
    await cms.open();
    await uploadNote(page, cms);
    await expect.poll(() => github.pullRequests.length).toBe(1);

    await page.reload();
    await page.getByRole('radio', { name: 'Assets' }).click();
    await page.getByRole('row', { name: 'note.txt' }).click();
    await expect(page.getByRole('heading', { name: 'Awaiting Review' })).toBeVisible();
  });
});

test.describe('with a review and direct publishing', () => {
  test.use({
    config: { ...CONFIG, publish_mode: { type: 'editorial_workflow', direct_publish: true } },
  });

  /**
   * Delete the existing file from the Asset Library.
   * @param {import('@playwright/test').Page} page Page.
   */
  const deleteExisting = async (page) => {
    await page.getByRole('radio', { name: 'Assets' }).click();
    await page.getByRole('row', { name: 'existing.txt' }).click();
    await page.getByRole('button', { name: 'Delete Selected Asset' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
  };

  test('saves a deletion for review and removes the file once it is published', async ({
    cms,
    github,
    page,
  }) => {
    github.commit({ 'static/existing.txt': 'old' });
    await cms.open();
    await deleteExisting(page);

    await expect.poll(() => github.pullRequests.length).toBe(1);

    const [pullRequest] = github.pullRequests;

    // The file stays until the deletion is published
    expect(github.readFile('static/existing.txt')).toBe('old');
    await expect(page.getByRole('row', { name: 'existing.txt' })).toBeVisible();
    await page.getByRole('row', { name: 'existing.txt' }).click();
    await expect(page.getByText(/deletion is saved for review/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Delete Selected Asset' })).toBeDisabled();

    await page.getByRole('button', { name: 'Publish', exact: true }).click();
    await page
      .getByRole('alertdialog', { name: 'Publish Changes' })
      .getByRole('button', { name: 'Publish' })
      .click();

    await expect.poll(() => pullRequest.state).toBe('merged');
    expect(github.readFile('static/existing.txt')).toBeUndefined();
    await expect(page.getByRole('row', { name: 'existing.txt' })).toBeHidden();
  });

  test('shows a deletion waiting for review after a reload', async ({ cms, github, page }) => {
    github.commit({ 'static/existing.txt': 'old' });
    await cms.open();
    await deleteExisting(page);
    await expect.poll(() => github.pullRequests.length).toBe(1);

    await page.reload();
    await page.getByRole('radio', { name: 'Assets' }).click();
    await page.getByRole('row', { name: 'existing.txt' }).click();
    await expect(page.getByText(/deletion is saved for review/)).toBeVisible();
  });

  test('keeps the file when the deletion is discarded', async ({ cms, github, page }) => {
    github.commit({ 'static/existing.txt': 'old' });
    await cms.open();
    await deleteExisting(page);
    await expect.poll(() => github.pullRequests.length).toBe(1);

    const [pullRequest] = github.pullRequests;

    await page.getByRole('row', { name: 'existing.txt' }).click();
    await page.getByRole('button', { name: 'Discard', exact: true }).click();
    await page
      .getByRole('alertdialog', { name: 'Discard Changes' })
      .getByRole('button', { name: 'Discard' })
      .click();

    await expect.poll(() => pullRequest.state).toBe('closed');
    expect(github.readFile('static/existing.txt')).toBe('old');
    await expect(page.getByRole('row', { name: 'existing.txt' })).toBeVisible();
  });
});

test.describe('with direct asset changes', () => {
  test.use({
    config: { ...CONFIG, publish_mode: { type: 'editorial_workflow', direct_asset_changes: true } },
  });

  test('commits an upload straight to the configured branch', async ({ cms, github, page }) => {
    github.commit({ 'static/existing.txt': 'old' });
    await cms.open();
    await uploadNote(page, cms);

    await expect.poll(() => github.readFile('static/note.txt')).toBe('hello');
    expect(github.pullRequests).toHaveLength(0);
  });
});
