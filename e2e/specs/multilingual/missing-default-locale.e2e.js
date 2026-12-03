import { stringify } from 'yaml';

import { expect, test } from '../../fixtures/test.js';

import { getEditPane, openEntry, save } from './helpers.js';

/**
 * A multilingual FAQ whose entry only exists in French, the default locale being English, so the
 * English content has to be enabled before it can be edited.
 * @see https://github.com/sveltia/sveltia-cms/issues/1208
 */
const CONFIG = {
  backend: { name: 'test-repo' },
  media_folder: 'static/uploads',
  i18n: { structure: 'multiple_folders', locales: ['en', 'fr'], default_locale: 'en' },
  collections: [
    {
      name: 'faq',
      label: 'FAQ',
      folder: 'content/faq',
      identifier_field: 'question',
      i18n: true,
      fields: [
        { name: 'question', label: 'Question', i18n: true },
        { name: 'category', label: 'Category', i18n: 'sync' },
        { name: 'order', label: 'Order', widget: 'number', value_type: 'int', i18n: 'sync' },
        { name: 'body', label: 'Body', widget: 'markdown', i18n: true },
      ],
    },
  ],
};

/**
 * Get the content of an FAQ file.
 * @param {Record<string, any>} values Front matter values.
 * @param {string} body Body.
 * @returns {string} File content.
 */
const getFaq = (values, body) => `---\n${stringify(values)}---\n\n${body}\n`;
const frenchFile = getFaq({ question: 'Pourquoi ?', category: 'Général', order: 2 }, 'Parce que.');

test.use({ config: CONFIG });

test.beforeEach(async ({ cms, page }) => {
  await cms.open();
  await cms.seed({ 'content/faq/fr/example.md': frenchFile });
  await cms.signIn();
  await openEntry(page, 'FAQ', /Pourquoi/);
});

test('enables the default locale of an entry that only exists in another locale', async ({
  cms,
  page,
}) => {
  const english = getEditPane(page, 'English');

  await expect(english.getByRole('alert')).toHaveText(/The.*English.*content has been disabled\./);
  await english.getByRole('button', { name: /Enable.*English/ }).click();

  // The synced fields come from the French content, and the rest is to be translated
  await expect(english.getByRole('textbox', { name: 'Question' })).toHaveValue('');
  await expect(english.getByRole('textbox', { name: 'Category' })).toHaveValue('Général');
  await expect(english.getByRole('spinbutton', { name: 'Order' })).toHaveValue('2');

  await english.getByRole('textbox', { name: 'Question' }).fill('Why?');
  await english.getByRole('textbox', { name: 'Category' }).fill('General');
  await english.getByRole('spinbutton', { name: 'Order' }).fill('3');
  await english.getByRole('textbox', { name: 'Body' }).click();
  await page.keyboard.type('Because.');
  await save(page);

  const files = await cms.readRepo();

  expect(files['content/faq/en/example.md']).toBe(
    getFaq({ question: 'Why?', category: 'General', order: 3 }, 'Because.'),
  );
  // Only the synced fields change in the French file
  expect(files['content/faq/fr/example.md']).toBe(
    getFaq({ question: 'Pourquoi ?', category: 'General', order: 3 }, 'Parce que.'),
  );
});
