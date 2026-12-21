import { createPNG } from '../../fixtures/files.js';
import { expect, test } from '../../fixtures/test.js';
import {
  expectFile,
  getEditor,
  getField,
  getPreviewField,
  openEntry,
  saveEntry,
} from '../../fixtures/ui.js';

/**
 * Blog whose posts have SEO overrides, one of which is saved under another name, along with an
 * ordinary field.
 */
const CONFIG = {
  backend: { name: 'test-repo' },
  site_url: 'https://www.example.com',
  media_folder: 'static/images',
  public_folder: '/images',
  collections: [
    {
      name: 'posts',
      label: 'Posts',
      label_singular: 'Post',
      folder: 'content/posts',
      preview_path: 'blog/{{slug}}',
      create: true,
      fields: [
        { name: 'title', label: 'Title' },
        { name: 'summary', label: 'Summary', widget: 'text', required: false },
        {
          name: 'seo',
          label: 'SEO',
          widget: 'seo',
          fields: [
            { name: 'metaTitle', property: 'title', label: 'Meta Title' },
            { name: 'description', label: 'Meta Description', fallback: 'summary' },
            { name: 'image', fields: ['src', 'alt'] },
            { name: 'robots', label: 'Robots', widget: 'string', required: false },
          ],
        },
      ],
    },
  ],
};

test.use({ config: CONFIG });

test.beforeEach(async ({ cms }) => {
  await cms.open();
  await cms.seed({
    'static/images/barn.png': createPNG({ color: [200, 30, 30] }),
    'content/posts/old.md':
      '---\ntitle: Old\nseo:\n  metaTitle: Old meta\n  image:\n    src: /images/barn.png\n' +
      '    alt: A barn\n  robots: noarchive\n---\n',
  });
  await cms.signIn();
});

test('measures and previews the properties, and saves what’s filled in', async ({ cms, page }) => {
  await page.getByRole('button', { name: 'Create New Entry' }).first().click();

  const editor = getEditor(page);
  const metaTitle = getField(editor, 'Meta Title');
  const metaDescription = getField(editor, 'Meta Description');
  const preview = getPreviewField(editor, 'SEO');

  // The entry’s own fields are used until the properties are filled in
  await editor.getByRole('textbox', { name: 'Title', exact: true }).fill('New Post');
  await editor.getByRole('textbox', { name: 'Summary' }).fill('What it’s about');
  await expect(metaTitle.getByRole('textbox')).toHaveAttribute('placeholder', 'New Post');
  await expect(metaTitle).toContainText('Too short');
  await expect(metaDescription.getByRole('textbox')).toHaveAttribute(
    'placeholder',
    'What it’s about',
  );
  await expect(preview).toContainText('https://www.example.com › blog › new-post');
  await expect(preview).toContainText('New Post');
  await expect(preview).toContainText('What it’s about');

  await metaTitle.getByRole('textbox').fill('This is a short meta title');
  await expect(metaTitle).toContainText('A bit too short');
  await expect(preview).toContainText('This is a short meta title');

  // The length is only a piece of advice, and the empty properties are left out
  await saveEntry(editor);
  await expectFile(
    cms,
    'content/posts/new-post.md',
    '---\ntitle: New Post\nsummary: What it’s about\nseo:\n' +
      '  metaTitle: This is a short meta title\n---\n',
  );
});

test('leaves out the whole object once every property is cleared', async ({ cms, page }) => {
  const editor = await openEntry(page, 'Old');

  await expect(getField(editor, 'Meta Title').getByRole('textbox')).toHaveValue('Old meta');
  await expect(getField(editor, 'Robots').getByRole('textbox')).toHaveValue('noarchive');
  await expect(getPreviewField(editor, 'SEO')).toContainText('Old meta');

  await getField(editor, 'Meta Title').getByRole('textbox').fill('');
  await getField(editor, 'Robots').getByRole('textbox').fill('');
  await getField(editor, 'Image').getByRole('button', { name: 'Remove' }).first().click();
  await saveEntry(editor);
  await expectFile(cms, 'content/posts/old.md', "---\ntitle: Old\nsummary: ''\n---\n");
});
