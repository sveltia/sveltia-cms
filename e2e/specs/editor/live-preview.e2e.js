import { createPNG } from '../../fixtures/files.js';
import { BASE_CONFIG, expect, test } from '../../fixtures/test.js';
import { getEditor, getField } from '../../fixtures/ui.js';

/**
 * A renderer worker that renders the draft file itself: the title, the body as raw HTML, so
 * scripts can be tried, and the image the entry refers to. It fails when the title says so.
 */
const WORKER = `
let paths = [];
let text = '';
let size = 0;

self.onmessage = async ({ data }) => {
  if (data.type === 'sveltia-cms:file-list') {
    ({ paths } = data);

    if (data.id !== 3) {
      // The files the CMS doesn't manage are only listed on request
      if (data.complete !== true) {
        self.postMessage({ type: 'sveltia-cms:request-file-list', id: 3 });
      }

      return;
    }

    self.postMessage({ type: 'sveltia-cms:request-files', id: 1, paths: ['src/note.txt'] });
    self.postMessage({ type: 'sveltia-cms:request-assets', id: 2, paths: ['src/site.png'] });

    return;
  }

  if (data.type === 'sveltia-cms:files' && data.id === 1) {
    text = data.files[0].content;

    return;
  }

  if (data.type === 'sveltia-cms:assets') {
    size = data.assets[0].file?.size ?? 0;

    return;
  }

  if (data.type !== 'sveltia-cms:render') {
    return;
  }

  const { id, files, assets } = data;
  const [{ content }] = files;
  const title = /title: (.*)/.exec(content)?.[1] ?? '';

  if (title === 'Broken') {
    self.postMessage({
      type: 'sveltia-cms:error', id, code: 'render-failed', message: 'The stub failed.',
    });

    return;
  }

  const body = content.split('---\\n')[2] ?? '';
  const image = assets[0]?.path;

  self.postMessage({
    type: 'sveltia-cms:rendered',
    id,
    html: '<!DOCTYPE html><html><head></head><body>'
      + '<h1 data-key-path="title">' + title + '</h1>'
      + '<div data-key-path="body">' + body + '</div>'
      + '<p id="list">' + paths.join(',') + '</p>'
      + '<p id="extra">' + text + ':' + (size > 0) + '</p>'
      + (image ? '<img alt="Upload" src="/@sveltia-cms/asset/' + image + '">' : '')
      + '</body></html>',
  });
};

self.postMessage({ type: 'sveltia-cms:ready', version: 1 });
`;

/**
 * A page that shows the drafts it’s given, asks for a field to be highlighted when clicked, and
 * tells when the Escape key is pressed.
 */
const PAGE = `<!DOCTYPE html>
<html lang="en">
  <head><meta charset="utf-8"><title>Page</title></head>
  <body>
    <h1 id="title">Published</h1>
    <script>
      const { port1, port2 } = new MessageChannel();

      port1.onmessage = ({ data }) => {
        if (data.type === 'sveltia-cms:ping') {
          port1.postMessage({ type: 'sveltia-cms:pong' });
        }
        if (data.type === 'sveltia-cms:entry') {
          document.querySelector('#title').textContent = data.data.title;
        }
      };
      document.querySelector('#title').addEventListener('click', () => {
        port1.postMessage({ type: 'sveltia-cms:focus', keyPath: 'title' });
      });
      document.addEventListener('keydown', ({ key }) => {
        if (key === 'Escape') {
          port1.postMessage({ type: 'sveltia-cms:escape' });
        }
      });
      parent.postMessage({ type: 'sveltia-cms:ready', version: 1 }, location.origin, [port2]);
    </script>
  </body>
</html>`;

test.use({
  config: {
    ...BASE_CONFIG,
    editor: { live_preview: true },
    collections: [
      {
        name: 'posts',
        label: 'Posts',
        label_singular: 'Post',
        folder: 'content/posts',
        create: true,
        preview_path: '/blog/{{slug}}/',
        fields: [
          { name: 'title', label: 'Title' },
          { name: 'body', label: 'Body', widget: 'text' },
          { name: 'image', label: 'Image', widget: 'image', required: false },
        ],
      },
    ],
  },
});

/**
 * Open the editor of a new entry.
 * @param {any} args Fixtures.
 * @returns {Promise<any>} Editor.
 */
const createEntry = async ({ cms, page }) => {
  await cms.open();
  await cms.signIn();
  await page.getByRole('button', { name: 'Create New Entry' }).first().click();

  return getEditor(page);
};

test.describe('with a renderer worker', () => {
  test.beforeEach(async ({ context }) => {
    await context.route('**/admin/renderer.js', (route) =>
      route.fulfill({ contentType: 'text/javascript', body: WORKER }),
    );
    await context.route(/\/admin\/$/, async (route) => {
      const response = await route.fetch();
      const html = await response.text();

      await route.fulfill({
        response,
        body: html.replace(
          '</head>',
          '<link rel="cms-preview-renderer" href="renderer.js"></head>',
        ),
      });
    });
  });

  test('shows the page as the entry is edited, without running scripts', async ({ cms, page }) => {
    const editor = await createEntry({ cms, page });
    const iframe = editor.locator('iframe[title="Content Preview"]');
    const preview = editor.frameLocator('iframe[title="Content Preview"]');

    await editor.getByRole('textbox', { name: 'Title' }).fill('Hello');
    await expect(preview.getByRole('heading', { name: 'Hello' })).toBeVisible();
    await expect(iframe).toHaveAttribute('sandbox', 'allow-same-origin');

    await editor
      .getByRole('textbox', { name: 'Body' })
      .fill('<p>Text</p><script>parent.ran = 1</script><img src="x:" onerror="parent.ran = 2">');
    await expect(preview.getByText('Text')).toBeVisible();
    await expect(preview.locator('script')).toHaveCount(0);
    await page.waitForTimeout(200);
    expect(await page.evaluate(() => /** @type {any} */ (window).ran)).toBeUndefined();

    await cms.dropFiles(getField(editor, 'Image'), [{ name: 'photo.png', buffer: createPNG() }]);
    await expect(preview.getByRole('img', { name: 'Upload' })).toHaveAttribute('src', /^blob:/);
    await expect
      .poll(() =>
        preview
          .getByRole('img', { name: 'Upload' })
          .evaluate((el) => /** @type {any} */ (el).naturalWidth),
      )
      .toBe(32);

    // Clicking in the preview highlights the field
    await editor.getByRole('textbox', { name: 'Body' }).focus();
    await preview.getByRole('heading', { name: 'Hello' }).click();
    await expect(editor.getByRole('textbox', { name: 'Title' })).toBeFocused();

    // An error leaves the last page in place
    await editor.getByRole('textbox', { name: 'Title' }).fill('Broken');
    await expect(editor.getByRole('alert')).toContainText('The stub failed.');
    await expect(preview.getByRole('heading', { name: 'Hello' })).toBeVisible();
  });

  test('fills the page in fullscreen mode, left with the Escape key in the frame', async ({
    cms,
    page,
  }) => {
    const editor = await createEntry({ cms, page });
    const pane = page.getByRole('dialog', { name: /^Preview/ });

    const heading = editor
      .frameLocator('iframe[title="Content Preview"]')
      .getByRole('heading', { name: 'Hello' });

    await editor.getByRole('textbox', { name: 'Title' }).fill('Hello');
    await expect(heading).toBeVisible();
    await editor.getByRole('button', { name: 'Enter Fullscreen' }).click();
    // The click is ignored, but moves the focus to the frame
    await heading.click();
    await page.waitForTimeout(200);
    await expect(pane).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(pane).toBeHidden();
    await expect(editor).toBeVisible();

    // The preview is still live
    await editor.getByRole('textbox', { name: 'Title' }).fill('Hello again');
    await expect(heading).toHaveText('Hello again');
  });

  test('gives the renderer the file list and the files it asks for', async ({ cms, page }) => {
    await cms.open();
    await cms.seed({
      'content/posts/hello.md': '---\ntitle: Hello\n---\n',
      'src/note.txt': 'Note',
      'src/site.png': createPNG(),
    });
    await cms.signIn();
    await page.getByRole('row', { name: /Hello/ }).click();

    const editor = getEditor(page);
    const preview = editor.frameLocator('iframe[title="Content Preview"]');

    await expect(preview.locator('#list')).toContainText('content/posts/hello.md');
    // Edited again, as the requests can be answered after the first render
    await editor.getByRole('textbox', { name: 'Title' }).fill('Hello again');
    await expect(preview.locator('#extra')).toHaveText('Note:true');
    // Outside the folders the CMS manages
    await expect(preview.locator('#list')).toContainText('src/note.txt');
  });

  test('never follows a link, however it’s clicked', async ({ cms, context, page }) => {
    const body =
      '<p><a href="/elsewhere">Plain</a></p>' +
      '<svg width="100" height="30"><a xlink:href="/elsewhere"><text y="20">Vector</text></a></svg>' +
      '<div><template shadowrootmode="closed"><a href="/elsewhere">Shadow</a></template></div>';

    await cms.open();
    await cms.seed({ 'content/posts/links.md': `---\ntitle: Links\n---\n\n${body}\n` });
    await cms.signIn();
    await page.getByRole('row', { name: /Links/ }).click();

    const preview = getEditor(page).frameLocator('iframe[title="Content Preview"]');
    const heading = preview.getByRole('heading', { name: 'Links' });
    let opened = 0;

    await expect(heading).toBeVisible();
    context.on('page', () => {
      opened += 1;
    });

    /** @type {import('@playwright/test').Locator} */
    let link;

    /** @type {(() => Promise<void>)[]} */
    const clicks = [
      () => link.click({ button: 'middle' }),
      () => link.click({ modifiers: ['Meta'] }),
      () => link.click({ modifiers: ['Control'] }),
      () => link.click({ modifiers: ['Shift'] }),
      () => link.click(),
    ];

    await ['Plain', 'Vector', 'Shadow']
      .flatMap((name) => clicks.map((click) => ({ name, click })))
      .reduce(async (previous, { name, click }) => {
        await previous;
        link = preview.getByText(name);
        await click();
      }, Promise.resolve());

    await preview.getByRole('link', { name: 'Plain' }).press('Enter');
    // Give a navigation or a new tab the time to happen
    await page.waitForTimeout(1000);
    expect(opened).toBe(0);
    await expect(heading).toBeVisible();
  });
});

test.describe('with a page', () => {
  test('gives the page the draft and highlights the field it asks for', async ({
    cms,
    context,
    page,
  }) => {
    await context.route('**/blog/**', (route) =>
      route.fulfill({ contentType: 'text/html', body: PAGE }),
    );

    const editor = await createEntry({ cms, page });
    const preview = editor.frameLocator('iframe[title="Content Preview"]');

    await editor.getByRole('textbox', { name: 'Title' }).fill('Hello');
    await expect(preview.getByRole('heading', { name: 'Hello' })).toBeVisible();

    await editor.getByRole('textbox', { name: 'Body' }).focus();
    await preview.getByRole('heading', { name: 'Hello' }).click();
    await expect(editor.getByRole('textbox', { name: 'Title' })).toBeFocused();

    // Not in fullscreen mode, which hides the field
    const pane = page.getByRole('dialog', { name: /^Preview/ });

    await editor.getByRole('button', { name: 'Enter Fullscreen' }).click();
    await preview.getByRole('heading', { name: 'Hello' }).click();
    await page.waitForTimeout(200);
    await expect(pane).toBeVisible();

    // The page has the focus, and passes the key on
    await page.keyboard.press('Escape');
    await expect(pane).toBeHidden();
    await expect(editor).toBeVisible();

    // A click right afterwards, which the page could have lured the user into, is ignored
    const box = /** @type {{ x: number, y: number }} */ (
      await editor.getByRole('button', { name: 'Enter Fullscreen' }).boundingBox()
    );

    await page.mouse.click(box.x + 8, box.y + 8);
    await page.waitForTimeout(600);
    await expect(pane).toBeHidden();
    await page.mouse.click(box.x + 8, box.y + 8);
    await expect(pane).toBeVisible();
    await pane.getByRole('button', { name: 'Exit Fullscreen' }).click();

    // The same page is still connected
    await editor.getByRole('textbox', { name: 'Title' }).fill('Hello again');
    await expect(preview.getByRole('heading', { name: 'Hello again' })).toBeVisible();
  });
});

/**
 * A page that inserts the draft as HTML without sanitizing it, and says what a script in it could
 * get at. It keeps the drafts it’s given working.
 */
const UNSAFE_PAGE = `<!DOCTYPE html>
<html lang="en">
  <head><meta charset="utf-8"><title>Page</title></head>
  <body>
    <h1 id="title">Published</h1>
    <div id="body"></div>
    <p id="result"></p>
    <script>
      window.probe = () => {
        const results = [
          () => parent.localStorage.length,
          () => localStorage.length,
          () => parent.document.body.innerHTML.length,
        ].map((read) => {
          try {
            read();

            return 'read';
          } catch {
            return 'blocked';
          }
        });

        document.querySelector('#result').textContent = results.join(',');
      };
      const { port1, port2 } = new MessageChannel();

      port1.onmessage = ({ data }) => {
        if (data.type === 'sveltia-cms:ping') {
          port1.postMessage({ type: 'sveltia-cms:pong' });
        }
        if (data.type === 'sveltia-cms:entry') {
          document.querySelector('#title').textContent = data.data.title;
          document.querySelector('#body').innerHTML = data.data.body ?? '';
        }
      };
      parent.postMessage({ type: 'sveltia-cms:ready', version: 1 }, location.origin, [port2]);
    </script>
  </body>
</html>`;

/**
 * Markup whose script tries to reach the CMS.
 */
const ATTACK = '<img src="x:" onerror="window.probe()">';

test.describe('with a page that inserts the draft as it is', () => {
  test('lets a script in a draft reach nothing of the CMS’s origin', async ({
    cms,
    context,
    page,
  }) => {
    await context.route('**/blog/**', (route) =>
      route.fulfill({ contentType: 'text/html', body: UNSAFE_PAGE }),
    );

    const editor = await createEntry({ cms, page });
    const iframe = editor.locator('iframe[title="Content Preview"]');
    const preview = editor.frameLocator('iframe[title="Content Preview"]');

    await editor.getByRole('textbox', { name: 'Title' }).fill('Hello');
    await expect(preview.getByRole('heading', { name: 'Hello' })).toBeVisible();
    await expect(iframe).toHaveAttribute('sandbox', 'allow-scripts allow-forms allow-popups');

    await editor.getByRole('textbox', { name: 'Body' }).fill(ATTACK);
    await expect(preview.locator('#result')).toHaveText('blocked,blocked,blocked');
    await editor.getByRole('textbox', { name: 'Title' }).fill('Still here');
    await expect(preview.getByRole('heading', { name: 'Still here' })).toBeVisible();
  });

  /**
   * Another site, which asks for the draft both ways, and reports whatever it’s given.
   * @param {boolean} slow Whether it never finishes loading.
   * @returns {string} HTML.
   */
  const otherPage = (slow) => `<!DOCTYPE html><p id="other">Other</p>
    <script>
      const report = () => fetch('/received', { mode: 'no-cors' });
      addEventListener('message', report);
      const { port1, port2 } = new MessageChannel();
      port1.onmessage = report;
      addEventListener('load', () => {
        parent.postMessage({ type: 'sveltia-cms:ready', version: 1 }, '*', [port2]);
      });
    </script>${slow ? '<img src="/hang.png">' : ''}`;

  [
    { name: 'gives no draft to another site the frame is taken to', slow: false, otherSlow: false },
    { name: 'gives none when the link is followed before the page has loaded', slow: true },
    { name: 'gives none to a site that never finishes loading', otherSlow: true },
  ].forEach(({ name, slow = false, otherSlow = false }) => {
    test(name, async ({ cms, context, page }) => {
      let received = 0;
      let visited = 0;
      /** A request that’s never answered, so the page it belongs to never loads. */
      const hang = () => {};

      await context.route('**/hang.png', hang);
      await context.route('**/blog/**', (route) =>
        route.fulfill({
          contentType: 'text/html',
          body: UNSAFE_PAGE.replace(
            '<p id="result">',
            `<a href="https://other.example/">Out</a>${slow ? '<img src="/hang.png">' : ''}<p>`,
          ),
        }),
      );
      await context.route('https://other.example/**', (route) => {
        const url = route.request().url();

        if (url.endsWith('/hang.png')) {
          return undefined;
        }

        if (url.endsWith('/received')) {
          received += 1;
        } else {
          visited += 1;
        }

        return route.fulfill({ contentType: 'text/html', body: otherPage(otherSlow) });
      });

      const editor = await createEntry({ cms, page });
      const preview = editor.frameLocator('iframe[title="Content Preview"]');
      const title = editor.getByRole('textbox', { name: 'Title' });

      await title.fill('Hello');
      await expect(preview.getByRole('heading', { name: 'Hello' })).toBeVisible();
      // Give the page the time to finish loading, unless it never does
      await page.waitForTimeout(500);
      await preview.getByText('Out').click();
      await expect.poll(() => visited).toBeGreaterThan(0);
      await page.waitForTimeout(1500);
      await title.fill('Secret');
      await page.waitForTimeout(1000);
      // Neither does it stay in the preview, once it doesn’t answer
      await expect(preview.locator('#other')).toHaveCount(0, { timeout: 30000 });
      expect(received).toBe(0);
    });
  });

  test('gives up on a page that keeps saying it’s ready', async ({ cms, context, page }) => {
    let loads = 0;

    await context.route('**/blog/**', (route) => {
      loads += 1;

      return route.fulfill({
        contentType: 'text/html',
        body: `<!DOCTYPE html><h1>Again</h1><script>
          for (let i = 0; i < 2; i += 1) {
            parent.postMessage(
              { type: 'sveltia-cms:ready', version: 1 },
              location.origin,
              [new MessageChannel().port2],
            );
          }
        </script>`,
      });
    });

    const editor = await createEntry({ cms, page });

    await editor.getByRole('textbox', { name: 'Title' }).fill('Hello');
    await expect(editor.getByText('Live preview isn’t available', { exact: false })).toBeVisible();
    await page.waitForTimeout(2000);
    expect(loads).toBeLessThanOrEqual(6);
    await expect(editor.locator('iframe[title="Content Preview"]')).toBeHidden();
  });
});

test.describe('with a page on another origin', () => {
  test.use({
    config: {
      ...BASE_CONFIG,
      site_url: 'https://site.example',
      editor: { live_preview: true },
      collections: [
        {
          name: 'posts',
          label: 'Posts',
          label_singular: 'Post',
          folder: 'content/posts',
          create: true,
          preview_path: '/blog/{{slug}}/',
          fields: [
            { name: 'title', label: 'Title' },
            { name: 'body', label: 'Body', widget: 'text' },
          ],
        },
      ],
    },
  });

  test('gives the page its own origin and the drafts', async ({ cms, context, page }) => {
    await context.route('https://site.example/**', (route) =>
      route.fulfill({
        contentType: 'text/html',
        // The CMS is on another origin than the page
        body: UNSAFE_PAGE.replace(/location\.origin/g, `'${new URL(page.url()).origin}'`),
      }),
    );

    const editor = await createEntry({ cms, page });
    const iframe = editor.locator('iframe[title="Content Preview"]');
    const preview = editor.frameLocator('iframe[title="Content Preview"]');

    await editor.getByRole('textbox', { name: 'Title' }).fill('Hello');
    await expect(preview.getByRole('heading', { name: 'Hello' })).toBeVisible();
    await expect(iframe).toHaveAttribute(
      'sandbox',
      'allow-same-origin allow-scripts allow-forms allow-popups',
    );

    await editor.getByRole('textbox', { name: 'Body' }).fill(ATTACK);
    // It has its own storage, but none of the CMS’s
    await expect(preview.locator('#result')).toHaveText('blocked,read,blocked');
  });
});
