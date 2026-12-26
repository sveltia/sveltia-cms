import { parse, stringify } from 'yaml';

import { BASE_CONFIG, expect, test } from '../fixtures/test.js';
import { getEditor, getEntryRows, getField, saveEntry } from '../fixtures/ui.js';

const FIRST_POST = `---
title: First Post
cta:
  label: Read more
  url: /more
blocks:
  - type: hero
    heading: Welcome
    label: Start
    url: /start
description: A short summary
---
`;

/**
 * Get a config whose collection uses the given fields.
 * @param {object[]} fields Fields.
 * @param {Record<string, object[]>} [fieldsets] More fieldsets.
 * @param {object} [options] More options of the collection.
 * @returns {object} Config.
 */
const getConfig = (fields, fieldsets, options) => ({
  ...BASE_CONFIG,
  fieldsets: {
    link: [
      { name: 'label', label: 'Link Label' },
      { name: 'url', label: 'Link URL' },
    ],
    seo: [{ name: 'description', label: 'Description', widget: 'text' }],
    sections: [
      {
        name: 'hero',
        label: 'Hero',
        widget: 'object',
        fields: [{ name: 'heading', label: 'Heading' }, { include: 'link' }],
      },
    ],
    ...fieldsets,
  },
  collections: [{ ...BASE_CONFIG.collections[0], fields, ...options }],
});

test.describe('fields included from fieldsets', () => {
  test.use({
    // An include is accepted wherever fields are defined, or the CMS would show an error
    config: getConfig(
      [
        { name: 'title', label: 'Title' },
        { name: 'cta', label: 'CTA', widget: 'object', fields: [{ include: 'link' }] },
        {
          name: 'blocks',
          label: 'Blocks',
          widget: 'list',
          types: [{ include: 'sections' }, { name: 'button', fields: [{ include: 'link' }] }],
        },
        { include: 'seo' },
      ],
      {},
      { index_file: { name: '_index', fields: [{ include: 'seo' }] } },
    ),
  });

  test('are edited and saved like any other fields', async ({ cms, page }) => {
    await cms.start({ 'content/posts/first-post.md': FIRST_POST });
    await getEntryRows(page).filter({ hasText: 'First Post' }).click();

    const editor = getEditor(page);
    const cta = getField(editor, 'CTA');
    const block = editor.getByRole('group', { name: 'Item 1 of 1' });

    await expect(block.getByRole('textbox', { name: 'Heading' })).toHaveValue('Welcome');
    await expect(block.getByRole('textbox', { name: 'Link Label' })).toHaveValue('Start');
    await cta.getByRole('textbox', { name: 'Link URL' }).fill('/about');
    await editor.getByRole('textbox', { name: 'Description' }).fill('A longer summary');
    await editor.getByRole('button', { name: 'Save' }).click();

    await expect
      .poll(async () => {
        const content = (await cms.readRepo())['content/posts/first-post.md'];

        return parse(content.split('---\n')[1]);
      })
      .toEqual({
        title: 'First Post',
        cta: { label: 'Read more', url: '/about' },
        blocks: [{ type: 'hero', heading: 'Welcome', label: 'Start', url: '/start' }],
        description: 'A longer summary',
      });
  });
});

test.describe('invalid includes', () => {
  test.use({
    config: getConfig([{ name: 'title' }, { include: 'nope' }, { include: 'loop' }], {
      loop: [{ include: 'loop' }],
    }),
  });

  test('are reported', async ({ cms, page }) => {
    await cms.open();

    const alert = page.getByRole('alert');

    await expect(alert).toContainText('fieldset is included, but it’s not defined');
    await expect(alert).toContainText('includes itself in the same list of fields');
  });
});

// A box holds more blocks, up to three levels of them
const RECURSIVE_CONFIG = {
  ...BASE_CONFIG,
  fieldsets: {
    blocks: [
      { name: 'text', label: 'Text', widget: 'object', fields: [{ name: 'body', label: 'Body' }] },
      {
        name: 'box',
        label: 'Box',
        widget: 'object',
        fields: [
          { name: 'title', label: 'Box Title' },
          {
            name: 'children',
            label: 'Children',
            widget: 'list',
            // The innermost box doesn’t have to hold anything
            required: false,
            types: [{ include: 'blocks', max_depth: 3 }],
          },
        ],
      },
    ],
  },
  collections: [
    {
      ...BASE_CONFIG.collections[0],
      fields: [
        { name: 'title', label: 'Title' },
        { name: 'content', label: 'Content', widget: 'list', types: [{ include: 'blocks' }] },
      ],
    },
  ],
};

// Boxes nested two levels deeper than the limit
const DEEP_CONTENT = [
  {
    type: 'box',
    title: 'One',
    children: [
      {
        type: 'box',
        title: 'Two',
        children: [
          {
            type: 'box',
            title: 'Three',
            children: [
              {
                type: 'box',
                title: 'Four',
                children: [{ type: 'text', body: 'Deep text' }],
              },
            ],
          },
        ],
      },
    ],
  },
];

/**
 * Read the front matter of the entry.
 * @param {import('../fixtures/test.js').CMS} cms CMS fixture.
 * @returns {Promise<any>} Front matter, or `null` if the file can’t be read while it’s being saved.
 */
const readEntry = async (cms) =>
  parse((await cms.readRepo())['content/posts/first-post.md']?.split('---\n')[1] ?? '');

test.describe('a fieldset that includes itself', () => {
  // List items out of view aren’t rendered, so make room for all of them
  test.use({ config: RECURSIVE_CONFIG, viewport: { width: 1280, height: 2000 } });

  test('nests a box within a box', async ({ cms, page }) => {
    await cms.start({ 'content/posts/first-post.md': '---\ntitle: First Post\n---\n' });
    await getEntryRows(page).filter({ hasText: 'First Post' }).click();

    const editor = getEditor(page);

    await getField(editor, 'Content')
      .getByRole('button', { name: 'Add \u2068Content\u2069' })
      .click();
    await page.getByRole('menuitem', { name: 'Box' }).click();
    await editor.getByRole('textbox', { name: 'Box Title' }).fill('Outer');
    await getField(editor, 'Children')
      .getByRole('button', { name: 'Add \u2068Children\u2069' })
      .click();
    await page.getByRole('menuitem', { name: 'Box' }).click();
    await editor.getByRole('textbox', { name: 'Box Title' }).nth(1).fill('Inner');
    await saveEntry(editor);

    await expect
      .poll(async () => (await readEntry(cms))?.content)
      .toMatchObject([
        { type: 'box', title: 'Outer', children: [{ type: 'box', title: 'Inner' }] },
      ]);

    await getEntryRows(page).filter({ hasText: 'First Post' }).click();
    await expect(editor.getByRole('textbox', { name: 'Box Title' }).nth(0)).toHaveValue('Outer');
    await expect(editor.getByRole('textbox', { name: 'Box Title' }).nth(1)).toHaveValue('Inner');
  });

  test('keeps the content nested deeper than the limit', async ({ cms, page }) => {
    await cms.start({
      'content/posts/first-post.md': `---\n${stringify({
        title: 'First Post',
        content: DEEP_CONTENT,
      })}---\n`,
    });
    await getEntryRows(page).filter({ hasText: 'First Post' }).click();

    const editor = getEditor(page);
    const titles = editor.getByRole('textbox', { name: 'Box Title' });

    await expect(titles).toHaveCount(3);
    await titles.nth(2).fill('Changed');
    await saveEntry(editor);

    const expected = structuredClone(DEEP_CONTENT);

    expected[0].children[0].children[0].title = 'Changed';

    await expect
      .poll(async () => readEntry(cms))
      .toEqual({ title: 'First Post', content: expected });
  });
});
