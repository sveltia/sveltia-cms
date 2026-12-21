import { createPNG } from '../../fixtures/files.js';
import { expect, test } from '../../fixtures/test.js';
import { getEditor, getEntryRows } from '../../fixtures/ui.js';

const API_KEY = `sk-ant-api03-${'a'.repeat(80)}`;

test.use({
  config: {
    backend: { name: 'test-repo' },
    media_folder: 'static/uploads',
    collections: [
      {
        name: 'posts',
        label: 'Posts',
        folder: 'content/posts',
        create: true,
        fields: [
          { name: 'title', label: 'Title' },
          { name: 'tags', label: 'Tags', widget: 'list' },
          { name: 'body', label: 'Body', widget: 'richtext' },
        ],
      },
    ],
  },
});

test('chats about an entry, and changes it once the user has reviewed the edits', async ({
  cms,
  page,
}) => {
  const path = 'content/posts/hello.md';

  const edits = [
    { keyPath: 'title', value: 'Better Title' },
    { keyPath: 'tags', value: ['one', 'two'] },
    { keyPath: 'body', value: 'A **better** text.\n\n```js\nlet a;\n```' },
  ];

  /** @type {Record<string, any>[]} */
  const requests = [];

  await page.route('https://api.anthropic.com/v1/messages', async (route) => {
    expect(route.request().headers()['x-api-key']).toBe(API_KEY);
    requests.push(route.request().postDataJSON());
    await route.fulfill({
      json: {
        content: [
          {
            type: 'text',
            text: `Here you are.\n\n\`\`\`sveltia-edits\n${JSON.stringify(edits, null, 2)}\n\`\`\``,
          },
        ],
      },
    });
  });

  await cms.start({ [path]: '---\ntitle: Hello\ntags:\n  - first\n---\n\nSome text.\n' });
  await page.getByRole('row', { name: /Hello/ }).click();

  const editor = getEditor(page);
  const panel = page.getByRole('group', { name: 'AI Assistant', exact: true });

  await page.getByRole('radio', { name: 'AI Assistant' }).click();
  await panel.getByRole('textbox', { name: 'Message' }).fill('Improve it');
  await panel.getByRole('button', { name: 'Send' }).click();

  const dialog = page.getByRole('alertdialog', { name: 'AI Assistant' });

  await dialog.getByRole('textbox', { name: 'API Key' }).fill(API_KEY);
  await dialog.getByRole('button', { name: 'OK' }).click();

  // The answer comes without the code block holding the changes
  await expect(panel.getByText('Here you are.')).toBeVisible();
  await expect(panel.getByText('keyPath')).toHaveCount(0);
  expect(requests[0].system).toContain('"title": "Hello"');
  expect(requests[0].messages).toEqual([{ role: 'user', content: 'Improve it' }]);

  // Nothing is changed until the user says so
  const title = editor.getByRole('textbox', { name: 'Title' });

  await expect(title).toHaveValue('Hello');
  await panel.getByRole('button', { name: 'Apply All' }).click();
  await expect(title).toHaveValue('Better Title');
  await expect(
    editor.getByRole('textbox', { name: 'Body' }).getByText('better', { exact: true }),
  ).toBeVisible();

  // One of them is taken back
  const titleEdit = panel.getByRole('group', { name: 'Title', exact: true });

  await titleEdit.getByRole('button', { name: 'Undo' }).click();
  await expect(title).toHaveValue('Hello');

  await editor.getByRole('button', { name: 'Save' }).click();
  await expect
    .poll(async () => (await cms.readRepo())[path])
    .toBe(
      '---\ntitle: Hello\ntags:\n  - one\n  - two\n---\n\nA **better** text.\n\n```js\nlet a;\n```\n',
    );

  // The chat is kept for the entry. The editor has to be closed first, or its navigation would
  // abort the reload
  await expect(getEntryRows(page)).toHaveCount(1);
  await expect(panel).toHaveCount(0);
  await page.reload();
  await expect(getEntryRows(page)).toHaveCount(1);
  await page.getByRole('row', { name: /Hello/ }).click();
  await page.getByRole('radio', { name: 'AI Assistant' }).click();
  await expect(panel.getByText('Improve it')).toBeVisible();
  await expect(titleEdit.getByRole('button', { name: 'Apply' })).toBeVisible();
  // A change that has been saved can’t be undone here
  await expect(
    panel.getByRole('group', { name: 'Tags', exact: true }).getByRole('button'),
  ).toHaveCount(0);
});

test('sends images and text files along with a message', async ({ cms, page }) => {
  /** @type {Record<string, any>[]} */
  const requests = [];

  await page.route('https://api.anthropic.com/v1/messages', async (route) => {
    requests.push(route.request().postDataJSON());

    // As the service streams it
    const events = [
      { type: 'content_block_delta', delta: { type: 'text_delta', text: 'A red ' } },
      { type: 'content_block_delta', delta: { type: 'text_delta', text: 'square.' } },
      { type: 'message_delta', delta: { stop_reason: 'end_turn' } },
    ];

    await route.fulfill({
      contentType: 'text/event-stream',
      body: events
        .map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`)
        .join(''),
    });
  });

  await cms.start({ 'content/posts/hello.md': '---\ntitle: Hello\n---\n\nSome text.\n' });
  await page.getByRole('row', { name: /Hello/ }).click();
  await page.getByRole('radio', { name: 'AI Assistant' }).click();

  const panel = page.getByRole('group', { name: 'AI Assistant', exact: true });
  const files = panel.getByRole('list', { name: 'Attached Files' });

  await cms.dropFiles(panel.getByRole('log'), [{ name: 'red.png', buffer: createPNG() }]);
  await expect(files.getByText('red.png')).toBeVisible();
  await panel
    .locator('input[type="file"]')
    .setInputFiles([{ name: 'notes.md', mimeType: '', buffer: Buffer.from('Some notes') }]);
  await expect(files.getByRole('listitem')).toHaveCount(2);

  await panel.getByRole('textbox', { name: 'Message' }).fill('What is it?');
  await panel.getByRole('button', { name: 'Send' }).click();

  const dialog = page.getByRole('alertdialog', { name: 'AI Assistant' });

  await dialog.getByRole('textbox', { name: 'API Key' }).fill(API_KEY);
  await dialog.getByRole('button', { name: 'OK' }).click();
  await expect(panel.getByText('A red square.')).toBeVisible();

  expect(requests[0].stream).toBe(true);

  const [{ content }] = requests[0].messages;

  expect(content).toEqual([
    {
      type: 'image',
      source: { type: 'base64', media_type: 'image/webp', data: expect.stringMatching(/^UklGR/) },
    },
    {
      type: 'text',
      text:
        '[Attached image "red.png"]\n\n' +
        '<attachment name="notes.md">\nSome notes\n</attachment>\n\nWhat is it?',
    },
  ]);

  // They stay with the message
  await expect(panel.getByRole('log').getByText('red.png')).toBeVisible();
});
