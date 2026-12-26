import { MONOLINGUAL_CONFIG, MONOLINGUAL_FILES } from '../../fixtures/configs/monolingual.js';
import { createPNG } from '../../fixtures/files.js';
import { moveCaretToEnd, selectText } from '../../fixtures/rich-text.js';
import { expect, test } from '../../fixtures/test.js';
import { chooseFiles, expectFile, getEditor, openEntry, saveEntry } from '../../fixtures/ui.js';

/**
 * @import { Page } from '@playwright/test';
 */

test.use({ config: MONOLINGUAL_CONFIG });

/**
 * Upload the given image in the Select Image dialog the Image button opens, and insert it.
 * @param {Page} page Page.
 * @param {Buffer} image PNG image, uploaded as `dome.png`.
 */
const uploadImageInDialog = async (page, image) => {
  const dialog = page.getByRole('dialog', { name: 'Select Image' });

  await chooseFiles(dialog.getByRole('button', { name: 'Upload' }), {
    name: 'dome.png',
    mimeType: 'image/png',
    buffer: image,
  });
  await dialog.getByRole('button', { name: 'Insert' }).click();
  await expect(dialog).toBeHidden();
};

/**
 * Front matter of the posts seeded here, with every field present, so a save only changes the body.
 */
const FRONT_MATTER = [
  '---',
  'title: Rich Post',
  'date: 2026-04-01',
  'draft: false',
  'category: news',
  'tags: []',
  'author: jane-doe',
  'rating: 3',
  "cover: ''",
  "excerpt: ''",
  '---',
  '',
  '',
].join('\n');

/**
 * Markdown in the style the rich text editor writes, which it reads and writes back unchanged.
 */
const CANONICAL_BODY = [
  '# Heading One',
  '',
  'Some **bold**, _italic_, ~~struck~~ and `code` text with a [link](https://example.com "Title").',
  '',
  '## Lists',
  '',
  '- One',
  '- Two',
  '    - Nested',
  '- Three',
  '',
  '1. First',
  '2. Second',
  '',
  '> A quote',
  '> on two lines',
  '',
  '```js',
  'const x = 1;',
  '```',
  '',
  '| A | B |',
  '| --- | --- |',
  '| 1 | 2 |',
  '',
  'Line with a hard  ',
  'break.',
  '',
  '***',
  '',
  'The end.',
  '',
].join('\n');

const RICH_POST_PATH = 'content/posts/2026-04-rich-post.md';

/**
 * Open the First Light post and wait for its body in the rich text editor.
 * @param {Page} page Page.
 */
const openFirstLight = async (page) => {
  await page.getByRole('row', { name: /First Light/ }).click();
  await expect(
    page.getByRole('group', { name: /Body.*Field/ }).getByRole('textbox', { name: 'Body' }),
  ).toContainText('The observatory opens its doors.');
};

/**
 * Seed a post whose body is the given Markdown, and open it.
 * @param {object} fixtures Fixtures.
 * @param {any} fixtures.cms CMS fixture.
 * @param {Page} fixtures.page Page.
 * @param {string} body Body Markdown.
 */
const openRichPost = async ({ cms, page }, body) => {
  await cms.open();
  await cms.seed({ ...MONOLINGUAL_FILES, [RICH_POST_PATH]: `${FRONT_MATTER}${body}\n` });
  await cms.signIn();
  await page.getByRole('row', { name: /Rich Post/ }).click();
};

test.describe('editing', () => {
  test.beforeEach(async ({ cms, page }) => {
    await cms.open();
    await cms.seed(MONOLINGUAL_FILES);
    await cms.signIn();
    await openFirstLight(page);
  });

  test('formats the selected text with the toolbar', async ({ cms, page }) => {
    const editor = getEditor(page);
    const field = editor.getByRole('group', { name: /Body.*Field/ });
    const body = field.getByRole('textbox', { name: 'Body' });

    await body.getByText(/observatory/).dblclick({ position: { x: 60, y: 8 } });
    await field.getByRole('button', { name: 'Italic' }).click();
    await body.getByText(/opens/).dblclick({ position: { x: 20, y: 8 } });
    await field.getByRole('button', { name: 'Bold' }).click();
    await body.getByText(/doors/).dblclick({ position: { x: 45, y: 8 } });
    await field.getByRole('button', { name: 'Link' }).click();

    // With text selected, the floating link editor takes the URL
    const linkEditor = field.getByRole('group', { name: 'Link', exact: true });

    await linkEditor.getByRole('textbox', { name: 'URL' }).fill('https://example.com/doors');
    await linkEditor.getByRole('button', { name: 'Insert' }).click();

    // The preview follows the editor
    const preview = editor.getByRole('document', { name: 'Content Preview' });

    await expect(preview.locator('strong')).toHaveText('opens');
    await expect(preview.getByRole('link', { name: 'doors' })).toHaveAttribute(
      'href',
      'https://example.com/doors',
    );

    await editor.getByRole('button', { name: 'Save' }).click();
    await expect
      .poll(async () => (await cms.readRepo())['content/posts/2026-01-first-light.md'])
      .toContain('\nThe _observatory_ **opens** its [doors](https://example.com/doors).\n');
  });

  test('changes the block style with the text style menu', async ({ cms, page }) => {
    const editor = getEditor(page);
    const field = editor.getByRole('group', { name: /Body.*Field/ });

    await field
      .getByRole('textbox', { name: 'Body' })
      .getByText(/observatory/)
      .click();
    await cms.chooseMenuItem(
      field.getByRole('button', { name: 'Show Text Style Options' }),
      page.getByRole('menuitemcheckbox', { name: 'Heading 2' }),
    );
    await expect(field.getByRole('textbox', { name: 'Body' }).getByRole('heading')).toHaveText(
      'The observatory opens its doors.',
    );
    // Wait for the change to reach the preview, like a user would see it before saving
    await expect(
      editor
        .getByRole('document', { name: 'Content Preview' })
        .getByRole('heading', { name: 'The observatory opens its doors.' }),
    ).toBeVisible();

    await editor.getByRole('button', { name: 'Save' }).click();
    await expect
      .poll(async () => (await cms.readRepo())['content/posts/2026-01-first-light.md'])
      .toContain('\n## The observatory opens its doors.\n');
  });

  test('turns Markdown typed in the editor into formatting', async ({ cms, page }) => {
    const editor = getEditor(page);

    const body = editor.getByRole('group', { name: /Body.*Field/ }).getByRole('textbox', {
      name: 'Body',
    });

    await moveCaretToEnd(body);
    await page.keyboard.press('Enter');
    await page.keyboard.type('## Visiting Hours');
    await page.keyboard.press('Enter');
    await page.keyboard.type('- Friday');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Saturday');

    await expect(body.getByRole('heading')).toHaveText('Visiting Hours');
    await expect(body.getByRole('listitem')).toHaveText(['Friday', 'Saturday']);

    await editor.getByRole('button', { name: 'Save' }).click();
    await expect
      .poll(async () => (await cms.readRepo())['content/posts/2026-01-first-light.md'])
      .toContain(
        '\nThe observatory opens its doors.\n\n## Visiting Hours\n\n- Friday\n- Saturday\n',
      );
  });

  test('edits the Markdown source and switches back', async ({ cms, page }) => {
    const editor = getEditor(page);
    const field = editor.getByRole('group', { name: /Body.*Field/ });
    const markdownButton = field.getByRole('button', { name: 'Edit in Markdown' });

    await markdownButton.click();
    await expect(markdownButton).toHaveAttribute('aria-pressed', 'true');

    const source = field.getByRole('textbox', { name: 'Body' });

    await expect(source).toHaveValue('The observatory opens its doors.');
    await source.fill('# Open House\n\nThe observatory opens its doors.');

    // The formatting tools edit the source too
    await source.evaluate((/** @type {HTMLTextAreaElement} */ textarea) => {
      const start = textarea.value.indexOf('doors');

      textarea.setSelectionRange(start, start + 'doors'.length);
    });
    await field.getByRole('button', { name: 'Bold' }).click();
    await expect(source).toHaveValue('# Open House\n\nThe observatory opens its **doors**.');
    await markdownButton.click();

    await expect(source.getByRole('heading')).toHaveText('Open House');
    await expect(source.locator('strong')).toHaveText('doors');

    await editor.getByRole('button', { name: 'Save' }).click();
    await expect
      .poll(async () => (await cms.readRepo())['content/posts/2026-01-first-light.md'])
      .toContain('\n# Open House\n\nThe observatory opens its **doors**.\n');
  });

  test('inserts an image with the image component', async ({ cms, page }) => {
    const image = createPNG({ color: [200, 180, 40] });
    const editor = getEditor(page);
    const field = editor.getByRole('group', { name: /Body.*Field/ });

    // Start a new paragraph, as an image is inserted inline at the caret
    await moveCaretToEnd(field.getByRole('textbox', { name: 'Body' }));
    await page.keyboard.press('Enter');
    // The Image button asks for the image first, which is then inserted
    await field.getByRole('button', { name: 'Image', exact: true }).click();
    await uploadImageInDialog(page, image);

    const component = field.getByRole('group', { name: 'Image', exact: true });

    await component.getByRole('textbox', { name: 'Alt Text' }).fill('The dome at night');
    await editor.getByRole('button', { name: 'Save' }).click();

    await expect
      .poll(async () => (await cms.readRepo())['content/posts/2026-01-first-light.md'])
      .toContain('\nThe observatory opens its doors.\n\n![The dome at night](/uploads/dome.png)\n');
    expect(await cms.readRepoFile('static/uploads/dome.png')).toEqual(image);
  });
});

test.describe('editor components in a table', () => {
  test('inserts an image into a table cell', async ({ cms, page }) => {
    const image = createPNG({ color: [40, 120, 200] });

    await openRichPost({ cms, page }, '| Name | Photo |\n| --- | --- |\n| Dome | Here |');

    const editor = getEditor(page);
    const field = editor.getByRole('group', { name: /Body.*Field/ });
    const body = field.getByRole('textbox', { name: 'Body' });

    // Place the caret at the end of a cell
    await body.getByRole('cell', { name: 'Here' }).click();
    await moveCaretToEnd(body.getByRole('cell', { name: 'Here' }));
    // The toolbar takes a moment to catch up with the caret, and leaves out the block type menu in
    // a cell, which moves the buttons after it: wait for that, or the click could miss the button
    await expect(field.getByRole('button', { name: 'Show Text Style Options' })).toBeHidden();
    // The image component is inline, so it’s offered in a cell
    await field.getByRole('button', { name: 'Image', exact: true }).click();
    await uploadImageInDialog(page, image);

    const component = body
      .getByRole('cell', { name: /^Here/ })
      .getByRole('group', { name: 'Image', exact: true });

    await component.getByRole('textbox', { name: 'Alt Text' }).fill('The dome | at night');
    await editor.getByRole('button', { name: 'Save' }).click();

    // A pipe in the component’s Markdown is escaped, so it doesn’t end the cell
    await expect
      .poll(async () => (await cms.readRepo())[RICH_POST_PATH])
      .toBe(
        [
          `${FRONT_MATTER}| Name | Photo |`,
          '| --- | --- |',
          '| Dome | Here![The dome \\| at night](/uploads/dome.png) |',
          '',
        ].join('\n'),
      );
    expect(await cms.readRepoFile('static/uploads/dome.png')).toEqual(image);
  });

  test('loads an image in a table cell as a component, keeping it unchanged', async ({
    cms,
    page,
  }) => {
    const markdown = '| Name | Photo |\n| --- | --- |\n| Dome | ![The dome](/uploads/dome.png) |';

    await openRichPost({ cms, page }, markdown);

    const editor = getEditor(page);
    const body = editor.getByRole('textbox', { name: 'Body' });

    await expect(
      body.getByRole('cell').getByRole('group', { name: 'Image', exact: true }),
    ).toBeVisible();
    await page.waitForTimeout(1000);
    await expect(editor.getByRole('button', { name: 'Save' })).toBeDisabled();

    await editor.getByRole('textbox', { name: 'Title' }).first().fill('Rich Post, Revised');
    await editor.getByRole('button', { name: 'Save' }).click();

    await expect
      .poll(async () => (await cms.readRepo())[RICH_POST_PATH])
      .toBe(`${FRONT_MATTER.replace('Rich Post', 'Rich Post, Revised')}${markdown}\n`);
  });
});

test.describe('line breaks in a table', () => {
  test('writes them as tags, which are read back when the entry is reopened', async ({
    cms,
    page,
  }) => {
    // Lexical used to write a line break as `\n`, so files saved earlier have that
    await openRichPost(
      { cms, page },
      '| Name | Hours |\n| --- | --- |\n| Dome | Friday\\n**Saturday** |',
    );

    const editor = getEditor(page);
    const body = editor.getByRole('textbox', { name: 'Body' });
    const preview = editor.getByRole('document', { name: 'Content Preview' });
    const name = body.getByRole('cell', { name: /^Dome/ });
    const hours = body.getByRole('cell', { name: /^Friday/ });

    await expect(hours.locator('br')).toHaveCount(1);
    await expect(hours.locator('strong')).toHaveText('Saturday');

    await name.click();
    await moveCaretToEnd(name);
    await page.keyboard.press('Shift+Enter');
    await page.keyboard.type('North');
    // Wait for the change to reach the preview
    await expect(preview.getByRole('cell', { name: /North/ }).locator('br')).toHaveCount(1);
    await saveEntry(editor);

    const table = '| Name | Hours |\n| --- | --- |\n| Dome<br>North | Friday<br>**Saturday** |';

    await expectFile(cms, RICH_POST_PATH, `${FRONT_MATTER}${table}\n`);

    // The tags are line breaks again, and written back as they are once the table is edited
    await openEntry(page, 'Rich Post');
    await expect(name.locator('br')).toHaveCount(1);
    await expect(hours.locator('br')).toHaveCount(1);
    await expect(body).not.toContainText('<br>');
    await moveCaretToEnd(name);
    await page.keyboard.type('!');
    await expect(preview.getByRole('cell', { name: /North!/ })).toBeVisible();
    await saveEntry(editor);
    await expectFile(cms, RICH_POST_PATH, `${FRONT_MATTER}${table.replace('North', 'North!')}\n`);
  });
});

test.describe('editor component history and clipboard', () => {
  // The fields of a component are only rendered once it’s scrolled into view
  test.use({ viewport: { width: 1280, height: 4000 } });

  test.beforeEach(async ({ cms, page }) => {
    await cms.open();
    await cms.seed({
      ...MONOLINGUAL_FILES,
      [RICH_POST_PATH]: `${FRONT_MATTER}Intro text.\n\n![Old alt](/uploads/dome.png)\n\nOutro.\n`,
    });
    await cms.signIn();
    await page.getByRole('row', { name: /Rich Post/ }).click();
  });

  test('undoes and redoes an edit to a component field', async ({ cms, page }) => {
    const editor = getEditor(page);
    const body = editor.getByRole('textbox', { name: 'Body' });

    const alt = body.getByRole('group', { name: 'Image', exact: true }).getByRole('textbox', {
      name: 'Alt Text',
    });

    await expect(alt).toHaveValue('Old alt');
    await alt.fill('New alt');
    await expect(editor.getByRole('button', { name: 'Save' })).toBeEnabled();

    await body.getByText('Intro text.').click();
    await page.keyboard.press('ControlOrMeta+z');

    // The field shows the data of the component the undo brought back
    await expect(alt).toHaveValue('Old alt');

    await page.keyboard.press('ControlOrMeta+Shift+z');
    await expect(alt).toHaveValue('New alt');

    await page.keyboard.press('ControlOrMeta+z');
    await expect(alt).toHaveValue('Old alt');

    // The field and the text agree, so typing in the field doesn’t bring the undone edit back
    await alt.fill('Old alter');
    await editor.getByRole('button', { name: 'Save' }).click();

    await expect
      .poll(async () => (await cms.readRepo())[RICH_POST_PATH])
      .toContain('\n![Old alter](/uploads/dome.png)\n');
  });

  test('keeps the data of a copied and pasted component', async ({ cms, page }) => {
    const editor = getEditor(page);
    const body = editor.getByRole('textbox', { name: 'Body' });

    const alts = body.getByRole('group', { name: 'Image', exact: true }).getByRole('textbox', {
      name: 'Alt Text',
    });

    await expect(alts).toHaveValue('Old alt');
    await body.getByText('Intro text.').click();
    await page.keyboard.press('ControlOrMeta+a');

    /**
     * Copy the selection the way the browser does, getting the clipboard data Lexical writes.
     * @returns {Promise<Record<string, string>>} Data by type.
     */
    const copy = () =>
      body.evaluate((element) => {
        const data = new DataTransfer();

        element.dispatchEvent(new ClipboardEvent('copy', { clipboardData: data, bubbles: true }));

        return Object.fromEntries(data.types.map((type) => [type, data.getData(type)]));
      });

    // Lexical picks the selection up a moment after the key press
    await expect
      .poll(async () => (await copy())['application/x-lexical-editor'] ?? '')
      .toContain('Old alt');

    const clipboardData = await copy();

    await moveCaretToEnd(body);
    await body.evaluate((element, data) => {
      const transfer = new DataTransfer();

      Object.entries(data).forEach(([type, value]) => transfer.setData(type, value));
      element.dispatchEvent(
        new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true }),
      );
    }, clipboardData);

    // The pasted component keeps its data
    await expect(alts).toHaveCount(2);
    await expect(alts.nth(0)).toHaveValue('Old alt');
    await expect(alts.nth(1)).toHaveValue('Old alt');
    await editor.getByRole('button', { name: 'Save' }).click();

    await expect
      .poll(
        async () =>
          (await cms.readRepo())[RICH_POST_PATH]?.match(/!\[Old alt\]\(\/uploads\/dome\.png\)/g)
            ?.length,
      )
      .toBe(2);
  });
});

test.describe('image captions', () => {
  // The fields of a component are only rendered once it’s scrolled into view
  test.use({ viewport: { width: 1280, height: 4000 } });

  const FIGURE =
    '<figure><a href="https://example.com/"><img src="/uploads/dome.png" alt="The dome"></a>' +
    '<figcaption>Photo by <a href="https://example.com/jane?a=1&amp;b=2">Jane</a></figcaption>' +
    '</figure>';

  test('loads an image with a caption as a component, keeping it unchanged', async ({
    cms,
    page,
  }) => {
    const markdown = `Intro text.\n\n${FIGURE}\n\nOutro.`;

    await openRichPost({ cms, page }, markdown);

    const editor = getEditor(page);

    const component = editor
      .getByRole('textbox', { name: 'Body' })
      .getByRole('group', { name: 'Image', exact: true });

    await expect(component.getByRole('textbox', { name: 'Alt Text' })).toHaveValue('The dome');
    await expect(component.getByRole('textbox', { name: 'Link' })).toHaveValue(
      'https://example.com/',
    );
    await expect(component.getByRole('textbox', { name: 'Caption' })).toHaveValue(
      'Photo by <a href="https://example.com/jane?a=1&amp;b=2">Jane</a>',
    );
    // The preview shows the figure
    await expect(
      editor.getByRole('document', { name: 'Content Preview' }).locator('figure figcaption'),
    ).toHaveText('Photo by Jane');
    await page.waitForTimeout(1000);
    await expect(editor.getByRole('button', { name: 'Save' })).toBeDisabled();

    await editor.getByRole('textbox', { name: 'Title' }).first().fill('Rich Post, Revised');
    await editor.getByRole('button', { name: 'Save' }).click();

    await expect
      .poll(async () => (await cms.readRepo())[RICH_POST_PATH])
      .toBe(`${FRONT_MATTER.replace('Rich Post', 'Rich Post, Revised')}${markdown}\n`);
  });

  test('writes an image with a caption as a figure', async ({ cms, page }) => {
    await openRichPost({ cms, page }, 'Intro text.\n\n![The dome](/uploads/dome.png)\n\nOutro.');

    const editor = getEditor(page);

    const component = editor
      .getByRole('textbox', { name: 'Body' })
      .getByRole('group', { name: 'Image', exact: true });

    await component.getByRole('textbox', { name: 'Caption' }).fill('The dome at <em>night</em>');
    await editor.getByRole('button', { name: 'Save' }).click();

    await expect
      .poll(async () => (await cms.readRepo())[RICH_POST_PATH])
      .toContain(
        '\nIntro text.\n\n<figure><img src="/uploads/dome.png" alt="The dome">' +
          '<figcaption>The dome at <em>night</em></figcaption></figure>\n\nOutro.\n',
      );

    // Clearing the caption brings the Markdown image back. Saving has closed the editor
    await page.getByRole('row', { name: /Rich Post/ }).click();
    await component.getByRole('textbox', { name: 'Caption' }).fill('');
    await editor.getByRole('button', { name: 'Save' }).click();

    await expect
      .poll(async () => (await cms.readRepo())[RICH_POST_PATH])
      .toContain('\nIntro text.\n\n![The dome](/uploads/dome.png)\n\nOutro.\n');
  });
});

test.describe('existing Markdown', () => {
  test('keeps Markdown in the editor’s style unchanged', async ({ cms, page }) => {
    await cms.open();
    await cms.seed({ ...MONOLINGUAL_FILES, [RICH_POST_PATH]: `${FRONT_MATTER}${CANONICAL_BODY}` });
    await cms.signIn();
    await page.getByRole('row', { name: /Rich Post/ }).click();

    const editor = getEditor(page);
    const title = editor.getByRole('textbox', { name: 'Title' }).first();

    await expect(editor.getByRole('textbox', { name: 'Body' })).toContainText('The end.');
    // Loading the body in the editor doesn’t count as a change. The Save button starts disabled,
    // and would only be enabled once the editor has converted the body, a moment later. There’s
    // nothing to wait for when that doesn’t happen, so wait longer than the conversion takes
    await page.waitForTimeout(1000);
    await expect(editor.getByRole('button', { name: 'Save' })).toBeDisabled();

    await title.fill('Rich Post, Revised');
    await editor.getByRole('button', { name: 'Save' }).click();

    await expect
      .poll(async () => (await cms.readRepo())[RICH_POST_PATH])
      .toBe(`${FRONT_MATTER.replace('Rich Post', 'Rich Post, Revised')}${CANONICAL_BODY}`);
  });

  /**
   * Markdown the editor reads fine but writes in another style.
   */
  const OTHER_STYLES = {
    'asterisk emphasis': 'Some *italic* text.',
    'a dash thematic break': 'Before\n\n---\n\nAfter',
    'a list nested by 2 spaces': '- One\n  - Nested',
    'a short table delimiter row': '| A | B |\n| - | - |\n| 1 | 2 |',
    // The editor gives the block a default language as it loads it
    'a code block without a language': '```\ncode\n```',
  };

  Object.entries(OTHER_STYLES).forEach(([name, body]) => {
    test(`keeps ${name} unchanged when another field is saved`, async ({ cms, page }) => {
      await cms.open();
      await cms.seed({ ...MONOLINGUAL_FILES, [RICH_POST_PATH]: `${FRONT_MATTER}${body}\n` });
      await cms.signIn();
      await page.getByRole('row', { name: /Rich Post/ }).click();

      const editor = getEditor(page);

      await expect(editor.getByRole('textbox', { name: 'Title' }).first()).toHaveValue('Rich Post');
      // Loading the body in the editor doesn’t count as a change, although the editor writes the
      // Markdown in its own style. The Save button starts disabled, and would only be enabled once
      // the editor has converted the body, a moment later. There’s nothing to wait for when that
      // doesn’t happen, so wait longer than the conversion takes
      await page.waitForTimeout(1000);
      await expect(editor.getByRole('button', { name: 'Save' })).toBeDisabled();

      await editor.getByRole('textbox', { name: 'Title' }).first().fill('Rich Post, Revised');
      await editor.getByRole('button', { name: 'Save' }).click();

      await expect
        .poll(async () => (await cms.readRepo())[RICH_POST_PATH])
        .toBe(`${FRONT_MATTER.replace('Rich Post', 'Rich Post, Revised')}${body}\n`);
    });
  });

  test('writes the body in the editor’s style once it’s edited', async ({ cms, page }) => {
    await cms.open();
    await cms.seed({
      ...MONOLINGUAL_FILES,
      [RICH_POST_PATH]: `${FRONT_MATTER}Some *italic* text.\n`,
    });
    await cms.signIn();
    await page.getByRole('row', { name: /Rich Post/ }).click();

    const editor = getEditor(page);
    const body = editor.getByRole('textbox', { name: 'Body' });

    await expect(body).toContainText('Some italic text.');
    await moveCaretToEnd(body);
    await page.keyboard.type(' More.');
    await editor.getByRole('button', { name: 'Save' }).click();

    await expect
      .poll(async () => (await cms.readRepo())[RICH_POST_PATH])
      .toBe(`${FRONT_MATTER}Some _italic_ text. More.\n`);
  });

  test('counts a change that’s undone as no change, keeping the body as it was', async ({
    cms,
    page,
  }) => {
    await cms.open();
    await cms.seed({
      ...MONOLINGUAL_FILES,
      [RICH_POST_PATH]: `${FRONT_MATTER}Some *italic* text.\n`,
    });
    await cms.signIn();
    await page.getByRole('row', { name: /Rich Post/ }).click();

    const editor = getEditor(page);
    const body = editor.getByRole('textbox', { name: 'Body' });
    const save = editor.getByRole('button', { name: 'Save' });
    const preview = editor.getByRole('document', { name: 'Content Preview' });

    await expect(body).toContainText('Some italic text.');
    await moveCaretToEnd(body);
    await page.keyboard.type('!');
    // Wait for the change to reach the entry, which the preview shows
    await expect(preview).toContainText('Some italic text.!');
    await expect(save).toBeEnabled();

    // Deleting the character brings the body back to what it was, although the editor would write
    // it in its own style
    await page.keyboard.press('Backspace');
    await expect(preview).not.toContainText('text.!');
    await expect(save).toBeDisabled();

    await editor.getByRole('textbox', { name: 'Title' }).first().fill('Rich Post, Revised');
    await save.click();

    await expect
      .poll(async () => (await cms.readRepo())[RICH_POST_PATH])
      .toBe(`${FRONT_MATTER.replace('Rich Post', 'Rich Post, Revised')}Some *italic* text.\n`);
  });

  test('shows the language of each code block', async ({ cms, page }) => {
    await cms.open();
    await cms.seed({
      ...MONOLINGUAL_FILES,
      [RICH_POST_PATH]: `${FRONT_MATTER}${['```js', 'const x = 1;', '```', '', '```txt', 'hello', '```', ''].join('\n')}`,
    });
    await cms.signIn();
    await page.getByRole('row', { name: /Rich Post/ }).click();

    const field = getEditor(page).getByRole('group', { name: /Body.*Field/ });
    const body = field.getByRole('textbox', { name: 'Body' });
    const language = field.getByRole('combobox', { name: 'Language' });

    // A block labelled with an alias shows the language it stands for, and a block in a language
    // that isn’t listed shows plain text rather than the language of the block selected before
    await body.getByText('const x = 1;').click();
    await expect(language).toHaveText(/JavaScript/);
    await body.getByText('hello').click();
    await expect(language).toHaveText(/Plain Text/);
  });

  test('keeps a change made with a keyboard shortcut right before saving', async ({
    cms,
    page,
  }) => {
    // The editor converts the content to Markdown 100 ms after a change, so a save right after a
    // change has to wait for it. The Save button is clicked with a dispatched event, which comes
    // within 100 ms even on a busy runner, unlike a Playwright click. The Accel+S shortcut is
    // tested in `editor/shortcuts.e2e.js`
    await cms.open();
    await cms.seed(MONOLINGUAL_FILES);
    await cms.signIn();
    await openFirstLight(page);

    const editor = getEditor(page);

    const body = editor.getByRole('group', { name: /Body.*Field/ }).getByRole('textbox', {
      name: 'Body',
    });

    // A change made with the shortcut is kept once it has reached the preview
    await selectText(body, 'observatory');
    await page.keyboard.press('ControlOrMeta+b');
    await expect(
      editor.getByRole('document', { name: 'Content Preview' }).locator('strong'),
    ).toHaveText('observatory');

    // Another one saved right away is kept too
    await selectText(body, 'opens');
    await page.keyboard.press('ControlOrMeta+b');
    await editor.getByRole('button', { name: 'Save' }).dispatchEvent('click');

    await expect(page.getByRole('status').filter({ hasText: 'Entry saved.' })).toBeVisible();
    expect((await cms.readRepo())['content/posts/2026-01-first-light.md']).toContain(
      '\nThe **observatory** **opens** its doors.\n',
    );
  });
});
