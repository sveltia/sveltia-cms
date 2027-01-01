import { WORKFLOW_CONFIG } from '../../fixtures/configs/workflow.js';
import { expect, test } from '../../fixtures/test.js';
import { confirmMarkingAsReady, getEditor, getEntryRows, saveEntry } from '../../fixtures/ui.js';

/**
 * @import { Locator, Page } from '@playwright/test';
 * @import { CMS } from '../../fixtures/test.js';
 */

/**
 * Pages in Ukrainian and English stored as regular files in nested folders, whose file name comes
 * from a field or else the title, and a list of products referring to them.
 * @see https://github.com/decaporg/decap-cms/issues/8168
 */
const OPTIONS = {
  i18n: { structure: 'multiple_files', locales: ['uk', 'en'], default_locale: 'uk' },
  collections: [
    {
      name: 'pages',
      label: 'Pages',
      label_singular: 'Page',
      folder: 'pages',
      create: true,
      i18n: true,
      slug: "{{fields.file_name | default('{{title}}')}}",
      nested: { depth: 3, subfolders: false },
      meta: { path: { widget: 'select', label: 'Category' } },
      preview_path: '{{slug}}',
      fields: [
        { name: 'title', label: 'Title', i18n: true },
        { name: 'file_name', label: 'File Name', required: false },
      ],
    },
    {
      name: 'products',
      label: 'Products',
      folder: 'products',
      fields: [
        { name: 'title', label: 'Title' },
        {
          name: 'page',
          label: 'Page',
          widget: 'relation',
          collection: 'pages',
          value_field: '{{slug}}',
          search_fields: ['title'],
          display_fields: ['title'],
        },
      ],
    },
  ],
};

/** Repository files. */
const FILES = {
  'pages/tools/drill.uk.md': '---\ntitle: Дриль\n---\n',
  'pages/tools/drill.en.md': '---\ntitle: Drill\n---\n',
  'pages/tools/saw.uk.md': '---\ntitle: Пила\n---\n',
  'pages/tools/saw.en.md': '---\ntitle: Saw\n---\n',
  'pages/garden/rake.uk.md': '---\ntitle: Граблі\n---\n',
  'pages/garden/rake.en.md': '---\ntitle: Rake\n---\n',
  'products/x100.md': '---\ntitle: X100\npage: tools/drill\n---\n',
};

/**
 * Open the drill page from the list of its folder.
 * @param {Page} page Page.
 * @param {string} [folder] Folder name in the default locale.
 * @returns {Promise<Locator>} Content editor.
 */
const openDrill = async (page, folder = 'tools') => {
  await page.getByRole('tree', { name: 'Collection List' }).getByText(folder).click();
  await getEntryRows(page).filter({ hasText: 'Дриль' }).click();

  const editor = getEditor(page);

  await expect(editor.getByRole('button', { name: 'Parent Folder' }).first()).toContainText(folder);

  return editor;
};

/**
 * Start editing the name of the open entry in the Slug panel.
 * @param {CMS} cms CMS.
 * @param {Page} page Page.
 * @param {string} [locale] Label of the locale to edit the slug in, if the slugs are localized.
 * @returns {Promise<Locator>} Slug panel, or the part of it for the locale.
 */
const startEditingSlug = async (cms, page, locale) => {
  await cms.chooseMenuItem(
    page.getByRole('button', { name: 'Show Editor Options' }),
    page.getByRole('menuitem', { name: 'Edit Slug' }),
  );

  const slugPanel = page.getByRole('group', { name: 'Slug', exact: true });
  const panel = locale ? slugPanel.getByRole('group', { name: locale }) : slugPanel;

  await panel.getByRole('button', { name: 'Edit Slug' }).click();

  return panel;
};

/**
 * Give the open entry another name in the Slug panel.
 * @param {CMS} cms CMS.
 * @param {Page} page Page.
 * @param {string} name Name.
 * @param {string} [locale] Label of the locale to rename the file of, if the slugs are localized.
 */
const rename = async (cms, page, name, locale) => {
  const panel = await startEditingSlug(cms, page, locale);
  const textbox = panel.getByRole('textbox', { name: locale ?? 'Slug' });

  await textbox.fill(name);
  await textbox.press('Enter');
  await expect(panel.getByText(name, { exact: true })).toBeVisible();
};

/**
 * Save the open entry to its pull request, and wait for the entry list.
 * @param {Page} page Page.
 */
const saveDraft = async (page) => {
  const editor = getEditor(page);

  await editor.getByRole('button', { name: 'Save' }).click();
  await page
    .getByRole('alertdialog', { name: 'Send for Review' })
    .getByRole('button', { name: 'Later' })
    .click();
  await expect(editor).toBeHidden();
};

test.describe('without Editorial Workflow', () => {
  test.use({
    config: { backend: { name: 'test-repo' }, media_folder: 'static/images', ...OPTIONS },
  });

  test.beforeEach(async ({ cms }) => {
    await cms.start(FILES);
  });

  test('renames the files of every locale, keeping the folder', async ({ cms, page }) => {
    const editor = await openDrill(page);

    await rename(cms, page, 'power-drill');
    await saveEntry(editor);

    // Every reference and alias follows
    await expect
      .poll(async () => {
        const files = await cms.readRepo();

        return Object.fromEntries(
          Object.entries(files).filter(([path]) => /drill|products/.test(path)),
        );
      })
      .toEqual({
        'pages/tools/power-drill.uk.md':
          "---\naliases:\n  - /tools/drill\ntitle: Дриль\nfile_name: ''\n---\n",
        'pages/tools/power-drill.en.md': '---\naliases:\n  - /tools/drill\ntitle: Drill\n---\n',
        'products/x100.md': '---\ntitle: X100\npage: tools/power-drill\n---\n',
      });

    // The renamed page can be renamed again
    await openDrill(page);
    await rename(cms, page, 'drill');
    await saveEntry(editor);
    await expect
      .poll(async () =>
        Object.keys(await cms.readRepo())
          .filter((path) => path.includes('drill'))
          .sort(),
      )
      .toEqual(['pages/tools/drill.en.md', 'pages/tools/drill.uk.md']);
  });

  test('refuses a name taken in the same folder, but not in another one', async ({ cms, page }) => {
    await openDrill(page);

    const panel = await startEditingSlug(cms, page);
    const textbox = panel.getByRole('textbox', { name: 'Slug' });

    await expect(textbox).toHaveValue('drill');
    await textbox.fill('saw');
    await expect(panel.getByText('This slug is used for another entry.')).toBeVisible();
    await textbox.fill('rake');
    await expect(panel.getByText('This slug is used for another entry.')).toBeHidden();
  });

  test('renames and moves an entry in the same save', async ({ cms, page }) => {
    const editor = await openDrill(page);

    await rename(cms, page, 'hoe');
    await editor.getByRole('button', { name: 'Parent Folder' }).first().click();
    await page
      .locator('dialog.modal:not([inert])')
      .getByRole('tree', { name: 'Parent Folder' })
      .getByText('garden', { exact: true })
      .click();
    await saveEntry(editor);

    await expect
      .poll(async () =>
        Object.keys(await cms.readRepo())
          .filter((path) => path.startsWith('pages/'))
          .sort(),
      )
      .toEqual([
        'pages/garden/hoe.en.md',
        'pages/garden/hoe.uk.md',
        'pages/garden/rake.en.md',
        'pages/garden/rake.uk.md',
        'pages/tools/saw.en.md',
        'pages/tools/saw.uk.md',
      ]);
  });
});

test.describe('with Editorial Workflow', () => {
  test.use({ config: { ...WORKFLOW_CONFIG, ...OPTIONS } });

  test.beforeEach(async ({ cms, github, page }) => {
    github.commit(FILES);
    await cms.open();
    await openDrill(page);
    await rename(cms, page, 'power-drill');
    await saveDraft(page);
    // The draft is read back from the pull request
    await page.reload();
  });

  test('saves and publishes a renamed draft after a reload', async ({ cms, github, page }) => {
    const [pullRequest] = github.pullRequests;
    const { head } = pullRequest;

    expect(github.readFile('pages/tools/power-drill.uk.md', head)).toContain('title: Дриль');
    expect(github.readFile('pages/tools/power-drill.en.md', head)).toContain('title: Drill');
    expect(github.readFile('pages/tools/drill.uk.md', head)).toBeUndefined();
    expect(github.readFile('pages/tools/drill.en.md', head)).toBeUndefined();
    expect(github.readFile('products/x100.md', head)).toContain('page: tools/power-drill');
    // Nothing is published yet
    expect(github.readFile('pages/tools/drill.uk.md')).toBe(FILES['pages/tools/drill.uk.md']);

    const editor = await openDrill(page);

    await editor.getByRole('textbox', { name: 'Title' }).first().fill('Дриль X');
    await saveDraft(page);
    expect(github.readFile('pages/tools/power-drill.uk.md', head)).toContain('title: Дриль X');
    expect(github.pullRequests).toHaveLength(1);

    await openDrill(page);
    await cms.chooseMenuItem(
      page.getByRole('button', { name: /Status: .*Draft/ }),
      page.getByRole('menuitem', { name: 'Mark as Ready' }),
    );
    await confirmMarkingAsReady(page, 'products/x100.md');
    await page.getByRole('button', { name: 'Publish Entry' }).click();
    await page
      .getByRole('alertdialog', { name: 'Publish Entry' })
      .getByRole('button', { name: 'Publish', exact: true })
      .click();

    await expect.poll(() => pullRequest.state).toBe('merged');
    expect(github.readFile('pages/tools/power-drill.uk.md')).toContain('title: Дриль X');
    expect(github.readFile('pages/tools/power-drill.en.md')).toContain('title: Drill');
    expect(github.readFile('pages/tools/drill.uk.md')).toBeUndefined();
    expect(github.readFile('pages/tools/drill.en.md')).toBeUndefined();
    expect(github.readFile('products/x100.md')).toContain('page: tools/power-drill');
  });

  test('opens the renamed draft at the old URL', async ({ github, page }) => {
    const [{ head }] = github.pullRequests;

    await page.evaluate(() => {
      window.location.hash = '#/collections/pages/entries/tools/drill';
    });
    await page.reload();

    const title = getEditor(page).getByRole('textbox', { name: 'Title' }).first();

    await expect(title).toHaveValue('Дриль');
    await title.fill('Дриль X');
    await saveDraft(page);

    expect(github.readFile('pages/tools/power-drill.uk.md', head)).toContain('title: Дриль X');
    expect(github.readFile('pages/tools/drill.uk.md', head)).toBeUndefined();
    expect(github.pullRequests).toHaveLength(1);
  });

  test('gives the published name back to a renamed draft', async ({ cms, github, page }) => {
    const [{ head }] = github.pullRequests;

    await openDrill(page);
    // The published files are still there, but they’re the entry’s own
    await rename(cms, page, 'drill');
    await saveDraft(page);

    expect(github.readFile('pages/tools/drill.uk.md', head)).toContain('title: Дриль');
    expect(github.readFile('pages/tools/drill.en.md', head)).toContain('title: Drill');
    expect(github.readFile('pages/tools/power-drill.uk.md', head)).toBeUndefined();
    expect(github.pullRequests).toHaveLength(1);
  });
});

test.describe('with Editorial Workflow and localized slugs', () => {
  const [pages] = OPTIONS.collections;

  test.use({
    config: {
      ...WORKFLOW_CONFIG,
      ...OPTIONS,
      collections: [{ ...pages, slug: '{{title | localize}}', preview_path: undefined }],
    },
  });

  test('renames the file of one locale only', async ({ cms, github, page }) => {
    github.commit({
      'pages/instrumenty/dryl.uk.md':
        "---\ntranslationKey: instrumenty/dryl\ntitle: Дриль\nfile_name: ''\n---\n",
      'pages/tools/drill.en.md': '---\ntranslationKey: instrumenty/dryl\ntitle: Drill\n---\n',
    });
    await cms.open();

    const editor = await openDrill(page, 'instrumenty');

    await rename(cms, page, 'power-drill', 'English');
    await saveDraft(page);

    const [{ head }] = github.pullRequests;

    expect(github.readFile('pages/tools/power-drill.en.md', head)).toContain('title: Drill');
    expect(github.readFile('pages/tools/drill.en.md', head)).toBeUndefined();

    // Read back from the pull request, which only has the English file, the entry keeps its name
    await page.reload();
    await openDrill(page, 'instrumenty');
    await editor.getByRole('textbox', { name: 'Title' }).first().fill('Дриль X');
    await saveDraft(page);

    expect(github.readFile('pages/instrumenty/dryl.uk.md', head)).toContain('title: Дриль X');
    expect(github.readFile('pages/instrumenty/power-drill.uk.md', head)).toBeUndefined();
    expect(github.readFile('pages/tools/power-drill.en.md', head)).toContain('title: Drill');
    expect(github.pullRequests).toHaveLength(1);
  });
});
