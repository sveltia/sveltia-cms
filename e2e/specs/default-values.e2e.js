import { addScripts, BASE_CONFIG, expect, test } from '../fixtures/test.js';
import { getEditor, saveEntry } from '../fixtures/ui.js';

const CONFIG = {
  ...BASE_CONFIG,
  collections: [
    {
      ...BASE_CONFIG.collections[0],
      fields: [
        { name: 'title', label: 'Title' },
        { name: 'team', label: 'Team', default: 'none' },
        { name: 'body', label: 'Body', widget: 'text' },
      ],
    },
  ],
};

/**
 * Provider giving the values asynchronously, held back until the test calls `releaseValues()`.
 */
const SCRIPT = `
  const gate = new Promise((resolve) => { window.releaseValues = resolve; });

  CMS.registerDefaultValueProvider({
    collection: 'posts',
    getValues: async ({ getEntries }) => {
      await gate;

      return { title: 'Post ' + ((await getEntries('posts')).length + 1), team: 'editorial' };
    },
  });
`;

test.describe('CMS.registerDefaultValueProvider()', () => {
  test.use({ config: CONFIG });

  test.beforeEach(async ({ cms, page }) => {
    await addScripts(page, { after: SCRIPT });
    await cms.open();
    await cms.signIn();
  });

  test('prefills a new entry once ready, and saves the values', async ({ cms, page }) => {
    await page.getByRole('button', { name: 'Create New Entry' }).first().click();

    const editor = getEditor(page);

    await expect(editor.getByText('Loading entry…')).toBeVisible();
    await expect(editor.getByRole('textbox', { name: 'Title' })).toHaveCount(0);
    await page.evaluate(() => /** @type {any} */ (window).releaseValues());
    await expect(editor.getByRole('textbox', { name: 'Title' })).toHaveValue('Post 1');
    await expect(editor.getByRole('textbox', { name: 'Team' })).toHaveValue('editorial');

    await editor.getByRole('textbox', { name: 'Body' }).fill('Hello');
    await saveEntry(editor);
    await expect
      .poll(async () => (await cms.readRepo())['content/posts/post-1.md'])
      .toBe('---\ntitle: Post 1\nteam: editorial\n---\n\nHello\n');
  });

  test('lets a value in the URL win', async ({ page }) => {
    await page.evaluate(() => {
      /** @type {any} */ (window).releaseValues();
      window.location.hash = '#/collections/posts/new?team=design';
    });

    const editor = getEditor(page);

    await expect(editor.getByRole('textbox', { name: 'Title' })).toHaveValue('Post 1');
    await expect(editor.getByRole('textbox', { name: 'Team' })).toHaveValue('design');
  });

  test('doesn’t open the draft after it’s left while loading', async ({ page }) => {
    await page.getByRole('button', { name: 'Create New Entry' }).first().click();

    const editor = getEditor(page);

    await expect(editor.getByText('Loading entry…')).toBeVisible();
    await editor.getByRole('button', { name: 'Cancel Editing' }).click();
    await expect(editor).toHaveCount(0);
    await page.evaluate(() => /** @type {any} */ (window).releaseValues());
    await expect(page.getByRole('button', { name: 'Create New Entry' }).first()).toBeVisible();
    await expect(editor).toHaveCount(0);
  });
});
