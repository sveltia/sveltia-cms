import { parse } from 'yaml';

import { BASE_CONFIG, expect, test } from '../../fixtures/test.js';
import { getEditor } from '../../fixtures/ui.js';

test.use({
  config: {
    ...BASE_CONFIG,
    collections: [
      {
        ...BASE_CONFIG.collections[0],
        fields: [
          { name: 'title', label: 'Title' },
          { name: 'video', label: 'Video', widget: 'video' },
        ],
      },
    ],
  },
});

// The `ftyp` box an MP4 file starts with. The CMS doesn’t need to play a video to upload it
const VIDEO = Buffer.from('\0\0\0\x18ftypmp42\0\0\0\0mp42isom', 'latin1');

test('uploads a video with an entry', async ({ cms, page }) => {
  await cms.open();
  await cms.signIn();
  await page.getByRole('button', { name: 'Create New Entry' }).first().click();

  const editor = getEditor(page);
  const videoField = editor.getByRole('group', { name: /Video/ });

  await editor.getByRole('textbox', { name: 'Title' }).fill('Video Post');
  await videoField
    .locator('input[type="file"]')
    .first()
    .setInputFiles({ name: 'clip.mp4', mimeType: 'video/mp4', buffer: VIDEO });
  await expect(videoField.getByRole('button', { name: 'Replace Video' })).toBeVisible();
  await editor.getByRole('button', { name: 'Save' }).click();

  await expect
    .poll(async () => (await cms.readRepo())['content/posts/video-post.md'])
    .toBe('---\ntitle: Video Post\nvideo: /images/clip.mp4\n---\n');
  expect(await cms.readRepoFile('static/images/clip.mp4')).toEqual(VIDEO);
});

const ID = 'dQw4w9WgXcQ';
const EMBED_URL = `https://www.youtube-nocookie.com/embed/${ID}`;

const FORMATS = [
  { name: 'url', label: 'Alpha', expected: `https://www.youtube.com/watch?v=${ID}` },
  { name: 'embed_url', label: 'Bravo', expected: EMBED_URL },
  { name: 'id', label: 'Charlie', expected: ID },
  {
    name: 'embed_code',
    label: 'Delta',
    expected: expect.stringMatching(`^<iframe [^>]*src="${EMBED_URL}"[^>]*></iframe>$`),
  },
];

test.describe('YouTube', () => {
  test.use({
    config: {
      ...BASE_CONFIG,
      collections: [
        {
          ...BASE_CONFIG.collections[0],
          fields: [
            { name: 'title', label: 'Title' },
            ...FORMATS.map(({ name, label }) => ({
              name,
              label,
              widget: 'video',
              media_libraries: { youtube: { format: name } },
            })),
          ],
        },
      ],
    },
  });

  test('saves a pasted link in the format of each field', async ({ cms, page }) => {
    await page.route('https://www.youtube.com/oembed*', (route) =>
      route.fulfill({
        json: { title: 'A title', author_name: 'A channel' },
        headers: { 'Access-Control-Allow-Origin': '*' },
      }),
    );
    // Keep the thumbnails and players off the network
    await page.route(/^https:\/\/(i\.ytimg\.com|www\.youtube-nocookie\.com)\//, (route) =>
      route.abort(),
    );

    await cms.open();
    await cms.signIn();
    await page.getByRole('button', { name: 'Create New Entry' }).first().click();

    const editor = getEditor(page);
    const dialog = page.getByRole('dialog', { name: 'Select Video' });

    await editor.getByRole('textbox', { name: 'Title' }).fill('YouTube Post');

    // One field at a time, as each has a dialog of its own
    // eslint-disable-next-line no-restricted-syntax
    for (const [index, { label }] of FORMATS.entries()) {
      // eslint-disable-next-line no-await-in-loop
      await editor
        .getByRole('group', { name: new RegExp(label) })
        .getByRole('button', { name: 'Browse' })
        .click();

      // The first field takes the link through Enter URL, the others through the YouTube panel
      const [location, inputName] = index
        ? ['YouTube', 'Paste a YouTube link or video ID:']
        : ['Enter URL', 'Enter URL of the video:'];

      // eslint-disable-next-line no-await-in-loop
      await dialog.getByRole('option', { name: location }).click();
      // eslint-disable-next-line no-await-in-loop
      await dialog.getByRole('textbox', { name: inputName }).fill(`https://youtu.be/${ID}`);
      // eslint-disable-next-line no-await-in-loop
      await dialog.getByRole('button', { name: 'Insert' }).click();
      // eslint-disable-next-line no-await-in-loop
      await expect(dialog).toBeHidden();
    }

    await editor.getByRole('button', { name: 'Save' }).click();

    await expect
      .poll(async () => {
        const file = (await cms.readRepo())['content/posts/youtube-post.md'];

        return file ? parse(file.split('---\n')[1]) : undefined;
      })
      .toEqual({
        title: 'YouTube Post',
        ...Object.fromEntries(FORMATS.map(({ name, expected }) => [name, expected])),
      });
  });
});

test.describe('with properties', () => {
  test.use({
    config: {
      ...BASE_CONFIG,
      collections: [
        {
          ...BASE_CONFIG.collections[0],
          fields: [
            { name: 'title', label: 'Title' },
            {
              name: 'video',
              label: 'Video',
              widget: 'video',
              fields: ['src', { name: 'heading', property: 'title' }, 'caption', 'duration'],
            },
          ],
        },
      ],
    },
  });

  test('saves the title of a YouTube video along with it', async ({ cms, page }) => {
    await page.route('https://www.youtube.com/oembed?*', (route) =>
      route.fulfill({
        headers: { 'Access-Control-Allow-Origin': '*' },
        json: { title: 'A Song', author_name: 'A Channel' },
      }),
    );
    await cms.open();
    await cms.signIn();
    await page.getByRole('button', { name: 'Create New Entry' }).first().click();

    const editor = getEditor(page);

    await editor.getByRole('textbox', { name: 'Title' }).fill('Video Post');
    await editor.getByRole('button', { name: 'Browse' }).click();

    const dialog = page.getByRole('dialog', { name: 'Select Video' });

    await dialog.getByRole('option', { name: 'YouTube' }).click();
    await dialog
      .getByRole('textbox', { name: 'Paste a YouTube link or video ID:' })
      .fill(`https://youtu.be/${ID}?list=PL123`);
    await expect(dialog.getByRole('group', { name: 'A Song' })).toBeVisible();
    await dialog.getByRole('button', { name: 'Insert' }).click();
    await expect(dialog).toBeHidden();
    await editor.getByRole('textbox', { name: 'Caption' }).fill('Never gonna');
    await editor.getByRole('button', { name: 'Save' }).click();

    await expect
      .poll(async () =>
        parse((await cms.readRepo())['content/posts/video-post.md']?.split('---')[1] ?? ''),
      )
      .toEqual({
        title: 'Video Post',
        video: {
          src: `https://www.youtube.com/watch?v=${ID}&list=PL123`,
          heading: 'A Song',
          caption: 'Never gonna',
          duration: null,
        },
      });
  });
});
