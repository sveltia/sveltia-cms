import { moveCaretToEnd } from '../../fixtures/rich-text.js';
import { addScripts, BASE_CONFIG, expect, test } from '../../fixtures/test.js';
import { expectFile, openEntry, saveEntry } from '../../fixtures/ui.js';

/**
 * @import { Locator } from '@playwright/test';
 */

const PATH = 'content/posts/hello.mdx';
const FRONT_MATTER = '---\ntitle: Hello\n---\n\n';

/**
 * Script registering three components written as JSX elements: one with content, which can contain
 * itself, one within the text, and one edited in a dialog.
 */
const REGISTER_COMPONENTS = `
  CMS.registerEditorComponent({
    id: 'callout',
    label: 'Callout',
    jsx: { name: 'Callout', import: "import Callout from '../callout.astro'" },
    fields: [
      { name: 'title', label: 'Callout Title', required: false },
      { name: 'level', label: 'Level', widget: 'number', required: false },
      { name: 'children', label: 'Content', widget: 'richtext', required: false },
    ],
    toPreview: ({ title = '' }) => '<p class="callout">' + title + '</p>',
  });
  CMS.registerEditorComponent({
    id: 'icon',
    label: 'Icon',
    mode: 'dialog',
    jsx: { name: 'Icon', import: "import { Icon } from 'astro-icon/components'", inline: true },
    fields: [{ name: 'name', label: 'Icon Name' }],
  });
`;

test.use({
  config: {
    ...BASE_CONFIG,
    collections: [
      {
        ...BASE_CONFIG.collections[0],
        extension: 'mdx',
        format: 'frontmatter',
        fields: [
          { name: 'title', label: 'Title' },
          { name: 'body', label: 'Body', widget: 'richtext' },
        ],
      },
    ],
  },
});

test.beforeEach(async ({ page }) => {
  await addScripts(page, { after: REGISTER_COMPONENTS });
});

test('edits JSX elements with a form, also when they’re nested', async ({ cms, page }) => {
  const body = [
    "import Callout from '../callout.astro'",
    'Hello <Icon name="home" /> there',
    [
      '<Callout title="Outer" level={2}>',
      'Some {text}',
      '<Callout title="Inner">',
      '**Deep**',
      '</Callout>',
      '</Callout>',
    ].join('\n\n'),
    '<Callout {...props} />',
  ].join('\n\n');

  await cms.start({ [PATH]: `${FRONT_MATTER}${body}\n` });

  const editor = await openEntry(page, 'Hello');
  const titles = editor.getByRole('textbox', { name: 'Callout Title' });

  // The fields of a component are rendered once they’re on screen
  await editor.getByRole('group', { name: 'Callout', exact: true }).nth(1).scrollIntoViewIfNeeded();
  await expect(titles).toHaveCount(2);
  await expect(titles.nth(0)).toHaveValue('Outer');
  await expect(titles.nth(1)).toHaveValue('Inner');
  await expect(editor.getByRole('spinbutton', { name: 'Level' }).first()).toHaveValue('2');
  // Attributes the form doesn’t know are left as code
  await expect(editor.locator('.syntax-node', { hasText: '<Callout {...props} />' })).toHaveCount(
    1,
  );

  await expect(
    editor.getByRole('document', { name: 'Content Preview' }).locator('.callout'),
  ).toHaveText('Outer');

  await titles.nth(1).fill('New "title"');
  await saveEntry(editor);
  await expectFile(
    cms,
    PATH,
    `${FRONT_MATTER}${body.replace('title="Inner"', 'title="New &quot;title&quot;"')}\n`,
  );
});

test('edits an element with a blockquote or a table in a form, keeping them as written', async ({
  cms,
  page,
}) => {
  const body = [
    "import Callout from '../callout.astro'",
    ['<Callout title="Quoted">', '> {a\n>   + b}', '| {c \\| d} |\n| --- |', '</Callout>'].join(
      '\n\n',
    ),
  ].join('\n\n');

  await cms.start({ [PATH]: `${FRONT_MATTER}${body}\n` });

  const editor = await openEntry(page, 'Hello');
  const title = editor.getByRole('textbox', { name: 'Callout Title' });

  await expect(title).toHaveValue('Quoted');
  await title.fill('Edited');
  await saveEntry(editor);
  await expectFile(cms, PATH, `${FRONT_MATTER}${body.replace('Quoted', 'Edited')}\n`);
});

test('adds the import statement to the top when a component is inserted', async ({ cms, page }) => {
  await cms.start({ [PATH]: `${FRONT_MATTER}Hello\n` });

  const editor = await openEntry(page, 'Hello');
  const body = editor.getByRole('group', { name: /Body.*Field/ });

  /**
   * Insert a component from the toolbar.
   * @param {Locator} scope Field.
   * @param {string} name Component label.
   */
  const insert = async (scope, name) => {
    await cms.chooseMenuItem(
      scope.getByRole('button', { name: 'Insert' }).first(),
      page.getByRole('menuitem', { name }),
    );
  };

  await moveCaretToEnd(body.getByRole('paragraph').getByText('Hello', { exact: true }));
  await insert(body, 'Callout');
  await body.getByRole('textbox', { name: 'Callout Title' }).fill('A');

  // The statement of a component within another one goes to the top of the field as well
  const content = body.getByRole('group', { name: /Content.*Field/ });

  await content.getByRole('textbox').click();
  await insert(content, 'Icon');
  await page.getByRole('dialog').getByRole('textbox', { name: 'Icon Name' }).fill('home');
  await page.getByRole('dialog').getByRole('button', { name: 'Insert' }).click();

  await saveEntry(editor);
  await expectFile(
    cms,
    PATH,
    [
      `${FRONT_MATTER}import Callout from '../callout.astro'`,
      "import { Icon } from 'astro-icon/components'\n",
      'Hello\n',
      '<Callout title="A">\n',
      '<Icon name="home" />\n',
      '</Callout>\n',
    ].join('\n'),
  );
});

test('undoes the insertion and the import statement at once', async ({ cms, page }) => {
  await cms.start({ [PATH]: `${FRONT_MATTER}Hello\n` });

  const editor = await openEntry(page, 'Hello');
  const body = editor.getByRole('group', { name: /Body.*Field/ });
  const statement = body.locator('.syntax-node', { hasText: 'import Callout' });
  const callout = body.getByRole('group', { name: 'Callout', exact: true });

  await moveCaretToEnd(body.getByRole('paragraph').getByText('Hello', { exact: true }));
  await cms.chooseMenuItem(
    body.getByRole('button', { name: 'Insert' }),
    page.getByRole('menuitem', { name: 'Callout' }),
  );
  await expect(statement).toHaveCount(1);
  await expect(callout).toHaveCount(1);

  await moveCaretToEnd(body.getByRole('paragraph').getByText('Hello', { exact: true }));

  // The initial values of the component are steps of their own
  await expect(async () => {
    await page.keyboard.press('ControlOrMeta+z');
    expect(await callout.count()).toBe(0);
  }).toPass();

  expect(await statement.count()).toBe(0);
});

test.describe('in a single-line field', () => {
  test.use({
    config: {
      ...BASE_CONFIG,
      collections: [
        {
          ...BASE_CONFIG.collections[0],
          extension: 'mdx',
          format: 'frontmatter',
          fields: [
            { name: 'title', label: 'Title' },
            {
              name: 'summary',
              label: 'Summary',
              widget: 'richtext',
              format: 'mdx',
              multiline: false,
            },
          ],
        },
      ],
    },
  });

  test('adds no import statement, which would break the text', async ({ cms, page }) => {
    await cms.start({ [PATH]: '---\ntitle: Hello\nsummary: Hi\n---\n' });

    const editor = await openEntry(page, 'Hello');
    const summary = editor.getByRole('group', { name: /Summary.*Field/ });

    await moveCaretToEnd(summary.getByRole('textbox').getByText('Hi', { exact: true }));
    await cms.chooseMenuItem(
      summary.getByRole('button', { name: 'Insert' }),
      page.getByRole('menuitem', { name: 'Icon' }),
    );
    await page.getByRole('dialog').getByRole('textbox', { name: 'Icon Name' }).fill('home');
    await page.getByRole('dialog').getByRole('button', { name: 'Insert' }).click();
    await saveEntry(editor);
    await expectFile(cms, PATH, '---\ntitle: Hello\nsummary: Hi<Icon name="home" />\n---\n');
  });
});

test('keeps elements that haven’t been edited as written', async ({ cms, page }) => {
  const body = [
    "import Callout from '../callout.astro'",
    "Hello <Icon name='home' /> there",
    [
      "<Callout level={2} title='Outer'>",
      '<Callout level={1}  title="Inner">',
      'Deep',
      '</Callout>',
      '</Callout>',
    ].join('\n\n'),
    'Last words',
  ].join('\n\n');

  await cms.start({ [PATH]: `${FRONT_MATTER}${body}\n` });

  const editor = await openEntry(page, 'Hello');
  const titles = editor.getByRole('textbox', { name: 'Callout Title' });

  // The fields of a component are rendered once they’re on screen
  await editor.getByRole('group', { name: 'Callout', exact: true }).nth(1).scrollIntoViewIfNeeded();
  await expect(titles).toHaveCount(2);
  await expect(titles.nth(1)).toHaveValue('Inner');

  await moveCaretToEnd(
    editor.getByRole('textbox', { name: 'Body' }).getByText('Last words', { exact: true }),
  );
  await page.keyboard.type('!');
  await saveEntry(editor);
  await expectFile(cms, PATH, `${FRONT_MATTER}${body}!\n`);
});

test('keeps the opening tag of an element whose content has been edited', async ({ cms, page }) => {
  const body = "<Callout level={2} title='Note'>\n\nText\n\n</Callout>";

  await cms.start({ [PATH]: `${FRONT_MATTER}${body}\n` });

  const editor = await openEntry(page, 'Hello');
  const content = editor.getByRole('group', { name: /Content.*Field/ }).getByRole('textbox');

  await moveCaretToEnd(content.getByText('Text', { exact: true }));
  await page.keyboard.type('!');
  await saveEntry(editor);
  await expectFile(cms, PATH, `${FRONT_MATTER}${body.replace('Text', 'Text!')}\n`);
});
