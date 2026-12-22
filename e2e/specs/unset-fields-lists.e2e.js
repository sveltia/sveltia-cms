import { BASE_CONFIG, expect, test } from '../fixtures/test.js';
import { getEditor, getEntryRows, getField } from '../fixtures/ui.js';

import { getEditPane, save, showLocale } from './multilingual/helpers.js';

/**
 * A two-language page with a required list, a required object holding another object, and an
 * optional object with a KeyValue field whose keys are shared, all with optional subfields.
 */
const CONFIG = {
  ...BASE_CONFIG,
  output: { unset_optional_fields: true },
  i18n: { structure: 'multiple_files', locales: ['en', 'fr'], default_locale: 'en' },
  collections: [
    {
      name: 'posts',
      label: 'Posts',
      folder: 'content/posts',
      format: 'json',
      i18n: true,
      fields: [
        { name: 'title', label: 'Title', i18n: true },
        {
          name: 'links',
          label: 'Links',
          label_singular: 'Link',
          widget: 'list',
          i18n: true,
          fields: [
            { name: 'label', label: 'Label', required: false, i18n: true },
            { name: 'url', label: 'URL', required: false, i18n: true },
          ],
        },
        {
          name: 'author',
          label: 'Author',
          widget: 'object',
          i18n: true,
          fields: [
            { name: 'bio', label: 'Bio', required: false, i18n: true },
            {
              name: 'social',
              label: 'Social',
              widget: 'object',
              required: false,
              i18n: true,
              fields: [{ name: 'handle', label: 'Handle', required: false, i18n: true }],
            },
          ],
        },
        {
          name: 'extra',
          label: 'Extra',
          widget: 'object',
          required: false,
          i18n: true,
          fields: [{ name: 'specs', label: 'Specs', widget: 'keyvalue', i18n: 'duplicate_keys' }],
        },
      ],
    },
  ],
};

test.use({ config: CONFIG });

test('saves blank list items and leaves unset objects out in every language', async ({
  cms,
  page,
}) => {
  await cms.start({
    'content/posts/hello.en.json':
      '{ "title": "Hello", "links": [], "author": {}, "extra": { "specs": { "size": "L" } } }',
    'content/posts/hello.fr.json': '{ "title": "Bonjour", "links": [], "author": {} }',
  });
  await getEntryRows(page).filter({ hasText: 'Hello' }).click();

  const editor = getEditor(page);
  const english = getEditPane(page, 'English');
  const saveButton = editor.getByRole('button', { name: 'Save', exact: true });

  await expect(getField(english, 'Extra')).toBeVisible();
  // Opening the entry changes nothing
  await expect(saveButton).toBeDisabled();

  await getField(english, 'Links')
    .getByRole('button', { name: /^Add.*Link/ })
    .click();
  await expect(getField(english, 'Links').getByText('Not set')).toHaveCount(2);
  // A key added in English is shared, but doesn’t add the object French leaves unset
  await getField(english, 'Specs').getByRole('button', { name: /^Add/ }).click();
  await getField(english, 'Specs').getByRole('textbox', { name: 'Key' }).last().fill('color');

  const french = await showLocale(page, 1, 'French');

  await expect(getField(french, 'Specs')).toHaveCount(0);
  await getField(french, 'Links')
    .getByRole('button', { name: /^Add.*Link/ })
    .click();

  await save(page);

  /**
   * Read the saved files.
   * @returns {Promise<any[]>} Content of the English and French files.
   */
  const readPosts = async () => {
    const files = await cms.readRepo();

    return ['en', 'fr'].map((locale) => JSON.parse(files[`content/posts/hello.${locale}.json`]));
  };

  await expect.poll(readPosts).toEqual([
    { title: 'Hello', links: [{}], author: {}, extra: { specs: { size: 'L', color: '' } } },
    { title: 'Bonjour', links: [{}], author: {} },
  ]);

  // The saved entry opens as it was left
  await getEntryRows(page).filter({ hasText: 'Hello' }).click();
  await expect(getField(getEditPane(page, 'English'), 'Links').getByText('Not set')).toHaveCount(2);
  await expect(saveButton).toBeDisabled();
});
