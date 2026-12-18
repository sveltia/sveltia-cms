import { moveCaretToEnd } from '../../fixtures/rich-text.js';
import { addScripts, BASE_CONFIG, expect, test } from '../../fixtures/test.js';
import { expectFile, getField, openEntry, saveEntry } from '../../fixtures/ui.js';

/**
 * @import { Locator, Page } from '@playwright/test';
 * @import { CMS } from '../../fixtures/test.js';
 */

const PATH = 'content/posts/hello.md';
const FRONT_MATTER = '---\ntitle: Hello\n---\n\n';

/**
 * Register a syntax like the shortcodes of Hugo with `CMS.registerEditorSyntax()`, the way a site
 * script does: `{{< name "position" key="value" >}}` and `{{% name %}}`, which come with a closing
 * tag if they are paired, as `note` is. It also has a statement, `{{ use name }}`, and reads the
 * `.sc` files and links and images with a shortcode as their destination. The function runs in the
 * page, so it can’t refer to anything outside it.
 */
/* eslint-disable jsdoc/require-jsdoc -- the functions of the syntax are the ones a site writes */
const registerSyntax = () => {
  const PAIRED = ['note'];
  const TAG = /\{\{([<%])\s*(\/)?([\w-]+)((?:(?!\}\})[^])*?)\s*[>%]\}\}/y;
  const STATEMENT = /\{\{ use [\w-]+ \}\}/y;
  const ARGUMENT = /\s*(?:(\w+)=)?("[^"\n]*"|-?\d+\b)/y;

  window.CMS.registerEditorSyntax('shortcode', {
    label: 'Shortcode',
    startCharacters: '{',
    escapeCharacters: '{',
    allowSplitTags: true,
    readsLinkDestinations: true,
    extensions: ['sc'],
    readToken: (text, index, { isBlockStart }) => {
      if (!text.startsWith('{{', index)) {
        return null;
      }

      STATEMENT.lastIndex = index;

      const [statement] = STATEMENT.exec(text) ?? [];

      if (statement && isBlockStart) {
        return { type: 'statement', start: index, end: index + statement.length };
      }

      TAG.lastIndex = index;

      const [source, variant, isClose, name] = TAG.exec(text) ?? [];

      if (!source) {
        return undefined;
      }

      return {
        type: 'tag',
        start: index,
        end: index + source.length,
        name,
        variant,
        kind: isClose ? 'close' : PAIRED.includes(name) ? 'open' : 'self-closing',
      };
    },
    formatTag: (name, kind, variant = '<') =>
      `{{${variant} ${kind === 'close' ? '/' : ''}${name} ${variant === '<' ? '>' : '%'}}}`,
    tags: {
      read: (source) => {
        TAG.lastIndex = 0;

        const [open, variant, isClose, name, args] = TAG.exec(source) ?? [];

        if (!open || isClose) {
          return undefined;
        }

        const attributes = {};
        let index = 0;
        let position = 0;

        while (args.slice(index).trim()) {
          ARGUMENT.lastIndex = index;

          const [match, key, value] = ARGUMENT.exec(args) ?? [];

          if (!match) {
            return undefined;
          }

          attributes[key ?? position] = JSON.parse(value);
          position += key ? 0 : 1;
          index += match.length;
        }

        if (open === source) {
          return { name, kind: 'self-closing', attributes, variant };
        }

        const close = `{{${variant} /${name} ${variant === '<' ? '>' : '%'}}}`;

        return source.endsWith(close)
          ? {
              name,
              kind: 'open',
              attributes,
              variant,
              content: source.slice(open.length, -close.length),
            }
          : undefined;
      },
      write: ({ name, attributes, children, inline, variant = '<' }) => {
        const end = variant === '<' ? '>' : '%';

        const args = Object.entries(attributes)
          .filter(([, value]) => value !== undefined)
          .map(([key, value]) => (/^\d+$/.test(key) ? '' : `${key}=`) + JSON.stringify(value));

        const open = `{{${variant} ${[name, ...args].join(' ')} ${end}}}`;
        const close = `{{${variant} /${name} ${end}}}`;

        if (!children) {
          return PAIRED.includes(name) ? `${open}${close}` : open;
        }

        return inline ? `${open}${children}${close}` : `${open}\n${children}\n${close}`;
      },
    },
    // A note needs its styles, like an MDX component needs its `import` statement
    onInsertComponent: ({ component, statements }) => {
      const statement = '{{ use note }}';

      if (
        component.tag?.name !== 'note' ||
        statements.some((source) => source.includes(statement))
      ) {
        return undefined;
      }

      const [first, ...rest] = statements;

      return first === undefined ? [statement] : [`${first}\n${statement}`, ...rest];
    },
  });
};
/* eslint-enable jsdoc/require-jsdoc */

/**
 * Script registering the syntax and the components of a note, which can contain itself, a video
 * with its ID as a positional parameter, and a badge, which is a JSX element.
 */
const REGISTER_COMPONENTS = `
  (${registerSyntax})();
  CMS.registerEditorComponent({
    id: 'note',
    label: 'Note',
    tag: { syntax: 'shortcode', name: 'note', variant: '%' },
    fields: [
      { name: 'heading', label: 'Note Heading', required: false },
      { name: 'children', label: 'Content', widget: 'richtext', required: false },
    ],
  });
  CMS.registerEditorComponent({
    id: 'video',
    label: 'Video',
    tag: { syntax: 'shortcode', name: 'video', variant: '<', positional: ['id'] },
    fields: [{ name: 'id', label: 'Video ID' }],
  });
  CMS.registerEditorComponent({
    id: 'badge',
    label: 'Badge',
    jsx: { name: 'Badge', inline: true },
    fields: [{ name: 'label', label: 'Badge Label' }],
  });
`;

/**
 * Get a config with a collection of posts, whose body has the syntax, and a collection of notes
 * in `.sc` files, whose body has no option.
 * @param {object[]} [fields] More fields for the posts.
 * @returns {object} Config.
 */
const getConfig = (fields = []) => ({
  ...BASE_CONFIG,
  collections: [
    {
      ...BASE_CONFIG.collections[0],
      fields: [
        { name: 'title', label: 'Title' },
        { name: 'body', label: 'Body', widget: 'richtext', format: 'shortcode' },
        ...fields,
      ],
    },
    {
      name: 'notes',
      label: 'Notes',
      folder: 'content/notes',
      extension: 'sc',
      create: true,
      fields: [
        { name: 'title', label: 'Title' },
        { name: 'body', label: 'Body', widget: 'richtext' },
      ],
    },
  ],
});

test.use({ config: getConfig() });

test.beforeEach(async ({ page }) => {
  await addScripts(page, { after: REGISTER_COMPONENTS });
});

/**
 * Get the body field of the entry open in the editor.
 * @param {Locator} editor Content editor.
 * @returns {Locator} Field.
 */
const getBody = (editor) => getField(editor, 'Body');

/**
 * Insert a component from the Insert menu of a field.
 * @param {Page} page Page.
 * @param {CMS} cms CMS fixture.
 * @param {Locator} field Field.
 * @param {string} name Component label.
 */
const insert = async (page, cms, field, name) => {
  await cms.chooseMenuItem(
    field.getByRole('button', { name: 'Insert' }).first(),
    page.getByRole('menuitem', { name }),
  );
};

test.describe('a field with a syntax', () => {
  test('keeps the syntax as written when the text around it is edited', async ({ cms, page }) => {
    const body = [
      '{{ use note }}',
      'Hello world',
      '[Guide]({{< ref "guide.md" >}}) and ![Logo]({{< param "logo" >}})',
      'A {{< year >}} shortcode and {{% raw "x" %}}',
      '{{% note heading="Careful" %}}\nMind the gap\n{{% /note %}}',
      '{{< video "abc" >}}',
    ].join('\n\n');

    await cms.start({ [PATH]: `${FRONT_MATTER}${body}\n` });

    // The image form has a Title field too, so the entry’s can’t be told from it by name
    const editor = await openEntry(page, 'Hello', { checkTitle: false });
    const field = getBody(editor);
    const text = field.getByRole('textbox', { name: 'Body' });

    // The statement, the shortcodes of the prose and the link destinations are locked, not edited
    await expect(field.locator('.syntax-node', { hasText: '{{ use note }}' })).toHaveCount(1);
    await expect(field.locator('.syntax-node', { hasText: '{{< year >}}' })).toHaveCount(1);
    // The fields of a component are rendered once they’re on screen
    await field.getByRole('group', { name: 'Video', exact: true }).scrollIntoViewIfNeeded();
    await expect(field.getByRole('textbox', { name: 'Note Heading' })).toHaveValue('Careful');
    await expect(field.getByRole('textbox', { name: 'Video ID' })).toHaveValue('abc');
    await expect(text.getByRole('link', { name: 'Guide' })).toBeVisible();

    await moveCaretToEnd(text.getByText('Hello world', { exact: true }));
    await page.keyboard.type(' again');
    await saveEntry(editor);
    await expectFile(cms, PATH, `${FRONT_MATTER}${body.replace('world', 'world again')}\n`);
  });

  test('escapes the characters of the syntax typed as text', async ({ cms, page }) => {
    await cms.start({ [PATH]: `${FRONT_MATTER}Hello\n` });

    const editor = await openEntry(page, 'Hello');

    await moveCaretToEnd(
      getBody(editor).getByRole('textbox', { name: 'Body' }).getByText('Hello', { exact: true }),
    );
    await page.keyboard.type(' {{< a >}}');
    await saveEntry(editor);
    await expectFile(cms, PATH, `${FRONT_MATTER}Hello \\{\\{< a >}}\n`);
  });

  test('warns about a paired tag that isn’t closed, in the form it was written in', async ({
    cms,
    page,
  }) => {
    await cms.start({ [PATH]: `${FRONT_MATTER}Hello\n\n{{% note %}}\n\nNever closed\n` });

    const editor = await openEntry(page, 'Hello');

    await expect(editor.getByRole('alert')).toContainText(
      'The \u2068{{% note %}}\u2069 tag on line 3 isn’t closed. This may break your site.',
    );

    // The warning doesn’t stop the entry from being saved, as for an MDX field, and the text is
    // kept as written
    await editor.getByRole('textbox', { name: 'Title', exact: true }).fill('Hello!');
    await saveEntry(editor);
    await expectFile(
      cms,
      PATH,
      '---\ntitle: Hello!\n---\n\nHello\n\n{{% note %}}\n\nNever closed\n',
    );
  });

  test('warns about a closing tag without an opening tag', async ({ cms, page }) => {
    await cms.start({ [PATH]: `${FRONT_MATTER}Hello\n\n{{< /note >}}\n` });

    const editor = await openEntry(page, 'Hello');

    await expect(editor.getByRole('alert')).toContainText(
      'The \u2068{{< /note >}}\u2069 tag on line 3 has no opening tag.',
    );
  });
});

test.describe('a tag component', () => {
  test('changes only its own tag when it’s edited with its form', async ({ cms, page }) => {
    const body = [
      '{{< note heading="Plain form" >}}\nText\n{{< /note >}}',
      '{{% note heading="Second" %}}\nText\n{{% /note %}}',
      '{{< video "abc" >}}',
    ].join('\n\n');

    await cms.start({ [PATH]: `${FRONT_MATTER}${body}\n` });

    const editor = await openEntry(page, 'Hello');
    const field = getBody(editor);
    const titles = field.getByRole('textbox', { name: 'Note Heading' });

    await field.getByRole('group', { name: 'Video', exact: true }).scrollIntoViewIfNeeded();
    await expect(titles).toHaveCount(2);
    await expect(field.getByRole('textbox', { name: 'Video ID' })).toHaveValue('abc');
    await titles.first().fill('Edited');
    await field.getByRole('textbox', { name: 'Video ID' }).fill('xyz');
    await saveEntry(editor);
    await expectFile(
      cms,
      PATH,
      `${FRONT_MATTER}${body.replace('Plain form', 'Edited').replace('"abc"', '"xyz"')}\n`,
    );
  });

  test('is inserted from the Insert menu, with its variant and positional parameter', async ({
    cms,
    page,
  }) => {
    await cms.start({ [PATH]: `${FRONT_MATTER}Hello\n` });

    const editor = await openEntry(page, 'Hello');
    const field = getBody(editor);

    await moveCaretToEnd(field.getByRole('paragraph').getByText('Hello', { exact: true }));
    await insert(page, cms, field, 'Video');
    await field.getByRole('textbox', { name: 'Video ID' }).fill('abc');
    await saveEntry(editor);
    await expectFile(cms, PATH, `${FRONT_MATTER}Hello\n\n{{< video "abc" >}}\n`);

    // The video is written in the form of the component, which is the first one of the syntax
    await openEntry(page, 'Hello');
    await moveCaretToEnd(field.getByRole('paragraph').getByText('Hello', { exact: true }));
    await insert(page, cms, field, 'Note');
    await field.getByRole('textbox', { name: 'Note Heading' }).fill('A');
    await saveEntry(editor);
    await expectFile(
      cms,
      PATH,
      [
        `${FRONT_MATTER}{{ use note }}\n`,
        'Hello\n',
        '{{% note heading="A" %}}{{% /note %}}\n',
        '{{< video "abc" >}}\n',
      ].join('\n'),
    );
  });

  test('contains a tag of the same name', async ({ cms, page }) => {
    const body = [
      '{{ use note }}',
      [
        '{{% note heading="Outer" %}}',
        '{{% note heading="Inner" %}}\nDeep\n{{% /note %}}',
        '{{% /note %}}',
      ].join('\n'),
    ].join('\n\n');

    await cms.start({ [PATH]: `${FRONT_MATTER}${body}\n` });

    const editor = await openEntry(page, 'Hello');
    const titles = getBody(editor).getByRole('textbox', { name: 'Note Heading' });

    await expect(titles).toHaveCount(2);
    await expect(titles.nth(0)).toHaveValue('Outer');
    await expect(titles.nth(1)).toHaveValue('Inner');
    await titles.nth(1).fill('Changed');
    await saveEntry(editor);
    await expectFile(cms, PATH, `${FRONT_MATTER}${body.replace('Inner', 'Changed')}\n`);
  });

  test('adds its statement when inserted, which one undo removes with it', async ({
    cms,
    page,
  }) => {
    await cms.start({ [PATH]: `${FRONT_MATTER}Hello\n` });

    const editor = await openEntry(page, 'Hello');
    const field = getBody(editor);
    const statement = field.locator('.syntax-node', { hasText: '{{ use note }}' });
    const note = field.getByRole('group', { name: 'Note', exact: true });

    await moveCaretToEnd(field.getByRole('paragraph').getByText('Hello', { exact: true }));
    await insert(page, cms, field, 'Note');
    await expect(statement).toHaveCount(1);
    await expect(note).toHaveCount(1);

    await moveCaretToEnd(field.getByRole('paragraph').getByText('Hello', { exact: true }));

    // The initial values of the component are steps of their own
    await expect(async () => {
      await page.keyboard.press('ControlOrMeta+z');
      expect(await note.count()).toBe(0);
    }).toPass();

    expect(await statement.count()).toBe(0);
  });

  test('adds its statement only if the field has none for it', async ({ cms, page }) => {
    await cms.start({ [PATH]: `${FRONT_MATTER}{{ use note }}\n\nHello\n` });

    const editor = await openEntry(page, 'Hello');
    const field = getBody(editor);

    await moveCaretToEnd(field.getByRole('paragraph').getByText('Hello', { exact: true }));
    await insert(page, cms, field, 'Note');
    await field.getByRole('textbox', { name: 'Note Heading' }).fill('A');
    await saveEntry(editor);
    await expectFile(
      cms,
      PATH,
      `${FRONT_MATTER}{{ use note }}\n\nHello\n\n{{% note heading="A" %}}{{% /note %}}\n`,
    );
  });
});

test.describe('the components of a syntax', () => {
  test.use({
    config: getConfig([
      { name: 'mdx', label: 'MDX', widget: 'richtext', format: 'mdx', required: false },
      { name: 'plain', label: 'Plain', widget: 'markdown', required: false },
    ]),
  });

  /**
   * Check which components the Insert menu of a field offers.
   * @param {Page} page Page.
   * @param {CMS} cms CMS fixture.
   * @param {Locator} field Field.
   * @param {string[]} offered Labels of the components expected in the menu.
   */
  const expectOffered = async (page, cms, field, offered) => {
    await cms.openPopup(
      field.getByRole('button', { name: 'Insert' }).first(),
      page.getByRole('menu'),
    );

    await Promise.all(
      ['Note', 'Video', 'Badge'].map((name) =>
        expect(page.getByRole('menuitem', { name })).toHaveCount(offered.includes(name) ? 1 : 0),
      ),
    );

    await page.keyboard.press('Escape');
  };

  test('are only offered in a field with the syntax, but for a JSX element', async ({
    cms,
    page,
  }) => {
    await cms.start({ [PATH]: `${FRONT_MATTER}Hello\n` });

    const editor = await openEntry(page, 'Hello');

    await expectOffered(page, cms, getBody(editor), ['Note', 'Video', 'Badge']);
    await expectOffered(page, cms, getField(editor, 'MDX'), ['Badge']);
    await expectOffered(page, cms, getField(editor, 'Plain'), ['Badge']);
  });
});

test.describe('a file with the extension of a syntax', () => {
  test('gets the syntax, with no option on the field', async ({ cms, page }) => {
    const path = 'content/notes/hello.sc';
    const body = 'Hello world\n\n{{< year >}}\n\n{{< video "abc" >}}';

    await cms.start({ [path]: `${FRONT_MATTER}${body}\n` });

    const editor = await openEntry(page, 'Hello', { collection: 'Notes' });
    const field = getBody(editor);

    await expect(field.locator('.syntax-node', { hasText: '{{< year >}}' })).toHaveCount(1);
    await expect(field.getByRole('textbox', { name: 'Video ID' })).toHaveValue('abc');
    await moveCaretToEnd(
      field.getByRole('textbox', { name: 'Body' }).getByText('Hello world', { exact: true }),
    );
    await page.keyboard.type(' again');
    await saveEntry(editor);
    await expectFile(cms, path, `${FRONT_MATTER}${body.replace('world', 'world again')}\n`);
  });
});
