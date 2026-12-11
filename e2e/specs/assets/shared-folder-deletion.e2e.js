import { createPNG } from '../../fixtures/files.js';
import { BASE_CONFIG, expect, test } from '../../fixtures/test.js';
import { openEntry } from '../../fixtures/ui.js';

/**
 * Posts storing their images beside them in the collection folder, which every post shares, so
 * deleting a post deletes the images it refers to, unless another entry refers to them too.
 */
const posts = {
  name: 'posts',
  label: 'Posts',
  label_singular: 'Post',
  folder: 'content/posts',
  create: true,
  media_folder: '',
  public_folder: '',
  fields: [
    { name: 'title', label: 'Title' },
    { name: 'image', label: 'Image', widget: 'image', required: false },
  ],
};

const photo = createPNG({ color: [0, 128, 255] });

/**
 * Delete the post titled “Hello” from the editor.
 * @param {import('@playwright/test').Page} page Page.
 */
const deleteHelloPost = async (page) => {
  await openEntry(page, 'Hello', { collection: 'Posts' });
  await page.getByRole('button', { name: 'Show Editor Options' }).click();
  await page.getByRole('menuitem', { name: 'Delete Entry' }).click();
  await page
    .getByRole('alertdialog', { name: 'Delete Entry' })
    .getByRole('button', { name: 'Delete' })
    .click();
};

test.describe('with posts only', () => {
  test.use({ config: { ...BASE_CONFIG, collections: [posts] } });

  test('deletes the image no other entry uses along with the post', async ({ cms, page }) => {
    await cms.open();
    await cms.seed({
      'content/posts/hello.md': '---\ntitle: Hello\nimage: photo.png\n---\n',
      'content/posts/photo.png': photo,
    });
    await cms.signIn();
    await deleteHelloPost(page);

    await expect.poll(async () => Object.keys(await cms.readRepo())).toEqual([]);
  });

  test('keeps the image another post uses', async ({ cms, page }) => {
    await cms.open();
    await cms.seed({
      'content/posts/hello.md': '---\ntitle: Hello\nimage: photo.png\n---\n',
      'content/posts/again.md': '---\ntitle: Again\nimage: photo.png\n---\n',
      'content/posts/photo.png': photo,
    });
    await cms.signIn();
    await deleteHelloPost(page);

    await expect
      .poll(async () => Object.keys(await cms.readRepo()).sort())
      .toEqual(['content/posts/again.md', 'content/posts/photo.png']);
  });
});

[
  {
    label: 'a media folder relative to the page',
    pages: { media_folder: '../posts', public_folder: '../posts' },
    mediaFolder: 'static/images',
    publicFolder: '/images',
    reference: '../posts/photo.png',
  },
  {
    label: 'the global media folder',
    pages: {},
    mediaFolder: 'content/posts',
    publicFolder: '/posts',
    reference: '/posts/photo.png',
  },
].forEach(({ label, pages, mediaFolder, publicFolder, reference }) => {
  test.describe(`with a page in another collection using the image through ${label}`, () => {
    test.use({
      config: {
        ...BASE_CONFIG,
        media_folder: mediaFolder,
        public_folder: publicFolder,
        collections: [
          posts,
          {
            name: 'pages',
            label: 'Pages',
            label_singular: 'Page',
            folder: 'content/pages',
            create: true,
            ...pages,
            fields: [
              { name: 'title', label: 'Title' },
              { name: 'image', label: 'Image', widget: 'image', required: false },
            ],
          },
        ],
      },
    });

    test('keeps the image the page uses', async ({ cms, page }) => {
      await cms.open();
      await cms.seed({
        'content/posts/hello.md': '---\ntitle: Hello\nimage: photo.png\n---\n',
        'content/pages/about.md': `---\ntitle: About\nimage: ${reference}\n---\n`,
        'content/posts/photo.png': photo,
      });
      await cms.signIn();
      await deleteHelloPost(page);

      await expect
        .poll(async () => Object.keys(await cms.readRepo()).sort())
        .toEqual(['content/pages/about.md', 'content/posts/photo.png']);
    });
  });
});
