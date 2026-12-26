import { BASE_CONFIG, expect, test } from '../../fixtures/test.js';
import { expectFile, getEditor, openEntry, saveEntry } from '../../fixtures/ui.js';

/**
 * @import { Locator, Page } from '@playwright/test';
 */

/**
 * Build the config of a blog whose Markdown body takes the given `allow_nested_components` option.
 * @param {boolean | 'exclude_self'} [allowNested] Option value, or `undefined` to leave it out.
 * @returns {object} Config.
 */
const getConfig = (allowNested) => ({
  ...BASE_CONFIG,
  collections: [
    {
      ...BASE_CONFIG.collections[0],
      fields: [
        { name: 'title', label: 'Title' },
        {
          name: 'body',
          label: 'Body',
          widget: 'markdown',
          ...(allowNested === undefined ? {} : { allow_nested_components: allowNested }),
        },
      ],
    },
  ],
});

/**
 * Script registering three components with a Markdown field of their own, which has an editor with
 * an Insert menu, one of them edited in a dialog, and one component without.
 */
const REGISTER_COMPONENTS = `
  [['callout', 'Callout', 'aside'], ['details', 'Details', 'details'], ['note', 'Note', 'section']]
    .forEach(([id, label, tag]) => {
      CMS.registerEditorComponent({
        id,
        label,
        mode: id === 'note' ? 'dialog' : 'block',
        fields: [{ name: 'text', label: label + ' Text', widget: 'markdown' }],
        pattern: new RegExp('^<' + tag + '>\\n([\\\\s\\\\S]*?)\\n</' + tag + '>$'),
        fromBlock: (match) => ({ text: match[1] }),
        toBlock: ({ text }) => '<' + tag + '>\\n' + text + '\\n</' + tag + '>',
      });
    });
  CMS.registerEditorComponent({
    id: 'youtube',
    label: 'YouTube',
    fields: [{ name: 'id', label: 'Video ID' }],
    pattern: /^{{< youtube (\\S+) >}}$/,
    fromBlock: (match) => ({ id: match[1] }),
    toBlock: ({ id }) => '{{< youtube ' + id + ' >}}',
  });
`;

test.beforeEach(async ({ cms, page }) => {
  await cms.open();
  // The editor reads the components when it’s opened
  await page.evaluate(REGISTER_COMPONENTS);
  await cms.signIn();
  await page.getByRole('button', { name: 'Create New Entry' }).first().click();
});

/**
 * Get the body field.
 * @param {Page} page Page.
 * @returns {Locator} Field.
 */
const getBody = (page) => getEditor(page).getByRole('group', { name: /Body.*Field/ });
/**
 * Get the toolbar of a rich text field’s own editor, which comes before those of the components
 * inserted in it.
 * @param {Locator} field Field.
 * @returns {Locator} Toolbar.
 */
const getToolbar = (field) => field.getByRole('toolbar', { name: 'Text Editor' }).first();

/**
 * Insert a component in a rich text field, and get it.
 * @param {Locator} field Field.
 * @param {string} label Component label.
 * @returns {Promise<Locator>} Component.
 */
const insertComponent = async (field, label) => {
  const page = field.page();

  await getToolbar(field).getByRole('button', { name: 'Insert' }).click();
  await page.getByRole('menuitem', { name: label }).click();

  const component = field.getByRole('group', { name: label, exact: true }).first();

  await expect(component).toBeVisible();

  return component;
};

/**
 * Get the Markdown field of a component.
 * @param {Locator} component Component.
 * @returns {Locator} Field.
 */
const getComponentField = (component) =>
  component.getByRole('group', { name: /Text.*Field/ }).first();

/**
 * Check the components the Insert menu of a rich text field offers, then close the menu.
 * @param {Locator} field Field.
 * @param {string[]} labels Component labels.
 */
const expectInsertMenu = async (field, labels) => {
  const page = field.page();
  const menu = page.locator('[role="menu"]:not([inert])');

  await getToolbar(field).getByRole('button', { name: 'Insert' }).click();
  await expect(menu.getByRole('menuitem')).toHaveText(labels);
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
};

test.describe('by default', () => {
  test.use({ config: getConfig() });

  test('offers every component in a component, including itself', async ({ page }) => {
    const body = getBody(page);

    await expectInsertMenu(body, ['Callout', 'Details', 'Note', 'YouTube']);

    const callout = getComponentField(await insertComponent(body, 'Callout'));

    await expect(getToolbar(callout).getByRole('button', { name: 'Image' })).toBeVisible();
    await expectInsertMenu(callout, ['Callout', 'Details', 'Note', 'YouTube']);
  });
});

test.describe('with `allow_nested_components: true`', () => {
  test.use({ config: getConfig(true) });

  test('offers every component in a component, including itself', async ({ page }) => {
    const callout = getComponentField(await insertComponent(getBody(page), 'Callout'));

    await expect(getToolbar(callout).getByRole('button', { name: 'Image' })).toBeVisible();
    await expectInsertMenu(callout, ['Callout', 'Details', 'Note', 'YouTube']);
  });
});

test.describe('with `allow_nested_components: false`', () => {
  test.use({ config: getConfig(false) });

  test('offers no component in a component', async ({ page }) => {
    const body = getBody(page);

    // The field itself still offers them all
    await expect(getToolbar(body).getByRole('button', { name: 'Image' })).toBeVisible();
    await expectInsertMenu(body, ['Callout', 'Details', 'Note', 'YouTube']);

    const callout = getComponentField(await insertComponent(body, 'Callout'));
    const toolbar = getToolbar(callout);

    // The formatting buttons are left
    await expect(toolbar.getByRole('button', { name: 'Bold' })).toBeVisible();
    await expect(toolbar.getByRole('button', { name: 'Image' })).toHaveCount(0);
    await expect(toolbar.getByRole('button', { name: 'Insert' })).toHaveCount(0);
  });
});

test.describe('with `allow_nested_components: exclude_self`', () => {
  test.use({ config: getConfig('exclude_self') });

  test('offers the components other than those it’s in', async ({ cms, page }) => {
    const editor = getEditor(page);
    const body = getBody(page);

    await editor.getByRole('textbox', { name: 'Title' }).fill('Nested');
    await expectInsertMenu(body, ['Callout', 'Details', 'Note', 'YouTube']);

    const callout = getComponentField(await insertComponent(body, 'Callout'));

    // The built-in image component is still offered
    await expect(getToolbar(callout).getByRole('button', { name: 'Image' })).toBeVisible();
    await expectInsertMenu(callout, ['Details', 'Note', 'YouTube']);

    // A component two levels down leaves out both it’s in
    const details = getComponentField(await insertComponent(callout, 'Details'));

    await expectInsertMenu(details, ['Note', 'YouTube']);

    // What’s nested is saved inside its parent
    await details.getByRole('textbox', { name: 'Details Text' }).click();
    await page.keyboard.type('Hidden.');
    await editor.getByRole('button', { name: 'Save' }).click();
    await expect
      .poll(async () => (await cms.readRepo())['content/posts/nested.md'])
      .toBe('---\ntitle: Nested\n---\n\n<aside>\n<details>\nHidden.\n</details>\n</aside>\n');
  });
});

/**
 * Insert the Note component, edited in a dialog, in the body field, and get the dialog’s Markdown
 * field. The dialog is rendered outside the entry editor.
 * @param {Page} page Page.
 * @returns {Promise<Locator>} Field.
 */
const insertNote = async (page) => {
  await getToolbar(getBody(page)).getByRole('button', { name: 'Insert' }).click();
  await page.getByRole('menuitem', { name: 'Note' }).click();

  return page
    .getByRole('dialog', { name: 'Note' })
    .getByRole('group', { name: /Note Text.*Field/ });
};

test.describe('with a component in the dialog of another', () => {
  test.use({ config: getConfig() });

  test('shows the fields of a component in a dialog, and saves it', async ({ cms, page }) => {
    const editor = getEditor(page);

    await editor.getByRole('textbox', { name: 'Title' }).fill('Nested');

    const note = await insertNote(page);
    const callout = getComponentField(await insertComponent(note, 'Callout'));

    // The component finds the draft, locale and key path from within the dialog
    await expect(callout).toBeVisible();
    await callout.getByRole('textbox', { name: 'Callout Text' }).click();
    await page.keyboard.type('Inside.');

    const dialog = page.getByRole('dialog', { name: 'Note' });

    // The dialog’s own Insert button comes after those of the editor toolbars in it
    await dialog.getByRole('button', { name: 'Insert' }).last().click();
    await expect(page.locator('dialog.modal:not([inert])')).toHaveCount(0);
    await editor.getByRole('button', { name: 'Save' }).click();
    await expect
      .poll(async () => (await cms.readRepo())['content/posts/nested.md'])
      .toBe('---\ntitle: Nested\n---\n\n<section>\n<aside>\nInside.\n</aside>\n</section>\n');
  });
});

test.describe('with `allow_nested_components: exclude_self` and a component in a dialog', () => {
  test.use({ config: getConfig('exclude_self') });

  test('offers the components other than those it’s in', async ({ page }) => {
    const note = await insertNote(page);

    await expectInsertMenu(note, ['Callout', 'Details', 'YouTube']);

    const callout = getComponentField(await insertComponent(note, 'Callout'));

    await expectInsertMenu(callout, ['Details', 'YouTube']);
  });
});

test.describe('with `allow_nested_components: false` in `field_defaults.richtext`', () => {
  test.use({
    config: { ...getConfig(), field_defaults: { richtext: { allow_nested_components: false } } },
  });

  test('offers no component in a component', async ({ page }) => {
    const callout = getComponentField(await insertComponent(getBody(page), 'Callout'));

    await expect(getToolbar(callout).getByRole('button', { name: 'Insert' })).toHaveCount(0);
  });
});

/**
 * Script registering a component whose `pattern` would end at the first closing tag, so it needs
 * the `delimiters` option to be nested in itself.
 */
const REGISTER_BOX = `
  CMS.registerEditorComponent({
    id: 'box',
    label: 'Box',
    fields: [
      { name: 'title', label: 'Box Title' },
      { name: 'text', label: 'Box Text', widget: 'markdown' },
    ],
    pattern: /^<box title="(.*?)">\\n([\\s\\S]*?)\\n<\\/box>$/m,
    delimiters: { open: '<box', close: '</box>' },
    fromBlock: (match) => ({ title: match[1], text: match[2] }),
    toBlock: ({ title, text }) => '<box title="' + title + '">\\n' + text + '\\n</box>',
  });
`;

test.describe('with `delimiters`', () => {
  test.use({ config: getConfig() });

  test('keeps a component nested in itself through saving and editing', async ({ cms, page }) => {
    // The editor reads the components when it’s opened, so open it again
    await page.evaluate(REGISTER_BOX);
    await page.evaluate("window.location.hash = '#/collections/posts'");
    await page.getByRole('button', { name: 'Create New Entry' }).first().click();

    const editor = getEditor(page);

    await editor.getByRole('textbox', { name: 'Title', exact: true }).fill('Nested');

    const outer = await insertComponent(getBody(page), 'Box');

    await outer.getByRole('textbox', { name: 'Box Title' }).fill('Outer');

    const inner = await insertComponent(getComponentField(outer), 'Box');

    await inner.getByRole('textbox', { name: 'Box Title' }).fill('Inner');
    await inner.getByRole('textbox', { name: 'Box Text' }).click();
    await page.keyboard.type('First.');
    await saveEntry(editor);

    /**
     * Get the content of the file.
     * @param {string} text Text of the inner component.
     * @returns {string} Content.
     */
    const getContent = (text) =>
      '---\ntitle: Nested\n---\n\n' +
      `<box title="Outer">\n<box title="Inner">\n${text}\n</box>\n</box>\n`;

    await expectFile(cms, 'content/posts/nested.md', getContent('First.'));

    await openEntry(page, 'Nested');

    const boxes = getBody(page).getByRole('group', { name: 'Box', exact: true });

    await expect(boxes).toHaveCount(2);
    await expect(boxes.first().getByRole('textbox', { name: 'Box Title' }).first()).toHaveValue(
      'Outer',
    );
    await expect(boxes.last().getByRole('textbox', { name: 'Box Title' })).toHaveValue('Inner');
    await boxes.last().getByRole('textbox', { name: 'Box Text' }).click();
    await page.keyboard.press('End');
    await page.keyboard.type(' Second.');
    await saveEntry(editor);
    await expectFile(cms, 'content/posts/nested.md', getContent('First. Second.'));
  });
});
