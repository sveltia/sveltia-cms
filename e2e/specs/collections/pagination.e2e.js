import { PAGINATION_CONFIG, PAGINATION_FILES } from '../../fixtures/configs/pagination.js';
import { expect, test } from '../../fixtures/test.js';
import { getEditor, getEntryGroups, getEntryList, openCollection } from '../../fixtures/ui.js';
import { PHONE, signIn } from '../mobile/helpers.js';

/**
 * @import { Locator, Page } from '@playwright/test';
 */

test.use({ config: PAGINATION_CONFIG });

/**
 * Get the entry rows of the entry list or one of its groups, leaving out the group headers.
 * @param {Page} page Page.
 * @param {string} [group] Group label.
 * @returns {Locator} Rows.
 */
const getRows = (page, group) => {
  const grid = getEntryList(page);

  return (group ? grid.getByRole('rowgroup', { name: group, exact: true }) : grid)
    .getByRole('row')
    .filter({ has: page.getByRole('gridcell') });
};

/**
 * Get the names expected of the rows of the posts.
 * @param {number[]} numbers Post numbers, in order.
 * @returns {RegExp[]} Names.
 */
const posts = (...numbers) =>
  numbers.map((number) => new RegExp(`Post ${String(number).padStart(2, '0')}`));

/**
 * Get the page controls.
 * @param {Page} page Page.
 * @returns {Locator} Navigation.
 */
const getPagination = (page) => page.getByRole('navigation', { name: 'Pagination' });

/**
 * Check the range of the items on the page.
 * @param {Page} page Page.
 * @param {string} range Range, e.g. `1–5 of 12`.
 */
const expectRange = async (page, range) => {
  await expect(getPagination(page)).toContainText(range);
};

/**
 * Count the post files in the repository.
 * @param {any} cms `cms` fixture.
 * @returns {Promise<string[]>} File names.
 */
const listPosts = async (cms) =>
  Object.keys(await cms.readRepo())
    .filter((path) => path.startsWith('content/posts/'))
    .sort();

test.describe('on a desktop', () => {
  test.beforeEach(async ({ cms, page }) => {
    await cms.start(PAGINATION_FILES);
    await openCollection(page, 'Posts');
    await expectRange(page, '1–5 of 12');
  });

  test('pages through the entries with the buttons and the page menu', async ({ page }) => {
    const previous = page.getByRole('button', { name: 'Previous Page' });
    const next = page.getByRole('button', { name: 'Next Page' });

    await expect(getRows(page)).toHaveText(posts(1, 2, 3, 4, 5));
    await expect(getEntryList(page)).toHaveAttribute('aria-rowcount', /^1[23]$/);
    await expect(previous).toBeDisabled();

    await next.click();
    await expectRange(page, '6–10 of 12');
    await expect(getRows(page)).toHaveText(posts(6, 7, 8, 9, 10));
    await expect(previous).toBeEnabled();

    await page.getByRole('combobox', { name: 'Page', exact: true }).click();
    await page.getByRole('option', { name: 'Page 3' }).click();
    await expectRange(page, '11–12 of 12');
    await expect(getRows(page)).toHaveText(posts(11, 12));
    await expect(next).toBeDisabled();
    // The button that had the focus is disabled, so the other one takes it over
    await previous.click();
    await expectRange(page, '6–10 of 12');
  });

  test('goes back to the first page after sorting', async ({ cms, page }) => {
    await page.getByRole('button', { name: 'Next Page' }).click();
    await expectRange(page, '6–10 of 12');

    await cms.chooseMenuItem(
      page.getByRole('button', { name: 'Sort', exact: true }),
      page.getByRole('menuitemradio', { name: /Title.*Z to A/ }),
    );
    await expectRange(page, '1–5 of 12');
    await expect(getRows(page)).toHaveText(posts(12, 11, 10, 9, 8));
  });

  test('goes to another page with the keyboard shortcuts, except in the editor', async ({
    page,
  }) => {
    await page.keyboard.press('Alt+n');
    await expectRange(page, '6–10 of 12');
    await expect(getRows(page)).toHaveText(posts(6, 7, 8, 9, 10));
    await page.keyboard.press('Alt+n');
    await expectRange(page, '11–12 of 12');
    await page.keyboard.press('Alt+p');
    await expectRange(page, '6–10 of 12');

    await getRows(page).filter({ hasText: 'Post 07' }).click();

    const editor = getEditor(page);

    await expect(editor.getByRole('textbox', { name: 'Title' })).toHaveValue('Post 07');
    await page.keyboard.press('Alt+n');
    await editor.getByRole('button', { name: 'Cancel Editing' }).click();
    await expect(editor).toBeHidden();
    await expectRange(page, '6–10 of 12');
  });

  test('returns to the page after an entry is closed', async ({ page }) => {
    await page.getByRole('button', { name: 'Next Page' }).click();
    await getRows(page).filter({ hasText: 'Post 07' }).click();

    const editor = getEditor(page);

    await expect(editor.getByRole('textbox', { name: 'Title' })).toHaveValue('Post 07');
    await editor.getByRole('button', { name: 'Cancel Editing' }).click();
    await expect(editor).toBeHidden();
    await expectRange(page, '6–10 of 12');
    await expect(getRows(page)).toHaveText(posts(6, 7, 8, 9, 10));
  });

  test('changes the number of entries on a page', async ({ page }) => {
    await page.getByRole('button', { name: 'Next Page' }).click();
    await page.getByRole('combobox', { name: 'Items per Page' }).click();
    await page.getByRole('option', { name: '25 per page' }).click();
    await expectRange(page, '1–12 of 12');
    await expect(getRows(page)).toHaveCount(12);
    await expect(page.getByRole('button', { name: 'Next Page' })).toBeDisabled();

    await page.getByRole('combobox', { name: 'Items per Page' }).click();
    await page.getByRole('option', { name: '5 per page', exact: true }).click();
    await expectRange(page, '1–5 of 12');
    await expect(getRows(page)).toHaveCount(5);
  });

  test('continues a group on the next page', async ({ cms, page }) => {
    await cms.chooseMenuItem(
      page.getByRole('button', { name: 'Group', exact: true }),
      page.getByRole('menuitemradio', { name: 'Category' }),
    );
    await expect(getEntryGroups(page)).toHaveCount(1);
    await expect(getRows(page, 'Alpha')).toHaveText(posts(1, 2, 3, 4, 5));

    await page.getByRole('button', { name: 'Next Page' }).click();
    await expect(getEntryGroups(page)).toHaveCount(2);
    await expect(getRows(page, 'Alpha')).toHaveText(posts(6, 7));
    await expect(getRows(page, 'Beta')).toHaveText(posts(8, 9, 10));

    await page.getByRole('button', { name: 'Next Page' }).click();
    await expect(getEntryGroups(page)).toHaveCount(1);
    await expect(getRows(page, 'Beta')).toHaveText(posts(11, 12));

    // A collapsed group takes no room on the pages
    await page.getByRole('button', { name: 'Previous Page' }).click();
    await getEntryList(page).getByRole('button', { name: 'Alpha' }).click();
    // The five entries left fit on a page, so there is nothing to page through
    await expect(getRows(page)).toHaveText(posts(8, 9, 10, 11, 12));
    await expect(getPagination(page)).toHaveCount(0);

    // Expanding it again stays on the first page, where the group starts, and keeps the focus
    const alpha = getEntryList(page).getByRole('button', { name: 'Alpha' });

    await expect(alpha).toBeFocused();
    await alpha.click();
    await expectRange(page, '1–5 of 12');
    await expect(getRows(page, 'Alpha')).toHaveText(posts(1, 2, 3, 4, 5));
  });

  test('selects a page, then every entry, and deletes them all', async ({ cms, page }) => {
    await page.getByRole('checkbox', { name: 'Select All' }).click();
    await expect(page.getByText('5 of 12 selected')).toBeVisible();
    await expect(page.getByText('All 5 entries on this page are selected.')).toBeVisible();

    // The selection is kept on the other pages, which aren’t selected
    await page.getByRole('button', { name: 'Next Page' }).click();
    await expect(page.getByText('5 of 12 selected')).toBeVisible();
    await expect(page.getByRole('checkbox', { name: 'Select All' })).not.toBeChecked();
    await page.getByRole('button', { name: 'Previous Page' }).click();

    await page.getByRole('button', { name: 'Select all 12 entries' }).click();
    await expect(page.getByText('12 of 12 selected')).toBeVisible();
    await expect(page.getByText('All 12 entries are selected.')).toBeVisible();

    await page.getByRole('button', { name: 'Delete Selected Entries' }).click();
    await page
      .getByRole('alertdialog', { name: 'Delete Entries' })
      .getByRole('button', { name: 'Delete' })
      .click();
    await expect.poll(() => listPosts(cms)).toEqual([]);
    await expect(page.getByText('This collection has no entries yet.')).toBeVisible();
    await expect(getPagination(page)).toHaveCount(0);
  });

  test('moves back a page once the last one is emptied', async ({ cms, page }) => {
    await page.getByRole('combobox', { name: 'Page', exact: true }).click();
    await page.getByRole('option', { name: 'Page 3' }).click();
    await page.getByRole('checkbox', { name: 'Select All' }).click();
    await expect(page.getByText('2 of 12 selected')).toBeVisible();
    await page.getByRole('button', { name: 'Delete Selected Entries' }).click();
    await page
      .getByRole('alertdialog', { name: 'Delete Entries' })
      .getByRole('button', { name: 'Delete' })
      .click();
    await expect.poll(async () => (await listPosts(cms)).length).toBe(10);
    await expectRange(page, '6–10 of 10');
    await expect(getRows(page)).toHaveText(posts(6, 7, 8, 9, 10));
  });

  test('keeps the endless list in a collection without the option', async ({ page }) => {
    await openCollection(page, 'Memos');
    await expect(getRows(page)).toHaveCount(12);
    await expect(getPagination(page)).toHaveCount(0);
  });
});

test.describe('on a phone', () => {
  test.use({ ...PHONE });

  test('has only the range and the Previous and Next buttons', async ({ cms, page }) => {
    await cms.open();
    await cms.seed(PAGINATION_FILES);
    await signIn(page);
    await page
      .getByRole('tree', { name: 'Collection List' })
      .getByRole('treeitem', { name: /^Posts\b/ })
      .tap();

    const pagination = getPagination(page);

    await expectRange(page, '1–5 of 12');
    await expect(pagination.getByRole('button')).toHaveCount(2);
    await expect(pagination.getByRole('combobox')).toHaveCount(0);

    await pagination.getByRole('button', { name: 'Next Page' }).tap();
    await expectRange(page, '6–10 of 12');
    await expect(getRows(page)).toHaveText(posts(6, 7, 8, 9, 10));
  });
});
