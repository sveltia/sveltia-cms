import { parse } from 'yaml';

import { BASE_CONFIG, expect, test } from '../fixtures/test.js';
import { getEditor, getEntryRows, getField, saveEntry } from '../fixtures/ui.js';

/**
 * @import { Locator, Page } from '@playwright/test';
 */

const PATH = 'content/posts/first-post.md';
/** Front matter of the required fields the tests don’t touch. */
const REST = 'settings:\n  color: red\n';

/**
 * Register a `card` component edited in place, and a `popup` one edited in a dialog, both with
 * their fields in two groups.
 */
const REGISTER_COMPONENTS = `
  [['card', 'Card', 'block'], ['popup', 'Popup', 'dialog']].forEach(([id, label, mode]) => {
    CMS.registerEditorComponent({
      id,
      label,
      mode,
      field_groups: [
        { name: 'main', label: 'Main', fields: [{ name: 'heading', label: 'Heading' }] },
        { name: 'link', label: 'Link', fields: [{ name: 'url', label: 'URL' }] },
      ],
      pattern: new RegExp('^<' + id + ' heading="(.*?)" url="(.*?)">$', 'm'),
      fromBlock: (match) => ({ heading: match[1], url: match[2] }),
      toBlock: ({ heading, url }) =>
        '<' + id + ' heading="' + (heading ?? '') + '" url="' + (url ?? '') + '">',
    });
  });
`;

test.use({
  config: {
    ...BASE_CONFIG,
    collections: [
      {
        ...BASE_CONFIG.collections[0],
        fields: undefined,
        field_groups: [
          {
            name: 'content',
            label: 'Content',
            fields: [
              { name: 'title', label: 'Title' },
              {
                name: 'links',
                label: 'Links',
                label_singular: 'Link Item',
                widget: 'list',
                required: false,
                field_groups: [
                  { name: 'text', label: 'Text', fields: [{ name: 'label', label: 'Label' }] },
                  { name: 'target', label: 'Target', fields: [{ name: 'href', label: 'Href' }] },
                ],
              },
              { name: 'body', label: 'Body', widget: 'markdown', required: false },
            ],
          },
          {
            name: 'details',
            label: 'Details',
            fields: [
              {
                name: 'cards',
                label: 'Cards',
                widget: 'list',
                required: false,
                fields: [
                  {
                    name: 'meta',
                    label: 'Meta',
                    widget: 'object',
                    field_groups: [
                      { name: 'basic', label: 'Basic', fields: [{ name: 'note', label: 'Note' }] },
                      { name: 'code', label: 'Coding', fields: [{ name: 'code', label: 'Code' }] },
                    ],
                  },
                ],
              },
              {
                name: 'settings',
                label: 'Settings',
                widget: 'object',
                field_groups: [
                  { name: 'shown', label: 'Shown', fields: [{ name: 'color', label: 'Color' }] },
                  {
                    name: 'secret',
                    label: 'Secret',
                    hidden: true,
                    // Required but empty or absent, which can’t keep the entry from being saved
                    fields: [
                      { name: 'token', label: 'Token' },
                      { name: 'keep', label: 'Keep' },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  },
});

/**
 * Seed the repository, register the components, sign in and open the first post.
 * @param {any} cms CMS fixture.
 * @param {Page} page Page.
 * @param {string} content File content.
 * @returns {Promise<Locator>} Editor.
 */
const openPost = async (cms, page, content) => {
  await cms.open();
  await page.evaluate(REGISTER_COMPONENTS);
  await cms.seed({ [PATH]: content });
  await cms.signIn();
  await getEntryRows(page).filter({ hasText: 'First Post' }).click();

  const editor = getEditor(page);

  await expect(editor.getByRole('textbox', { name: 'Title' })).toHaveValue('First Post');

  return editor;
};

/**
 * Get the front matter of the saved file.
 * @param {any} cms CMS fixture.
 * @returns {Promise<any>} Values.
 */
const readValues = async (cms) => parse((await cms.readRepo())[PATH].split('---\n')[1]);

/**
 * Get an item of a list field.
 * @param {Locator} list List field.
 * @param {number} position Position.
 * @returns {Locator} Item.
 */
const getItem = (list, position) =>
  list.getByRole('group', { name: new RegExp(`Item \\W*${position}\\W+of`) });

/**
 * Type into a text box like a user would, as a disabled or hidden one takes neither.
 * @param {Locator} textbox Text box.
 * @param {string} text Text.
 */
const typeIn = async (textbox, text) => {
  await textbox.click();
  await textbox.page().keyboard.type(text);
  await expect(textbox).toHaveValue(text);
};

test('each list item keeps its own tab, which follows it when moved', async ({ cms, page }) => {
  const links = '  - label: One\n    href: /one\n  - label: Two\n    href: /two\n';
  const editor = await openPost(cms, page, `---\ntitle: First Post\nlinks:\n${links}${REST}---\n`);
  const list = getField(editor, 'Links');
  const first = getItem(list, 1);
  const second = getItem(list, 2);

  await first.getByRole('tab', { name: 'Target' }).click();
  await expect(first.getByRole('tab', { name: 'Target' })).toHaveAttribute('aria-selected', 'true');
  await expect(second.getByRole('tab', { name: 'Text' })).toHaveAttribute('aria-selected', 'true');
  await expect(first.getByRole('textbox', { name: 'Href' })).toHaveValue('/one');
  await expect(second.getByRole('textbox', { name: 'Label' })).toHaveValue('Two');

  // Values typed in either tab of either item are saved
  await first.getByRole('textbox', { name: 'Href' }).click();
  await page.keyboard.press('End');
  await page.keyboard.type('-a');
  await second.getByRole('textbox', { name: 'Label' }).click();
  await page.keyboard.press('End');
  await page.keyboard.type(' B');

  // The tab moves along with its item, and the field values with it
  await first.getByRole('button', { name: 'Move Down' }).click();
  await expect(getItem(list, 2).getByRole('tab', { name: 'Target' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(getItem(list, 2).getByRole('textbox', { name: 'Href' })).toHaveValue('/one-a');
  await expect(getItem(list, 1).getByRole('tab', { name: 'Text' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(getItem(list, 1).getByRole('textbox', { name: 'Label' })).toHaveValue('Two B');

  await saveEntry(editor);
  expect(await readValues(cms)).toMatchObject({
    title: 'First Post',
    links: [
      { label: 'Two B', href: '/two' },
      { label: 'One', href: '/one-a' },
    ],
  });
  expect((await cms.readRepo())[PATH]).not.toMatch(/_fieldGroup|^text:|^target:/m);
});

test('a failed save selects the tabs at every level, and errors lead to fields', async ({
  cms,
  page,
}) => {
  const editor = await openPost(
    cms,
    page,
    '---\ntitle: First Post\ncards:\n  - meta:\n      note: Hi\nsettings:\n  color: red\n---\n',
  );

  const details = editor.getByRole('tab', { name: /^Details/ });
  const content = editor.getByRole('tab', { name: /^Content/ });

  await expect(content).toHaveAttribute('aria-selected', 'true');
  // Save is only offered for a change
  await editor.getByRole('textbox', { name: 'Title' }).click();
  await page.keyboard.press('End');
  await page.keyboard.type('!');
  await editor.getByRole('button', { name: 'Save' }).click();

  // The top-level group, then the group of the Object within the List item
  await expect(details).toHaveAttribute('aria-selected', 'true');
  await expect(details).toHaveAccessibleName(/error/);

  const cards = getField(editor, 'Cards');
  const coding = cards.getByRole('tab', { name: /^Coding/ });
  const code = cards.getByRole('textbox', { name: 'Code' });

  await expect(coding).toHaveAttribute('aria-selected', 'true');
  await expect(coding).toHaveAccessibleName(/error/);
  await expect(code).toBeVisible();

  // Go elsewhere, then to the field from the Validation panel
  await cards.getByRole('tab', { name: 'Basic' }).click();
  await content.click();
  await page.getByRole('button', { name: 'Show Errors' }).click();
  await page
    .getByRole('button', { name: /Code/ })
    .filter({ hasText: 'This field is required' })
    .click();
  await expect(details).toHaveAttribute('aria-selected', 'true');
  await expect(coding).toHaveAttribute('aria-selected', 'true');
  await expect(code).toBeFocused();
  await page.keyboard.type('X1');
  await saveEntry(editor);
  expect(await readValues(cms)).toMatchObject({
    title: 'First Post!',
    cards: [{ meta: { note: 'Hi', code: 'X1' } }],
    settings: { color: 'red' },
  });
});

test('a hidden nested group doesn’t block saving, and keeps its value', async ({ cms, page }) => {
  const editor = await openPost(
    cms,
    page,
    '---\ntitle: First Post\nsettings:\n  color: red\n  keep: K-1\n---\n',
  );

  await editor.getByRole('tab', { name: 'Details' }).click();

  const settings = getField(editor, 'Settings');

  await expect(settings.getByRole('tab')).toHaveCount(0);
  await expect(settings.getByRole('textbox', { name: 'Keep' })).toHaveCount(0);
  await settings.getByRole('textbox', { name: 'Color' }).click();
  await page.keyboard.press('End');
  await page.keyboard.type('!');
  await saveEntry(editor);
  // The hidden fields are left as they were, and the empty one doesn’t keep the entry from saving
  expect(await readValues(cms)).toMatchObject({
    title: 'First Post',
    settings: { color: 'red!', keep: 'K-1' },
  });
});

test('the sticky toolbars stay below the sticky group tabs', async ({ cms, page }) => {
  const links = Array.from({ length: 12 }, (_, i) => `  - label: L${i}\n    href: /${i}\n`).join(
    '',
  );

  await page.setViewportSize({ width: 1280, height: 600 });

  const content = `---\ntitle: First Post\nlinks:\n${links}${REST}---\n`;
  const editor = await openPost(cms, page, content);
  const list = getField(editor, 'Links');
  const toolbarButton = list.getByRole('button', { name: 'Collapse All' });

  // Scrolled into the middle of the list, its toolbar sticks to the top of the pane
  await editor.getByRole('textbox', { name: 'Title' }).hover();
  await expect(async () => {
    await page.mouse.wheel(0, 300);
    await expect(getItem(list, 8)).toBeInViewport({ timeout: 100 });
  }).toPass();
  await expect(toolbarButton).toBeInViewport();

  const tabs = await editor.getByRole('tablist').first().boundingBox();
  const button = await toolbarButton.boundingBox();

  expect(button?.y).toBeGreaterThanOrEqual((tabs?.y ?? 0) + (tabs?.height ?? 0) - 1);
  // Nothing covers the tabs
  await editor.getByRole('tab', { name: /^Details/ }).click({ timeout: 2000 });
});

const COMPONENT_BODY = `Before.

<card heading="Head" url="">

Middle.

<popup heading="Pop" url="">

After.`;

test('a block component with tabs works with the mouse and the keyboard', async ({ cms, page }) => {
  const content = `---\ntitle: First Post\n${REST}---\n\n${COMPONENT_BODY}\n`;
  const editor = await openPost(cms, page, content);
  const body = getField(editor, 'Body');
  const card = body.getByRole('group', { name: 'Card', exact: true });
  const main = card.getByRole('tab', { name: 'Main' });
  const link = card.getByRole('tab', { name: /^Link/ });

  await expect(main).toHaveAttribute('aria-selected', 'true');
  await link.click();
  await expect(link).toHaveAttribute('aria-selected', 'true');
  await main.click();
  await expect(main).toHaveAttribute('aria-selected', 'true');

  // The arrow keys move between the tabs rather than through the text
  await page.keyboard.press('ArrowRight');
  await expect(link).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('ArrowLeft');
  await expect(main).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('ArrowRight');
  await expect(link).toHaveAttribute('aria-selected', 'true');

  const url = card.getByRole('textbox', { name: 'URL' });

  await typeIn(url, 'https://a.example');
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowDown');

  // Let the other component, whose URL is missing, be fixed in its dialog
  await body.getByRole('button', { name: 'Popup' }).click();

  const dialog = page.getByRole('dialog', { name: 'Popup' });

  await dialog.getByRole('tab', { name: 'Link' }).click();
  await typeIn(dialog.getByRole('textbox', { name: 'URL' }), 'https://b.example');
  await dialog.getByRole('button', { name: 'Update' }).click();
  await expect(dialog).toBeHidden();
  await saveEntry(editor);
  // Nothing but the two URLs has changed in the text
  expect((await cms.readRepo())[PATH].split(/^---$/m)[2].trim()).toBe(
    COMPONENT_BODY.replace('url=""', 'url="https://a.example"').replace(
      'url=""',
      'url="https://b.example"',
    ),
  );
});

test('a dialog component shows the tab of an error in the other group', async ({ cms, page }) => {
  const content = `---\ntitle: First Post\n${REST}---\n\n${COMPONENT_BODY}\n`;
  const editor = await openPost(cms, page, content);
  const body = getField(editor, 'Body');

  await body.getByRole('button', { name: 'Popup' }).click();

  const dialog = page.getByRole('dialog', { name: 'Popup' });
  const main = dialog.getByRole('tab', { name: /^Main/ });
  const link = dialog.getByRole('tab', { name: /^Link/ });

  await expect(main).toHaveAttribute('aria-selected', 'true');
  await dialog.getByRole('button', { name: 'Update' }).click();
  await expect(link).toHaveAttribute('aria-selected', 'true');
  await expect(link).toHaveAccessibleName(/error/);
  await expect(dialog).toBeVisible();

  // Arrow keys switch the tabs within the dialog
  await link.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(main).toHaveAttribute('aria-selected', 'true');
  await main.click();
  await dialog.getByRole('textbox', { name: 'Heading' }).click();
  await page.keyboard.press('End');
  await page.keyboard.type(' up');
  await link.click();
  await typeIn(dialog.getByRole('textbox', { name: 'URL' }), 'https://b.example');
  await dialog.getByRole('button', { name: 'Update' }).click();
  await expect(dialog).toBeHidden();

  // The block component is left as it was, its missing URL reported
  await editor.getByRole('button', { name: 'Save' }).click();

  const card = body.getByRole('group', { name: 'Card', exact: true });

  await expect(card.getByRole('tab', { name: /^Link/ })).toHaveAttribute('aria-selected', 'true');
  await typeIn(card.getByRole('textbox', { name: 'URL' }), 'https://a.example');
  await saveEntry(editor);
  expect((await cms.readRepo())[PATH]).toContain(
    '<popup heading="Pop up" url="https://b.example">',
  );
  expect((await cms.readRepo())[PATH]).toContain('<card heading="Head" url="https://a.example">');
});
