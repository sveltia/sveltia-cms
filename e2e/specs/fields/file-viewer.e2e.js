import { expect, test } from '../../fixtures/test.js';
import { getEditor, getField, openEntry, saveEntry } from '../../fixtures/ui.js';

/**
 * Notes with a File field.
 */
const CONFIG = {
  backend: { name: 'test-repo' },
  media_folder: 'static/uploads',
  public_folder: '/uploads',
  collections: [
    {
      name: 'notes',
      label: 'Notes',
      label_singular: 'Note',
      folder: 'content/notes',
      create: true,
      fields: [
        { name: 'title', label: 'Title' },
        { name: 'document', label: 'Document', widget: 'file', required: false },
      ],
    },
  ],
};

/** A minimal PDF file, which the CMS stores as is. */
const PDF = Buffer.from('%PDF-1.4\n%%EOF\n');

test.use({ config: CONFIG });

test.beforeEach(async ({ cms }) => {
  await cms.open();
  await cms.seed({
    'static/uploads/report.pdf': PDF,
    'content/notes/memo.md': '---\ntitle: Memo\ndocument: /uploads/report.pdf\n---\n',
  });
  await cms.signIn();
});

test('opens a saved file and an unsaved one over the editor', async ({ cms, page }) => {
  const editor = await openEntry(page, 'Memo');
  const field = getField(editor, 'Document', { exact: true });
  const savedButton = field.getByRole('button', { name: 'Preview \u2068report.pdf\u2069' });

  await savedButton.click();

  const savedDialog = page.getByRole('dialog', { name: 'report.pdf' });

  // Chrome doesn’t show a PDF in a sandboxed frame
  await expect(savedDialog.locator('iframe')).toHaveAttribute('src', /^blob:/);
  await expect(savedDialog.locator('iframe')).not.toHaveAttribute('sandbox');

  // The Escape key closes the dialog only, not the editor behind it
  await page.keyboard.press('Escape');
  await expect(savedDialog).toBeHidden();
  await expect(getEditor(page)).toBeVisible();
  await expect(savedButton).toBeFocused();

  // A file that hasn’t been saved yet
  await field.getByRole('button', { name: 'Remove File' }).click();
  await field
    .locator('input[type="file"]')
    .first()
    .setInputFiles({
      name: 'notes.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('Meeting notes'),
    });
  await field.getByRole('button', { name: 'Preview \u2068notes.txt\u2069' }).click();

  const unsavedDialog = page.getByRole('dialog', { name: 'notes.txt' });

  await expect(unsavedDialog.getByRole('figure')).toHaveText('Meeting notes');
  await unsavedDialog.getByRole('button', { name: 'Close' }).click();
  await expect(unsavedDialog).toBeHidden();

  // The draft is intact
  await saveEntry(editor);
  await expect
    .poll(async () => (await cms.readRepo())['content/notes/memo.md'])
    .toBe('---\ntitle: Memo\ndocument: /uploads/notes.txt\n---\n');
});
