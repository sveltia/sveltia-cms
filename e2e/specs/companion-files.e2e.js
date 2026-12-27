import { parse } from 'yaml';

import { BASE_CONFIG, expect, test } from '../fixtures/test.js';
import { getEditor, getEntryRows, saveEntry } from '../fixtures/ui.js';

test.use({
  config: {
    ...BASE_CONFIG,
    i18n: { structure: 'multiple_files', locales: ['en', 'fr'] },
    collections: [
      {
        name: 'applications',
        label: 'Applications',
        label_singular: 'Application',
        folder: 'content/applications',
        create: true,
        path: '{{slug}}/index',
        i18n: true,
        fields: [{ name: 'title', label: 'Title', i18n: true }],
        companion_files: [
          {
            name: 'validity',
            label: 'Validity',
            path: '{{slug}}/validity',
            format: 'yaml',
            extension: 'yaml',
            fields: [
              { name: 'office', label: 'Office' },
              { name: 'note', label: 'Note', required: false },
            ],
          },
        ],
      },
    ],
  },
});

const FILES = {
  'content/applications/first/index.en.md': '---\ntitle: First\n---\n',
  'content/applications/first/index.fr.md': '---\ntitle: Premier\n---\n',
  'content/applications/first/validity.yaml': 'office: Geneva\n',
};

test('a companion file is edited in a tab of its own and saved alone', async ({ cms, page }) => {
  await cms.start(FILES);
  await getEntryRows(page).filter({ hasText: 'First' }).click();

  const editor = getEditor(page);
  const mainTab = editor.getByRole('tab', { name: 'Application' });
  const validityTab = editor.getByRole('tab', { name: 'Validity' });
  const title = editor.getByRole('textbox', { name: 'Title' });
  const office = editor.getByRole('textbox', { name: 'Office' });

  await expect(mainTab).toHaveAttribute('aria-selected', 'true');
  await expect(title).toHaveValue('First');
  await expect(editor.getByRole('radio', { name: 'French' })).not.toHaveCount(0);

  await validityTab.click();
  await expect(office).toHaveValue('Geneva');
  // The companion file isn’t localized, and has no preview
  await expect(editor.getByRole('radio', { name: 'French' })).toHaveCount(0);
  await expect(editor.getByRole('group', { name: /Preview/ })).toHaveCount(0);
  await expect(title).toHaveCount(0);

  await office.click();
  await page.keyboard.press('End');
  await page.keyboard.type(' 2');
  await expect(office).toHaveValue('Geneva 2');

  // What was typed is still there after showing the other tab
  await mainTab.click();
  await expect(title).toHaveValue('First');
  await validityTab.click();
  await expect(office).toHaveValue('Geneva 2');

  await editor.getByRole('button', { name: 'Save' }).click();
  await expect(editor).toBeHidden();

  const files = await cms.readRepo();

  expect(parse(files['content/applications/first/validity.yaml'])).toMatchObject({
    office: 'Geneva 2',
  });
  expect(files['content/applications/first/index.en.md']).toBe(
    FILES['content/applications/first/index.en.md'],
  );
});

test('a new entry is saved with all of its files', async ({ cms, page }) => {
  await cms.start(FILES);
  await page.getByRole('button', { name: 'Create New Entry' }).first().click();

  const editor = getEditor(page);
  const validityTab = editor.getByRole('tab', { name: /^Validity/ });
  const title = editor.getByRole('textbox', { name: 'Title' });

  await title.click();
  await page.keyboard.type('Second');
  await editor
    .getByRole('group', { name: /Preview/ })
    .getByRole('radio', { name: 'French' })
    .click();
  await editor
    .getByRole('group', { name: /Edit.*French/ })
    .getByRole('textbox', { name: 'Title' })
    .fill('Deuxième');

  // The required field of the companion file is empty, so its tab is shown with the error
  await editor.getByRole('button', { name: 'Save' }).click();
  await expect(validityTab).toHaveAttribute('aria-selected', 'true');
  await expect(validityTab).toHaveAccessibleName(/error/);
  expect(await cms.readRepo()).not.toHaveProperty(['content/applications/second/index.en.md']);

  const office = editor.getByRole('textbox', { name: 'Office' });

  await office.click();
  await page.keyboard.type('Bern');
  await expect(office).toHaveValue('Bern');
  await editor.getByRole('button', { name: 'Save' }).click();
  await expect(editor).toBeHidden();

  const files = await cms.readRepo();

  expect(files).toHaveProperty(['content/applications/second/index.en.md']);
  expect(files).toHaveProperty(['content/applications/second/index.fr.md']);
  expect(parse(files['content/applications/second/validity.yaml'])).toMatchObject({
    office: 'Bern',
  });
});

test('a missing companion file is only created once its tab is edited', async ({ cms, page }) => {
  await cms.start({ 'content/applications/first/index.en.md': '---\ntitle: First\n---\n' });
  await getEntryRows(page).filter({ hasText: 'First' }).click();

  const editor = getEditor(page);
  const title = editor.getByRole('textbox', { name: 'Title' });

  await title.click();
  await page.keyboard.press('End');
  await page.keyboard.type(' Edited');
  await editor.getByRole('button', { name: 'Save' }).click();
  await expect(editor).toBeHidden();
  expect(await cms.readRepo()).not.toHaveProperty(['content/applications/first/validity.yaml']);

  await getEntryRows(page).filter({ hasText: 'First Edited' }).click();
  await editor.getByRole('tab', { name: 'Validity' }).click();
  await editor.getByRole('textbox', { name: 'Office' }).click();
  await page.keyboard.type('Basel');
  await editor.getByRole('button', { name: 'Save' }).click();
  await expect(editor).toBeHidden();
  expect(parse((await cms.readRepo())['content/applications/first/validity.yaml'])).toMatchObject({
    office: 'Basel',
  });
});

test('renaming an entry moves every file', async ({ cms, page }) => {
  await cms.start(FILES);
  await getEntryRows(page).filter({ hasText: 'First' }).click();

  const editor = getEditor(page);

  await cms.chooseMenuItem(
    page.getByRole('button', { name: 'Show Editor Options' }),
    page.getByRole('menuitem', { name: 'Edit Slug' }),
  );

  const panel = page.getByRole('group', { name: 'Slug', exact: true });

  await panel.getByRole('button', { name: 'Edit Slug' }).click();
  await panel.getByRole('textbox', { name: 'Slug' }).fill('renamed');
  await panel.getByRole('textbox', { name: 'Slug' }).press('Enter');
  await expect(panel.getByText('renamed', { exact: true })).toBeVisible();
  await saveEntry(editor);

  const files = await cms.readRepo();

  expect(
    Object.keys(files)
      .filter((path) => path.startsWith('content/'))
      .sort(),
  ).toEqual([
    'content/applications/renamed/index.en.md',
    'content/applications/renamed/index.fr.md',
    'content/applications/renamed/validity.yaml',
  ]);
  expect(files['content/applications/renamed/validity.yaml']).toContain('office: Geneva');
});

test('deleting an entry deletes every file', async ({ cms, page }) => {
  await cms.start(FILES);
  await getEntryRows(page).filter({ hasText: 'First' }).click();
  await getEditor(page).getByRole('button', { name: 'Show Editor Options' }).click();
  await page.getByRole('menuitem', { name: 'Delete Entry' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();

  await expect
    .poll(async () =>
      Object.keys(await cms.readRepo()).filter((path) => path.startsWith('content/')),
    )
    .toEqual([]);
});

test('duplicating an entry copies every file', async ({ cms, page }) => {
  await cms.start(FILES);
  await getEntryRows(page).filter({ hasText: 'First' }).click();

  const editor = getEditor(page);

  await editor.getByRole('button', { name: 'Show Editor Options' }).click();
  await page.getByRole('menuitem', { name: 'Duplicate Entry' }).click();

  const title = editor.getByRole('textbox', { name: 'Title' });

  await editor.getByRole('tab', { name: 'Validity' }).click();
  await expect(editor.getByRole('textbox', { name: 'Office' })).toHaveValue('Geneva');
  await editor.getByRole('tab', { name: 'Application' }).click();
  await title.fill('Copy');
  await saveEntry(editor);

  const files = await cms.readRepo();

  expect(parse(files['content/applications/copy/validity.yaml'])).toMatchObject({
    office: 'Geneva',
  });
  expect(files).toHaveProperty(['content/applications/copy/index.fr.md']);
  expect(files['content/applications/first/validity.yaml']).toBe(
    FILES['content/applications/first/validity.yaml'],
  );
});

test('an unsaved edit of a companion file alone is restored', async ({ cms, page }) => {
  await cms.start(FILES);
  await getEntryRows(page).filter({ hasText: 'First' }).click();

  const editor = getEditor(page);
  const validityTab = editor.getByRole('tab', { name: 'Validity' });
  const office = editor.getByRole('textbox', { name: 'Office' });

  await validityTab.click();
  await office.fill('Lausanne');
  // The draft is backed up 500 ms after the last change
  await page.waitForTimeout(1000);
  await editor.getByRole('button', { name: 'Cancel Editing' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Draft backup saved.' })).toBeVisible();

  await page.goto(page.url().split('#')[0]);
  // The unsaved draft is listed above the saved entry, and either opens it
  await getEntryRows(page).filter({ hasText: 'First' }).last().click();
  await page
    .getByRole('alertdialog', { name: 'Restore Draft' })
    .getByRole('button', { name: 'Restore' })
    .click();
  await validityTab.click();
  await expect(office).toHaveValue('Lausanne');
  await saveEntry(editor);
  expect(parse((await cms.readRepo())['content/applications/first/validity.yaml'])).toMatchObject({
    office: 'Lausanne',
  });
});
