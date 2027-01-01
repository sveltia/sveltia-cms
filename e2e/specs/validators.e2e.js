import { WORKFLOW_CONFIG } from '../fixtures/configs/workflow.js';
import { addScripts, BASE_CONFIG, expect, test } from '../fixtures/test.js';
import { getEditor, saveEntry } from '../fixtures/ui.js';

/**
 * @import { Locator, Page } from '@playwright/test';
 */

/**
 * Validator comparing two fields, checking the whole entry, and going over the title asynchronously
 * the way one asking an API does.
 */
const SCRIPT = `
  CMS.registerValidator({
    collection: 'posts',
    validate: async ({ data, isNew }) => {
      await new Promise((resolve) => { setTimeout(resolve, 50); });

      const errors = {};

      if (data.title && data.title === data.body) {
        errors.body = 'The body repeats the title';
      }

      if (isNew && /untitled/i.test(data.title)) {
        errors[''] = 'Give the post a real title';
      }

      return errors;
    },
  });
`;

/**
 * Start a new post and fill it in.
 * @param {Page} page Page.
 * @param {object} values Values.
 * @param {string} values.title Title.
 * @param {string} values.body Body.
 * @returns {Promise<Locator>} Content editor.
 */
const createPost = async (page, { title, body }) => {
  await page.getByRole('button', { name: 'Create New Entry' }).first().click();

  const editor = getEditor(page);

  await editor.getByRole('textbox', { name: 'Title' }).fill(title);
  await editor.getByRole('textbox', { name: 'Body' }).fill(body);

  return editor;
};

test.describe('CMS.registerValidator()', () => {
  test.use({ config: BASE_CONFIG });

  test.beforeEach(async ({ cms, page }) => {
    await addScripts(page, { after: SCRIPT });
    await cms.open();
    await cms.signIn();
  });

  test('blocks a save, until an edit to another field clears the error', async ({ cms, page }) => {
    const editor = await createPost(page, { title: 'Hello', body: 'Hello' });
    const error = editor.getByRole('alert').getByText('The body repeats the title');

    await editor.getByRole('button', { name: 'Save' }).click();
    await expect(error).toBeVisible();
    expect(await cms.readRepo()).not.toHaveProperty(['content/posts/hello.md']);

    // The error is on the body, while it’s the title that is changed
    await editor.getByRole('textbox', { name: 'Title' }).fill('Hello Again');
    await expect(error).toBeHidden();
    await saveEntry(editor);
    await expect
      .poll(async () => (await cms.readRepo())['content/posts/hello-again.md'])
      .toBe('---\ntitle: Hello Again\n---\n\nHello\n');
  });

  test('says what’s wrong with the whole entry', async ({ cms, page }) => {
    const editor = await createPost(page, { title: 'Untitled', body: 'Hello' });

    await editor.getByRole('button', { name: 'Save' }).click();

    const toast = page.getByRole('alert').filter({ hasText: 'Give the post a real title' }).first();

    await expect(toast).toBeVisible();
    await page.getByRole('button', { name: 'Show Errors' }).click();
    await expect(
      page
        .getByRole('group', { name: 'Validation', exact: true })
        .getByText('Give the post a real title'),
    ).toBeVisible();
    expect(await cms.readRepo()).not.toHaveProperty(['content/posts/untitled.md']);
  });
});

test.describe('CMS.registerValidator() with Editorial Workflow', () => {
  test.use({ config: WORKFLOW_CONFIG });

  test('lets a draft be saved, but not be handed over for review', async ({
    cms,
    github,
    page,
  }) => {
    await addScripts(page, { after: SCRIPT });
    await cms.open();

    const editor = await createPost(page, { title: 'Hello', body: 'Hello' });

    // The draft is saved as it stands, without the offer to send it for review
    await editor.getByRole('button', { name: 'Save' }).click();
    await page.getByRole('row', { name: /Hello/ }).click();
    await expect(editor.getByRole('textbox', { name: 'Title' })).toHaveValue('Hello');
    await expect(page.getByRole('alertdialog', { name: 'Send for Review' })).toHaveCount(0);
    expect(github.pullRequests).toMatchObject([{ labels: ['sveltia-cms/draft'] }]);

    await cms.chooseMenuItem(
      page.getByRole('button', { name: /Status: .*Draft/ }),
      page.getByRole('menuitem', { name: 'Send for Review' }),
    );
    await expect(editor.getByText('The body repeats the title').first()).toBeVisible();
    await expect(
      page.getByText('Please correct them before changing the status.').first(),
    ).toBeVisible();
    expect(github.pullRequests).toMatchObject([{ labels: ['sveltia-cms/draft'] }]);
  });
});
