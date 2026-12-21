import { selectText } from '../../fixtures/rich-text.js';
import { BASE_CONFIG, expect, test } from '../../fixtures/test.js';
import { expectFile, getEditor, saveEntry } from '../../fixtures/ui.js';

/**
 * @import { Locator, Page } from '@playwright/test';
 */

/**
 * A site with pages the CMS knows the paths of, and authors without pages.
 */
const CONFIG = {
  ...BASE_CONFIG,
  collections: [
    {
      ...BASE_CONFIG.collections[0],
      fields: [
        { name: 'title', label: 'Title', widget: 'string' },
        { name: 'body', label: 'Body', widget: 'richtext' },
      ],
    },
    {
      name: 'pages',
      label: 'Pages',
      folder: 'content/pages',
      preview_path: 'about-us/{{slug}}',
      fields: [{ name: 'title', label: 'Title', widget: 'string' }],
    },
    {
      name: 'authors',
      label: 'Authors',
      folder: 'content/authors',
      fields: [{ name: 'title', label: 'Title', widget: 'string' }],
    },
  ],
};

test.use({ config: CONFIG });

test.beforeEach(async ({ cms, page }) => {
  await cms.open();
  await cms.seed({
    'content/posts/first-post.md': '---\ntitle: First Post\n---\n\nRead our history here.\n',
    'content/pages/our-history.md': '---\ntitle: Our History\n---\n',
    'content/pages/our-community.md': '---\ntitle: Our Community\n---\n',
    'content/pages/staff-and-board-members.md': '---\ntitle: Staff & Board Members\n---\n',
    'content/authors/history-club.md': '---\ntitle: History Club\n---\n',
  });
  await cms.signIn();
  await page.getByRole('row', { name: /First Post/ }).click();
});

/**
 * Click the Link button, which opens the link editor for the selected text, or else the Insert Link
 * dialog.
 * @param {Page} page Page.
 * @returns {Promise<Locator>} URL field, which has the focus.
 */
const openURLField = async (page) => {
  const url = page.getByRole('combobox', { name: 'URL' });

  await getEditor(page).getByRole('button', { name: 'Link', exact: true }).click();
  await expect(url).toBeFocused();

  return url;
};

test('links the selected text to a page picked by its title', async ({ cms, page }) => {
  const editor = getEditor(page);

  await selectText(editor.getByRole('textbox', { name: 'Body' }), 'our history');

  const url = await openURLField(page);

  // Every page matches the path they share
  await url.pressSequentially('about');
  await expect(page.getByRole('option')).toHaveText([
    /Our Community\s*\/about-us\/our-community/,
    /Our History\s*\/about-us\/our-history/,
    /Staff & Board Members\s*\/about-us\/staff-and-board-members/,
  ]);
  // The author has no page
  await url.fill('history');
  await expect(page.getByRole('option')).toHaveText([/Our History/]);
  // The page whose title is being typed is picked without an arrow key
  await url.press('Enter');
  await expect(url).toHaveValue('/about-us/our-history');
  await url.press('Enter');
  await expect(url).toBeHidden();

  await saveEntry(editor);
  await expectFile(
    cms,
    'content/posts/first-post.md',
    '---\ntitle: First Post\n---\n\nRead [our history](/about-us/our-history) here.\n',
  );
});

test('dismisses the suggestions, the link editor and the entry editor in turn with Escape', async ({
  page,
}) => {
  const editor = getEditor(page);

  await selectText(editor.getByRole('textbox', { name: 'Body' }), 'our history');

  const url = await openURLField(page);

  await url.pressSequentially('about');
  await expect(page.getByRole('option')).toHaveCount(3);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('option')).toHaveCount(0);
  await expect(url).toHaveValue('about');
  await page.keyboard.press('Escape');
  await expect(url).toBeHidden();
  await expect(editor).toBeVisible();
  await expect(editor.getByRole('textbox', { name: 'Body' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(editor).toBeHidden();
});

test('dismisses the popup of a link and the emoji suggestions with Escape first', async ({
  page,
}) => {
  const editor = getEditor(page);
  const body = editor.getByRole('textbox', { name: 'Body' });

  await selectText(body, 'our history');

  const url = await openURLField(page);

  await url.fill('/our-history');
  await url.press('Enter');

  // The caret is still on the link, whose popup shows the URL
  const popup = page.getByRole('group', { name: 'Link' });

  await expect(popup.getByRole('link', { name: '/our-history' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(popup).toBeHidden();
  await expect(editor).toBeVisible();

  await body.press('ControlOrMeta+End');
  await page.keyboard.type(' :smi');
  await expect(page.getByRole('listbox')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('listbox')).toBeHidden();
  await expect(editor).toBeVisible();
});

test('links to the page whose title is being typed with the buttons too', async ({ cms, page }) => {
  const editor = getEditor(page);
  const body = editor.getByRole('textbox', { name: 'Body' });
  const highlighted = page.getByRole('option', { name: /Our History/ });

  // The link editor
  await selectText(body, 'our history');

  const url = await openURLField(page);

  await url.pressSequentially('history');
  await expect(highlighted).toHaveClass(/focused/);
  await page.getByRole('button', { name: 'Insert', exact: true }).click();
  await expect(url).toBeHidden();

  // The dialog, in the Markdown mode
  await editor.getByRole('button', { name: 'Edit in Markdown' }).click();
  await body.press('ControlOrMeta+End');
  await openURLField(page);
  await url.pressSequentially('history');
  await expect(highlighted).toHaveClass(/focused/);
  await page
    .getByRole('dialog', { name: 'Insert Link' })
    .getByRole('button', { name: 'Insert', exact: true })
    .click();
  await expect(url).toBeHidden();

  await saveEntry(editor);
  await expect
    .poll(async () => (await cms.readRepo())['content/posts/first-post.md'])
    .toMatch(
      /Read \[our history\]\(\/about-us\/our-history\) here\.\s*\[Our History\]\(\/about-us\/our-history\)/,
    );
});

test('accepts a URL that isn’t a page of the site', async ({ cms, page }) => {
  const editor = getEditor(page);

  await selectText(editor.getByRole('textbox', { name: 'Body' }), 'our history');

  const url = await openURLField(page);

  await url.pressSequentially('https://example.com/');
  await expect(page.getByRole('option')).toHaveCount(0);
  await url.press('Enter');
  await saveEntry(editor);
  await expectFile(
    cms,
    'content/posts/first-post.md',
    '---\ntitle: First Post\n---\n\nRead [our history](https://example.com/) here.\n',
  );
});

test.describe('with the `file` link format', () => {
  test.use({
    config: {
      ...CONFIG,
      field_defaults: { richtext: { link_format: 'file' } },
    },
  });

  test('links to the source file relative to the file being edited', async ({ cms, page }) => {
    const editor = getEditor(page);

    await selectText(editor.getByRole('textbox', { name: 'Body' }), 'our history');

    const url = await openURLField(page);

    await url.pressSequentially('our history');
    await url.press('Enter');
    await expect(url).toHaveValue('../pages/our-history.md');
    await url.press('Enter');
    await expect(url).toBeHidden();

    await saveEntry(editor);
    await expectFile(
      cms,
      'content/posts/first-post.md',
      '---\ntitle: First Post\n---\n\nRead [our history](../pages/our-history.md) here.\n',
    );
  });
});
