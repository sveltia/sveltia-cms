import { MEDIA_CONFIG, MEDIA_FILES } from '../../fixtures/configs/media.js';
import { expect, test } from '../../fixtures/test.js';
import {
  getEditor,
  getSearchGroups,
  getSearchResults,
  openFolder,
  selectSearchTarget,
} from '../../fixtures/ui.js';

test.use({ config: MEDIA_CONFIG });

test.beforeEach(async ({ cms }) => {
  await cms.open();
  await cms.seed(MEDIA_FILES);
  await cms.signIn();
});

test('finds entries from the content library, and opens one', async ({ page }) => {
  const search = page.getByRole('searchbox', { name: 'Search for contents…' });

  // The “Evening” note refers to `sunset.png` in its Cover field. The search covers everything, and
  // groups the matches in the collection it starts from. There’s no other match, so no other group
  await search.fill('sunset');
  await expect(page).toHaveURL(/#\/search\/sunset$/);
  await expect(page.getByRole('combobox', { name: 'Search In' })).toHaveText(/All Contents/);
  await expect(getSearchGroups(page)).toHaveCount(1);
  await expect(getSearchGroups(page)).toHaveAccessibleName(/Notes.*Collection/);

  const results = getSearchResults(page);

  await expect(results).toHaveText([/Notes.*Evening/]);
  await results.first().click();

  const editor = getEditor(page);

  await expect(page).toHaveURL(/#\/collections\/notes\/entries\/evening$/);
  await expect(editor.getByRole('textbox', { name: 'Title' })).toHaveValue('Evening');

  // Closing the editor goes back to the results, and so does saving
  await editor.getByRole('button', { name: 'Cancel Editing' }).click();
  await expect(editor).toBeHidden();
  await expect(page).toHaveURL(/#\/search\/sunset$/);
  await results.first().click();
  await editor.getByRole('textbox', { name: 'Title' }).fill('Late Evening');
  await editor.getByRole('button', { name: 'Save' }).click();
  await expect(page).toHaveURL(/#\/search\/sunset$/);
  await expect(page.getByRole('status').filter({ hasText: 'Entry saved.' })).toBeVisible();
  await expect(results).toHaveText([/Notes.*Late Evening/]);
});

test('finds assets from the asset library, and opens one', async ({ page }) => {
  await page.getByRole('radio', { name: 'Assets' }).click();

  const search = page.getByRole('searchbox', { name: 'Search for assets…' });

  await search.fill('o');
  await expect(page).toHaveURL(/#\/search\/o\?folder=-\/all$/);

  // The file names are matched, across the media folders
  const results = getSearchResults(page, 'Assets');

  await expect(results).toHaveCount(3);
  // A search started from All Assets isn’t grouped
  await expect(getSearchGroups(page, 'Assets').getByRole('columnheader')).toHaveCount(0);
  await search.fill('sunset');
  await expect(results).toHaveCount(1);
  await expect(results.first()).toHaveAccessibleName(/sunset\.png$/);
  await results.first().dblclick();
  await expect(page).toHaveURL(/#\/assets\/static\/uploads\/sunset\.png$/);

  // Closing the asset goes back to the results
  const assetEditor = page.getByRole('group', { name: 'Asset Editor' });

  await assetEditor.getByRole('button', { name: 'Cancel Editing' }).click();
  await expect(assetEditor).toBeHidden();
  await expect(page).toHaveURL(/#\/search\/sunset\?folder=-\/all$/);
  await expect(results).toHaveCount(1);
});

test('finds assets by the entry text next to them, as saved', async ({ page }) => {
  await page.getByRole('radio', { name: 'Assets' }).click();

  const search = page.getByRole('searchbox', { name: 'Search for assets…' });
  const results = getSearchResults(page, 'Assets');

  // `sunset.png` is the cover of the “Evening” note
  await search.fill('evening');
  await expect(results).toHaveText([/sunset\.png.*Evening/]);

  await page.getByRole('radio', { name: 'Contents' }).click();
  await page.getByRole('row', { name: /Evening/ }).click();

  const editor = getEditor(page);

  await editor.getByRole('textbox', { name: 'Title' }).fill('Dusk');
  await editor.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Entry saved.' })).toBeVisible();

  await page.getByRole('radio', { name: 'Assets' }).click();
  await search.fill('evening');
  await expect(page.getByRole('main').getByText('No files found.')).toBeVisible();
  await search.fill('dusk');
  await expect(results).toHaveText([/sunset\.png.*Dusk/]);
});

test('shows no results for unknown terms, and clears the search', async ({ page }) => {
  const search = page.getByRole('searchbox', { name: 'Search for contents…' });

  await search.fill('nothing-matches-this');
  await expect(page.getByRole('main').getByText('No entries found.')).toBeVisible();

  // Without a filter, there’s nothing to widen
  await expect(page.getByRole('button', { name: 'Search All Contents' })).toHaveCount(0);

  // Clearing the terms goes back to the collection the search started from
  await search.fill('');
  await expect(page).toHaveURL(/#\/collections\/notes$/);
  await expect(page.getByRole('main', { name: /Notes.*Collection/ })).toBeVisible();
});

test('forgets the search when the browser goes back from the results', async ({ page }) => {
  const search = page.getByRole('searchbox', { name: 'Search for contents…' });

  await search.fill('sunset');
  await expect(page).toHaveURL(/#\/search\/sunset$/);
  await page.goBack();
  await expect(page).toHaveURL(/#\/collections\/notes$/);
  await expect(page.getByRole('main', { name: /Notes.*Collection/ })).toBeVisible();
  await expect(search).toHaveValue('');

  // A new search then starts from the collection again, which clearing the terms goes back to
  await search.fill('bridge');
  await expect(page).toHaveURL(/#\/search\/bridge$/);
  await search.fill('');
  await expect(page).toHaveURL(/#\/collections\/notes$/);
});

test('groups the matches by whether they’re in the collection the search starts from', async ({
  page,
}) => {
  const search = page.getByRole('searchbox', { name: 'Search for contents…' });
  const grid = page.getByRole('main').getByRole('grid', { name: 'Entries' });
  const groups = getSearchGroups(page);
  const headings = grid.getByRole('columnheader');
  const results = getSearchResults(page);

  /**
   * Check that the “Evening” note is listed under its collection, followed by the matches in the
   * other collections.
   */
  const expectGroups = async () => {
    await expect(groups).toHaveCount(2);
    await expect(groups.nth(0)).toHaveAccessibleName(/Notes.*Collection/);
    await expect(groups.nth(1)).toHaveAccessibleName('Other Collections');
    await expect(groups.nth(0)).toContainText('Evening');
    await expect(results).toHaveCount(3);
    await expect(results.first()).toHaveText(/Notes.*Evening/);
    await expect(groups.nth(1)).toContainText('Bridge');
    await expect(groups.nth(1)).toContainText('Hello');
    await expect(groups.nth(1)).not.toContainText('Evening');
  };

  // Every entry has a PNG image
  await search.fill('png');
  await expect(page).toHaveURL(/#\/search\/png$/);
  await expectGroups();

  // A group can be collapsed
  const expander = grid.getByRole('button', { name: 'Other Collections' });

  await expander.click();
  await expect(results).toHaveText([/Notes.*Evening/]);
  await expander.click();
  await expectGroups();

  // Opening a result, even one in another collection, keeps the collection the search started from
  await results.filter({ hasText: 'Bridge' }).click();
  await getEditor(page).getByRole('button', { name: 'Cancel Editing' }).click();
  await expect(page).toHaveURL(/#\/search\/png$/);
  await expectGroups();

  // So does picking a collection and going back to all of them. Filtered results aren’t grouped
  await selectSearchTarget(page, 'Projects');
  await expect(page).toHaveURL(/#\/search\/png\?collection=projects$/);
  await expect(results).toHaveText([/Projects.*Bridge/]);
  await expect(headings).toHaveCount(0);
  await selectSearchTarget(page, 'All Contents');
  await expect(page).toHaveURL(/#\/search\/png$/);
  await expectGroups();

  // The collection is only kept in memory
  await page.reload();
  await expect(results).toHaveCount(3);
  await expect(headings).toHaveCount(0);
});

test('keeps a chosen collection in the URL, and can widen an empty result', async ({ page }) => {
  await page.getByRole('searchbox', { name: 'Search for contents…' }).fill('bridge');

  const target = page.getByRole('combobox', { name: 'Search In' });
  const results = getSearchResults(page);

  await expect(results).toHaveText([/Projects.*Bridge/]);
  await selectSearchTarget(page, 'Notes');
  await expect(page).toHaveURL(/#\/search\/bridge\?collection=notes$/);
  await expect(page.getByRole('main').getByText('No entries found.')).toBeVisible();
  await page.reload();

  await expect(page.getByRole('searchbox')).toHaveValue('bridge');
  await expect(target).toHaveText(/Notes/);

  // The entry is in another collection, so the search has to be widened to find it
  await page.getByRole('main').getByRole('button', { name: 'Search All Contents' }).click();
  await expect(page).toHaveURL(/#\/search\/bridge$/);
  await expect(target).toHaveText(/All Contents/);
  await expect(results).toHaveText([/Projects.*Bridge/]);
});

test('keeps the chosen target while a result is shown', async ({ page }) => {
  await page.getByRole('searchbox', { name: 'Search for contents…' }).fill('bridge');

  const target = page.getByRole('combobox', { name: 'Search In' });
  const results = getSearchResults(page);

  await selectSearchTarget(page, 'Projects');
  await expect(page).toHaveURL(/#\/search\/bridge\?collection=projects$/);
  await results.first().click();
  await getEditor(page).getByRole('button', { name: 'Cancel Editing' }).click();
  await expect(page).toHaveURL(/#\/search\/bridge\?collection=projects$/);
  await expect(target).toHaveText(/Projects/);
  await expect(results).toHaveText([/Projects.*Bridge/]);
  await expect(getSearchGroups(page).getByRole('columnheader')).toHaveCount(0);
});

test('groups the matches by whether they’re in the asset folder the search starts from', async ({
  page,
}) => {
  await page.getByRole('radio', { name: 'Assets' }).click();
  await openFolder(page, /Projects/);
  await expect(page).toHaveURL(/#\/assets\/static\/projects$/);

  const grid = page.getByRole('main').getByRole('grid', { name: 'Assets' });
  const groups = getSearchGroups(page, 'Assets');
  const results = getSearchResults(page, 'Assets');

  /**
   * Check that `bridge.png` is listed under its folder, followed by the images in other folders.
   */
  const expectGroups = async () => {
    await expect(groups).toHaveCount(2);
    await expect(groups.nth(0)).toHaveAccessibleName('Projects');
    await expect(groups.nth(1)).toHaveAccessibleName('Other Folders');
    await expect(groups.nth(0)).toContainText('bridge.png');
    await expect(results).toHaveCount(5);
    await expect(results.first()).toHaveAccessibleName(/bridge\.png/);
    await expect(groups.nth(1)).toContainText('sunset.png');
    await expect(groups.nth(1)).not.toContainText('bridge.png');
  };

  await page.getByRole('searchbox', { name: 'Search for assets…' }).fill('png');
  await expect(page).toHaveURL(/#\/search\/png\?folder=-\/all$/);
  await expectGroups();

  // Closing an asset goes back to the same groups
  await results.filter({ hasText: 'sunset.png' }).dblclick();

  const assetEditor = page.getByRole('group', { name: 'Asset Editor' });

  await assetEditor.getByRole('button', { name: 'Cancel Editing' }).click();
  await expect(assetEditor).toBeHidden();
  await expect(page).toHaveURL(/#\/search\/png\?folder=-\/all$/);
  await expectGroups();

  // The folder is only kept in memory
  await page.reload();
  await expect(results).toHaveCount(5);
  await expect(grid.getByRole('columnheader')).toHaveCount(0);
});

test('keeps a chosen asset folder in the URL, and can widen an empty result', async ({ page }) => {
  await page.getByRole('radio', { name: 'Assets' }).click();
  await page.getByRole('searchbox', { name: 'Search for assets…' }).fill('sunset');
  await selectSearchTarget(page, 'Projects');
  await expect(page).toHaveURL(/#\/search\/sunset\?folder=static\/projects$/);
  await expect(page.getByRole('main').getByText('No files found.')).toBeVisible();

  // The filter survives a reload, and can be widened
  await page.reload();
  await expect(page.getByRole('combobox', { name: 'Search In' })).toHaveText(/Projects/);
  await page.getByRole('main').getByRole('button', { name: 'Search All Assets' }).click();
  await expect(page).toHaveURL(/#\/search\/sunset\?folder=-\/all$/);
  await expect(getSearchResults(page, 'Assets')).toHaveCount(1);
});

test('goes back to the asset folder the search started from when cleared', async ({ page }) => {
  await page.getByRole('radio', { name: 'Assets' }).click();

  const folders = page.getByRole('listbox', { name: 'Asset Folder List' });

  await expect(folders.getByRole('option', { selected: true })).toBeVisible();

  const libraryURL = page.url();

  await folders.getByRole('option', { name: /Projects/ }).click();
  await expect(page).toHaveURL(/#\/assets\/static\/projects$/);

  const search = page.getByRole('searchbox', { name: 'Search for assets…' });

  await search.fill('bridge');
  await expect(page).toHaveURL(/#\/search\/bridge\?folder=-\/all$/);

  // Clearing the terms goes back to the folder, not to the content library
  await search.fill('');
  await expect(page).toHaveURL(/#\/assets\/static\/projects$/);
  await expect(page.getByRole('searchbox', { name: 'Search for assets…' })).toBeVisible();

  // Rather than adding another page to the history
  await page.goBack();
  await expect(page).toHaveURL(libraryURL);
});

test.describe('with the `search_fields` option', () => {
  test.use({
    config: {
      ...MEDIA_CONFIG,
      collections: MEDIA_CONFIG.collections.map((collection) =>
        collection.name === 'notes' ? { ...collection, search_fields: ['title'] } : collection,
      ),
    },
  });

  test('only searches the listed fields', async ({ page }) => {
    const search = page.getByRole('searchbox', { name: 'Search for contents…' });
    const results = getSearchResults(page);

    // The Cover field, which isn’t listed, holds `sunset.png`
    await search.fill('sunset');
    await expect(page.getByText('No entries found.')).toBeVisible();

    await search.fill('evening');
    await expect(results).toHaveText([/Notes.*Evening/]);
  });
});
