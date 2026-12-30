import { moveCaretToEnd } from '../../fixtures/rich-text.js';
import { BASE_CONFIG, expect, test } from '../../fixtures/test.js';
import { expectFile, openEntry, saveEntry } from '../../fixtures/ui.js';

const PATH = 'content/posts/hello.md';
// The build leaves the parsers a change is checked with out of the main bundle, and loads them from
// a chunk along with the first rich text editor
const CHUNK_PATTERN = '**/chunks/rich-text-check.js';

test.use({
  config: {
    ...BASE_CONFIG,
    collections: [
      {
        ...BASE_CONFIG.collections[0],
        fields: [
          { name: 'title', label: 'Title' },
          { name: 'body', label: 'Body', widget: 'richtext' },
        ],
      },
    ],
  },
});

// The development server isn’t split, so it has nothing to load
test.skip(process.env.E2E_TARGET === 'dev');

test('loads the parsers with the editor, and holds back a change adding code', async ({
  cms,
  page,
}) => {
  /** @type {string[]} */
  const requests = [];

  page.on('request', (request) => {
    if (request.url().endsWith('/chunks/rich-text-check.js')) {
      requests.push(new URL(request.url()).pathname);
    }
  });

  await cms.start({ [PATH]: '---\ntitle: Hello\n---\n\nHello\n' });
  expect(requests).toEqual([]);

  const editor = await openEntry(page, 'Hello');
  const body = editor.getByRole('textbox', { name: 'Body' });

  await expect.poll(() => requests).toEqual(['/dist/chunks/rich-text-check.js']);
  await moveCaretToEnd(body);
  // Paste as plain text, so the tag is taken as Markdown
  await body.evaluate((element) => {
    const isMac = navigator.platform.startsWith('Mac');
    const clipboardData = new DataTransfer();

    clipboardData.setData('text/plain', '<img src=x onerror=void(0)>');
    element.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'V',
        code: 'KeyV',
        shiftKey: true,
        metaKey: isMac,
        ctrlKey: !isMac,
        bubbles: true,
        cancelable: true,
      }),
    );
    element.dispatchEvent(
      new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData }),
    );
  });
  await expect(editor.getByText(/has code that can run on your site/)).toBeVisible();
  await editor.getByRole('button', { name: 'Save' }).click();
  await expect(editor.getByText(/hasn’t been saved because it would add code/)).toBeVisible();
  await expectFile(cms, PATH, '---\ntitle: Hello\n---\n\nHello\n');
});

test('saves a harmless change once the parsers are loaded', async ({ cms, page }) => {
  // Have the user type before the parsers are there
  await page.context().route(CHUNK_PATTERN, async (route) => {
    await new Promise((resolve) => {
      setTimeout(resolve, 1000);
    });
    await route.fallback();
  });
  await cms.start({ [PATH]: '---\ntitle: Hello\n---\n\nHello\n' });

  const editor = await openEntry(page, 'Hello');

  await moveCaretToEnd(editor.getByRole('textbox', { name: 'Body' }));
  await page.keyboard.type(' <b>there</b>');
  await saveEntry(editor);
  await expect.poll(async () => (await cms.readRepo())[PATH]).toContain('there');
});

test('goes on with the source when the parsers can’t be loaded', async ({ cms, page }) => {
  await page.context().route(CHUNK_PATTERN, (route) => route.abort());
  await cms.start({ [PATH]: '---\ntitle: Hello\n---\n\nHello\n' });

  const editor = await openEntry(page, 'Hello');

  await expect(page.getByText('Unable to enable rich text mode.')).toBeVisible();
  await editor.getByRole('textbox', { name: 'Body' }).fill('Hello *there*');
  await saveEntry(editor);
  await expectFile(cms, PATH, '---\ntitle: Hello\n---\n\nHello *there*\n');
});
