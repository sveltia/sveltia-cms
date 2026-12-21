import { BASE_CONFIG, expect, serveSite, test } from '../../fixtures/test.js';
import { getEditor, saveEntry } from '../../fixtures/ui.js';

/**
 * @import { Page } from '@playwright/test';
 */

const POST_PATH = 'content/posts/first-post.md';
/**
 * Get the rows of the drafts that are only kept in the browser.
 * @param {Page} page Page.
 * @returns {import('@playwright/test').Locator} Row group.
 */
const getDrafts = (page) => page.getByRole('rowgroup', { name: 'Unsaved Drafts' });

/**
 * Start a new post and leave the editor without saving it.
 * @param {Page} page Page.
 * @param {string} title Title.
 */
const startPost = async (page, title) => {
  const editor = getEditor(page);
  const textbox = editor.getByRole('textbox', { name: 'Title' });

  await page.getByRole('button', { name: 'Create New Entry' }).first().click();
  // A new entry always starts blank, whatever other drafts there are
  await expect(textbox).toHaveValue('');
  // A change is only backed up once the user has interacted with the editor
  await textbox.click();
  await textbox.fill(title);
  // The draft is backed up 500 ms after the last change
  await page.waitForTimeout(1000);
  await editor.getByRole('button', { name: 'Cancel Editing' }).click();
  await expect(getDrafts(page).getByRole('row', { name: title })).toBeVisible();
};

test.beforeEach(async ({ cms }) => {
  await cms.open();
  await cms.seed({ [POST_PATH]: '---\ntitle: First Post\n---\n\nHello, world!\n' });
  await cms.signIn();
});

test('keeps several new entries until each is saved or discarded', async ({ cms, page }) => {
  const editor = getEditor(page);
  const title = editor.getByRole('textbox', { name: 'Title' });
  const drafts = getDrafts(page);

  await startPost(page, 'Summer Trip');
  await startPost(page, 'Winter Guide');

  // The drafts are still there after a reload
  await page.goto(page.url().split('#')[0]);
  await drafts.getByRole('row', { name: 'Summer Trip' }).click();
  await expect(title).toHaveValue('Summer Trip');
  await expect(page.getByRole('alertdialog', { name: 'Restore Draft' })).toBeHidden();

  // So is the one being edited
  await page.reload();
  await expect(title).toHaveValue('Summer Trip');

  await editor.getByRole('textbox', { name: 'Body' }).fill('We went to the lake.');
  await saveEntry(editor);
  await expect
    .poll(async () => Object.keys(await cms.readRepo()))
    .toContain('content/posts/summer-trip.md');
  await expect(drafts.getByRole('row', { name: 'Winter Guide' })).toBeVisible();
  await expect(drafts.getByRole('row', { name: 'Summer Trip' })).toBeHidden();

  await drafts.getByRole('button', { name: /Discard Draft/ }).click();
  await page
    .getByRole('alertdialog', { name: 'Discard Draft' })
    .getByRole('button', { name: 'Discard' })
    .click();
  await expect(drafts).toBeHidden();
  expect(Object.keys(await cms.readRepo())).not.toContain('content/posts/winter-guide.md');
});

test('opens the edits to an existing entry without asking', async ({ page }) => {
  const editor = getEditor(page);
  const title = editor.getByRole('textbox', { name: 'Title' });

  await page.getByRole('row', { name: /First Post/ }).click();
  await title.click();
  await title.fill('Edited Post');
  await page.waitForTimeout(1000);
  await editor.getByRole('button', { name: 'Cancel Editing' }).click();

  await getDrafts(page).getByRole('row', { name: 'Edited Post' }).click();
  await expect(title).toHaveValue('Edited Post');
  await expect(page.getByRole('alertdialog', { name: 'Restore Draft' })).toBeHidden();
});

test('warns before restoring a draft after the configuration has changed', async ({
  baseURL,
  page,
}) => {
  const editor = getEditor(page);
  const title = editor.getByRole('textbox', { name: 'Title' });
  const dialog = page.getByRole('alertdialog', { name: 'Restore Draft' });

  await startPost(page, 'Summer Trip');

  const [posts] = BASE_CONFIG.collections;

  // The Body field is replaced with another one
  await serveSite(page.context(), {
    config: {
      ...BASE_CONFIG,
      collections: [{ ...posts, fields: [posts.fields[0], { name: 'place', label: 'Place' }] }],
    },
    siteOrigin: undefined,
    baseURL,
  });
  await page.goto(page.url().split('#')[0]);
  await getDrafts(page).getByRole('row', { name: 'Summer Trip' }).click();

  await expect(dialog.getByRole('alert')).toContainText('The CMS configuration has changed');
  await expect(title).toHaveValue('');
  await dialog.getByRole('button', { name: 'Restore' }).click();
  await expect(title).toHaveValue('Summer Trip');

  await editor.getByRole('textbox', { name: 'Place' }).fill('Lake');
  await saveEntry(editor);
  await expect(getDrafts(page)).toBeHidden();
  await expect(page.getByRole('row', { name: 'Summer Trip' })).toBeVisible();
});
