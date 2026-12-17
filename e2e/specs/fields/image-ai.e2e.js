import { createPNG } from '../../fixtures/files.js';
import { expect, test } from '../../fixtures/test.js';
import { getField, openEntry, openFolder, saveEntry } from '../../fixtures/ui.js';

/**
 * @import { Page } from '@playwright/test';
 */

const API_KEY = `sk-ant-api03-${'a'.repeat(80)}`;
const IMAGE_FIELDS = ['src', { name: 'alt', use_ai: true }, { name: 'focus', use_ai: true }];

test.use({
  config: {
    backend: { name: 'test-repo' },
    media_folder: 'static/images',
    public_folder: '/images',
    media_libraries: { default: { config: { metadata: true } } },
    collections: [
      {
        name: 'posts',
        label: 'Posts',
        folder: 'content/posts',
        fields: [
          { name: 'title', label: 'Title' },
          { name: 'cover', label: 'Cover', widget: 'image', fields: IMAGE_FIELDS },
          { name: 'body', label: 'Body', widget: 'markdown', image_fields: IMAGE_FIELDS },
        ],
      },
    ],
  },
});

/**
 * Answer the requests to the Claude API in turn.
 * @param {Page} page Page.
 * @param {any[]} answers Answers, sent as JSON.
 * @returns {Promise<any[]>} Bodies of the requests made so far, updated as they’re made.
 */
const mockClaude = async (page, answers) => {
  /** @type {any[]} */
  const bodies = [];

  await page.route('https://api.anthropic.com/v1/messages', async (route) => {
    const request = route.request();

    if (request.method() === 'OPTIONS') {
      await route.fulfill({
        headers: {
          'access-control-allow-origin': '*',
          'access-control-allow-headers': '*',
          'access-control-allow-methods': '*',
        },
      });

      return;
    }

    expect(request.headers()['x-api-key']).toBe(API_KEY);
    bodies.push(request.postDataJSON());

    const answer = answers.shift();

    await route.fulfill({
      status: answer ? 200 : 529,
      headers: { 'access-control-allow-origin': '*' },
      json: answer
        ? { content: [{ type: 'text', text: JSON.stringify(answer) }] }
        : { error: { message: 'Overloaded' } },
    });
  });

  return bodies;
};

test.beforeEach(async ({ cms }) => {
  await cms.open();
  await cms.seed({
    'static/images/barn.png': createPNG({ width: 2000, height: 1000 }),
    'content/posts/old.md':
      '---\ntitle: Old\ncover:\n  src: /images/barn.png\n---\n\n![](/images/barn.png)\n',
  });
  await cms.signIn();
});

test('generates the text and the focal point of an image in an entry', async ({ cms, page }) => {
  const bodies = await mockClaude(page, [
    { _default: 'A red barn' },
    { x: 256, y: 384 },
    { _default: 'A barn' },
  ]);

  const editor = await openEntry(page, 'Old');
  const cover = getField(editor, 'Cover', { exact: true });

  await cover.getByRole('button', { name: /^Generate .*Alt Text/ }).click();

  // There’s no API key yet
  const dialog = page.getByRole('alertdialog', { name: 'Generate with AI' });

  await expect(dialog.getByRole('combobox', { name: 'Select Model' })).toContainText(
    'Claude Haiku 5.5',
  );
  expect(bodies).toHaveLength(0);
  await dialog.getByRole('textbox', { name: 'API Key' }).fill(API_KEY);
  await dialog.getByRole('button', { name: 'OK' }).click();
  await expect(cover.getByRole('textbox', { name: 'Alt Text' })).toHaveValue('A red barn');

  const [{ model, messages }] = bodies;
  const [{ source }, { text }] = messages[0].content;

  expect(model).toBe('claude-haiku-5-5');
  expect(source.media_type).toBe('image/webp');
  expect(source.data.length).toBeGreaterThan(50);
  expect(text).toContain('{"_default":"English (US)"}');

  // The image is sent at half its size, and the answer is in pixels
  await cover.getByRole('button', { name: /^Generate .*Focal Point/ }).click();
  await expect(cover.getByRole('slider')).toHaveAttribute('aria-valuenow', '25');
  expect(bodies[1].messages[0].content[1].text).toContain('1024 pixels wide and 512 pixels high');

  const image = getField(editor, 'Body').getByRole('group', { name: 'Image', exact: true });

  // The fields are only rendered once they come into view
  await image.scrollIntoViewIfNeeded();
  await image.getByRole('button', { name: /^Generate .*Alt Text/ }).click();
  await expect(image.getByRole('textbox', { name: 'Alt Text' })).toHaveValue('A barn');

  // The service can’t take any more requests
  await image.getByRole('button', { name: /^Generate .*Alt Text/ }).click();
  await expect(dialog).toContainText('Overloaded');
  await dialog.getByRole('button', { name: 'OK' }).click();
  await expect(image.getByRole('textbox', { name: 'Alt Text' })).toHaveValue('A barn');
  await saveEntry(editor);

  await expect
    .poll(async () => (await cms.readRepo())['content/posts/old.md'])
    .toBe(
      "---\ntitle: Old\ncover:\n  src: /images/barn.png\n  alt: A red barn\n  focus:\n    x: 25\n    'y': 75\n---\n\n![A barn](/images/barn.png)\n",
    );
});

test('generates everything missing in the Asset Library with one request', async ({
  cms,
  page,
}) => {
  const bodies = await mockClaude(page, [
    {
      alt: { _default: 'A red barn' },
      description: { _default: 'A barn in a field.' },
      tags: ['barn'],
      focus: { x: 256, y: 384 },
    },
  ]);

  await page.getByRole('radio', { name: 'Assets' }).click();
  await openFolder(page, /Global Assets/);
  await page.getByRole('row', { name: 'barn.png' }).click();
  await page.getByRole('button', { name: 'Edit Metadata' }).click();

  const dialog = page.getByRole('dialog', { name: 'Edit Metadata' });

  await dialog.getByRole('textbox', { name: 'Alternative Text' }).fill('My barn');
  await dialog.getByRole('button', { name: 'Generate All with AI' }).click();

  const keyDialog = page.getByRole('alertdialog', { name: 'Generate with AI' });

  await keyDialog.getByRole('textbox', { name: 'API Key' }).fill(API_KEY);
  await keyDialog.getByRole('button', { name: 'OK' }).click();
  await expect(dialog.getByRole('textbox', { name: 'Description' })).toHaveValue(
    'A barn in a field.',
  );
  await expect(dialog.getByRole('textbox', { name: 'Alternative Text' })).toHaveValue('My barn');
  await expect(dialog.getByRole('slider')).toHaveAttribute('aria-valuenow', '25');
  await expect(dialog.getByRole('button', { name: 'Generate All with AI' })).toBeDisabled();
  expect(bodies).toHaveLength(1);
  // There’s alternative text already
  expect(bodies[0].messages[0].content[1].text).not.toContain('"alt"');
  await dialog.getByRole('button', { name: 'Save' }).click();

  await expect
    .poll(async () =>
      JSON.parse((await cms.readRepo())['.sveltia/media/static/images/barn.png.json'] ?? '{}'),
    )
    .toMatchObject({ tags: ['barn'], focus: { x: 25, y: 75 } });
});

test('suggests tags in the Asset Library', async ({ cms, page }) => {
  await mockClaude(page, [['barn', 'farm']]);
  await page.getByRole('radio', { name: 'Assets' }).click();
  await openFolder(page, /Global Assets/);
  await page.getByRole('row', { name: 'barn.png' }).click();
  await page.getByRole('button', { name: 'Edit Metadata' }).click();

  const dialog = page.getByRole('dialog', { name: 'Edit Metadata' });

  await dialog.getByRole('button', { name: /^Generate .*Tags/ }).click();

  const keyDialog = page.getByRole('alertdialog', { name: 'Generate with AI' });

  await keyDialog.getByRole('textbox', { name: 'API Key' }).fill(API_KEY);
  await keyDialog.getByRole('button', { name: 'OK' }).click();
  await expect(dialog.getByText('farm', { exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Save' }).click();

  await expect
    .poll(async () => (await cms.readRepo())['.sveltia/media/static/images/barn.png.json'])
    .toContain('"tags"');
});
