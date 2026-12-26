import { BASE_CONFIG, expect, test } from '../fixtures/test.js';
import { getEditor } from '../fixtures/ui.js';

const FIELDS = [{ name: 'title', label: 'Title' }];

test.use({
  config: {
    ...BASE_CONFIG,
    singletons: [
      { name: 'about', label: 'About Page', file: 'data/about.yml', fields: FIELDS },
      { name: 'site', label: 'Site Info', file: 'data/site.yml', fields: FIELDS, admin: true },
    ],
  },
});

const EDITOR_URL = /#\/collections\/_singletons\/entries\/site$/;

test('a singleton with the `admin` option is edited from the Administration page', async ({
  cms,
  page,
}) => {
  await cms.start({ 'data/site.yml': 'title: My Site\n' });

  const tree = page.getByRole('tree', { name: 'Collection List' });

  await expect(tree.getByRole('treeitem', { name: /About Page/ })).toBeVisible();
  await expect(tree.getByRole('treeitem', { name: /Site Info/ })).toHaveCount(0);

  await page.getByRole('radio', { name: 'Administration' }).click();
  await expect(page).toHaveURL(/#\/admin\/site$/);

  const section = page.getByRole('main', { name: 'Site Settings' });

  await section.getByRole('row', { name: /Site Info/ }).click();
  await expect(page).toHaveURL(EDITOR_URL);

  const editor = getEditor(page);
  const title = editor.getByRole('textbox', { name: 'Title' });

  await expect(title).toHaveValue('My Site');
  await title.fill('Our Site');
  await editor.getByRole('button', { name: 'Save' }).click();
  await expect.poll(async () => (await cms.readRepo())['data/site.yml']).toBe('title: Our Site\n');

  // The editor closes on save by default, going back to the section
  await expect(editor).toBeHidden();
  await expect(page).toHaveURL(/#\/admin\/site$/);
  await expect(section.getByRole('row', { name: /Site Info/ })).toBeVisible();
});

test('closing the editor after a direct link goes to Site Settings', async ({ cms, page }) => {
  await cms.start({ 'data/site.yml': 'title: My Site\n' });

  const [adminUrl] = page.url().split('#');

  // Leave the app first, so the editor has no previous page of it to go back to
  await page.goto('about:blank');
  await page.goto(`${adminUrl}#/collections/_singletons/entries/site`);

  const editor = getEditor(page);

  await expect(editor.getByRole('textbox', { name: 'Title' })).toHaveValue('My Site');
  await editor.getByRole('button', { name: 'Cancel Editing' }).click();
  await expect(page).toHaveURL(/#\/admin\/site$/);
  await expect(page.getByRole('main', { name: 'Site Settings' })).toBeVisible();
});
