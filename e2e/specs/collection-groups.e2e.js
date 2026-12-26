import { BASE_CONFIG, expect, test } from '../fixtures/test.js';
import { getEditor } from '../fixtures/ui.js';

const FIELDS = [{ name: 'title', label: 'Title' }];

test.use({
  config: {
    ...BASE_CONFIG,
    collection_groups: [
      {
        name: 'about',
        label: 'About Page',
        collections: [
          { name: 'team', label: 'Team', folder: 'content/team', create: true, fields: FIELDS },
        ],
        singletons: [
          { name: 'intro', label: 'Introduction', file: 'data/intro.yml', fields: FIELDS },
        ],
      },
    ],
    singletons: [{ name: 'site', label: 'Site Settings', file: 'data/site.yml', fields: FIELDS }],
  },
});

test('collection groups are listed under their own headings and can be edited', async ({
  cms,
  page,
}) => {
  await cms.start({ 'data/intro.yml': 'title: Hello\n' });

  const tree = page.getByRole('tree', { name: 'Collection List' });
  const group = tree.getByRole('group', { name: 'About Page' });

  await expect(tree.getByRole('group')).toHaveCount(3);
  await expect(tree.getByRole('group', { name: 'Collections' }).getByRole('treeitem')).toHaveText([
    /Posts/,
  ]);
  await expect(group.getByRole('treeitem')).toHaveText([/Team/, /Introduction/]);
  await expect(tree.getByRole('group', { name: 'Files' }).getByRole('treeitem')).toHaveText([
    /Site Settings/,
  ]);

  // A grouped singleton keeps its usual editor URL
  await group.getByRole('treeitem', { name: /Introduction/ }).click();
  await expect(page).toHaveURL(/#\/collections\/_singletons\/entries\/intro$/);

  const editor = getEditor(page);
  const title = editor.getByRole('textbox', { name: 'Title' });

  await expect(title).toHaveValue('Hello');
  await title.fill('Welcome');
  await editor.getByRole('button', { name: 'Save' }).click();
  await expect.poll(async () => (await cms.readRepo())['data/intro.yml']).toBe('title: Welcome\n');

  // A grouped collection has its own entry list
  await page.goBack();
  await expect(editor).toBeHidden();
  await group.getByRole('treeitem', { name: /Team/ }).click();
  await expect(page).toHaveURL(/#\/collections\/team$/);
});
