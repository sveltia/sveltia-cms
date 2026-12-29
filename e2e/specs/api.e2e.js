import { openEntryPullRequest, post, WORKFLOW_CONFIG } from '../fixtures/configs/workflow.js';
import { createPNG } from '../fixtures/files.js';
import { addScripts, BASE_CONFIG, expect, test } from '../fixtures/test.js';
import { getCard, getEditor, getEntryRows, openBoard } from '../fixtures/ui.js';

/**
 * @import { Locator, Page } from '@playwright/test';
 */

/**
 * The blog with a Markdown body, which offers the editor components.
 */
const CONFIG = {
  ...BASE_CONFIG,
  collections: [
    {
      ...BASE_CONFIG.collections[0],
      fields: [
        { name: 'title', label: 'Title' },
        { name: 'body', label: 'Body', widget: 'markdown' },
      ],
    },
  ],
};

/**
 * Start a new post and fill in its title.
 * @param {Page} page Page.
 * @param {string} title Title.
 * @returns {Promise<Locator>} Content editor.
 */
const createPost = async (page, title) => {
  await page.getByRole('button', { name: 'Create New Entry' }).first().click();

  const editor = getEditor(page);

  await editor.getByRole('textbox', { name: 'Title' }).fill(title);

  return editor;
};

test.describe('CMS.init()', () => {
  test.use({ config: CONFIG });

  test('merges the config it’s given with the config file', async ({ cms, page }) => {
    // The site starts the CMS itself, adding a collection to those of `config.yml`
    await addScripts(page, {
      before: 'window.CMS_MANUAL_INIT = true;',
      after: `CMS.init({ config: { collections: [${JSON.stringify({
        name: 'notes',
        label: 'Notes',
        folder: 'content/notes',
        create: true,
        fields: [{ name: 'title', label: 'Title' }],
      })}] } });`,
    });
    await cms.open();
    await cms.signIn();

    await expect(
      page.getByRole('tree', { name: 'Collection List' }).getByRole('treeitem'),
    ).toHaveText([/Posts/, /Notes/]);
  });

  test('doesn’t load the config file with `load_config_file: false`', async ({ cms, page }) => {
    /** @type {string[]} */
    const configRequests = [];

    page.on('request', (request) => {
      if (request.url().includes('config.yml')) {
        configRequests.push(request.url());
      }
    });

    await addScripts(page, {
      before: 'window.CMS_MANUAL_INIT = true;',
      after: `CMS.init({ config: ${JSON.stringify({
        load_config_file: false,
        backend: { name: 'test-repo' },
        media_folder: 'static/images',
        collections: [
          {
            name: 'notes',
            label: 'Notes',
            folder: 'content/notes',
            create: true,
            fields: [{ name: 'title', label: 'Title' }],
          },
        ],
      })} });`,
    });
    await cms.open();
    await cms.signIn();

    await expect(
      page.getByRole('tree', { name: 'Collection List' }).getByRole('treeitem'),
    ).toHaveText([/Notes/]);
    expect(configRequests).toEqual([]);
  });
});

test.describe('CMS.registerEditorComponent()', () => {
  test.use({ config: CONFIG });

  test.beforeEach(async ({ cms, page }) => {
    // A Hugo shortcode for a YouTube video, and a callout whose Markdown body is rendered in the
    // preview with `CMS.renderRichText()`
    await addScripts(page, {
      after: `
        CMS.registerEditorComponent({
          id: 'youtube',
          label: 'YouTube',
          fields: [{ name: 'id', label: 'Video ID' }],
          pattern: /^{{< youtube (\\S+) >}}$/,
          fromBlock: (match) => ({ id: match[1] }),
          toBlock: ({ id }) => '{{< youtube ' + id + ' >}}',
          toPreview: ({ id }) => '<p class="video">Video ' + id + '</p>',
        });
        CMS.registerEditorComponent({
          id: 'callout',
          label: 'Callout',
          fields: [{ name: 'text', label: 'Text', widget: 'markdown' }],
          pattern: /^<aside>\\n([\\s\\S]*?)\\n<\\/aside>$/,
          fromBlock: (match) => ({ text: match[1] }),
          toBlock: ({ text }) => '<aside>\\n' + text + '\\n</aside>',
          toPreview: ({ text }) => {
            const element = document.createElement('aside');

            CMS.renderRichText(element, text);

            return element;
          },
        });
      `,
    });
    await cms.open();
  });

  test('inserts a custom component, and saves it as its block', async ({ cms, page }) => {
    await cms.signIn();

    const editor = await createPost(page, 'Launch Day');
    const field = editor.getByRole('group', { name: /Body.*Field/ });

    await cms.chooseMenuItem(
      field.getByRole('button', { name: 'Insert' }),
      page.getByRole('menuitem', { name: 'YouTube' }),
    );
    await field
      .getByRole('group', { name: 'YouTube', exact: true })
      .getByRole('textbox', { name: 'Video ID' })
      .fill('dQw4w9WgXcQ');

    // The preview shows what the component renders
    await expect(page.locator('.video')).toHaveText('Video dQw4w9WgXcQ');
    await editor.getByRole('button', { name: 'Save' }).click();

    await expect
      .poll(async () => (await cms.readRepo())['content/posts/launch-day.md'])
      .toBe('---\ntitle: Launch Day\n---\n\n{{< youtube dQw4w9WgXcQ >}}\n');
  });

  test('reads the components back from the Markdown', async ({ cms, page }) => {
    await cms.seed({
      'content/posts/launch-day.md':
        '---\ntitle: Launch Day\n---\n\nWatch this.\n\n{{< youtube dQw4w9WgXcQ >}}\n\n<aside>\nDoors open at **noon**.\n</aside>\n',
    });
    await cms.signIn();
    await page.getByRole('row', { name: /Launch Day/ }).click();

    const field = getEditor(page).getByRole('group', { name: /Body.*Field/ });

    await expect(
      field
        .getByRole('group', { name: 'YouTube', exact: true })
        .getByRole('textbox', { name: 'Video ID' }),
    ).toHaveValue('dQw4w9WgXcQ');
    await expect(
      field
        .getByRole('group', { name: 'Callout', exact: true })
        .getByRole('textbox', { name: 'Text' }),
    ).toHaveText('Doors open at noon.');
  });

  test('renders a preview with CMS.renderRichText()', async ({ cms, page }) => {
    await cms.seed({
      'content/posts/notice.md':
        '---\ntitle: Notice\n---\n\n<aside>\nDoors open at **noon**.\n</aside>\n',
    });
    await cms.signIn();
    await page.getByRole('row', { name: /Notice/ }).click();

    // The callout’s Markdown is rendered in the preview, bold text and all
    const preview = page.getByRole('document', { name: 'Content Preview' });

    await expect(preview.getByRole('complementary')).toHaveText('Doors open at noon.');
    await expect(preview.getByRole('complementary').locator('strong')).toHaveText('noon');
  });

  test('shows the syntax of a component in the preview of a longer body (known issue)', async ({
    cms,
    page,
  }) => {
    // A pattern anchored with `^` and `$`, like the YouTube one, the way Decap CMS documents them,
    // is matched against the whole body in the preview, so it only matches a component that makes
    // up the whole body; the editor matches it block by block. Once the preview matches it the same
    // way, expect “Video dQw4w9WgXcQ” in the preview instead of the shortcode
    await cms.seed({
      'content/posts/launch-day.md':
        '---\ntitle: Launch Day\n---\n\nWatch this.\n\n{{< youtube dQw4w9WgXcQ >}}\n',
    });
    await cms.signIn();
    await page.getByRole('row', { name: /Launch Day/ }).click();

    const preview = page.getByRole('document', { name: 'Content Preview' });

    await expect(preview).toContainText('{{< youtube dQw4w9WgXcQ >}}');
    await expect(preview.locator('.video')).toHaveCount(0);
  });
});

test.describe('an editor component in the inline mode', () => {
  test.use({ config: CONFIG });

  /**
   * Register a status component, rendered as a select box within the text.
   * @param {Page} page Page.
   * @param {string} [fields] Fields option, as a script.
   */
  const registerStatus = async (page, fields) => {
    await addScripts(page, {
      after: `
        CMS.registerEditorComponent({
          id: 'status',
          label: 'Status',
          mode: 'inline',
          fields: ${fields ?? "[{ name: 'value', label: 'Value', widget: 'select', options: ['draft', 'done'] }]"},
          pattern: /\\[status:(\\w+)\\]/,
          fromBlock: (match) => ({ value: match[1] }),
          toBlock: ({ value }) => '[status:' + value + ']',
          toPreview: ({ value }) => '<span>' + value + '</span>',
        });
      `,
    });
  };

  test('renders the control within the text, which updates the component', async ({
    cms,
    page,
  }) => {
    await registerStatus(page);
    await cms.open();
    await cms.seed({
      'content/posts/launch-day.md':
        '---\ntitle: Launch Day\n---\n\nThe post is [status:draft] now.\n',
    });
    await cms.signIn();
    await page.getByRole('row', { name: /Launch Day/ }).click();

    const editor = getEditor(page);
    const body = editor.getByRole('textbox', { name: 'Body' });
    const component = body.getByRole('group', { name: 'Status', exact: true });

    // The control sits within the paragraph, without a label or a dialog
    await expect(body.locator('p').getByRole('group', { name: 'Status' })).toBeVisible();
    await expect(component.getByRole('combobox', { name: 'Value' })).toHaveText(/draft/);
    await expect(component.getByRole('heading')).toHaveCount(0);

    await cms.chooseMenuItem(
      component.getByRole('combobox', { name: 'Value' }),
      page.getByRole('option', { name: 'done' }),
    );
    await editor.getByRole('button', { name: 'Save' }).click();
    await expect
      .poll(async () => (await cms.readRepo())['content/posts/launch-day.md'])
      .toBe('---\ntitle: Launch Day\n---\n\nThe post is [status:done] now.\n');
  });

  test('removes the component with the Backspace key', async ({ cms, page }) => {
    await registerStatus(page);
    await cms.open();
    await cms.seed({
      'content/posts/launch-day.md':
        '---\ntitle: Launch Day\n---\n\nThe post is [status:draft] now\n',
    });
    await cms.signIn();
    await page.getByRole('row', { name: /Launch Day/ }).click();

    const editor = getEditor(page);
    const body = editor.getByRole('textbox', { name: 'Body' });

    await expect(body.getByRole('group', { name: 'Status' })).toBeVisible();
    // Place the caret right after the component, at the start of the text following it
    await body.getByText('now').click();
    await body.evaluate((element) => {
      const text = [...element.querySelectorAll('[data-lexical-text]')].find((span) =>
        span.textContent?.includes('now'),
      )?.firstChild;

      const range = document.createRange();

      range.setStart(/** @type {Node} */ (text), 0);
      window.getSelection()?.removeAllRanges();
      window.getSelection()?.addRange(range);
    });
    await page.keyboard.press('Backspace');
    await expect(body.getByRole('group', { name: 'Status' })).toHaveCount(0);
    await expect(body.locator('p')).toHaveText('The post is  now');

    await editor.getByRole('button', { name: 'Save' }).click();
    await expect
      .poll(async () => (await cms.readRepo())['content/posts/launch-day.md'])
      .toBe('---\ntitle: Launch Day\n---\n\nThe post is  now\n');
  });

  test('reports a config error for a field the mode can’t have', async ({ cms, page }) => {
    await registerStatus(page, "[{ name: 'value', label: 'Value', widget: 'text' }]");
    await cms.open();
    await expect(
      // The component name is wrapped in bidi isolates
      page.getByText(/component: The inline mode requires a single Boolean/),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: 'Work with Test Repository' })).toBeHidden();
  });
});

test.describe('onInsert() of a field-based editor component', () => {
  test.use({ config: CONFIG });

  /**
   * Open a post whose body reads `See this now.`, with `this` in bold, select the word, and insert
   * a link component, which is edited in a dialog.
   * @param {object} args Arguments.
   * @param {any} args.cms CMS fixture.
   * @param {Page} args.page Page.
   * @param {boolean} [args.formatted] Whether the component keeps the formatting of its text.
   * @returns {Promise<{ editor: Locator, body: Locator, dialog: Locator }>} Content editor, body
   * field and component dialog.
   */
  const insertLink = async ({ cms, page, formatted = false }) => {
    // A link shortcode wrapping its text
    await addScripts(page, {
      after: `
        CMS.registerEditorComponent({
          id: 'link',
          label: 'Link',
          mode: 'dialog',
          fields: [
            { name: 'text', label: 'Text', widget: '${formatted ? 'markdown' : 'string'}' },
            { name: 'url', label: 'URL', default: 'https://' },
          ],
          pattern: /{% link "(?<url>[^"]*)" %}(?<text>.*?){% endlink %}/,
          toBlock: ({ text = '', url = '' }) => '{% link "' + url + '" %}' + text + '{% endlink %}',
          onInsert: ({ selectedText, selectedMarkdown }) => ({
            text: ${formatted ? 'selectedMarkdown' : 'selectedText'},
          }),
        });
      `,
    });
    await cms.open();
    await cms.seed({
      'content/posts/launch-day.md': '---\ntitle: Launch Day\n---\n\nSee **this** now.\n',
    });
    await cms.signIn();
    await page.getByRole('row', { name: /Launch Day/ }).click();

    const editor = getEditor(page);
    const field = editor.getByRole('group', { name: /Body.*Field/ });
    const body = editor.getByRole('textbox', { name: 'Body' });

    await body.getByText('this', { exact: true }).evaluate((element) => {
      const range = document.createRange();

      range.selectNodeContents(element);
      window.getSelection()?.removeAllRanges();
      window.getSelection()?.addRange(range);
    });

    await cms.chooseMenuItem(
      field.getByRole('button', { name: 'Insert' }),
      page.getByRole('menuitem', { name: 'Link' }),
    );

    return { editor, body, dialog: page.getByRole('dialog', { name: 'Link' }) };
  };

  test('fills in the new component with the selected text', async ({ cms, page }) => {
    const { editor, dialog } = await insertLink({ cms, page });

    // The dialog starts with the selected text, and the default of the other field
    await expect(dialog.getByRole('textbox', { name: 'Text' })).toHaveValue('this');
    await expect(dialog.getByRole('textbox', { name: 'URL' })).toHaveValue('https://');
    await dialog.getByRole('textbox', { name: 'URL' }).fill('https://example.com');
    await dialog.getByRole('button', { name: 'Insert' }).click();
    await editor.getByRole('button', { name: 'Save' }).click();
    await expect
      .poll(async () => (await cms.readRepo())['content/posts/launch-day.md'])
      .toBe(
        '---\ntitle: Launch Day\n---\n\n' +
          'See {% link "https://example.com" %}this{% endlink %} now.\n',
      );
  });

  test('keeps the formatting of the selected text for a rich text field', async ({ cms, page }) => {
    const { editor, dialog } = await insertLink({ cms, page, formatted: true });

    await expect(
      dialog.getByRole('textbox', { name: 'Text' }).getByText('this', { exact: true }),
    ).toHaveCSS('font-weight', '700');
    await dialog.getByRole('textbox', { name: 'URL' }).fill('https://example.com');
    // The toolbar of the nested editor has an Insert button as well
    await dialog.getByRole('button', { name: 'Insert' }).last().click();
    await editor.getByRole('button', { name: 'Save' }).click();
    await expect
      .poll(async () => (await cms.readRepo())['content/posts/launch-day.md'])
      .toBe(
        '---\ntitle: Launch Day\n---\n\n' +
          'See {% link "https://example.com" %}**this**{% endlink %} now.\n',
      );
  });

  test('brings back the selected text when the insertion is cancelled', async ({ cms, page }) => {
    const { body, dialog } = await insertLink({ cms, page });

    await expect(dialog.getByRole('textbox', { name: 'Text' })).toHaveValue('this');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();

    // The text is back in one paragraph, still selected
    await expect(body.locator('p')).toHaveCount(1);
    await expect(body.locator('p')).toHaveText('See this now.');
    await expect(body.getByText('this', { exact: true })).toHaveCSS('font-weight', '700');
    await expect.poll(() => page.evaluate(() => window.getSelection()?.toString())).toBe('this');
    await expect(body.getByRole('group', { name: 'Link' })).toHaveCount(0);
  });
});

test.describe('toPreview() arguments', () => {
  test.use({ config: CONFIG });

  test.beforeEach(async ({ cms, page }) => {
    // A figure whose preview shows the URL `getAsset` resolves rather than an `<img>`, as the CMS
    // replaces the `src` of an image by itself. The `fields` argument is read the way the built-in
    // image component of Decap CMS does
    await addScripts(page, {
      after: `
        CMS.registerEditorComponent({
          id: 'figure',
          label: 'Figure',
          fields: [
            { name: 'src', label: 'Image', widget: 'image' },
            { name: 'caption', label: 'Caption', required: false },
          ],
          pattern: /^{{< figure src="(?<src>.*?)" >}}$/m,
          toBlock: ({ src = '' }) => '{{< figure src="' + src + '" >}}',
          toPreview: ({ src = '' }, getAsset, fields) => {
            const imageField = fields?.find((field) => field.get('widget') === 'image');
            const element = document.createElement('figure');

            element.dataset.src = src;
            element.dataset.url = getAsset(src, imageField)?.url ?? '';
            element.dataset.field = imageField?.get('name') ?? '';

            return element;
          },
        });
      `,
    });
    await cms.open();
  });

  /**
   * Get the figure preview for the given path.
   * @param {Page} page Page.
   * @param {string} src Path in the Markdown.
   * @returns {Locator} Figure.
   */
  const getFigure = (page, src) =>
    page.getByRole('document', { name: 'Content Preview' }).locator(`figure[data-src="${src}"]`);

  test('resolves a file in the repository, and passes the fields', async ({ cms, page }) => {
    await cms.seed({
      'static/images/photo.png': createPNG({ color: [40, 120, 200] }),
      'content/posts/gallery.md':
        '---\ntitle: Gallery\n---\n\n{{< figure src="/images/photo.png" >}}\n',
    });
    await cms.signIn();
    await page.getByRole('row', { name: /Gallery/ }).click();

    const figure = getFigure(page, '/images/photo.png');

    // The asset has the public path until the file is read from the repository, which doesn’t point
    // to a file that hasn’t been published; the preview is computed again with the blob URL
    await expect(figure).toHaveAttribute('data-url', /^blob:/);
    await expect(figure).toHaveAttribute('data-field', 'src');
  });

  test('resolves a file picked in the component but not saved yet', async ({ cms, page }) => {
    await cms.signIn();

    const editor = await createPost(page, 'Gallery');
    const field = editor.getByRole('group', { name: /Body.*Field/ });

    await cms.chooseMenuItem(
      field.getByRole('button', { name: 'Insert' }),
      page.getByRole('menuitem', { name: 'Figure' }),
    );
    await field
      .getByRole('group', { name: 'Figure', exact: true })
      .getByRole('group', { name: /Image/ })
      .locator('input[type="file"]')
      .first()
      .setInputFiles({
        name: 'dome.png',
        mimeType: 'image/png',
        buffer: createPNG({ color: [200, 180, 40] }),
      });

    const figure = page
      .getByRole('document', { name: 'Content Preview' })
      .locator('figure[data-src]:not([data-src=""])');

    await expect(figure).toHaveAttribute('data-url', /^blob:/);
  });

  test('returns an external URL as is, and nothing for a missing file', async ({ cms, page }) => {
    await cms.seed({
      'content/posts/gallery.md':
        '---\ntitle: Gallery\n---\n\n{{< figure src="https://example.com/photo.png" >}}\n\n' +
        '{{< figure src="/images/missing.png" >}}\n',
    });
    await cms.signIn();
    await page.getByRole('row', { name: /Gallery/ }).click();

    await expect(getFigure(page, 'https://example.com/photo.png')).toHaveAttribute(
      'data-url',
      'https://example.com/photo.png',
    );
    await expect(getFigure(page, '/images/missing.png')).toHaveAttribute('data-url', '');
  });
});

test.describe('a relative media_folder in a component', () => {
  // Each post is a folder with its images in `medias` next to it, like a Hugo page bundle. The
  // cover field puts its images there as well
  test.use({
    config: {
      ...BASE_CONFIG,
      collections: [
        {
          ...BASE_CONFIG.collections[0],
          path: '{{slug}}/index',
          fields: [
            { name: 'title', label: 'Title' },
            {
              name: 'cover',
              label: 'Cover',
              widget: 'image',
              media_folder: 'medias',
              required: false,
            },
            { name: 'body', label: 'Body', widget: 'markdown' },
          ],
        },
      ],
    },
  });

  test.beforeEach(async ({ cms, page }) => {
    await addScripts(page, {
      after: `
        CMS.registerEditorComponent({
          id: 'figure',
          label: 'Figure',
          fields: [{ name: 'src', label: 'Image', widget: 'image', media_folder: 'medias' }],
          pattern: /^{{< figure src="(?<src>.*?)" >}}$/m,
          toBlock: ({ src = '' }) => '{{< figure src="' + src + '" >}}',
          toPreview: ({ src = '' }) => src,
        });
      `,
    });
    await cms.open();
    await cms.seed({
      'content/posts/lake/index.md':
        '---\ntitle: Lake\ncover: medias/lake.png\n---\n\nCalm water.\n',
      'content/posts/lake/medias/lake.png': createPNG({ color: [40, 120, 200] }),
      'content/posts/dome/index.md': '---\ntitle: Dome\n---\n',
      'content/posts/dome/medias/dome.png': createPNG({ color: [200, 180, 40] }),
    });
    await cms.signIn();
  });

  test('lists the images next to the entry, and picks one', async ({ cms, page }) => {
    await page.getByRole('row', { name: /Lake/ }).click();

    const editor = getEditor(page);
    const field = editor.getByRole('group', { name: /Body.*Field/ });
    const dialog = page.getByRole('dialog', { name: 'Select Image' });

    await cms.chooseMenuItem(
      field.getByRole('button', { name: 'Insert' }),
      page.getByRole('menuitem', { name: 'Figure' }),
    );
    await field
      .getByRole('group', { name: 'Figure', exact: true })
      .getByRole('button', { name: 'Browse' })
      .click();

    // Only the images of this post, not those of another post or the global media folder
    await expect(
      dialog.getByRole('listbox', { name: 'Available Images' }).getByRole('option'),
    ).toHaveText([/lake\.png/]);
    await dialog.getByRole('option', { name: 'lake.png' }).click();
    await dialog.getByRole('button', { name: 'Insert' }).click();
    await expect(dialog).toBeHidden();
    await editor.getByRole('button', { name: 'Save' }).click();

    await expect
      .poll(async () => (await cms.readRepo())['content/posts/lake/index.md'])
      .toBe(
        '---\ntitle: Lake\ncover: medias/lake.png\n---\n\nCalm water.\n\n' +
          '{{< figure src="medias/lake.png" >}}\n',
      );
  });
});

test.describe('media in an element preview', () => {
  test.use({ config: CONFIG });

  test('resolves the URLs of a video rendered after the fact', async ({ cms, page }) => {
    // A component rendered by another library, like Comark, which fills the element in later
    await addScripts(page, {
      after: `
        CMS.registerEditorComponent({
          id: 'clip',
          label: 'Clip',
          fields: [{ name: 'src', label: 'Video', widget: 'file' }],
          pattern: /^{{< clip src="(?<src>.*?)" >}}$/m,
          toBlock: ({ src = '' }) => '{{< clip src="' + src + '" >}}',
          toPreview: ({ src = '' }) => {
            const element = document.createElement('div');

            setTimeout(() => {
              element.innerHTML =
                '<video poster="/images/poster.png"><source src="' + src + '"></video>';
            }, 100);

            return element;
          },
        });
      `,
    });
    await cms.open();
    await cms.seed({
      'static/images/clip.mp4': Buffer.from('clip'),
      'static/images/poster.png': createPNG({ color: [10, 20, 30] }),
      'content/posts/clips.md': '---\ntitle: Clips\n---\n\n{{< clip src="/images/clip.mp4" >}}\n',
    });
    await cms.signIn();
    await page.getByRole('row', { name: /Clips/ }).click();

    const video = page.getByRole('document', { name: 'Content Preview' }).locator('video');

    await expect(video).toHaveAttribute('poster', /^blob:/);
    await expect(video.locator('source')).toHaveAttribute('src', /^blob:/);
  });
});

test.describe('html', () => {
  test.use({
    config: {
      ...CONFIG,
      collections: [
        {
          ...CONFIG.collections[0],
          fields: [
            { name: 'title', label: 'Title' },
            { name: 'body', label: 'Body', widget: 'markdown', required: false },
            { name: 'tagline', label: 'Tagline', widget: 'shout', required: false },
          ],
        },
      ],
    },
  });

  test.beforeEach(async ({ page }) => {
    // Components written with the HTM tagged template rather than `h()`, as a page would without a
    // build step. The preview template is only registered when asked for, as it replaces the
    // previews of the fields
    await addScripts(page, {
      after: `
        const { useState } = CMS.React;

        const Badge = ({ label, children }) => html\`
          <span
            class="badge"
            style="--gap: 4px; padding: var(--gap); color: red; font-weight: bold !important"
          >
            \${label}: \${children}
          </span>
        \`;

        const PostPreview = ({ entry }) => {
          const [count, setCount] = useState(0);

          return html\`
            <h1 class="title">\${entry.getIn(['data', 'title'])}</h1>
            <\${Badge} label="Likes">\${count}<//>
            <button onClick=\${() => setCount(count + 1)}>Like</button>
          \`;
        };

        if (window.usePreviewTemplate) {
          CMS.registerPreviewTemplate('posts', PostPreview);
        }

        CMS.registerFieldType(
          'shout',
          ({ value, onChange, forID, classNameWrapper }) => html\`
            <input
              id=\${forID}
              class=\${classNameWrapper}
              value=\${value ?? ''}
              onInput=\${(event) => onChange(event.target.value)}
            />
          \`,
          ({ value }) => html\`<strong class="shout">\${value?.toUpperCase()}</strong>\`,
        );

        CMS.registerEditorComponent({
          id: 'youtube',
          label: 'YouTube',
          fields: [{ name: 'id', label: 'Video ID' }],
          pattern: /^{{< youtube (\\S+) >}}$/,
          fromBlock: (match) => ({ id: match[1] }),
          toBlock: ({ id }) => '{{< youtube ' + id + ' >}}',
          toPreview: ({ id }) => html\`
            <p class="video" style="font-style: italic">Video \${id}</p>
          \`,
        });
      `,
    });
  });

  test('renders a preview template with hooks, attributes and inline styles', async ({
    cms,
    page,
  }) => {
    await page.addInitScript(() => {
      /** @type {any} */ (window).usePreviewTemplate = true;
    });
    await cms.open();
    await cms.seed({ 'content/posts/launch-day.md': '---\ntitle: Launch Day\n---\n\nHello.\n' });
    await cms.signIn();
    await page.getByRole('row', { name: /Launch Day/ }).click();

    const preview = page.frameLocator('iframe').first();
    const badge = preview.locator('.badge');

    await expect(preview.locator('h1.title')).toHaveText('Launch Day');
    await expect(badge).toHaveText('Likes: 0');
    // A `style` string, which React alone rejects, is converted to an object
    await expect(badge).toHaveCSS('color', 'rgb(255, 0, 0)');
    await expect(badge).toHaveCSS('font-weight', '700');
    await expect(badge).toHaveCSS('padding-top', '4px');
    await preview.getByRole('button', { name: 'Like' }).click();
    await expect(badge).toHaveText('Likes: 1');
  });

  test('renders the control and the preview of a field type', async ({ cms, page }) => {
    await cms.open();
    await cms.signIn();

    const editor = await createPost(page, 'Launch Day');
    const input = editor.getByRole('group', { name: /Tagline.*Field/ }).getByRole('textbox');

    await input.fill('we have liftoff');
    await expect(
      page.getByRole('document', { name: 'Content Preview' }).locator('.shout'),
    ).toHaveText('WE HAVE LIFTOFF');
    await editor.getByRole('button', { name: 'Save' }).click();

    await expect
      .poll(async () => (await cms.readRepo())['content/posts/launch-day.md'])
      .toBe('---\ntitle: Launch Day\ntagline: we have liftoff\n---\n');
  });

  test('renders the preview of an editor component', async ({ cms, page }) => {
    await cms.open();
    await cms.seed({
      'content/posts/launch-day.md': '---\ntitle: Launch Day\n---\n\n{{< youtube dQw4w9WgXcQ >}}\n',
    });
    await cms.signIn();
    await page.getByRole('row', { name: /Launch Day/ }).click();

    const video = page.getByRole('document', { name: 'Content Preview' }).locator('.video');

    await expect(video).toHaveText('Video dQw4w9WgXcQ');
    await expect(video).toHaveCSS('font-style', 'italic');
  });
});

test.describe('CMS.registerPreviewStyle()', () => {
  test.use({ config: CONFIG });

  test('styles the preview with a raw stylesheet and a linked one', async ({ cms, page }) => {
    await page.route('**/preview.css', (route) =>
      route.fulfill({ contentType: 'text/css', body: 'p { font-style: italic; }' }),
    );
    await addScripts(page, {
      after: `
        CMS.registerPreviewStyle('h1 { color: rgb(200, 0, 0); }', { raw: true });
        CMS.registerPreviewStyle('/preview.css');
      `,
    });
    await cms.open();
    await cms.seed({
      'content/posts/styled.md': '---\ntitle: Styled\n---\n\n# Big News\n\nRead on.\n',
    });
    await cms.signIn();
    await page.getByRole('row', { name: /Styled/ }).click();

    // With custom styles, the preview is rendered in an iframe, which they can’t leak out of
    const frame = page.getByRole('group', { name: 'Preview Content' }).frameLocator('iframe');

    await expect(frame.locator('h1', { hasText: 'Big News' })).toHaveCSS('color', 'rgb(200, 0, 0)');
    await expect(frame.locator('p', { hasText: 'Read on.' })).toHaveCSS('font-style', 'italic');
    // The rest of the page isn’t styled
    await expect(
      page.getByRole('group', { name: /Body.*Field/ }).getByRole('heading', { name: 'Big News' }),
    ).not.toHaveCSS('color', 'rgb(200, 0, 0)');
  });
});

test.describe('CMS.registerPreviewStyle() and the built-in field previews', () => {
  test.use({
    config: {
      ...BASE_CONFIG,
      collections: [
        {
          ...BASE_CONFIG.collections[0],
          fields: [
            { name: 'title', label: 'Title' },
            {
              name: 'author',
              label: 'Author',
              widget: 'object',
              fields: [{ name: 'name', label: 'Name' }],
            },
            {
              name: 'links',
              label: 'Links',
              widget: 'list',
              types: [{ name: 'page', label: 'Page', fields: [{ name: 'url', label: 'URL' }] }],
            },
            { name: 'meta', label: 'Meta', widget: 'keyvalue' },
          ],
        },
      ],
    },
  });

  /**
   * Open an entry with the given preview style.
   * @param {object} args Arguments.
   * @param {import('../fixtures/test.js').CMS} args.cms CMS.
   * @param {Page} args.page Page.
   * @param {string} args.css CSS code to register.
   * @returns {Promise<import('@playwright/test').FrameLocator>} Preview frame.
   */
  const openStyledEntry = async ({ cms, page, css }) => {
    await addScripts(page, {
      after: `CMS.registerPreviewStyle(${JSON.stringify(css)}, { raw: true });`,
    });
    await cms.open();
    await cms.seed({
      'content/posts/styled.md': [
        '---',
        'title: Styled',
        'author:',
        '  name: Melvin',
        'links:',
        '  - type: page',
        '    url: about',
        'meta:',
        '  color: red',
        '---',
        '',
      ].join('\n'),
    });
    await cms.signIn();
    await page.getByRole('row', { name: /Styled/ }).click();

    return page.getByRole('group', { name: 'Preview Content' }).frameLocator('iframe');
  };

  test('keeps their look in the frame, in the colors of the site', async ({ cms, page }) => {
    // The site has a light design whatever the theme of the CMS is
    await page.emulateMedia({ colorScheme: 'dark' });

    const frame = await openStyledEntry({ cms, page, css: 'body { color: rgb(0, 0, 0); }' });
    const title = frame.locator('[data-key-path="title"]');
    const box = frame.locator('[data-key-path="author"] .subsection');
    const header = frame.locator('[data-key-path="links"] .header');
    const table = frame.locator('[data-key-path="meta"] table');

    await expect(title.locator('p')).toHaveCSS('font-size', '25px');
    await expect(title.locator('p')).toHaveCSS('font-weight', '700');
    await expect(title.locator('h4')).toHaveCSS('font-size', '13px');
    await expect(title.locator('h4')).toHaveCSS('color', 'color(srgb 0 0 0 / 0.75)');
    await expect(box).toHaveCSS('border-top-width', '2px');
    await expect(box).toHaveCSS('border-top-style', 'solid');
    await expect(box).toHaveCSS('border-top-color', 'color(srgb 0 0 0 / 0.2)');
    await expect(box).toHaveCSS('border-top-left-radius', '4px');
    await expect(header).toHaveCSS('font-size', '13px');
    await expect(header).toHaveCSS('background-color', /^color\(srgb 0 0 0 \/ 0\.15/);
    await expect(table.locator('td').first()).toHaveCSS('padding-left', '8px');
    await expect(table.locator('td').first()).toHaveCSS('border-top-width', '1px');
    await expect(table.locator('th').first()).toHaveCSS('font-weight', '400');
  });

  test('lets the site override them with simple rules', async ({ cms, page }) => {
    const frame = await openStyledEntry({
      cms,
      page,
      css: `
        h4 { color: rgb(200, 0, 0); font-size: 20px; }
        p { font-weight: 300; }
        [data-key-path='title'] p { font-size: 40px; }
        div { border: 5px dotted rgb(0, 0, 200); border-radius: 0; }
        @layer site { td { padding: 20px; } }
        th { background-color: rgb(0, 200, 0); }
      `,
    });

    const title = frame.locator('[data-key-path="title"]');
    const box = frame.locator('[data-key-path="author"] .subsection');
    const table = frame.locator('[data-key-path="meta"] table');

    await expect(title.locator('h4')).toHaveCSS('color', 'rgb(200, 0, 0)');
    await expect(title.locator('h4')).toHaveCSS('font-size', '20px');
    await expect(title.locator('p')).toHaveCSS('font-weight', '300');
    await expect(title.locator('p')).toHaveCSS('font-size', '40px');
    await expect(box).toHaveCSS('border-top', '5px dotted rgb(0, 0, 200)');
    await expect(box).toHaveCSS('border-top-left-radius', '0px');
    await expect(table.locator('td').first()).toHaveCSS('padding-left', '20px');
    await expect(table.locator('th').first()).toHaveCSS('background-color', 'rgb(0, 200, 0)');
  });
});

test.describe('CMS.registerPreviewStyle() with a collection or file', () => {
  test.use({
    config: {
      ...CONFIG,
      singletons: [
        {
          name: 'about',
          label: 'About',
          file: 'content/about.md',
          fields: [
            { name: 'title', label: 'Title' },
            { name: 'body', label: 'Body', widget: 'markdown' },
          ],
        },
      ],
    },
  });

  test('styles the preview of the given collection or singleton only', async ({ cms, page }) => {
    await addScripts(page, {
      after: `
        CMS.registerPreviewStyle('h1 { color: rgb(200, 0, 0); }', {
          raw: true,
          collection: 'posts',
        });
        CMS.registerPreviewStyle('h1 { color: rgb(0, 0, 200); }', {
          raw: true,
          collection: '_singletons',
          file: 'about',
        });
      `,
    });
    await cms.open();
    await cms.seed({
      'content/posts/styled.md': '---\ntitle: Styled\n---\n\n# Big News\n',
      'content/about.md': '---\ntitle: About\n---\n\n# About Us\n',
    });
    await cms.signIn();
    await page.getByRole('row', { name: /Styled/ }).click();

    const frame = page.getByRole('group', { name: 'Preview Content' }).frameLocator('iframe');

    await expect(frame.locator('h1', { hasText: 'Big News' })).toHaveCSS('color', 'rgb(200, 0, 0)');

    await page.evaluate(() => {
      window.location.hash = '#/collections/_singletons/entries/about';
    });

    await expect(frame.locator('h1', { hasText: 'About Us' })).toHaveCSS('color', 'rgb(0, 0, 200)');
  });
});

test.describe('CMS.registerStringTransformation()', () => {
  test.use({
    config: {
      ...BASE_CONFIG,
      collections: [
        {
          ...BASE_CONFIG.collections[0],
          summary: "{{title | wrap('[', ' {{fields.body}}]') | upper}}",
          fields: [
            { name: 'title', label: 'Title' },
            { name: 'body', label: 'Body', widget: 'text' },
            {
              name: 'initials',
              label: 'Initials',
              widget: 'compute',
              value: '{{fields.title | initials}}',
            },
          ],
        },
      ],
    },
  });

  test('applies a custom transformation to a summary and a Compute field', async ({
    cms,
    page,
  }) => {
    await addScripts(page, {
      after: `
        CMS.registerStringTransformation('wrap', (value, { args: [before, after] }) =>
          before + value + after,
        );
        CMS.registerStringTransformation('initials', (value) =>
          String(value).split(' ').map((word) => word[0]).join(''),
        );
      `,
    });
    await cms.open();
    await cms.seed({ 'content/posts/hello.md': '---\ntitle: Hello\n---\n\nWorld\n' });
    await cms.signIn();

    // The nested template in the argument is resolved before the transformation runs, and the
    // output is chained to the built-in `upper`
    await expect(getEntryRows(page)).toHaveText([/\[HELLO WORLD\]/]);

    const editor = await createPost(page, 'Launch Day Party');

    await editor.getByRole('textbox', { name: 'Body' }).fill('Join us!');

    // A Compute field has no control of its own, but its value shows in the preview
    await expect(
      editor.getByRole('document', { name: 'Content Preview' }).getByText('LDP'),
    ).toBeVisible();
    await editor.getByRole('button', { name: 'Save' }).click();

    await expect
      .poll(async () => (await cms.readRepo())['content/posts/launch-day-party.md'])
      .toBe('---\ntitle: Launch Day Party\ninitials: LDP\n---\n\nJoin us!\n');
  });
});

test.describe('CMS.registerEventListener()', () => {
  test.use({ config: CONFIG });

  test('changes the data before saving, and reports the saved entry', async ({ cms, page }) => {
    await addScripts(page, {
      after: `
        window.events = [];
        CMS.registerEventListener({
          name: 'preSave',
          handler: ({ entry }) => {
            window.events.push('preSave');

            return entry.get('data').set('title', entry.get('data').get('title').toUpperCase());
          },
        });
        CMS.registerEventListener({
          name: 'postSave',
          handler: ({ entry }) => {
            const title = entry.getIn(['data', 'title']);

            window.events.push('postSave ' + entry.get('slug') + ' ' + title);
          },
        });
      `,
    });
    await cms.open();
    await cms.signIn();

    const editor = await createPost(page, 'Quiet Night');

    await editor.getByRole('textbox', { name: 'Body' }).click();
    await page.keyboard.type('Stars out.');
    await editor.getByRole('button', { name: 'Save' }).click();

    // The listener’s change is what’s written
    await expect
      .poll(async () => (await cms.readRepo())['content/posts/quiet-night.md'])
      .toBe('---\ntitle: QUIET NIGHT\n---\n\nStars out.\n');
    await expect
      .poll(() => page.evaluate(() => /** @type {any} */ (window).events))
      .toEqual(['preSave', 'postSave quiet-night QUIET NIGHT']);
  });

  test.describe('with Editorial Workflow', () => {
    test.use({ config: WORKFLOW_CONFIG });

    test('reports publishing an entry', async ({ cms, github, page }) => {
      openEntryPullRequest(github, {
        slug: 'second-post',
        files: { 'content/posts/second-post.md': post('Second Post', 'Coming soon.') },
        status: 'pending_publish',
      });
      await addScripts(page, {
        after: `
          window.events = [];
          ['prePublish', 'postPublish'].forEach((name) => {
            CMS.registerEventListener({
              name,
              handler: ({ entry }) => {
                window.events.push(name + ' ' + entry.get('slug'));
              },
            });
          });
        `,
      });
      await cms.open();
      await page.getByRole('row', { name: /Second Post/ }).click();
      await page.getByRole('button', { name: 'Publish Entry' }).click();
      await page
        .getByRole('alertdialog', { name: 'Publish Entry' })
        .getByRole('button', { name: 'Publish', exact: true })
        .click();

      await expect
        .poll(() => page.evaluate(() => /** @type {any} */ (window).events))
        .toEqual(['prePublish second-post', 'postPublish second-post']);
    });

    test('reports carrying out a deletion as unpublishing, not publishing', async ({
      cms,
      github,
      page,
    }) => {
      github.commit({ 'content/posts/second-post.md': post('Second Post', 'Going away.') });
      openEntryPullRequest(github, {
        slug: 'second-post',
        files: { 'content/posts/second-post.md': null },
        status: 'pending_deletion',
      });
      // Tells the handlers whether the entry is still published at the time they run
      await page.exposeFunction('isPublished', () =>
        github.readFile('content/posts/second-post.md') !== undefined ? 'published' : 'deleted',
      );
      await addScripts(page, {
        after: `
          window.events = [];
          ['prePublish', 'postPublish', 'preUnpublish', 'postUnpublish'].forEach((name) => {
            CMS.registerEventListener({
              name,
              handler: async ({ entry }) => {
                const state = await window.isPublished();

                window.events.push(name + ' ' + entry.get('slug') + ' ' + state);
              },
            });
          });
        `,
      });
      await cms.open();
      await getCard(await openBoard(page), 'Second Post')
        .getByRole('button', { name: 'Delete Entry' })
        .click();
      await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();

      await expect.poll(() => github.pullRequests[0].state).toBe('merged');
      await expect
        .poll(() => page.evaluate(() => /** @type {any} */ (window).events))
        // Before the merge takes the entry off the branch, and after
        .toEqual(['preUnpublish second-post published', 'postUnpublish second-post deleted']);
    });

    test.describe('with a `prePublish` listener that changes the entry', () => {
      const PATH = 'content/posts/second-post.md';
      const BRANCH = 'cms/posts/second-post';
      /** File content of the post once the listener has filled in `published`. */
      const PUBLISHED = '---\ntitle: Second Post\npublished: On launch day\n---\n\nComing soon.\n';

      /**
       * Listeners that fill in an empty `published` field before publishing, and record the value
       * the entry has once published.
       */
      const FILL_IN_PUBLISHED = `
        window.events = [];
        CMS.registerEventListener({
          name: 'prePublish',
          handler: ({ entry }) => {
            const data = entry.get('data');

            return data.get('published') ? data : data.set('published', 'On launch day');
          },
        });
        CMS.registerEventListener({
          name: 'postPublish',
          handler: ({ entry }) => {
            window.events.push('postPublish ' + entry.getIn(['data', 'published']));
          },
        });
      `;

      test.use({
        config: {
          ...WORKFLOW_CONFIG,
          collections: [
            {
              ...WORKFLOW_CONFIG.collections[0],
              fields: [
                { name: 'title', label: 'Title' },
                { name: 'published', label: 'Published', required: false },
                { name: 'body', label: 'Body', widget: 'markdown' },
              ],
            },
          ],
        },
      });

      /**
       * Open a pull request for a post that’s ready, then sign in and publish it from the editor.
       * @param {object} args Arguments.
       * @param {any} args.cms CMS fixture.
       * @param {any} args.github GitHub mock.
       * @param {Page} args.page Page.
       * @param {string} [args.file] File content of the post.
       * @returns {Promise<{ pullRequest: any, head: string }>} Pull request, and the commit its
       * branch points at before publishing.
       */
      const publishReadyPost = async ({
        cms,
        github,
        page,
        file = post('Second Post', 'Coming soon.'),
      }) => {
        const pullRequest = openEntryPullRequest(github, {
          slug: 'second-post',
          files: { [PATH]: file },
          status: 'pending_publish',
        });

        const { oid: head } = github.getHead(BRANCH);

        await cms.open();
        await page.getByRole('row', { name: /Second Post/ }).click();
        await page.getByRole('button', { name: 'Publish Entry' }).click();
        await page
          .getByRole('alertdialog', { name: 'Publish Entry' })
          .getByRole('button', { name: 'Publish', exact: true })
          .click();

        return { pullRequest, head };
      };

      test('commits the change to the branch, then merges it', async ({ cms, github, page }) => {
        await addScripts(page, { after: FILL_IN_PUBLISHED });

        const { pullRequest, head } = await publishReadyPost({ cms, github, page });

        await expect.poll(() => pullRequest.state).toBe('merged');
        expect(github.readFile(PATH)).toBe(PUBLISHED);
        // Exactly one commit on top of the branch as it was
        expect(github.getCommit(pullRequest.lastHead).parents).toEqual([head]);
        await expect
          .poll(() => page.evaluate(() => /** @type {any} */ (window).events))
          .toEqual(['postPublish On launch day']);
      });

      test('makes no commit when the data is returned unchanged', async ({ cms, github, page }) => {
        await addScripts(page, { after: FILL_IN_PUBLISHED });

        const { pullRequest, head } = await publishReadyPost({
          cms,
          github,
          page,
          file: PUBLISHED,
        });

        await expect.poll(() => pullRequest.state).toBe('merged');
        expect(pullRequest.lastHead).toBe(head);
        expect(github.readFile(PATH)).toBe(PUBLISHED);
      });

      test('leaves the pull request open when the listener throws', async ({
        cms,
        github,
        page,
      }) => {
        await addScripts(page, {
          after: `
            CMS.registerEventListener({
              name: 'prePublish',
              handler: () => {
                throw new Error('Not today');
              },
            });
          `,
        });

        const { pullRequest, head } = await publishReadyPost({ cms, github, page });

        await expect(page.getByRole('alert').filter({ hasText: /Couldn’t publish/ })).toBeVisible();
        expect(pullRequest.state).toBe('open');
        expect(github.getHead(BRANCH).oid).toBe(head);
        expect(github.readFile(PATH)).toBeUndefined();
      });

      test.describe('with direct publishing', () => {
        test.use({
          config: {
            ...WORKFLOW_CONFIG,
            publish_mode: { type: 'editorial_workflow', direct_publish: true },
            collections: [
              {
                ...WORKFLOW_CONFIG.collections[0],
                fields: [
                  { name: 'title', label: 'Title' },
                  { name: 'published', label: 'Published', required: false },
                  { name: 'body', label: 'Body', widget: 'markdown' },
                ],
              },
            ],
          },
        });

        test('writes the change in the same commit as the save', async ({ cms, github, page }) => {
          await addScripts(page, {
            after: `
              window.events = [];
              ['preSave', 'prePublish', 'postSave', 'postPublish'].forEach((name) => {
                CMS.registerEventListener({
                  name,
                  handler: ({ entry }) => {
                    window.events.push(name);

                    if (name === 'prePublish') {
                      return entry.get('data').set('published', 'On launch day');
                    }

                    return undefined;
                  },
                });
              });
            `,
          });
          await cms.open();

          const editor = await createPost(page, 'Second Post');

          await editor.getByRole('textbox', { name: 'Body' }).click();
          await page.keyboard.type('Coming soon.');

          const commitCount = github.commits.length;

          await cms.chooseMenuItem(
            editor.getByRole('button', { name: 'More Options' }).first(),
            page.getByRole('menuitem', { name: 'Save and Publish' }),
          );

          await expect.poll(() => github.readFile(PATH)).toBe(PUBLISHED);
          await expect
            .poll(() => page.evaluate(() => /** @type {any} */ (window).events))
            .toEqual(['preSave', 'prePublish', 'postSave', 'postPublish']);
          expect(github.commits.length).toBe(commitCount + 1);
          expect(github.pullRequests).toEqual([]);
        });
      });
    });
  });
});

test.describe('CMS.registerCustomPage()', () => {
  test.use({ config: CONFIG });

  test('adds a React page, an embedded page and a link to the toolbar', async ({
    cms,
    context,
    page,
  }) => {
    await page.route('**/stats.html', (route) =>
      route.fulfill({ contentType: 'text/html', body: '<h1>Visitor Stats</h1>' }),
    );
    await context.route('https://example.com/**', (route) =>
      route.fulfill({ contentType: 'text/html', body: '<h1>Docs</h1>' }),
    );
    await addScripts(page, {
      after: `
        const Counter = () => {
          const [count, setCount] = CMS.React.useState(0);

          return h('button', { onClick: () => setCount(count + 1) }, 'Clicked ' + count);
        };

        CMS.registerCustomPage({ id: 'counter', label: 'Counter', component: Counter });
        CMS.registerCustomPage({ id: 'stats', label: 'Stats', url: 'stats.html' });
        CMS.registerCustomPage({
          id: 'docs',
          label: 'Docs',
          icon: 'help',
          url: 'https://example.com/docs',
          newTab: true,
        });
      `,
    });
    await cms.open();
    await cms.signIn();

    const pages = page.getByRole('radiogroup', { name: 'Switch Page' });

    await pages.getByRole('radio', { name: 'Counter' }).click();
    await expect(page).toHaveURL(/#\/pages\/counter$/);
    await expect(pages.getByRole('radio', { name: 'Counter' })).toBeChecked();
    await expect(page).toHaveTitle(/^Counter – /);

    // The component is a live React component, with working hooks
    await page.getByRole('button', { name: 'Clicked 0' }).click();
    await expect(page.getByRole('button', { name: 'Clicked 1' })).toBeVisible();

    await pages.getByRole('radio', { name: 'Stats' }).click();
    await expect(page).toHaveURL(/#\/pages\/stats$/);
    await expect(
      page.frameLocator('iframe[title="Stats"]').getByRole('heading', { name: 'Visitor Stats' }),
    ).toBeVisible();

    // A link opens in a new tab and leaves the CMS where it was
    const popupPromise = context.waitForEvent('page');

    await page.getByRole('button', { name: 'Docs' }).click();
    await expect(await popupPromise).toHaveURL('https://example.com/docs');
    await expect(page).toHaveURL(/#\/pages\/stats$/);

    // The pages can be opened directly, and back to the content library
    await page.goto(page.url().replace(/#.*/, '#/pages/counter'));
    await expect(page.getByRole('button', { name: 'Clicked 0' })).toBeVisible();
    await pages.getByRole('radio', { name: 'Contents' }).click();
    await expect(page.getByRole('button', { name: 'Clicked 0' })).toBeHidden();
  });
});

test.describe('CMS.registerEntrySummary()', () => {
  test.use({
    config: {
      ...BASE_CONFIG,
      collections: [
        {
          name: 'people',
          label: 'People',
          folder: 'content/people',
          create: true,
          thumbnail: false,
          fields: [
            { name: 'title', label: 'Name' },
            { name: 'portrait', label: 'Portrait', widget: 'image' },
          ],
        },
      ],
    },
  });

  test('replaces the text of the entries in the list and grid views', async ({ cms, page }) => {
    await addScripts(page, {
      after: `
        CMS.registerEntrySummary({
          collection: 'people',
          component: ({ data, viewType, getAsset }) => html\`
            <div class="person">
              <img src=\${getAsset(data.portrait)?.url} alt="" width="48" height="48" />
              <strong>\${data.title} (\${viewType})</strong>
              <a href="#/collections/people?from=summary">Website</a>
            </div>
          \`,
        });
      `,
    });
    await cms.open();
    await cms.seed({
      'content/people/ann.md': '---\ntitle: Ann\nportrait: /images/ann.png\n---\n',
      'static/images/ann.png': createPNG({ size: 48 }),
    });
    await cms.signIn();

    const row = page.getByRole('row', { name: 'Ann' });
    const person = row.locator('.person');

    await expect(person.locator('strong')).toHaveText('Ann (list)');
    await expect(person.locator('img')).toHaveAttribute('src', /^blob:/);

    // A link is followed, without opening the entry
    await row.getByRole('link', { name: 'Website' }).click();
    await expect(page).toHaveURL(/#\/collections\/people\?from=summary$/);
    await row.getByRole('link', { name: 'Website' }).press('Enter');
    await expect(page).toHaveURL(/#\/collections\/people\?from=summary$/);

    // The grid view is offered without thumbnails
    await page.getByRole('radio', { name: 'Grid View' }).click();
    await expect(person.locator('strong')).toHaveText('Ann (grid)');

    // Anything else opens the entry, as does Enter on the row
    await person.locator('strong').click();
    await expect(page).toHaveURL(/#\/collections\/people\/entries\/ann$/);
    await page.goBack();
    await row.press('Enter');
    await expect(page).toHaveURL(/#\/collections\/people\/entries\/ann$/);
  });
});
