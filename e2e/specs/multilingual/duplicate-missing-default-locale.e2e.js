import { stringify } from 'yaml';

import { expect, test } from '../../fixtures/test.js';

import { openEntry, save, showLocale } from './helpers.js';

/**
 * A multilingual FAQ whose entry only exists in French and German, the default locale being
 * English, with a Hidden field holding the same generated value in every locale.
 */
const CONFIG = {
  backend: { name: 'test-repo' },
  media_folder: 'static/uploads',
  i18n: { structure: 'multiple_folders', locales: ['en', 'fr', 'de'], default_locale: 'en' },
  collections: [
    {
      name: 'faq',
      label: 'FAQ',
      folder: 'content/faq',
      identifier_field: 'question',
      create: true,
      i18n: true,
      fields: [
        { name: 'question', label: 'Question', i18n: true },
        {
          name: 'ref',
          label: 'Reference',
          widget: 'hidden',
          default: '{{uuid}}',
          i18n: 'duplicate',
        },
      ],
    },
  ],
};

/**
 * Get the content of an FAQ file.
 * @param {Record<string, any>} values Front matter values.
 * @returns {string} File content.
 */
const getFaq = (values) => `---\n${stringify(values)}---\n`;

test.use({ config: CONFIG });

test('duplicates an entry that only exists in locales other than the default', async ({
  cms,
  page,
}) => {
  await cms.open();
  await cms.seed({
    'content/faq/fr/example.md': getFaq({ question: 'Pourquoi ?', ref: 'old-ref' }),
    'content/faq/de/example.md': getFaq({ question: 'Warum?', ref: 'old-ref' }),
  });
  await cms.signIn();
  await openEntry(page, 'FAQ', /Pourquoi/);

  await cms.chooseMenuItem(
    page.getByRole('button', { name: 'Show Editor Options' }),
    page.getByRole('menuitem', { name: 'Duplicate Entry' }),
  );
  await expect(page.getByRole('status').filter({ hasText: 'Entry duplicated' })).toBeVisible();

  // The editor shows the disabled default locale, so switch to French
  const french = await showLocale(page, 0, 'French');

  await french.getByRole('textbox', { name: 'Question' }).fill('Pourquoi pas ?');
  await save(page);

  const files = await cms.readRepo();

  // The slug comes from the default locale’s values, which are missing, so the file name is random
  const newPaths = Object.keys(files)
    .filter((path) => !path.endsWith('/example.md'))
    .toSorted();

  expect(newPaths).toHaveLength(2);

  const [dePath, frPath] = newPaths;

  expect(dePath).toMatch(/^content\/faq\/de\/[0-9a-f]{12}\.md$/);
  expect(frPath).toBe(dePath.replace('/de/', '/fr/'));

  const [, ref] = files[frPath].match(/^ref: (.+)$/m) ?? [];

  // The duplicate gets a new value, shared by every locale
  expect(ref).toMatch(/^[0-9a-f-]{36}$/);
  expect(files[frPath]).toBe(getFaq({ question: 'Pourquoi pas ?', ref }));
  expect(files[dePath]).toBe(getFaq({ question: 'Warum?', ref }));
});
