import { expect, test } from '../fixtures/test.js';

/**
 * Posts in two languages, a data file, and entries stored in one file, with keys in an order other
 * than the configured one, so a re-save has something to change.
 */
const CONFIG = {
  backend: { name: 'test-repo' },
  media_folder: 'static/images',
  i18n: { structure: 'multiple_files', locales: ['en', 'fr'], default_locale: 'en' },
  collections: [
    {
      name: 'posts',
      label: 'Posts',
      folder: 'content/posts',
      i18n: true,
      fields: [
        { name: 'title', label: 'Title', i18n: true },
        { name: 'date', label: 'Date', widget: 'datetime', required: false, auto_now: true },
        { name: 'body', label: 'Body', widget: 'markdown', i18n: true },
      ],
    },
    {
      name: 'members',
      label: 'Members',
      file: 'data/members.json',
      fields: [
        { name: 'name', label: 'Name' },
        { name: 'role', label: 'Role' },
      ],
    },
    {
      name: 'data',
      label: 'Data',
      files: [
        {
          name: 'site',
          label: 'Site',
          file: 'data/site.yml',
          fields: [
            { name: 'title', label: 'Title' },
            { name: 'tagline', label: 'Tagline' },
          ],
        },
      ],
    },
  ],
  singletons: [
    {
      name: 'about',
      label: 'About',
      file: 'data/about.yml',
      i18n: { structure: 'single_file' },
      fields: [
        { name: 'title', label: 'Title', i18n: true },
        { name: 'body', label: 'Body', i18n: true },
      ],
    },
  ],
};

const FILES = {
  // A body the rich text editor would rewrite is left as it is
  'content/posts/hello.en.md': '---\ndate: 2020-01-01\ntitle: Hello\n---\n\nSome *text*.\n',
  // Only the shortcode changes, to what the component writes now
  'content/posts/hello.fr.md':
    '---\ntitle: Bonjour\n---\n\nDu *texte*.\n\n{{< video b=1 a=2 >}}\n\n* fin\n',
  'data/members.json': '[\n  {\n    "role": "Editor",\n    "name": "Jane"\n  }\n]\n',
  'data/site.yml': 'title: My Site\ntagline: Hi\n',
  // The German content is no longer read with the configured locales, so the file is left alone
  'data/about.yml':
    'de:\n  title: Info\nen:\n  body: Us\n  title: About\nfr:\n  body: Nous\n  title: Infos\n',
};

test.use({ config: CONFIG });

/** A shortcode whose parameters are sorted when it’s written. */
const REGISTER_COMPONENT = `
  CMS.registerEditorComponent({
    id: 'video',
    label: 'Video',
    fields: [{ name: 'params', label: 'Parameters' }],
    pattern: /^{{< video (.*?) >}}$/,
    fromBlock: (match) => ({ params: match[1] }),
    toBlock: ({ params }) => '{{< video ' + params.split(' ').sort().join(' ') + ' >}}',
  });
`;

test('re-saves the files whose format changes, in the configured order', async ({ cms, page }) => {
  const errors = /** @type {string[]} */ ([]);

  page.on('console', (message) => {
    if (message.type() === 'error') {
      errors.push(message.text());
    }
  });

  await cms.open();
  await page.evaluate(REGISTER_COMPONENT);
  await cms.seed(FILES);
  await cms.signIn();

  const settings = page.getByRole('dialog', { name: 'Settings' });

  await cms.chooseMenuItem(
    page.getByRole('button', { name: 'Show Account Menu' }),
    page.getByRole('menuitem', { name: 'Settings' }),
  );
  await settings.getByRole('tab', { name: 'Developer' }).click();
  await settings.getByRole('switch', { name: 'Enable Developer Mode' }).click();
  await settings.getByRole('button', { name: 'Re-save All Content' }).click();

  const dialog = page.getByRole('dialog', { name: 'Re-save All Content' });

  await expect(dialog.getByText(/^\W?3\W? files will be updated\.$/)).toBeVisible();
  await expect(dialog.getByRole('alert')).toContainText('can’t be re-saved');
  await dialog.getByRole('button', { name: 'Re-save', exact: true }).click();
  await expect(dialog).toBeHidden();

  await expect
    .poll(async () => (await cms.readRepo())['content/posts/hello.en.md'])
    .toBe('---\ntitle: Hello\ndate: 2020-01-01\n---\n\nSome *text*.\n');

  const repo = await cms.readRepo();

  expect(repo['data/members.json']).toBe(
    '[\n  {\n    "name": "Jane",\n    "role": "Editor"\n  }\n]\n',
  );
  expect(repo['content/posts/hello.fr.md']).toBe(
    FILES['content/posts/hello.fr.md'].replace('b=1 a=2', 'a=2 b=1'),
  );
  expect(repo['data/site.yml']).toBe(FILES['data/site.yml']);
  expect(repo['data/about.yml']).toBe(FILES['data/about.yml']);
  expect(errors.join('\n')).toContain('Re-saving data/about.yml would delete: de');

  // Nothing is left to change
  await settings.getByRole('button', { name: 'Re-save All Content' }).click();
  await expect(dialog.getByText('All files are already in the current format.')).toBeVisible();
});
