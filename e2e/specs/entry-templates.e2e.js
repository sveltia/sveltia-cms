import { BASE_CONFIG, expect, test } from '../fixtures/test.js';
import { getEditor } from '../fixtures/ui.js';

const TEMPLATES_DIR = '.sveltia/templates/posts';

const review = JSON.stringify({
  label: 'Review',
  content: { _default: { title: 'Review: {{title}}', body: 'What we liked.' } },
});

const interview = JSON.stringify({
  label: 'Interview',
  content: { _default: { body: 'Questions and answers.' } },
});

test.describe('without a default template', () => {
  test.beforeEach(async ({ cms }) => {
    await cms.open();
    await cms.seed({
      'content/posts/hello.md': '---\ntitle: Hello\n---\n\nHow are you?\n',
      [`${TEMPLATES_DIR}/review.json`]: review,
      [`${TEMPLATES_DIR}/interview.json`]: interview,
    });
    await cms.signIn();
  });

  test('saves an entry started from a template', async ({ cms, page }) => {
    await page.getByRole('button', { name: 'More Options' }).first().click();
    await page.getByRole('menuitem', { name: 'Review' }).click();

    const editor = getEditor(page);

    await expect(editor.getByRole('textbox', { name: 'Title' })).toHaveValue('Review: {{title}}');
    await editor.getByRole('textbox', { name: 'Title' }).fill('A great book');
    await editor.getByRole('button', { name: 'Save' }).click();

    await expect
      .poll(async () => (await cms.readRepo())['content/posts/a-great-book.md'])
      .toBe('---\ntitle: A great book\n---\n\nWhat we liked.\n');
  });
});

test.describe('with a default template', () => {
  test.use({
    config: {
      ...BASE_CONFIG,
      collections: [{ ...BASE_CONFIG.collections[0], default_template: 'review' }],
    },
  });

  test.beforeEach(async ({ cms }) => {
    await cms.open();
    await cms.seed({
      'content/posts/hello.md': '---\ntitle: Hello\n---\n\nHow are you?\n',
      [`${TEMPLATES_DIR}/review.json`]: review,
    });
    await cms.signIn();
  });

  test('opens the default template, unless a blank entry is picked', async ({ page }) => {
    const editor = getEditor(page);
    const body = editor.getByRole('textbox', { name: 'Body' });

    await page.getByRole('button', { name: 'Create New Entry' }).first().click();
    await expect(body).toHaveValue('What we liked.');

    await page.evaluate(() => {
      window.location.hash = '#/collections/posts';
    });
    await page.getByRole('button', { name: 'More Options' }).first().click();
    await page.getByRole('menuitem', { name: 'Blank Entry' }).click();
    await expect(body).toHaveValue('');
  });
});

test.describe('with i18n', () => {
  test.use({
    config: {
      ...BASE_CONFIG,
      i18n: { structure: 'multiple_files', locales: ['en', 'fr'] },
      collections: [
        {
          ...BASE_CONFIG.collections[0],
          i18n: true,
          default_template: 'greeting',
          fields: [
            { name: 'title', label: 'Title', i18n: true },
            { name: 'body', label: 'Body', widget: 'text', i18n: 'duplicate' },
          ],
        },
      ],
    },
  });

  test.beforeEach(async ({ cms }) => {
    await cms.open();
    await cms.seed({
      [`${TEMPLATES_DIR}/greeting.json`]: JSON.stringify({
        content: { en: { title: 'Hello', body: 'Shared text' }, fr: { title: 'Bonjour' } },
      }),
    });
    await cms.signIn();
  });

  test('fills every locale', async ({ cms, page }) => {
    await page.getByRole('button', { name: 'Create New Entry' }).first().click();

    const editor = getEditor(page);

    await editor.getByRole('button', { name: 'Save' }).click();

    await expect
      .poll(async () => {
        const files = await cms.readRepo();

        return [files['content/posts/hello.en.md'], files['content/posts/hello.fr.md']];
      })
      .toEqual([
        '---\ntitle: Hello\n---\n\nShared text\n',
        '---\ntitle: Bonjour\n---\n\nShared text\n',
      ]);
  });
});

test.describe('managing templates', () => {
  test.beforeEach(async ({ cms }) => {
    await cms.open();
    await cms.seed({
      'content/posts/hello.md': '---\ntitle: Hello\n---\n\nHow are you?\n',
      [`${TEMPLATES_DIR}/interview.json`]: interview,
    });
    await cms.signIn();
  });

  /**
   * Read the templates in the repository.
   * @param {import('../fixtures/test.js').CMS} cms CMS fixture.
   * @returns {Promise<any[]>} Parsed template files.
   */
  const readTemplates = async (cms) =>
    Object.entries(await cms.readRepo())
      .filter(([path]) => path.startsWith(`${TEMPLATES_DIR}/`))
      .map(([, text]) => JSON.parse(text));

  /**
   * Save the open entry as a template.
   * @param {import('@playwright/test').Page} page Page.
   * @param {string} name Template name.
   * @param {string} okLabel Label of the OK button.
   */
  const saveAsTemplate = async (page, name, okLabel) => {
    await page.getByRole('button', { name: 'Show Editor Options' }).click();
    await page.getByRole('menuitem', { name: 'Save as Template…' }).click();

    const dialog = page.getByRole('dialog', { name: 'Save as Template' });

    await dialog.getByRole('textbox', { name: 'Template Name' }).fill(name);
    await dialog.getByRole('button', { name: okLabel }).click();
    await expect(dialog).toBeHidden();
  };

  test('saves an open entry as a template, then replaces it', async ({ cms, page }) => {
    await page.getByRole('button', { name: 'Create New Entry' }).first().click();

    const title = getEditor(page).getByRole('textbox', { name: 'Title' });

    await title.fill('Weekly notes');
    await saveAsTemplate(page, 'Weekly', 'Save');

    await expect
      .poll(async () => (await readTemplates(cms)).find(({ label }) => label === 'Weekly')?.content)
      .toMatchObject({ _default: { title: 'Weekly notes' } });
    // The entry itself isn’t saved
    expect(Object.keys(await cms.readRepo())).not.toContain('content/posts/weekly-notes.md');

    await title.fill('Weekly notes, revised');
    await saveAsTemplate(page, 'weekly', 'Replace');

    await expect
      .poll(async () =>
        (await readTemplates(cms))
          .filter(({ label }) => label.toLowerCase() === 'weekly')
          .map(({ content }) => content._default.title),
      )
      .toEqual(['Weekly notes, revised']);

    await page.evaluate(() => {
      window.location.hash = '#/collections/posts';
    });
    await page.getByRole('button', { name: 'More Options' }).first().click();
    await page.getByRole('menuitem', { name: 'weekly' }).click();
    await expect(getEditor(page).getByRole('textbox', { name: 'Title' })).toHaveValue(
      'Weekly notes, revised',
    );
  });

  test('renames and deletes a template', async ({ cms, page }) => {
    await page.getByRole('button', { name: 'More Options' }).first().click();
    await page.getByRole('menuitem', { name: 'Manage Templates…' }).click();

    const dialog = page.getByRole('dialog', { name: 'Manage Templates' });

    await dialog.getByRole('button', { name: /^Rename/ }).click();

    const renameDialog = page.getByRole('dialog', { name: /^Rename / });

    await renameDialog.getByRole('textbox', { name: 'Template Name' }).fill('Q&A');
    await renameDialog.getByRole('button', { name: 'Rename' }).click();

    await expect
      .poll(async () => (await readTemplates(cms)).map(({ label }) => label))
      .toEqual(['Q&A']);

    await dialog.getByRole('button', { name: /^Delete/ }).click();
    await page
      .getByRole('alertdialog', { name: 'Delete Template' })
      .getByRole('button', { name: 'Delete' })
      .click();

    await expect(dialog.getByText('There are no templates.')).toBeVisible();
    await expect.poll(async () => readTemplates(cms)).toEqual([]);
  });
});
