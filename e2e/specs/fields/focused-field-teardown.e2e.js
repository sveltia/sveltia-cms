import { expect, test } from '../../fixtures/test.js';
import { getEditor } from '../../fixtures/ui.js';

/**
 * Two file entries, the first with a Number and a DateTime field, to leave one for the other while
 * one of the fields has focus.
 */
const CONFIG = {
  backend: { name: 'test-repo' },
  media_folder: 'media',
  collections: [
    {
      name: 'settings',
      label: 'Settings',
      files: [
        {
          name: 'general',
          label: 'General',
          file: 'data/general.json',
          fields: [
            { name: 'title', label: 'Title' },
            {
              name: 'year',
              label: 'Year',
              widget: 'number',
              value_type: 'int',
              min: 1950,
              max: 2100,
            },
            { name: 'date', label: 'Date', widget: 'datetime', required: false },
          ],
        },
        {
          name: 'other',
          label: 'Other',
          file: 'data/other.json',
          fields: [{ name: 'title', label: 'Title' }],
        },
      ],
    },
  ],
};

test.use({ config: CONFIG });

/** @see https://github.com/sveltia/sveltia-cms/issues/1228 */
[
  { role: /** @type {const} */ ('spinbutton'), name: 'Year', text: '2024' },
  { role: /** @type {const} */ ('textbox'), name: 'Date', text: '2024-05-01T10:30' },
].forEach(({ role, name, text }) => {
  test(`leaves an entry while the ${name} field has focus without a warning or an error`, async ({
    cms,
    page,
  }) => {
    /** @type {string[]} */
    const messages = [];

    page.on('console', (message) => {
      if (message.type() === 'warning' || message.type() === 'error') {
        messages.push(message.text());
      }
    });

    await cms.start();
    await page.evaluate(() => {
      window.location.hash = '/collections/settings/entries/general';
    });

    const editor = getEditor(page);
    const input = editor.getByRole(role, { name });

    await input.fill(text);
    await expect(input).toBeFocused();

    // Chromium fires `blur` on a focused input that is removed from the document, which happens
    // here while the editor is being torn down
    await page.evaluate(() => {
      window.location.hash = '/collections/settings/entries/other';
    });
    await expect(editor.getByRole(role, { name })).toHaveCount(0);
    await expect(editor.getByRole('textbox', { name: 'Title' })).toBeVisible();

    expect(messages).toEqual([]);
  });
});
